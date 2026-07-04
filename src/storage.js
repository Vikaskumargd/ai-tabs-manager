// Thin wrappers around chrome.storage.local. All settings/history reads
// fall back to defaults so callers never have to null-check.

const FOCUS_SESSION_KEYS = Object.freeze(['active', 'goal', 'startedAt', 'delaySeconds', 'closedCount', 'pendingTabIds']);

const DEFAULT_SETTINGS = Object.freeze({
  thresholdMinutes: 30,
  checkIntervalMinutes: 15,
  autoCleanup: true,
  apiKey: '',
  model: '',
  whitelistHosts: [],
  blacklistHosts: [],
  focusDelaySeconds: 30,
  focusSession: null,   // active focus session object, or null when off
});

const KEYS = {
  settings: 'settings',
  tabActivity: 'tabActivity',
  modelCatalog: 'modelCatalog',
  history: 'history',
};

const MAX_HISTORY = 100;

export async function getSettings() {
  const { settings } = await chrome.storage.local.get(KEYS.settings);
  return { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const merged = { ...current, ...patch };
  await chrome.storage.local.set({ [KEYS.settings]: merged });
  return merged;
}

export async function getTabActivity(tabId) {
  const { tabActivity } = await chrome.storage.local.get(KEYS.tabActivity);
  return (tabActivity ?? {})[tabId] ?? null;
}

export async function getAllTabActivity() {
  const { tabActivity } = await chrome.storage.local.get(KEYS.tabActivity);
  return tabActivity ?? {};
}

export async function setTabActivity(tabId, record) {
  const all = await getAllTabActivity();
  all[tabId] = record;
  await chrome.storage.local.set({ [KEYS.tabActivity]: all });
}

export async function setAllTabActivity(activity) {
  await chrome.storage.local.set({ [KEYS.tabActivity]: activity });
}

export async function removeTabActivity(tabId) {
  const all = await getAllTabActivity();
  delete all[tabId];
  await chrome.storage.local.set({ [KEYS.tabActivity]: all });
}

export async function pruneTabActivity(activeTabIds) {
  const all = await getAllTabActivity();
  const keep = new Set(activeTabIds.map(String));
  const next = {};
  for (const [k, v] of Object.entries(all)) if (keep.has(k)) next[k] = v;
  await chrome.storage.local.set({ [KEYS.tabActivity]: next });
}

export async function getModelCatalog() {
  const { modelCatalog } = await chrome.storage.local.get(KEYS.modelCatalog);
  return modelCatalog ?? { models: [], fetchedAt: 0 };
}

export async function setModelCatalog(catalog) {
  await chrome.storage.local.set({ [KEYS.modelCatalog]: catalog });
}

export async function getAllSessions() {
  const { history } = await chrome.storage.local.get(KEYS.history);
  return history ?? [];
}

export async function appendSession(session) {
  const all = await getAllSessions();
  all.push(session);
  if (all.length > MAX_HISTORY) all.splice(0, all.length - MAX_HISTORY);
  await chrome.storage.local.set({ [KEYS.history]: all });
}

export async function clearHistory() {
  await chrome.storage.local.set({ [KEYS.history]: [] });
}

export async function getFocusSession() {
  const settings = await getSettings();
  return settings.focusSession;
}

export async function saveFocusSession(session) {
  await saveSettings({ focusSession: session });
  return session;
}

export async function updateFocusSession(patch) {
  const session = await getFocusSession();
  if (!session) return null;
  if (!patch || typeof patch !== 'object') return session;
  const next = { ...session };
  for (const key of FOCUS_SESSION_KEYS) {
    if (key in patch) next[key] = patch[key];
  }
  await saveSettings({ focusSession: next });
  return next;
}

export async function clearFocusSession() {
  await saveSettings({ focusSession: null });
}
