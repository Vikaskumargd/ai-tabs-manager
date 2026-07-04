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
  pulseRings: document.querySelectorAll('.pulse-ring'),
  accordionHistory: document.getElementById('accordionHistory'),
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
}

function updateStatusUI(settings, history) {
  if (!settings) return;
  els.auto.checked = settings.autoCleanup; // Sync the main slider input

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
  const { ok, settings, history } = await send({ type: 'get-status' });
  if (!ok) return;
  updateStatusUI(settings, history);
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
  const { ok, settings, history } = await send({ type: 'get-status' });
  if (!ok) return;
  await updateSettingsUI(settings);
  updateStatusUI(settings, history);
  if (els.accordionHistory.open) {
    updateHistoryUI(history);
  }
}
init();
