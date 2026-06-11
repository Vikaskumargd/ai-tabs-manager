import { describe, it, expect, beforeEach } from 'vitest';
import { createChromeMock } from './_chrome-mock.js';

const chrome = createChromeMock();
// Add the minimal surface notifications.js uses.
chrome.notifications = {
  calls: [],
  create(id, opts) { this.calls.push({ id, opts }); return Promise.resolve(id); },
};
chrome.action = { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} };
chrome.runtime = { getURL: (p) => `chrome-extension://test/${p}` };
globalThis.chrome = chrome;

const notif = await import('../src/notifications.js');

describe('notifications', () => {
  beforeEach(() => { chrome.notifications.calls = []; });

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
