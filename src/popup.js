// Popup logic. Reads/writes through the service worker via chrome.runtime.sendMessage.

const send = (msg) => new Promise((resolve) => {
  chrome.runtime.sendMessage(msg, (response) => {
    if (chrome.runtime.lastError || !response) {
      resolve({ ok: false, error: chrome.runtime.lastError?.message || 'No response from service worker' });
    } else {
      resolve(response);
    }
  });
});

const els = {
  // Preserve selectors used by popup.js
  threshold: document.getElementById('threshold'),
  interval: document.getElementById('interval'),
  auto: document.getElementById('auto'),
  apiKey: document.getElementById('apiKey'),
  model: document.getElementById('model'),
  refreshModels: document.getElementById('refreshModels'),
  whitelist: document.getElementById('whitelist'),
  blacklist: document.getElementById('blacklist'),
  save: document.getElementById('save'),
  settingsStatus: document.getElementById('settingsStatus'),
  nextCheck: document.getElementById('nextCheck'),
  lastCleanup: document.getElementById('lastCleanup'),
  runNow: document.getElementById('runNow'),
  historyList: document.getElementById('historyList'),
  clearHistory: document.getElementById('clearHistory'),
  
  // Custom redesigned elements
  statusIndicator: document.getElementById('statusIndicator'),
  statusDot: document.getElementById('statusDot'),
  pulseRings: document.querySelectorAll('.cleanup-hero .pulse-ring'),
  accordionHistory: document.getElementById('accordionHistory'),
  focusHero: document.getElementById('focusHero'),
  cleanupHero: document.getElementById('cleanupHero'),
  focusLabel: document.getElementById('focusLabel'),
  focusGoal: document.getElementById('focusGoal'),
  focusStats: document.getElementById('focusStats'),
  focusDot: document.getElementById('focusDot'),
  stopFocus: document.getElementById('stopFocus'),
  focusGoalInput: document.getElementById('focusGoalInput'),
  focusDelay: document.getElementById('focusDelay'),
  startFocus: document.getElementById('startFocus'),
  focusStatus: document.getElementById('focusStatus'),
  accordionFocus: document.getElementById('accordionFocus'),
};

// Bind Toggle Switch Directly:
els.auto.addEventListener('change', async () => {
  const payload = { autoCleanup: els.auto.checked };
  const { ok, error } = await send({ type: 'save-settings', payload });
  if (!ok) {
    els.auto.checked = !els.auto.checked;
    els.settingsStatus.textContent = `Save failed: ${error}`;
  } else {
    await refreshStatus();
  }
});

// Accordion details toggle listeners: refresh history only when the History accordion is expanded
els.accordionHistory.addEventListener('toggle', () => {
  if (els.accordionHistory.open) {
    refreshHistory();
  }
});

async function populateModelDropdown(settings) {
  const catalog = await chrome.storage.local.get('modelCatalog');
  const cached = catalog.modelCatalog?.models || [];
  const opts = new Set(cached);
  if (settings.model) opts.add(settings.model);
  els.model.innerHTML = '';
  for (const id of [...opts].sort()) {
    const o = document.createElement('option');
    o.value = id; o.textContent = id;
    if (id === settings.model) o.selected = true;
    els.model.appendChild(o);
  }
}

els.save.addEventListener('click', async () => {
  const payload = {
    thresholdMinutes: Math.max(1, parseInt(els.threshold.value, 10) || 30),
    checkIntervalMinutes: Math.max(1, parseInt(els.interval.value, 10) || 15),
    autoCleanup: els.auto.checked,
    apiKey: els.apiKey.value,
    model: els.model.value,
    whitelistHosts: els.whitelist.value.split('\n').map(s => s.trim()).filter(Boolean),
    blacklistHosts: els.blacklist.value.split('\n').map(s => s.trim()).filter(Boolean),
  };
  const { ok, error } = await send({ type: 'save-settings', payload });
  els.settingsStatus.textContent = ok ? 'Saved.' : `Save failed: ${error}`;
});

function focusStartEnabled() {
  const goal = els.focusGoalInput.value.trim();
  if (!goal) { els.focusStatus.textContent = 'Describe what you\'re working on first.'; return false; }
  if (!els.apiKey.value || !els.model.value) { els.focusStatus.textContent = 'Configure AI Engine below first.'; return false; }
  els.focusStatus.textContent = '';
  return true;
}
els.focusGoalInput.addEventListener('input', () => { els.startFocus.disabled = !focusStartEnabled(); });
els.apiKey.addEventListener('input', () => { els.startFocus.disabled = !focusStartEnabled(); });
els.model.addEventListener('change', () => { els.startFocus.disabled = !focusStartEnabled(); });

els.startFocus.addEventListener('click', async () => {
  els.startFocus.disabled = true;
  els.startFocus.textContent = 'Starting…';
  const goal = els.focusGoalInput.value.trim();
  const delaySeconds = Math.max(10, Math.min(300, parseInt(els.focusDelay.value, 10) || 30));
  // persist the delay preference so the next open pre-fills (mirrors Cleanup Save semantics, but
  // we persist it here on Start as the spec mandates the next open remembers it)
  const saveRes = await send({ type: 'save-settings', payload: { focusDelaySeconds: delaySeconds } });
  if (!saveRes?.ok) { els.focusStatus.textContent = `Save failed: ${saveRes?.error}`; els.startFocus.disabled = false; els.startFocus.textContent = 'Start Focus'; return; }
  const res = await send({ type: 'focus-start', payload: { goal, delaySeconds } });
  if (!res?.ok) { els.focusStatus.textContent = `Failed: ${res?.error}`; els.startFocus.disabled = false; els.startFocus.textContent = 'Start Focus'; return; }
  els.startFocus.disabled = true;
  els.startFocus.textContent = 'Focus Mode Active';
  els.focusStatus.textContent = 'Focus mode is running. Use Stop Focus to end it.';
  await refreshStatus();
});

function resetFocusForm() {
  els.startFocus.textContent = 'Start Focus';
  els.startFocus.disabled = !focusStartEnabled();
  els.focusStatus.textContent = '';
}

els.stopFocus.addEventListener('click', async () => {
  els.stopFocus.disabled = true;
  await send({ type: 'focus-stop' });
  els.stopFocus.disabled = false;
  resetFocusForm();
  await refreshStatus();
});

els.refreshModels.addEventListener('click', async () => {
  els.settingsStatus.textContent = 'Refreshing models…';
  const { ok, models, error } = await send({ type: 'refresh-models', apiKey: els.apiKey.value });
  if (!ok) { els.settingsStatus.textContent = `Refresh failed: ${error}`; return; }
  await populateModelDropdown({ model: els.model.value });
  els.settingsStatus.textContent = `Loaded ${models.length} models.`;
});

els.runNow.addEventListener('click', async () => {
  els.runNow.disabled = true;
  els.runNow.textContent = 'Cleaning…';
  try {
    const res = await send({ type: 'run-manual-cleanup' });
    if (res && res.ok) {
      const count = res.result?.closedCount || 0;
      els.runNow.textContent = count > 0 ? `Closed ${count} tabs` : 'Nothing to close';
    } else {
      els.runNow.textContent = `Failed: ${res?.error || 'Unknown error'}`;
    }
  } catch (err) {
    els.runNow.textContent = `Error: ${err.message}`;
  } finally {
    setTimeout(() => { els.runNow.disabled = false; els.runNow.textContent = 'Clean Up Inactive Tabs Now'; }, 2000);
    refreshStatus();
  }
});

els.clearHistory.addEventListener('click', async () => {
  await send({ type: 'clear-history' });
  refreshHistory();
});

// UI update helpers:
async function updateSettingsUI(settings) {
  if (!settings) return;
  els.threshold.value = settings.thresholdMinutes;
  els.interval.value = settings.checkIntervalMinutes;
  els.auto.checked = settings.autoCleanup;
  els.apiKey.value = settings.apiKey;
  els.whitelist.value = (settings.whitelistHosts || []).join('\n');
  els.blacklist.value = (settings.blacklistHosts || []).join('\n');
  await populateModelDropdown(settings);
  els.focusDelay.value = settings.focusDelaySeconds ?? 30;
  els.startFocus.disabled = !focusStartEnabled();
}

async function updateStatusUI(settings, history, focusSession) {
  if (!settings) return;
  els.auto.checked = settings.autoCleanup;

  if (focusSession?.active) {
    els.focusHero.hidden = false;
    els.cleanupHero.hidden = true;
    els.focusLabel.textContent = 'FOCUSED';
    els.focusGoal.textContent = focusSession.goal || '';
    const pending = focusSession.pendingTabIds?.length ?? 0;
    els.focusStats.textContent = `Tabs closed this session: ${focusSession.closedCount ?? 0}\u00A0\u00A0·\u00A0\u00A0Delay: ${focusSession.delaySeconds}s · ${pending} pending`;
    els.focusDot.className = 'status-dot-large dot--focus';
    // Animate the focus hero pulse rings. Use classList so the markup's
    // `ring-1`/`ring-2` classes (which set the staggered animation-delay) are
    // preserved.
    document.querySelectorAll('.focus-hero .pulse-ring').forEach(r => {
      r.classList.remove('inactive');
      r.classList.add('focus', 'active');
    });
    return;
  }

  els.focusHero.hidden = true;
  els.cleanupHero.hidden = false;

  // Update status dot indicators
  if (settings.autoCleanup) {
    els.statusIndicator.className = 'logo-dot active';
    els.statusDot.className = 'status-dot-large active';
    els.pulseRings.forEach(r => r.className = 'pulse-ring active');
    els.nextCheck.textContent = `Auto-Cleanup Active`;
    els.lastCleanup.innerHTML = `Next check in about <strong>${settings.checkIntervalMinutes} minutes</strong>.`;
  } else {
    els.statusIndicator.className = 'logo-dot inactive';
    els.statusDot.className = 'status-dot-large inactive';
    els.pulseRings.forEach(r => r.className = 'pulse-ring inactive');
    els.nextCheck.textContent = `Auto-Cleanup Inactive`;
    els.lastCleanup.textContent = 'Scheduling is currently disabled.';
  }

  const last = history?.[history.length - 1];
  if (last) {
    const time = new Date(last.timestamp).toLocaleTimeString();
    els.lastCleanup.innerHTML += `<br>Last run closed <strong>${last.closedCount} tabs</strong> at ${time}`;
  }
}

function updateHistoryUI(history) {
  els.historyList.innerHTML = '';
  for (const s of [...(history || [])].reverse()) {
    const li = document.createElement('li');
    const time = new Date(s.timestamp).toLocaleString();
    if (s.source === 'focus') {
      li.className = 'focus-session';
      const dur = s.endedAt && s.startedAt ? ` · ${Math.round((s.endedAt - s.startedAt) / 60000)}m` : '';
      li.innerHTML = `<div><strong>${time}</strong> — Focus${dur}</div><div class="muted">Closed ${s.closedCount} off-focus tab(s)</div><div class="muted">Goal: ${escapeHtml(s.goal || '')}</div>`;
      els.historyList.appendChild(li);
      continue;
    }
    li.innerHTML = `<div><strong>${time}</strong> — closed ${s.closedCount}</div>`;
    if (s.closedTabs?.length) {
      const det = document.createElement('details');
      const sum = document.createElement('summary');
      sum.textContent = `${s.closedTabs.length} tab(s)`;
      det.appendChild(sum);
      const ul = document.createElement('ul');
      for (const c of s.closedTabs) {
        const cli = document.createElement('li');
        cli.innerHTML = `<div>${escapeHtml(c.title || '(no title)')}</div><div class="muted">${escapeHtml(c.url)}</div><div class="muted">[${escapeHtml(c.source)}] ${escapeHtml(c.reason)}</div>`;
        ul.appendChild(cli);
      }
      det.appendChild(ul);
      li.appendChild(det);
    }
    els.historyList.appendChild(li);
  }
}

// Standalone wrappers:
async function loadSettings() {
  const { ok, settings } = await send({ type: 'get-status' });
  if (!ok) return;
  await updateSettingsUI(settings);
}

async function refreshStatus() {
  const { ok, settings, history, focusSession } = await send({ type: 'get-status' });
  if (!ok) return;
  updateStatusUI(settings, history, focusSession);
}

async function refreshHistory() {
  const { ok, history } = await send({ type: 'get-status' });
  if (!ok) return;
  updateHistoryUI(history);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Load and refresh everything on launch
async function init() {
  const { ok, settings, history, focusSession } = await send({ type: 'get-status' });
  if (!ok) return;
  await updateSettingsUI(settings);
  updateStatusUI(settings, history, focusSession);
  resetFocusForm();
  if (els.accordionHistory.open) {
    updateHistoryUI(history);
  }
  // Live focus stat updates while popup is open.
  chrome.storage.onChanged.addListener(storageOnChanged);
  window.addEventListener('unload', () => chrome.storage.onChanged.removeListener(storageOnChanged));
}

function focusSessionEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  // Compare only the fields that materially affect the rendered UI. We
  // intentionally ignore pendingTabIds (changes too often to make equality
  // useful) and startedAt (immutable post-start, so no equality gain).
  // The popup's focus-stats line still updates via the service worker's
  // own storage writes, which re-emit a different `closedCount` or
  // `goal` change event when the count actually moves.
  if (a.active !== b.active) return false;
  if (a.goal !== b.goal) return false;
  if (a.delaySeconds !== b.delaySeconds) return false;
  if ((a.closedCount ?? 0) !== (b.closedCount ?? 0)) return false;
  return true;
}

function storageOnChanged(changes, areaName) {
  if (areaName !== 'local' || !changes.settings) return;
  const oldFocus = changes.settings.oldValue?.focusSession;
  const newFocus = changes.settings.newValue?.focusSession;
  if (focusSessionEqual(oldFocus, newFocus)) return;
  refreshStatus();
}

init();
