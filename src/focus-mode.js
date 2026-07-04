// Pure, dependency-injected Focus Mode controller. Mirrors cleanup-engine.js
// conventions: ESM, async/await, injected chrome/storage/ai/notif, no
// module-level mutable state, unit-testable in Node.

import { matchHost, normalizeHostname } from './domain-rules.js';

const FOCUS_ALARM_PREFIX = 'aitm-focus-';

export function focusAlarmName(tabId) { return `${FOCUS_ALARM_PREFIX}${tabId}`; }

export function isFocusAlarmName(name) {
  return typeof name === 'string' && name.startsWith(FOCUS_ALARM_PREFIX);
}

export function tabIdFromAlarmName(name) {
  if (!isFocusAlarmName(name)) return null;
  const n = Number(name.slice(FOCUS_ALARM_PREFIX.length));
  return Number.isInteger(n) ? n : null;
}

function safeHost(url) {
  try { return normalizeHostname(new URL(url).hostname) ?? ''; } catch { return ''; }
}

/**
 * @param {Object} deps
 * @param {Object} deps.chrome   injected chrome.*
 * @param {Object} deps.storage  storage module (getSettings/getFocusSession/saveFocusSession/updateFocusSession/clearFocusSession/appendSession)
 * @param {Object} deps.ai       { createProvider, getFocusDecision }
 * @param {Object} deps.notif    { setFocusBadge, clearFocusBadge, setFocusIcon, restoreIcon, notifyFocusClosed }
 */
export function createFocusController({ chrome, storage, ai, notif }) {
  let onCreatedListener = null;
  // Serial eval queue: one-shot alarms can fire near-simultaneously, and each
  // evaluateTab does read-modify-write on focusSession (pendingTabIds/closedCount).
  // Without serialization, interleaved writes lose updates (e.g. tab A's
  // pendingTabIds removal clobbered by tab B's stale read). Chain all
  // evaluateTab calls so they run one at a time, in arrival order.
  let evalQueue = Promise.resolve();
  function serialize(fn) {
    // Note: errors in one queued task are logged but do NOT break the queue —
    // subsequent tasks still run. This is intentional: a single failed tab
    // evaluation (e.g., a transient chrome.tabs API error) should not freeze
    // the rest of focus mode.
    return (...args) => {
      evalQueue = evalQueue.then(() => fn(...args)).catch(err => console.error('focus queue task failed', err));
      return evalQueue;
    };
  }
  // Both onCreated handling and alarm-driven evaluation do read-modify-write on
  // focusSession.pendingTabIds. Serialize them through the same queue so a tab
  // opening concurrently with an alarm firing cannot clobber the other's write.
  const serializedHandleTabCreated = serialize(handleTabCreated);
  const serializedEvaluate = serialize(evaluateTab);

  async function applyActiveUI() {
    await notif.setFocusBadge();
    await notif.setFocusIcon();
  }

  async function clearActiveUI() {
    await notif.clearFocusBadge();
    await notif.restoreIcon();
  }

  async function startFocus({ goal, delaySeconds }) {
    const session = {
      active: true,
      goal,
      startedAt: Date.now(),
      delaySeconds,
      closedCount: 0,
      pendingTabIds: [],
    };
    await storage.saveFocusSession(session);
    // Guard against double-start (double-click Start, or rebuildOnStartup after startFocus):
    // never stack a second listener — remove the previous one first.
    if (onCreatedListener) chrome.tabs.onCreated.removeListener(onCreatedListener);
    onCreatedListener = (tab) => { serializedHandleTabCreated(tab).catch(err => console.warn('focus onCreated failed', err)); };
    chrome.tabs.onCreated.addListener(onCreatedListener);
    await applyActiveUI();
  }

  async function handleTabCreated(tab) {
    const session = await storage.getFocusSession();
    if (!session?.active) return;
    const tabId = tab?.id;
    if (tabId == null) return;
    // Read the LIVE focusDelaySeconds so mid-session setting changes apply
    // to subsequently-opened tabs (per spec delay-semantics section).
    const settings = await storage.getSettings();
    const liveDelay = Number(settings.focusDelaySeconds) || session.delaySeconds || 30;
    // Chrome's alarms API clamps sub-minute delays to ~1 minute at runtime.
    // Tests use exact sub-minute values; production will see ~1 min for any
    // value < 60s. Plan's Task 9 smoke verification notes this.
    const delayInMinutes = Math.max(1 / 60, liveDelay / 60);
    await chrome.alarms.create(focusAlarmName(tabId), { delayInMinutes });
    await storage.updateFocusSession({
      pendingTabIds: [...(session.pendingTabIds ?? []), tabId],
    });
  }

  async function dropPending(tabId) {
    const s = await storage.getFocusSession();
    if (!s) return;
    await storage.updateFocusSession({
      pendingTabIds: (s.pendingTabIds ?? []).filter(id => id !== tabId),
    });
  }

  async function closeAndNotify(tab) {
    // Last-tab safety scoped to the tab's window (normal windows only, for
    // consistency with cleanup-engine.js).
    let tabsInWindow = [];
    try { tabsInWindow = await chrome.tabs.query({ windowId: tab.windowId }); } catch { /* ignore */ }
    const normalTabs = tabsInWindow.filter(t => (t.windowType ?? 'normal') === 'normal');
    if (normalTabs.length <= 1) {
      console.warn('focus last-tab safety keep', tab.id);
      await dropPending(tab.id);
      return;
    }
    try {
      await chrome.tabs.remove(tab.id);
    } catch (err) {
      console.error('focus tab remove failed', tab.id, err);
      await dropPending(tab.id);
      return;
    }
    try { await notif.notifyFocusClosed(tab.title || tab.url || '(no title)', tab.url, tab.id); } catch (err) { console.error('focus notify failed', err); }
    const s = await storage.getFocusSession();
    if (s) {
      await storage.updateFocusSession({
        closedCount: (s.closedCount ?? 0) + 1,
        pendingTabIds: (s.pendingTabIds ?? []).filter(id => id !== tab.id),
      });
    }
  }

  async function evaluateTab({ tabId }) {
    const session = await storage.getFocusSession();
    if (!session?.active) return;
    if (!(session.pendingTabIds ?? []).includes(tabId)) return;

    let tab;
    try { tab = await chrome.tabs.get(tabId); } catch { await dropPending(tabId); return; }

    if (tab.pinned) { console.warn('focus keep pinned', tabId); await dropPending(tabId); return; }
    if (tab.audible) { console.warn('focus keep audible', tabId); await dropPending(tabId); return; }

    const hostname = safeHost(tab.url);
    const settings = await storage.getSettings();
    if (matchHost(hostname, settings.whitelistHosts)) { console.warn('focus keep whitelisted', tabId, hostname); await dropPending(tabId); return; }
    if (matchHost(hostname, settings.blacklistHosts)) { console.warn('focus close blacklisted', tabId, hostname); await closeAndNotify(tab); return; }

    // AI verdict — called regardless of tab.active (active tabs ARE judged).
    if (!settings.apiKey || !settings.model) { console.warn('focus keep — AI not configured', tabId); await dropPending(tabId); return; }
    try {
      const provider = ai.createProvider(settings.apiKey);
      const model = provider(settings.model);
      const decision = await ai.getFocusDecision({
        model,
        goal: session.goal,
        tab: { title: tab.title ?? '', url: tab.url ?? '', hostname, activeRightNow: !!tab.active },
        delaySeconds: session.delaySeconds,
      });
      if (decision.verdict === 'close') {
        console.warn('focus close by AI', tabId, decision.reason);
        await closeAndNotify(tab);
      } else {
        console.warn('focus keep by AI', tabId, decision.reason);
        await dropPending(tabId);
      }
    } catch (err) {
      console.error('focus AI failed — fail-safe keep', tabId, err);
      await dropPending(tabId); // NEVER close on an AI error
    }
  }

  async function stopFocus() {
    const session = await storage.getFocusSession();
    if (!session) return;
    for (const id of session.pendingTabIds ?? []) {
      try { await chrome.alarms.clear(focusAlarmName(id)); } catch { /* ignore */ }
    }
    if (onCreatedListener) {
      chrome.tabs.onCreated.removeListener(onCreatedListener);
      onCreatedListener = null;
    }
    await clearActiveUI();
    try {
      await storage.appendSession({
        timestamp: Date.now(),
        activeTab: null,
        activeWindowId: null,
        closedCount: session.closedCount ?? 0,
        closedTabs: [],            // empty by design — detail delivered via Restore notifications
        source: 'focus',
        goal: session.goal,
        startedAt: session.startedAt,
        endedAt: Date.now(),
      });
    } finally {
      await storage.clearFocusSession();
    }
  }

  async function rebuildOnStartup() {
    const session = await storage.getFocusSession();
    if (!session?.active) { await clearActiveUI(); return; }
    if (onCreatedListener) chrome.tabs.onCreated.removeListener(onCreatedListener);
    onCreatedListener = (tab) => { serializedHandleTabCreated(tab).catch(err => console.warn('focus onCreated failed', err)); };
    chrome.tabs.onCreated.addListener(onCreatedListener);
    await applyActiveUI();
    // Defensive re-seed — chrome.alarms generally persist, but re-create any
    // that may have been lost. NO sweep of existing tabs.
    const delayInMinutes = Math.max(1 / 60, (session.delaySeconds ?? 30) / 60);
    for (const id of session.pendingTabIds ?? []) {
      try { await chrome.alarms.create(focusAlarmName(id), { delayInMinutes }); } catch { /* ignore */ }
    }
  }

  return { startFocus, stopFocus, handleTabCreated: serializedHandleTabCreated, evaluateTab: serializedEvaluate, rebuildOnStartup };
}

// Pure handler for the top-level chrome.notifications.onButtonClicked
// listener (registered synchronously in background.js so it survives SW
// suspension). Reads the stashed URL from chrome.storage.session — no
// in-memory state required.
const RESTORE_URL_ALLOWLIST = new Set(['http:', 'https:', 'file:', 'chrome:', 'about:']);

export async function handleRestoreButton(notifId, buttonIndex, { chrome }) {
  if (!notifId.startsWith(`${FOCUS_ALARM_PREFIX}restore-`) || buttonIndex !== 0) return;
  const stash = await chrome.storage.session.get(notifId);
  const rawUrl = stash?.[notifId]?.url;
  // Defense-in-depth: only allow http/https/file/chrome/about schemes. MV3 also
  // blocks javascript: in tabs.create, but a compromised session-storage write
  // could try to inject data: URLs that some Chrome versions handle unsafely.
  let safeUrl = null;
  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (RESTORE_URL_ALLOWLIST.has(u.protocol)) safeUrl = rawUrl;
    } catch { /* invalid URL — ignore */ }
  }
  if (safeUrl) {
    try { await chrome.tabs.create({ url: safeUrl, active: true }); }
    catch (err) { console.error('focus restore create failed', err); }
  }
  try { await chrome.notifications.clear(notifId); } catch { /* ignore */ }
  try { await chrome.storage.session.remove(notifId); } catch { /* ignore */ }
}
