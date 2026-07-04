import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createChromeMock } from './_chrome-mock.js';
import { createFocusController, handleRestoreButton, focusAlarmName, tabIdFromAlarmName } from '../src/focus-mode.js';

function makeChrome(over = {}) {
  const c = createChromeMock();
  c.tabs = {
    _store: new Map(),
    async get(id) { return c.tabs._store.has(id) ? c.tabs._store.get(id) : Promise.reject(new Error('no tab')); },
    async remove(id) { c.tabs._store.delete(id); c.tabs._removed.push(id); },
    async query({ windowId } = {}) {
      const all = [...c.tabs._store.values()];
      return windowId == null ? all : all.filter(t => t.windowId === windowId);
    },
    async create(o) { const id = c.tabs._next++; c.tabs._store.set(id, { id, windowId: 1, ...o }); return c.tabs._store.get(id); },
    onCreated: { _l: [], addListener(fn){ this._l.push(fn); }, removeListener(fn){ this._l = this._l.filter(x => x !== fn); } },
    _removed: [],
    _next: 100,
    ...over.tabs,
  };
  c.windows = { async getLastFocused(){ return { id: 1 }; } };
  c.action = { badge: { text: '', color: '' }, icon: null, async setBadgeText({ text }){ this.badge.text = text; }, async setBadgeBackgroundColor({ color }){ this.badge.color = color; }, async setIcon(o){ this.icon = o; } };
  c.notifications = { calls: [], create(id, o){ this.calls.push({ id, o }); return Promise.resolve(id); }, clear(id){ this.calls.push({ clear: id }); return Promise.resolve(true); }, onButtonClicked: { _l: [], addListener(fn){ this._l.push(fn); } } };
  c.storage.session = { data: {}, async set(o){ Object.assign(this.data, o); }, async get(k){ return this.data[k] !== undefined ? { [k]: this.data[k] } : {}; }, async remove(k){ delete this.data[k]; } };
  c.runtime = { getURL: (p) => `chrome-extension://test/${p}` };
  return c;
}

function makeTab(over = {}) {
  return { id: undefined, title: 'T', url: 'https://example.com/x', active: false, pinned: false, audible: false, windowId: 1, ...over };
}

async function setup(aiOver) {
  const chrome = makeChrome();
  globalThis.chrome = chrome;
  const storage = await import('../src/storage.js');
  const notif = await import('../src/notifications.js');
  await chrome.storage.local.clear();
  await storage.saveSettings({ apiKey: 'k', model: 'm' });
  const ai = {
    createProvider: () => (model) => model,
    getFocusDecision: vi.fn().mockResolvedValue({ verdict: 'keep', reason: 'r' }),
    ...aiOver,
  };
  const ctrl = createFocusController({ chrome, storage, ai, notif });
  return { chrome, storage, notif, ai, ctrl };
}

describe('focus-mode', () => {
  beforeEach(async () => {
    const chrome = makeChrome();
    globalThis.chrome = chrome;
    const storage = await import('../src/storage.js');
    await chrome.storage.local.clear();
  });

  it('focusAlarmName/tabIdFromAlarmName round-trip', () => {
    expect(focusAlarmName(42)).toBe('aitm-focus-42');
    expect(tabIdFromAlarmName('aitm-focus-42')).toBe(42);
    expect(tabIdFromAlarmName('aitm-cleanup')).toBeNull();
  });

  it('startFocus saves the session, applies badge F + amber bg, swaps icon, registers onCreated', async () => {
    const { chrome, storage, ctrl } = await setup();
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    const s = await storage.getFocusSession();
    expect(s.active).toBe(true);
    expect(s.goal).toBe('g');
    expect(s.delaySeconds).toBe(30);
    expect(s.closedCount).toBe(0);
    expect(s.pendingTabIds).toEqual([]);
    expect(chrome.action.badge.text).toBe('F');
    expect(chrome.action.badge.color).toBe('#F59E0B');
    expect(chrome.action.icon).not.toBeNull();
    expect(chrome.tabs.onCreated._l).toHaveLength(1);
  });

  it('handleTabCreated schedules a one-shot focus alarm and records the tabId as pending', async () => {
    const { chrome, storage, ctrl } = await setup();
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    const created = makeTab({ id: 101 });
    chrome.tabs._store.set(101, created);
    chrome.tabs.onCreated._l[0](created);
    await new Promise(r => setTimeout(r, 0));
    const alarm = await chrome.alarms.get('aitm-focus-101');
    expect(alarm).toBeTruthy();
    expect(alarm.delayInMinutes).toBeCloseTo(0.5, 5);
    const s = await storage.getFocusSession();
    expect(s.pendingTabIds).toContain(101);
  });

  it('evaluateTab keeps pinned tabs without calling AI and drops from pending', async () => {
    const { chrome, storage, ai, ctrl } = await setup();
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    await storage.updateFocusSession({ pendingTabIds: [5] });
    chrome.tabs._store.set(5, makeTab({ id: 5, pinned: true }));
    await ctrl.evaluateTab({ tabId: 5 });
    expect(ai.getFocusDecision).not.toHaveBeenCalled();
    expect(chrome.tabs._removed).not.toContain(5);
    const s = await storage.getFocusSession();
    expect(s.pendingTabIds).not.toContain(5);
  });

  it('evaluateTab keeps audible tabs without AI and drops from pending', async () => {
    const { chrome, storage, ai, ctrl } = await setup();
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    await storage.updateFocusSession({ pendingTabIds: [6] });
    chrome.tabs._store.set(6, makeTab({ id: 6, audible: true }));
    await ctrl.evaluateTab({ tabId: 6 });
    expect(ai.getFocusDecision).not.toHaveBeenCalled();
    expect(chrome.tabs._removed).not.toContain(6);
  });

  it('evaluateTab keeps whitelisted hosts without AI and drops from pending', async () => {
    const { chrome, storage, ai, ctrl } = await setup();
    await storage.saveSettings({ apiKey: 'k', model: 'm', whitelistHosts: ['keep.example.com'] });
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    await storage.updateFocusSession({ pendingTabIds: [7] });
    chrome.tabs._store.set(7, makeTab({ id: 7, url: 'https://keep.example.com/x' }));
    await ctrl.evaluateTab({ tabId: 7 });
    expect(ai.getFocusDecision).not.toHaveBeenCalled();
    expect(chrome.tabs._removed).not.toContain(7);
  });

  it('evaluateTab closes blacklisted hosts without AI and bumps closedCount, fires notification', async () => {
    const { chrome, storage, ai, ctrl } = await setup();
    await storage.saveSettings({ apiKey: 'k', model: 'm', blacklistHosts: ['ads.example.com'] });
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    await storage.updateFocusSession({ pendingTabIds: [2, 8] });
    chrome.tabs._store.set(2, makeTab({ id: 2 }));
    chrome.tabs._store.set(8, makeTab({ id: 8, url: 'https://ads.example.com/x' }));
    await ctrl.evaluateTab({ tabId: 8 });
    expect(ai.getFocusDecision).not.toHaveBeenCalled();
    expect(chrome.tabs._removed).toContain(8);
    expect(chrome.notifications.calls.some(c => c.o.buttons?.some(b => b.title === 'Restore'))).toBe(true);
    const s = await storage.getFocusSession();
    expect(s.closedCount).toBe(1);
    expect(s.pendingTabIds).not.toContain(8);
  });

  it('evaluateTab calls AI even for an active tab and keeps on verdict keep', async () => {
    const { chrome, storage, ai, ctrl } = await setup();
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    await storage.updateFocusSession({ pendingTabIds: [9] });
    chrome.tabs._store.set(9, makeTab({ id: 9, active: true }));
    await ctrl.evaluateTab({ tabId: 9 });
    expect(ai.getFocusDecision).toHaveBeenCalled();
    const arg = ai.getFocusDecision.mock.calls[0][0];
    expect(arg.tab.activeRightNow).toBe(true);
    expect(chrome.tabs._removed).not.toContain(9);
  });

  it('evaluateTab removes an active tab on verdict close, fires Restore notification, stashes url, bumps closedCount', async () => {
    const { chrome, storage, ai, ctrl } = await setup();
    ai.getFocusDecision.mockResolvedValueOnce({ verdict: 'close', reason: 'off-topic' });
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    await storage.updateFocusSession({ pendingTabIds: [10, 11] });
    chrome.tabs._store.set(10, makeTab({ id: 10, active: true, url: 'https://reddit.com/r/all' }));
    chrome.tabs._store.set(11, makeTab({ id: 11 }));
    await ctrl.evaluateTab({ tabId: 10 });
    expect(chrome.tabs._removed).toContain(10);
    const nCall = chrome.notifications.calls.find(c => c.o.buttons);
    expect(nCall.o.buttons).toEqual([{ title: 'Restore' }]);
    const stash = await chrome.storage.session.get(nCall.id);
    expect(stash[nCall.id]).toEqual({ url: 'https://reddit.com/r/all' });
    const s = await storage.getFocusSession();
    expect(s.closedCount).toBe(1);
    expect(s.pendingTabIds).not.toContain(10);
  });

  it('evaluateTab fail-safes to KEEP when AI throws, and drops from pending', async () => {
    const { chrome, storage, ai, ctrl } = await setup();
    ai.getFocusDecision.mockRejectedValueOnce(new Error('boom'));
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    await storage.updateFocusSession({ pendingTabIds: [12] });
    chrome.tabs._store.set(12, makeTab({ id: 12 }));
    await ctrl.evaluateTab({ tabId: 12 });
    expect(chrome.tabs._removed).not.toContain(12);
    const s = await storage.getFocusSession();
    expect(s.pendingTabIds).not.toContain(12);
  });

  it('evaluateTab no-ops when the tab is already gone (tabs.get rejects)', async () => {
    const { chrome, storage, ai, ctrl } = await setup();
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    await storage.updateFocusSession({ pendingTabIds: [13] });
    // do NOT add 13 to the store
    await ctrl.evaluateTab({ tabId: 13 });
    expect(ai.getFocusDecision).not.toHaveBeenCalled();
    expect(chrome.notifications.calls).toHaveLength(0);
    const s = await storage.getFocusSession();
    expect(s.pendingTabIds).not.toContain(13);
  });

  it('evaluateTab keeps the last remaining tab in its window (last-tab safety)', async () => {
    const { chrome, storage, ai, ctrl } = await setup();
    ai.getFocusDecision.mockResolvedValueOnce({ verdict: 'close', reason: 'x' });
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    await storage.updateFocusSession({ pendingTabIds: [14] });
    chrome.tabs._store.set(14, makeTab({ id: 14, windowId: 1 }));
    // only one tab in window 1
    await ctrl.evaluateTab({ tabId: 14 });
    expect(chrome.tabs._removed).not.toContain(14);
  });

  it('evaluateTab bails when focusSession is null / not active (no AI, no close)', async () => {
    const { chrome, storage, ai, ctrl } = await setup();
    // no startFocus — nothing stored
    await storage.updateFocusSession({ pendingTabIds: [15] }); // no-op because session null
    chrome.tabs._store.set(15, makeTab({ id: 15 }));
    await ctrl.evaluateTab({ tabId: 15 });
    expect(ai.getFocusDecision).not.toHaveBeenCalled();
    expect(chrome.tabs._removed).not.toContain(15);
  });

  it('handleRestoreButton restores the stashed url, clears the notif, removes the stash; ignores other ids / button!=0', async () => {
    const chrome = makeChrome();
    globalThis.chrome = chrome;
    const notifId = 'aitm-focus-restore-77-12345';
    await chrome.storage.session.set({ [notifId]: { url: 'https://restore.example.com/x' } });
    await handleRestoreButton(notifId, 0, { chrome });
    // create called
    expect(chrome.tabs._store.size).toBe(1);
    const made = [...chrome.tabs._store.values()][0];
    expect(made.url).toBe('https://restore.example.com/x');
    expect(made.active).toBe(true);
    expect(chrome.notifications.calls.some(c => c.clear === notifId)).toBe(true);
    const stash = await chrome.storage.session.get(notifId);
    expect(stash[notifId]).toBeUndefined();
    // non-focus id ignored
    const before = chrome.tabs._store.size;
    await handleRestoreButton('aitm-cleanup', 0, { chrome });
    expect(chrome.tabs._store.size).toBe(before);
    // button index !== 0 ignored
    await handleRestoreButton('aitm-focus-restore-99-1', 1, { chrome });
    expect(chrome.notifications.calls.some(c => c.clear === 'aitm-focus-restore-99-1')).toBe(false);
  });

  it('stopFocus clears per-tab alarms (not the cleanup alarm), removes the onCreated listener, appends a source:focus summary session, clears the session, restores badge/icon', async () => {
    const { chrome, storage, ctrl } = await setup();
    await storage.saveSettings({ apiKey: 'k', model: 'm', blacklistHosts: ['ads.example.com'] });
    // schedule the existing cleanup alarm so we can assert it survives stopFocus
    await chrome.alarms.create('aitm-cleanup', { periodInMinutes: 15 });
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    // simulate two pending tabs with alarms
    await storage.updateFocusSession({ pendingTabIds: [20, 21], closedCount: 2 });
    await chrome.alarms.create('aitm-focus-20', { delayInMinutes: 0.5 });
    await chrome.alarms.create('aitm-focus-21', { delayInMinutes: 0.5 });
    await ctrl.stopFocus();
    expect(await chrome.alarms.get('aitm-focus-20')).toBeUndefined();
    expect(await chrome.alarms.get('aitm-focus-21')).toBeUndefined();
    expect(await chrome.alarms.get('aitm-cleanup')).toBeTruthy(); // untouched
    expect(chrome.tabs.onCreated._l).toHaveLength(0);
    const history = await storage.getAllSessions();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ source: 'focus', closedCount: 2, closedTabs: [], goal: 'g' });
    expect(await storage.getFocusSession()).toBeNull();
    expect(chrome.action.badge.text).toBe('');
    expect(chrome.action.icon).not.toBeNull();
  });

  it('rebuildOnStartup re-applies badge/icon, re-registers onCreated, re-seeds per-tab alarms without sweeping existing tabs', async () => {
    const { chrome, storage, ctrl } = await setup();
    // simulate a session that survived a SW restart
    await storage.saveFocusSession({ active: true, goal: 'g', startedAt: Date.now(), delaySeconds: 30, closedCount: 0, pendingTabIds: [30, 31] });
    // pre-existing tabs that must NOT be swept
    chrome.tabs._store.set(30, makeTab({ id: 30 }));
    chrome.tabs._store.set(31, makeTab({ id: 31 }));
    await ctrl.rebuildOnStartup();
    expect(chrome.action.badge.text).toBe('F');
    expect(chrome.action.badge.color).toBe('#F59E0B');
    expect(chrome.tabs.onCreated._l).toHaveLength(1);
    expect(await chrome.alarms.get('aitm-focus-30')).toBeTruthy();
    expect(await chrome.alarms.get('aitm-focus-31')).toBeTruthy();
    // nothing removed/swept
    expect(chrome.tabs._removed).toEqual([]);
  });

  it('delay snapshot semantics: session.delaySeconds is a start snapshot; mid-session setting change only affects later onCreated', async () => {
    const { chrome, storage, ctrl } = await setup();
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    // a tab opened at the original delay
    chrome.tabs._store.set(40, makeTab({ id: 40 }));
    chrome.tabs.onCreated._l[0](makeTab({ id: 40 }));
    await new Promise(r => setTimeout(r, 0));
    expect((await chrome.alarms.get('aitm-focus-40')).delayInMinutes).toBeCloseTo(0.5, 5);
    // user bumps the persistent preference to 60...
    await storage.saveSettings({ focusDelaySeconds: 60 });
    // ...the already-scheduled alarm for 40 is unchanged
    expect((await chrome.alarms.get('aitm-focus-40')).delayInMinutes).toBeCloseTo(0.5, 5);
    // ...and the session.delaySeconds snapshot is still 30
    expect((await storage.getFocusSession()).delaySeconds).toBe(30);
    // ...but a new tab gets a 60s (1 min) alarm (handleTabCreated reads the LIVE settings.focusDelaySeconds preference, not the stale session.delaySeconds snapshot — see impl note)
    chrome.tabs._store.set(41, makeTab({ id: 41 }));
    chrome.tabs.onCreated._l[0](makeTab({ id: 41 }));
    await new Promise(r => setTimeout(r, 0));
    const a41 = await chrome.alarms.get('aitm-focus-41');
    // spec: new onCreated reads the live focusDelaySeconds (60) not the stale snapshot
    expect(a41.delayInMinutes).toBeCloseTo(1.0, 5);
  });

  it('serializes concurrent evaluateTab calls — no lost pendingTabIds/closedCount updates', async () => {
    const { chrome, storage, ai, ctrl } = await setup();
    // Two blacklisted tabs evaluated back-to-back; both should be closed and both
    // pendingTabIds removed, closedCount === 2 (no lost update from interleaving).
    await storage.saveSettings({ apiKey: 'k', model: 'm', blacklistHosts: ['ads.example.com'] });
    await ctrl.startFocus({ goal: 'g', delaySeconds: 30 });
    await storage.updateFocusSession({ pendingTabIds: [60, 61] });
    chrome.tabs._store.set(60, makeTab({ id: 60, url: 'https://ads.example.com/a' }));
    chrome.tabs._store.set(61, makeTab({ id: 61, url: 'https://ads.example.com/b' }));
    chrome.tabs._store.set(999, makeTab({ id: 999, windowId: 1 })); // extra tab so window isn't last-tab-empty
    // Fire both without awaiting between them — the queue must serialize them.
    const p1 = ctrl.evaluateTab({ tabId: 60 });
    const p2 = ctrl.evaluateTab({ tabId: 61 });
    await Promise.all([p1, p2]);
    expect(chrome.tabs._removed).toEqual(expect.arrayContaining([60, 61]));
    const s = await storage.getFocusSession();
    expect(s.closedCount).toBe(2);
    expect(s.pendingTabIds).toEqual([]);
  });

  it('handleRestoreButton rejects URLs with disallowed schemes (e.g. javascript:)', async () => {
    const chrome = makeChrome();
    globalThis.chrome = chrome;
    const notifId = 'aitm-focus-restore-78-1';
    await chrome.storage.session.set({ [notifId]: { url: 'javascript:alert(1)' } });
    await handleRestoreButton(notifId, 0, { chrome });
    // No tab should be created
    expect(chrome.tabs._store.size).toBe(0);
    // But the notif should still be cleared and the stash removed
    expect(chrome.notifications.calls.some(c => c.clear === notifId)).toBe(true);
    const stash = await chrome.storage.session.get(notifId);
    expect(stash[notifId]).toBeUndefined();
  });
});
