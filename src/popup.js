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
  tabs: document.querySelectorAll('.tab'),
  panels: document.querySelectorAll('.panel'),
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
  autoStatus: document.getElementById('autoStatus'),
  nextCheck: document.getElementById('nextCheck'),
  lastCleanup: document.getElementById('lastCleanup'),
  runNow: document.getElementById('runNow'),
  historyList: document.getElementById('historyList'),
  clearHistory: document.getElementById('clearHistory'),
};

els.tabs.forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    els.tabs.forEach((b) => b.setAttribute('aria-selected', b === btn ? 'true' : 'false'));
    els.panels.forEach((p) => { p.hidden = p.dataset.panel !== tab; });
    if (tab === 'status') refreshStatus();
    if (tab === 'history') refreshHistory();
  });
});

async function loadSettings() {
  const { ok, settings } = await send({ type: 'get-status' });
  if (!ok) return;
  els.threshold.value = settings.thresholdMinutes;
  els.interval.value = settings.checkIntervalMinutes;
  els.auto.checked = settings.autoCleanup;
  els.apiKey.value = settings.apiKey;
  els.whitelist.value = (settings.whitelistHosts || []).join('\n');
  els.blacklist.value = (settings.blacklistHosts || []).join('\n');
  await populateModelDropdown(settings);
}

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

els.autoStatus.addEventListener('change', async () => {
  const payload = { autoCleanup: els.autoStatus.checked };
  await send({ type: 'save-settings', payload });
  refreshStatus();
});

els.runNow.addEventListener('click', async () => {
  els.runNow.disabled = true;
  els.runNow.textContent = 'Cleaning…';
  try {
    const { result } = await send({ type: 'run-manual-cleanup' });
    els.runNow.textContent = result?.closedCount > 0 ? `Closed ${result.closedCount} tabs` : 'Nothing to close';
  } finally {
    setTimeout(() => { els.runNow.disabled = false; els.runNow.textContent = 'Manual Clean Up Now'; }, 1500);
    refreshStatus();
  }
});

els.clearHistory.addEventListener('click', async () => {
  await send({ type: 'clear-history' });
  refreshHistory();
});

async function refreshStatus() {
  const { ok, settings, history } = await send({ type: 'get-status' });
  if (!ok || !settings) return;
  els.autoStatus.checked = settings.autoCleanup;
  els.nextCheck.textContent = settings.autoCleanup
    ? `Next check in about ${settings.checkIntervalMinutes} minute(s).`
    : 'Auto-cleanup is off.';
  const last = history?.[0];
  els.lastCleanup.textContent = last
    ? `Last cleanup: closed ${last.closedCount} tab(s) at ${new Date(last.timestamp).toLocaleString()}`
    : 'No cleanups yet.';
}

async function refreshHistory() {
  const { ok, history } = await send({ type: 'get-status' });
  if (!ok) return;
  els.historyList.innerHTML = '';
  for (const s of history || []) {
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

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

loadSettings();
