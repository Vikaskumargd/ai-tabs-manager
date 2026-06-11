import { describe, it, expect, vi, afterEach } from 'vitest';
import { runCleanup } from '../src/cleanup-engine.js';

function fakeChrome(tabs, windows = [], lastFocusedWindowId = null) {
  const c = {
    tabs: {
      async query() { return tabs; },
    },
    windows: {
      async getAll() { return windows; },
      async getLastFocused() { return { id: lastFocusedWindowId }; },
    },
    storage: { local: {
      data: {},
      async get(k) { return k == null ? { ...this.data } : (this.data[k] !== undefined ? { [k]: this.data[k] } : {}); },
      async set(o) { Object.assign(this.data, o); },
      async remove(k) { delete this.data[k]; },
    } },
  };
  globalThis.chrome = c;
  return c;
}

function makeTab(over = {}) {
  return {
    id: Math.floor(Math.random() * 1e6),
    title: 'T',
    url: 'https://example.com/x',
    active: false,
    pinned: false,
    audible: false,
    windowId: 1,
    ...over,
  };
}

describe('cleanup-engine.runCleanup', () => {
  afterEach(() => { delete globalThis.chrome; });

  it('returns no closure when autoCleanup is off and trigger is alarm', async () => {
    const chrome = fakeChrome([]);
    const storage = { settings: { autoCleanup: false, thresholdMinutes: 30, checkIntervalMinutes: 15, apiKey: '', model: '', whitelistHosts: [], blacklistHosts: [] }, tabActivity: {}, history: [] };
    chrome.storage.local.data = { settings: storage.settings };
    const result = await runCleanup({ trigger: 'alarm', chrome, storage: await import('../src/storage.js'), ai: { getAIDecisions: vi.fn() } });
    expect(result.closedCount).toBe(0);
  });

  it('excludes active, pinned, and audible tabs', async () => {
    const active = makeTab({ id: 1, active: true,  windowId: 1, lastActiveAt: 0 });
    const pinned = makeTab({ id: 2, pinned: true,  windowId: 1, lastActiveAt: 0 });
    const audible= makeTab({ id: 3, audible: true, windowId: 1, lastActiveAt: 0 });
    const old    = makeTab({ id: 4, windowId: 1, lastActiveAt: 0 });
    // Provide a 60-min-old inactive tab in the active tab's window
    const chrome = fakeChrome([active, pinned, audible, old], [{ id: 1, focused: true, type: 'normal' }], 1);
    chrome.storage.local.data = {
      settings: { autoCleanup: true, thresholdMinutes: 30, checkIntervalMinutes: 15, apiKey: '', model: '', whitelistHosts: [], blacklistHosts: ['example.com'] },
      tabActivity: { 1: { lastActiveAt: Date.now(), title: '', url: '', hostname: 'example.com' },
                     2: { lastActiveAt: 0,        title: '', url: '', hostname: 'example.com' },
                     3: { lastActiveAt: 0,        title: '', url: '', hostname: 'example.com' },
                     4: { lastActiveAt: 0,        title: '', url: '', hostname: 'example.com' } },
    };
    const removed = [];
    chrome.tabs.remove = async (id) => { removed.push(id); };
    const aiGet = vi.fn().mockResolvedValue([]);
    const result = await runCleanup({ trigger: 'manual', chrome, storage: await import('../src/storage.js'), ai: { getAIDecisions: aiGet } });
    expect(removed).toEqual([4]);
    expect(result.closedCount).toBe(1);
  });

  it('blacklisted inactive tabs are auto-closed even if AI is not called', async () => {
    const active = makeTab({ id: 1, active: true,  windowId: 1 });
    const bad    = makeTab({ id: 2, url: 'https://ads.example.com/x', windowId: 1, lastActiveAt: 0 });
    const chrome = fakeChrome([active, bad], [{ id: 1, focused: true, type: 'normal' }], 1);
    chrome.storage.local.data = {
      settings: { autoCleanup: true, thresholdMinutes: 30, checkIntervalMinutes: 15, apiKey: '', model: '', whitelistHosts: [], blacklistHosts: ['ads.example.com'] },
      tabActivity: { 1: { lastActiveAt: Date.now(), title: '', url: '', hostname: 'example.com' },
                     2: { lastActiveAt: 0,        title: '', url: 'https://ads.example.com/x', hostname: 'ads.example.com' } },
    };
    const removed = [];
    chrome.tabs.remove = async (id) => { removed.push(id); };
    const aiGet = vi.fn();
    const result = await runCleanup({ trigger: 'alarm', chrome, storage: await import('../src/storage.js'), ai: { getAIDecisions: aiGet } });
    expect(removed).toEqual([2]);
    expect(aiGet).not.toHaveBeenCalled(); // no AI call needed
    expect(result.closedTabs[0].source).toBe('blacklist');
  });

  it('whitelisted hosts are never closed even when AI would approve them', async () => {
    const active = makeTab({ id: 1, active: true,  windowId: 1 });
    const wl     = makeTab({ id: 2, url: 'https://keep.example.com/x', windowId: 1 });
    const chrome = fakeChrome([active, wl], [{ id: 1, focused: true, type: 'normal' }], 1);
    chrome.storage.local.data = {
      settings: { autoCleanup: true, thresholdMinutes: 30, checkIntervalMinutes: 15, apiKey: 'k', model: 'm', whitelistHosts: ['keep.example.com'], blacklistHosts: [] },
      tabActivity: { 1: { lastActiveAt: Date.now(), title: '', url: '', hostname: 'example.com' },
                     2: { lastActiveAt: 0,        title: '', url: 'https://keep.example.com/x', hostname: 'keep.example.com' } },
    };
    const removed = [];
    chrome.tabs.remove = async (id) => { removed.push(id); };
    // AI says close tab 2 (whitelisted). Engine must not close it.
    const aiGet = vi.fn().mockResolvedValue([{ tabId: 2, reason: 'old' }]);
    const result = await runCleanup({ trigger: 'alarm', chrome, storage: await import('../src/storage.js'), ai: { getAIDecisions: aiGet, createProvider: (k) => (model) => model } });
    expect(removed).toEqual([]);
    expect(aiGet).not.toHaveBeenCalled(); // whitelist short-circuits before AI
  });

  it('AI failure does not block blacklist closures', async () => {
    const active = makeTab({ id: 1, active: true,  windowId: 1 });
    const bad    = makeTab({ id: 2, url: 'https://ads.example.com/x', windowId: 1 });
    const good   = makeTab({ id: 3, url: 'https://other.com/x',       windowId: 1 });
    const chrome = fakeChrome([active, bad, good], [{ id: 1, focused: true, type: 'normal' }], 1);
    chrome.storage.local.data = {
      settings: { autoCleanup: true, thresholdMinutes: 30, checkIntervalMinutes: 15, apiKey: 'k', model: 'm', whitelistHosts: [], blacklistHosts: ['ads.example.com'] },
      tabActivity: { 1: { lastActiveAt: Date.now(), title: '', url: '', hostname: 'example.com' },
                     2: { lastActiveAt: 0,        title: '', url: 'https://ads.example.com/x', hostname: 'ads.example.com' },
                     3: { lastActiveAt: 0,        title: '', url: 'https://other.com/x',       hostname: 'other.com' } },
    };
    const removed = [];
    chrome.tabs.remove = async (id) => { removed.push(id); };
    const aiGet = vi.fn().mockRejectedValue(new Error('boom'));
    const fakeProvider = () => 'fake-model';
    const result = await runCleanup({
      trigger: 'alarm', chrome,
      storage: await import('../src/storage.js'),
      ai: { getAIDecisions: aiGet },
      createProvider: fakeProvider,
    });
    expect(removed).toEqual([2]); // only blacklist closed
    expect(result.closedCount).toBe(1);
  });

  it('keeps at least one tab open (last-tab safety)', async () => {
    const t = makeTab({ id: 1, windowId: 1 });
    const chrome = fakeChrome([t], [{ id: 1, focused: true, type: 'normal' }], 1);
    chrome.storage.local.data = {
      settings: { autoCleanup: true, thresholdMinutes: 30, checkIntervalMinutes: 15, apiKey: '', model: '', whitelistHosts: [], blacklistHosts: ['example.com'] },
      tabActivity: { 1: { lastActiveAt: 0, title: '', url: 'https://example.com/x', hostname: 'example.com' } },
    };
    const removed = [];
    chrome.tabs.remove = async (id) => { removed.push(id); };
    const result = await runCleanup({ trigger: 'alarm', chrome, storage: await import('../src/storage.js'), ai: { getAIDecisions: vi.fn() } });
    expect(removed).toEqual([]);
    expect(result.closedCount).toBe(0);
  });
});
