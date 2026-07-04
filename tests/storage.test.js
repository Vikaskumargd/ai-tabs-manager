import { describe, it, expect, beforeEach } from 'vitest';
import { createChromeMock } from './_chrome-mock.js';

const chrome = createChromeMock();
globalThis.chrome = chrome;

const storage = await import('../src/storage.js');

const DEFAULTS = {
  thresholdMinutes: 30,
  checkIntervalMinutes: 15,
  autoCleanup: true,
  apiKey: '',
  model: '',
  whitelistHosts: [],
  blacklistHosts: [],
  focusDelaySeconds: 30,
  focusSession: null,
};

function makeFocusSession(over = {}) {
  return {
    active: true,
    goal: 'g',
    startedAt: 1,
    delaySeconds: 30,
    closedCount: 0,
    pendingTabIds: [],
    ...over,
  };
}

describe('storage', () => {
  beforeEach(async () => { await chrome.storage.local.clear?.(); });

  it('returns default settings when nothing is stored', async () => {
    const s = await storage.getSettings();
    expect(s).toEqual(DEFAULTS);
  });

  it('merges partial settings on save', async () => {
    await storage.saveSettings({ thresholdMinutes: 5 });
    const s = await storage.getSettings();
    expect(s.thresholdMinutes).toBe(5);
    expect(s.checkIntervalMinutes).toBe(15);
  });

  it('stores and retrieves tab activity records', async () => {
    const record = { lastActiveAt: 100, title: 't', url: 'https://x', hostname: 'x' };
    await storage.setTabActivity(7, record);
    const got = await storage.getTabActivity(7);
    expect(got).toEqual(record);
  });

  it('returns all tab activity as a record map', async () => {
    await storage.setTabActivity(1, { lastActiveAt: 1, title: '', url: '', hostname: '' });
    await storage.setTabActivity(2, { lastActiveAt: 2, title: '', url: '', hostname: '' });
    const all = await storage.getAllTabActivity();
    expect(Object.keys(all).sort()).toEqual(['1', '2']);
  });

  it('caches and reads the model catalog with fetchedAt', async () => {
    await storage.setModelCatalog({ models: ['a', 'b'], fetchedAt: 99 });
    const c = await storage.getModelCatalog();
    expect(c).toEqual({ models: ['a', 'b'], fetchedAt: 99 });
  });

  it('appends a cleanup session and caps history at 100', async () => {
    for (let i = 0; i < 105; i++) {
      await storage.appendSession({ timestamp: i, activeTab: null, activeWindowId: null, closedCount: 0, closedTabs: [] });
    }
    const all = await storage.getAllSessions();
    expect(all.length).toBe(100);
    expect(all[0].timestamp).toBe(5);
    expect(all[99].timestamp).toBe(104);
  });

  it('exposes focusDelaySeconds (default 30) and focusSession null through getSettings', async () => {
    const s = await storage.getSettings();
    expect(s.focusDelaySeconds).toBe(30);
    expect(s.focusSession).toBeNull();
  });

  it('saveFocusSession replaces the whole session object', async () => {
    await storage.saveFocusSession(makeFocusSession());
    const s = await storage.getSettings();
    expect(s.focusSession).toEqual({ active: true, goal: 'g', startedAt: 1, delaySeconds: 30, closedCount: 0, pendingTabIds: [] });
    // other settings untouched
    expect(s.thresholdMinutes).toBe(30);
  });

  it('updateFocusSession shallow-merges a patch into the active session without touching other settings', async () => {
    await storage.saveFocusSession(makeFocusSession());
    await storage.updateFocusSession({ closedCount: 5, pendingTabIds: [7] });
    const s = await storage.getSettings();
    expect(s.focusSession.closedCount).toBe(5);
    expect(s.focusSession.pendingTabIds).toEqual([7]);
    expect(s.focusSession.goal).toBe('g');          // untouched field
    expect(s.thresholdMinutes).toBe(30);            // untouched sibling setting
  });

  it('updateFocusSession is a no-op when no session is active', async () => {
    await storage.updateFocusSession({ closedCount: 1 });
    const s = await storage.getSettings();
    expect(s.focusSession).toBeNull();
  });

  it('clearFocusSession nulls the session and preserves other settings', async () => {
    await storage.saveFocusSession(makeFocusSession({ closedCount: 1 }));
    await storage.clearFocusSession();
    const s = await storage.getSettings();
    expect(s.focusSession).toBeNull();
    expect(s.thresholdMinutes).toBe(30);
  });

  it('saveSettings persists focusDelaySeconds for next popup open', async () => {
    await storage.saveSettings({ focusDelaySeconds: 60 });
    const s = await storage.getSettings();
    expect(s.focusDelaySeconds).toBe(60);
  });

  it('updateFocusSession ignores keys outside the known session schema', async () => {
    await storage.saveFocusSession(makeFocusSession());
    await storage.updateFocusSession({ closedCount: 9, evilKey: 'should-not-appear' });
    const s = await storage.getSettings();
    expect(s.focusSession.closedCount).toBe(9);
    expect('evilKey' in s.focusSession).toBe(false);
  });

  it('updateFocusSession is a no-op when patch is null or undefined', async () => {
    await storage.saveFocusSession(makeFocusSession());
    await storage.updateFocusSession(null);
    await storage.updateFocusSession(undefined);
    const s = await storage.getSettings();
    expect(s.focusSession.closedCount).toBe(0);  // unchanged
    expect(s.focusSession.goal).toBe('g');       // unchanged
  });
});
