import { describe, it, expect, beforeEach } from 'vitest';
import { createChromeMock } from './_chrome-mock.js';

const chrome = createChromeMock();
// Add the minimal surface notifications.js uses.
chrome.notifications = {
  calls: [],
  create(id, opts) { this.calls.push({ id, opts }); return Promise.resolve(id); },
  clear(id) { this.calls.push({ clear: id }); return Promise.resolve(true); },
};
chrome.action = {
  badge: { text: '', color: '' },
  icon: null,
  async setBadgeText({ text }) { this.badge.text = text; },
  async setBadgeBackgroundColor({ color }) { this.badge.color = color; },
  async setIcon(opts) { this.icon = opts; },
};
// Add ONLY the session area — leave chrome.storage.local (from createChromeMock) intact.
chrome.storage.session = {
  data: {},
  async set(o) { Object.assign(this.data, o); },
  async get(k) { return this.data[k] !== undefined ? { [k]: this.data[k] } : {}; },
  async remove(k) { delete this.data[k]; },
};
chrome.runtime = { getURL: (p) => `chrome-extension://test/${p}` };
globalThis.chrome = chrome;

const notif = await import('../src/notifications.js');

describe('notifications', () => {
  beforeEach(() => {
    chrome.notifications.calls = [];
    chrome.action.badge = { text: '', color: '' };
    chrome.action.icon = null;
    chrome.storage.session.data = {};
  });

  it('notifyClosed fires a basic notification with the count', async () => {
    await notif.notifyClosed(5);
    expect(chrome.notifications.calls).toHaveLength(1);
    const call = chrome.notifications.calls[0];
    expect(call.opts.type).toBe('basic');
    expect(call.opts.title).toBe('AI Tab Manager');
    expect(call.opts.message).toMatch(/5/);
    expect(call.opts.iconUrl).toMatch(/icon-128\.png$/);
  });

  it('notifyWhitelisted fires a basic notification naming the host', async () => {
    await notif.notifyWhitelisted('github.com');
    const call = chrome.notifications.calls[0];
    expect(call.opts.message).toMatch(/github\.com/);
  });
});

describe('notifications focus helpers', () => {
  beforeEach(() => {
    chrome.notifications.calls = [];
    chrome.action.badge = { text: '', color: '' };
    chrome.action.icon = null;
    chrome.storage.session.data = {};
  });

  it('notifyFocusClosed creates a basic notification with a Restore button and stashes the url in session storage', async () => {
    const notifId = await notif.notifyFocusClosed('Reddit — r/all', 'https://reddit.com/r/all', 42);
    expect(notifId).toMatch(/^aitm-focus-restore-42-\d+$/);
    expect(chrome.notifications.calls).toHaveLength(1);
    const call = chrome.notifications.calls[0];
    expect(call.id).toBe(notifId);
    expect(call.opts.type).toBe('basic');
    expect(call.opts.message).toContain('Reddit — r/all');
    expect(call.opts.buttons).toEqual([{ title: 'Restore' }]);
    const stash = await chrome.storage.session.get(notifId);
    expect(stash[notifId]).toEqual({ url: 'https://reddit.com/r/all' });
  });

  it('setFocusBadge shows amber F, clearFocusBadge clears it', async () => {
    await notif.setFocusBadge();
    expect(chrome.action.badge.text).toBe('F');
    expect(chrome.action.badge.color).toBe('#F59E0B');
    await notif.clearFocusBadge();
    expect(chrome.action.badge.text).toBe('');
  });

  it('setFocusIcon calls setIcon with an image payload; restoreIcon resets to the default path', async () => {
    await notif.setFocusIcon();
    expect(chrome.action.icon).not.toBeNull();
    await notif.restoreIcon();
    expect(chrome.action.icon).toEqual(expect.objectContaining({ path: expect.anything() }));
  });
});
