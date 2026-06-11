// Pure cleanup pipeline. All chrome.* and storage.* access is injected so
// the function is fully unit-testable in Node.

import { matchHost } from './domain-rules.js';

const MS_PER_MINUTE = 60_000;
const NORMAL_WINDOW_TYPES = new Set(['normal']);

const DEFAULT_SETTINGS = Object.freeze({
  thresholdMinutes: 30,
  checkIntervalMinutes: 15,
  autoCleanup: true,
  apiKey: '',
  model: '',
  whitelistHosts: [],
  blacklistHosts: [],
});

const MAX_HISTORY = 100;

/**
 * Run one cleanup pass. Returns a result object describing what happened.
 *
 * @param {Object} params
 * @param {'alarm'|'manual'} params.trigger
 * @param {Object} params.chrome   chrome.* shim (testable)
 * @param {Object} params.storage  storage module (testable) — unused; kept for API compatibility
 * @param {Object} params.ai       { getAIDecisions, createProvider }
 * @returns {Promise<{closedCount:number, closedTabs:Array, activeTab:any, activeWindowId:number|null}>}
 */
export async function runCleanup({ trigger, chrome, storage, ai }) {
  // Read settings directly from the injected chrome shim (not the storage module,
  // which depends on the global chrome object that does not exist in test workers).
  const { settings: rawSettings } = await chrome.storage.local.get('settings');
  const settings = { ...DEFAULT_SETTINGS, ...(rawSettings ?? {}) };

  if (settings.autoCleanup === false && trigger === 'alarm') {
    return { closedCount: 0, closedTabs: [], activeTab: null, activeWindowId: null };
  }

  const allTabs = await chrome.tabs.query({});
  const allWindows = await chrome.windows.getAll({ windowTypes: ['normal'] });
  const lastFocused = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  const activeWindowId = lastFocused?.id ?? null;

  // Baseline: active tab in the last-focused normal window, or any active tab if none.
  const activeTab = pickActiveTab(allTabs, activeWindowId);
  const activeTabIds = new Set(
    allTabs.filter(t => t.active && (t.windowType ?? 'normal') === 'normal' && NORMAL_WINDOW_TYPES.has(t.windowType ?? 'normal'))
            .map(t => t.id)
            .filter(id => id != null)
  );
  // If we could not narrow to a single window, treat all active tabs in normal windows as excluded.
  for (const t of allTabs) {
    if (t.active && (t.windowType ?? 'normal') === 'normal') activeTabIds.add(t.id);
  }

  // Seed missing activity records (excluded this run, per spec).
  const missingSeedIds = await seedMissing(allTabs, chrome);
  const { tabActivity: activity } = await chrome.storage.local.get('tabActivity');
  const now = Date.now();

  // Candidates: inactive for >= threshold, not active, not pinned, not audible.
  const candidates = [];
  for (const tab of allTabs) {
    if (tab.id == null) continue;
    if (activeTabIds.has(tab.id)) continue;
    if (tab.pinned) continue;
    if (tab.audible) continue;
    if (missingSeedIds.includes(tab.id)) continue; // newly seeded
    const rec = (activity ?? {})[tab.id];
    if (!rec) continue;
    const minutesSince = Math.floor((now - rec.lastActiveAt) / MS_PER_MINUTE);
    if (minutesSince < settings.thresholdMinutes) continue;
    candidates.push({ tab, rec, minutesSince });
  }

  // Build inactive-tab AI input.
  const inactiveTabsForAI = candidates.map(({ tab, rec, minutesSince }) => ({
    tabId: tab.id,
    title: tab.title ?? '',
    url: tab.url ?? '',
    hostname: rec.hostname || '',
    minutesSinceActive: minutesSince,
  }));

  // Blacklist → auto close.
  const blacklist = [];
  const aiEligible = [];
  for (const cand of candidates) {
    if (matchHost(cand.rec.hostname, settings.blacklistHosts)) {
      blacklist.push(cand);
    } else {
      aiEligible.push(cand);
    }
  }

  // AI decisions.
  let aiApproved = new Map();
  let aiTried = false;
  let aiFailed = false;
  if (aiEligible.length > 0 && settings.apiKey && settings.model) {
    aiTried = true;
    try {
      const provider = ai.createProvider(settings.apiKey);
      const model = provider(settings.model);
      const decisions = await ai.getAIDecisions({
        model,
        activeTab: activeTab ? { title: activeTab.title ?? '', url: activeTab.url ?? '', hostname: safeHost(activeTab.url) } : null,
        inactiveTabs: aiEligible.map(({ tab, rec, minutesSince }) => ({
          tabId: tab.id, title: tab.title ?? '', url: tab.url ?? '', hostname: rec.hostname, minutesSinceActive: minutesSince,
        })),
      });
      aiApproved = new Map(decisions.map(d => [d.tabId, d.reason]));
    } catch (err) {
      console.error('AI cleanup failed:', err);
      aiFailed = true;
    }
  } else if (trigger === 'manual' && aiEligible.length > 0) {
    // Manual trigger without AI configured: auto-close all inactive candidates.
    for (const c of aiEligible) {
      aiApproved.set(c.tab.id, 'manual cleanup');
    }
  }

  // Merge closures, then apply last-tab safety.
  const allClosures = [
    ...blacklist.map(c => ({ ...c, source: 'blacklist', reason: 'blacklisted host' })),
    ...aiEligible
      .filter(c => aiApproved.has(c.tab.id))
      .map(c => ({ ...c, source: 'ai', reason: aiApproved.get(c.tab.id) })),
  ];

  // Last-tab safety: never close the final remaining tab.
  const totalTabs = allTabs.length;
  const maxToClose = Math.max(0, totalTabs - 1);
  const toClose = allClosures.slice(0, maxToClose);

  for (const c of toClose) {
    try { await chrome.tabs.remove(c.tab.id); } catch (err) { console.error('tab remove failed', c.tab.id, err); }
  }

  // Persist a session only if something closed.
  const closedTabs = toClose.map(c => ({
    tabId: c.tab.id,
    title: c.tab.title ?? '',
    url: c.tab.url ?? '',
    reason: c.reason,
    source: c.source,
  }));

  if (closedTabs.length > 0) {
    await appendSessionDirect(chrome, {
      timestamp: Date.now(),
      activeTab: activeTab ? { title: activeTab.title ?? '', url: activeTab.url ?? '', hostname: safeHost(activeTab.url) } : null,
      activeWindowId,
      closedCount: closedTabs.length,
      closedTabs,
    });
  }

  return { closedCount: closedTabs.length, closedTabs, activeTab, activeWindowId };
}

async function appendSessionDirect(chrome, session) {
  const { history } = await chrome.storage.local.get('history');
  const all = history ?? [];
  all.push(session);
  if (all.length > MAX_HISTORY) all.splice(0, all.length - MAX_HISTORY);
  await chrome.storage.local.set({ history: all });
}

function pickActiveTab(allTabs, activeWindowId) {
  const inWindow = allTabs.find(t => t.active && t.windowId === activeWindowId);
  if (inWindow) return inWindow;
  return allTabs.find(t => t.active) ?? null;
}

function safeHost(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

async function seedMissing(allTabs, chrome) {
  const { tabActivity: activity } = await chrome.storage.local.get('tabActivity');
  const merged = activity ?? {};
  const now = Date.now();
  const seeded = [];
  for (const tab of allTabs) {
    if (tab.id == null) continue;
    if (merged[tab.id]) continue;
    merged[tab.id] = {
      lastActiveAt: now,
      title: tab.title ?? '',
      url: tab.url ?? '',
      hostname: safeHost(tab.url),
    };
    seeded.push(tab.id);
  }
  if (seeded.length) {
    await chrome.storage.local.set({ tabActivity: merged });
  }
  return seeded;
}
