// Tab activity and metadata helpers. Reads from chrome.tabs (or its mock)
// and writes records through storage.js. No global state.

import { normalizeHostname } from './domain-rules.js';
import {
  getAllTabActivity,
  setTabActivity,
  pruneTabActivity,
} from './storage.js';

export function makeRecord(tab) {
  let hostname = '';
  try { hostname = new URL(tab.url).hostname; } catch { /* invalid url */ }
  return {
    lastActiveAt: Date.now(),
    title: tab.title ?? '',
    url: tab.url ?? '',
    hostname: normalizeHostname(hostname) ?? '',
  };
}

export async function seedMissingFor(tabs) {
  const all = await getAllTabActivity();
  const seeded = [];
  const now = Date.now();
  for (const tab of tabs) {
    if (tab.id == null) continue;
    if (all[tab.id]) continue;
    let hostname = '';
    try { hostname = new URL(tab.url).hostname; } catch { /* ignore */ }
    all[tab.id] = {
      lastActiveAt: now,
      title: tab.title ?? '',
      url: tab.url ?? '',
      hostname: normalizeHostname(hostname) ?? '',
    };
    seeded.push(tab.id);
  }
  if (seeded.length) await chrome.storage.local.set({ tabActivity: all });
  return seeded;
}

export async function refreshMetadata(tab) {
  if (tab.id == null) return;
  const all = await getAllTabActivity();
  const prev = all[tab.id] ?? { lastActiveAt: Date.now() };
  let hostname = '';
  try { hostname = new URL(tab.url).hostname; } catch { /* ignore */ }
  all[tab.id] = {
    lastActiveAt: prev.lastActiveAt, // never change on metadata refresh
    title: tab.title ?? prev.title ?? '',
    url: tab.url ?? prev.url ?? '',
    hostname: normalizeHostname(hostname) || prev.hostname || '',
  };
  await chrome.storage.local.set({ tabActivity: all });
}

export async function recordActivity(tabId) {
  if (tabId == null) return;
  const all = await getAllTabActivity();
  if (!all[tabId]) return; // never create from activation alone
  all[tabId] = { ...all[tabId], lastActiveAt: Date.now() };
  await chrome.storage.local.set({ tabActivity: all });
}

export async function pruneTo(activeTabIds) {
  const ids = (activeTabIds ?? []).map(t => (typeof t === 'object' && t !== null) ? t.id : t).filter(id => id != null);
  await pruneTabActivity(ids);
}
