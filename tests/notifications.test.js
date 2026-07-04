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

  it('notifyFocusClosed sanitizes quote characters in the title to prevent message injection', async () => {
    const notifId = await notif.notifyFocusClosed('Evil "injected" title', 'https://x.com', 1);
    const call = chrome.notifications.calls[0];
    expect(call.opts.message).not.toContain('"injected"');  // the inner quotes are replaced
    expect(call.opts.message).toContain("'injected'");       // replaced with single quotes
    expect(notifId).toMatch(/^aitm-focus-restore-1-\d+$/);
  });

  it('setFocusBadge shows amber F, clearFocusBadge clears it', async () => {
    await notif.setFocusBadge();
    expect(chrome.action.badge.text).toBe('F');
    expect(chrome.action.badge.color).toBe('#F59E0B');
    await notif.clearFocusBadge();
    expect(chrome.action.badge.text).toBe('');
  });

  it('setFocusIcon falls back to a path when tinting fails (e.g. no fetch in Node)', async () => {
    // In Node, focusIconImageData throws because fetch() can't load chrome-extension:// URLs.
    // The catch branch in setFocusIcon should set the icon via a path instead.
    await notif.setFocusIcon();
    expect(chrome.action.icon).not.toBeNull();
    // The fallback uses a path, not imageData.
    expect(chrome.action.icon.path).toEqual(expect.objectContaining({
      '128': expect.stringMatching(/icon-128\.png$/),
    }));
  });

  it('setFocusIcon calls setIcon with an ImageData payload when tinting succeeds', async () => {
    // Stub fetch + createImageBitmap + OffscreenCanvas so the happy path runs.
    const fakeBitmap = { width: 16, height: 16 };
    const fakeCanvas = {
      getContext: () => ({
        drawImage: () => {},
        getImageData: () => ({ data: new Uint8ClampedArray(16 * 16 * 4), width: 16, height: 16 }),
        putImageData: () => {},
      }),
      width: 16, height: 16,
    };
    const originalFetch = globalThis.fetch;
    const originalCreateImageBitmap = globalThis.createImageBitmap;
    const originalOffscreenCanvas = globalThis.OffscreenCanvas;
    globalThis.fetch = async () => ({ ok: true, blob: async () => ({}) });
    globalThis.createImageBitmap = async () => fakeBitmap;
    globalThis.OffscreenCanvas = function() { return fakeCanvas; };
    try {
      await notif.setFocusIcon();
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.createImageBitmap = originalCreateImageBitmap;
      globalThis.OffscreenCanvas = originalOffscreenCanvas;
    }
    // Happy path: setIcon was called with an ImageData (the object we returned from getImageData).
    expect(chrome.action.icon).toEqual(expect.objectContaining({ imageData: expect.any(Object) }));
  });
});
