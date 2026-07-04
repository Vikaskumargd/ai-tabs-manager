// Service worker: registers listeners synchronously, then orchestrates
// cleanup and tab-activity updates. No state lives in this file.

import * as storage from './storage.js';
import * as tabState from './tab-state.js';
import * as ai from './ai-client.js';
import * as cleanup from './cleanup-engine.js';
import * as notif from './notifications.js';
import * as focus from './focus-mode.js';

const ALARM_CLEANUP = 'aitm-cleanup';
const ALARM_BADGE_CLEAR = 'aitm-badge-clear';
const BADGE_CLEAR_DELAY_MIN = 1;

const focusController = focus.createFocusController({
  chrome,
  storage,
  ai: { getFocusDecision: ai.getFocusDecision, createProvider: ai.createProvider },
  notif,
});

// ---- One-time setup ----
chrome.runtime.onInstalled.addListener(async () => {
  await storage.getSettings(); // ensures defaults exist
  await ensureContextMenu();
  await scheduleCleanupAlarm();
  await focusController.rebuildOnStartup();
});

chrome.runtime.onStartup.addListener(async () => {
  await scheduleCleanupAlarm();
  await focusController.rebuildOnStartup();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'aitm-keep' && tab?.url) {
    let host = '';
    try { host = new URL(tab.url).hostname; } catch { /* ignore */ }
    if (!host) return;
    const settings = await storage.getSettings();
    if (!settings.whitelistHosts.includes(host)) {
      settings.whitelistHosts.push(host);
      await storage.saveSettings({ whitelistHosts: settings.whitelistHosts });
      await notif.notifyWhitelisted(host);
    }
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'manual-cleanup') await runAndReport('manual');
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_CLEANUP) {
    const settings = await storage.getSettings();
    if (settings.autoCleanup) await runAndReport('alarm');
  } else if (alarm.name === ALARM_BADGE_CLEAR) {
    await notif.clearBadge();
  } else if (focus.isFocusAlarmName(alarm.name)) {
    const tabId = focus.tabIdFromAlarmName(alarm.name);
    if (tabId != null) await focusController.evaluateTab({ tabId });
  }
});

chrome.notifications.onButtonClicked.addListener(async (notifId, buttonIndex) => {
  await focus.handleRestoreButton(notifId, buttonIndex, { chrome });
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  tabState.recordActivity(tabId).catch(err => console.warn('recordActivity failed', err));
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.title != null || changeInfo.url != null || changeInfo.status === 'complete') {
    tabState.refreshMetadata({ id: tabId, title: tab.title, url: tab.active ? tab.url : (changeInfo.url ?? tab.url) }).catch(err => console.warn('refreshMetadata failed', err));
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  storage.removeTabActivity(tabId).catch(err => console.warn('removeTabActivity failed', err));
});

// ---- Popup messages ----
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'get-status': {
          const settings = await storage.getSettings();
          const history  = await storage.getAllSessions();
          const focusSession = await storage.getFocusSession();
          return sendResponse({ ok: true, settings, history, focusSession });
        }
        case 'save-settings': {
          const merged = await storage.saveSettings(message.payload);
          await scheduleCleanupAlarm();
          return sendResponse({ ok: true, settings: merged });
        }
        case 'refresh-models': {
          try {
            const list = await ai.fetchModelCatalog(message.apiKey);
            await storage.setModelCatalog({ models: list, fetchedAt: Date.now() });
            return sendResponse({ ok: true, models: list });
          } catch (err) {
            return sendResponse({ ok: false, error: String(err?.message ?? err) });
          }
        }
        case 'run-manual-cleanup': {
          const result = await runAndReport('manual');
          return sendResponse({ ok: true, result });
        }
        // Focus Mode
        case 'focus-start': {
          const { goal, delaySeconds } = message.payload ?? {};
          const trimmed = String(goal ?? '').trim();
          if (!trimmed) return sendResponse({ ok: false, error: 'goal required' });
          // Cap the goal length to bound storage and AI-prompt size. 500 chars is
          // enough for a detailed focus goal and prevents accidental/malicious
          // multi-MB strings from being persisted and forwarded to the LLM.
          if (trimmed.length > 500) return sendResponse({ ok: false, error: 'goal too long (max 500 characters)' });
          await focusController.startFocus({ goal: trimmed, delaySeconds: Math.max(10, Math.min(300, Number(delaySeconds) || 30)) });
          return sendResponse({ ok: true, focusSession: await storage.getFocusSession() });
        }
        case 'focus-stop': {
          await focusController.stopFocus();
          return sendResponse({ ok: true });
        }
        case 'clear-history': {
          await storage.clearHistory();
          return sendResponse({ ok: true });
        }
        default:
          return sendResponse({ ok: false, error: 'unknown message' });
      }
    } catch (err) {
      console.error('message handler error', err);
      sendResponse({ ok: false, error: String(err?.message ?? err) });
    }
  })();
  return true; // keep channel open for async sendResponse
});

// ---- Helpers ----
// Module-level re-entrancy guard for runAndReport. This is the one piece of
// state in the service worker, intentionally scoped here to prevent concurrent
// cleanup runs. It survives across service worker suspensions only because
// the service worker is destroyed and recreated on suspension — losing this
// flag is acceptable since the run that was suspended will not resume.
let cleanupRunning = false;
async function runAndReport(trigger) {
  if (cleanupRunning) return { closedCount: 0, skipped: true };
  cleanupRunning = true;
  try {
    const result = await cleanup.runCleanup({
      trigger,
      chrome,
      storage,
      ai: { getAIDecisions: ai.getAIDecisions, createProvider: ai.createProvider },
    });
    if (result.closedCount > 0) {
      await notif.notifyClosed(result.closedCount);
      await notif.setBadgeCount(result.closedCount);
      await chrome.alarms.create(ALARM_BADGE_CLEAR, { delayInMinutes: BADGE_CLEAR_DELAY_MIN });
    }
    return result;
  } finally {
    cleanupRunning = false;
  }
}

async function scheduleCleanupAlarm() {
  const settings = await storage.getSettings();
  const minutes = Math.max(1, Number(settings.checkIntervalMinutes) || 15);
  await chrome.alarms.clear(ALARM_CLEANUP);
  await chrome.alarms.create(ALARM_CLEANUP, { periodInMinutes: minutes });
}

async function ensureContextMenu() {
  try {
    await chrome.contextMenus.removeAll();
  } catch { /* first install: no menus yet */ }
  chrome.contextMenus.create({
    id: 'aitm-keep',
    title: 'Keep this tab (add host to whitelist)',
    contexts: ['page'],
  });
}
