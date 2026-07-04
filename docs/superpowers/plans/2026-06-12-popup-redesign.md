# Popup Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the extension popup with a Unified Status Dashboard layout styled in a premium Modern Dark (Indigo Glow) theme.

**Architecture:** Replace the tabbed layout with a single-page view containing a hero status block, a manual cleanup button, and collapsible accordion cards for AI configuration, rules, and history. Preserves existing JS bindings to ensure zero functional breakage.

**Tech Stack:** HTML5, CSS3 (CSS Variables, Flexbox/Grid, Animations), Vanilla JavaScript.

---

### Task 1: Redesign the HTML Structure
**Files:**
- Modify: `src/popup.html`

- [ ] **Step 1: Replace HTML content**
  Update the document body to contain the unified dashboard hero container and three collapsible accordion `<details>` elements for cleanup settings, AI configuration, and history list. Ensure all existing input and button IDs are preserved exactly.

  ```html
  <!doctype html>
  <html lang="en">
  <head>
    <meta charset="utf-8">
    <title>AI Tab Manager</title>
    <link rel="stylesheet" href="popup.css">
  </head>
  <body>
    <header class="app-header">
      <div class="logo">
        <span class="logo-dot" id="statusIndicator"></span>
        <h1>AI Tab Manager</h1>
      </div>
    </header>

    <main class="dashboard">
      <!-- Live Status Hero Block -->
      <section class="status-hero">
        <div class="pulse-ring-container">
          <div class="pulse-ring ring-1"></div>
          <div class="pulse-ring ring-2"></div>
          <div class="status-dot-large" id="statusDot"></div>
        </div>
        <div class="status-info">
          <h2 id="nextCheck">Loading status...</h2>
          <p id="lastCleanup" class="muted">Checking last cleanup details...</p>
        </div>
        <button id="runNow" class="btn-primary">Clean Up Inactive Tabs Now</button>
      </section>

      <!-- Collapsible Accordion sections -->
      <div class="accordion-list">
        <!-- Section 1: Cleanup Rules -->
        <details class="accordion-item" id="accordionRules">
          <summary class="accordion-header">
            <span>Cleanup Configuration</span>
            <span class="accordion-arrow"></span>
          </summary>
          <div class="accordion-content">
            <div class="form-group">
              <label for="threshold">Threshold (minutes)</label>
              <input id="threshold" type="number" min="1" step="1">
            </div>
            <div class="form-group">
              <label for="interval">Check interval (minutes)</label>
              <input id="interval" type="number" min="1" step="1">
            </div>
            <div class="form-group">
              <label for="whitelist">Whitelist hosts (one per line)</label>
              <textarea id="whitelist" rows="3" placeholder="example.com"></textarea>
            </div>
            <div class="form-group">
              <label for="blacklist">Blacklist hosts (one per line)</label>
              <textarea id="blacklist" rows="3" placeholder="ad-site.com"></textarea>
            </div>
            <div class="form-actions">
              <span id="settingsStatus" class="status-text" aria-live="polite"></span>
              <button id="save" class="btn-save">Save Settings</button>
            </div>
          </div>
        </details>

        <!-- Section 2: AI Engine Settings -->
        <details class="accordion-item" id="accordionAI">
          <summary class="accordion-header">
            <span>AI Engine Configuration</span>
            <span class="accordion-arrow"></span>
          </summary>
          <div class="accordion-content">
            <div class="form-group row">
              <span class="label-text">Auto-cleanup scheduling</span>
              <label class="toggle-switch">
                <input id="auto" type="checkbox">
                <span class="toggle-slider"></span>
              </label>
            </div>
            <div class="form-group row" style="display:none;">
              <!-- Invisible field kept to satisfy any reference to autoStatus -->
              <input id="autoStatus" type="checkbox">
            </div>
            <div class="form-group">
              <label for="apiKey">API Key</label>
              <input id="apiKey" type="password" autocomplete="off" placeholder="Enter API Key">
              <p class="provider-info">Provider: opencode.ai</p>
            </div>
            <div class="form-group">
              <label for="model">Model</label>
              <select id="model"></select>
            </div>
            <button id="refreshModels" class="btn-secondary">Refresh Model Catalog</button>
          </div>
        </details>

        <!-- Section 3: History -->
        <details class="accordion-item" id="accordionHistory">
          <summary class="accordion-header">
            <span>Closed Tabs History</span>
            <span class="accordion-arrow"></span>
          </summary>
          <div class="accordion-content">
            <div class="history-header">
              <strong>Last 100 sessions</strong>
              <button id="clearHistory" class="btn-ghost">Clear History</button>
            </div>
            <ol id="historyList" class="history-list"></ol>
          </div>
        </details>
      </div>
    </main>

    <script type="module" src="popup.js"></script>
  </body>
  </html>
  ```

---

### Task 2: Build the Modern Dark (Indigo Glow) Stylesheet
**Files:**
- Modify: `src/popup.css`

- [ ] **Step 1: Replace CSS content**
  Update the stylesheet with design tokens, modern dark backgrounds, accordion details styling, toggle switch styling, card layouts, glowing states, and keyframe animations for the pulsating status ring.

  ```css
  :root {
    --bg-base: #030712;
    --bg-card: #0f172a;
    --bg-header: #1e293b;
    --bg-input: #1e293b;
    --border-color: rgba(255, 255, 255, 0.08);
    --border-focus: #6366f1;

    --text-primary: #f8fafc;
    --text-muted: #94a3b8;

    --accent-indigo: #6366f1;
    --accent-indigo-glow: rgba(99, 102, 241, 0.35);
    --accent-emerald: #10b981;
    --accent-emerald-glow: rgba(16, 185, 129, 0.3);
    --accent-danger: #ef4444;
    --accent-danger-glow: rgba(239, 68, 68, 0.3);
  }

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  body {
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg-base);
    color: var(--text-primary);
    width: 360px;
    font-size: 13px;
    line-height: 1.5;
    overflow-x: hidden;
  }

  .app-header {
    background: rgba(15, 23, 42, 0.6);
    backdrop-filter: blur(8px);
    border-bottom: 1px solid var(--border-color);
    padding: 12px 16px;
    position: sticky;
    top: 0;
    z-index: 10;
  }

  .logo {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .logo-dot {
    width: 8px;
    height: 8px;
    background: var(--text-muted);
    border-radius: 50%;
    transition: all 0.3s ease;
  }

  .logo-dot.active {
    background: var(--accent-emerald);
    box-shadow: 0 0 8px var(--accent-emerald);
  }

  .logo-dot.inactive {
    background: var(--accent-danger);
    box-shadow: 0 0 8px var(--accent-danger);
  }

  .logo h1 {
    font-size: 14px;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }

  .dashboard {
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  /* Status Hero Card */
  .status-hero {
    background: var(--bg-card);
    border: 1px solid var(--border-color);
    border-radius: 12px;
    padding: 20px 16px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    position: relative;
    overflow: hidden;
  }

  .status-hero::before {
    content: '';
    position: absolute;
    top: -50%;
    left: -50%;
    width: 200%;
    height: 200%;
    background: radial-gradient(circle, rgba(99, 102, 241, 0.05) 0%, transparent 60%);
    pointer-events: none;
  }

  .pulse-ring-container {
    position: relative;
    width: 60px;
    height: 60px;
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 12px;
  }

  .pulse-ring {
    position: absolute;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    opacity: 0;
    transition: all 0.3s ease;
  }

  .pulse-ring.active {
    border: 2px solid var(--accent-emerald);
    animation: pulse 2.5s cubic-bezier(0.215, 0.61, 0.355, 1) infinite;
  }

  .pulse-ring.inactive {
    border: 2px solid var(--accent-danger);
    animation: pulse-danger 2.5s cubic-bezier(0.215, 0.61, 0.355, 1) infinite;
  }

  .ring-2 {
    animation-delay: 1.25s !important;
  }

  .status-dot-large {
    width: 16px;
    height: 16px;
    background: var(--text-muted);
    border-radius: 50%;
    z-index: 2;
    transition: all 0.3s ease;
  }

  .status-dot-large.active {
    background: var(--accent-emerald);
    box-shadow: 0 0 16px var(--accent-emerald);
  }

  .status-dot-large.inactive {
    background: var(--accent-danger);
    box-shadow: 0 0 16px var(--accent-danger);
  }

  .status-info h2 {
    font-size: 15px;
    font-weight: 600;
    margin-bottom: 4px;
    color: var(--text-primary);
  }

  .status-info p {
    font-size: 11px;
    color: var(--text-muted);
    margin-bottom: 16px;
  }

  /* Buttons */
  button {
    font-family: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.2s ease;
    border-radius: 8px;
    padding: 8px 16px;
    width: 100%;
  }

  .btn-primary {
    background: linear-gradient(135deg, #6366f1, #4f46e5);
    color: white;
    border: none;
    box-shadow: 0 4px 12px var(--accent-indigo-glow);
  }

  .btn-primary:hover {
    transform: translateY(-1px);
    box-shadow: 0 6px 16px rgba(99, 102, 241, 0.5);
  }

  .btn-primary:active {
    transform: translateY(0);
  }

  .btn-primary:disabled {
    background: #334155;
    color: #64748b;
    box-shadow: none;
    cursor: not-allowed;
    transform: none;
  }

  .btn-secondary {
    background: var(--bg-input);
    border: 1px solid var(--border-color);
    color: var(--text-primary);
    margin-top: 8px;
  }

  .btn-secondary:hover {
    background: #334155;
    border-color: var(--text-muted);
  }

  .btn-save {
    background: #6366f1;
    color: white;
    border: none;
    width: auto;
  }

  .btn-save:hover {
    background: #4f46e5;
  }

  .btn-ghost {
    background: transparent;
    border: 1px solid var(--border-color);
    color: var(--text-muted);
    padding: 4px 8px;
    font-size: 11px;
    width: auto;
    border-radius: 6px;
  }

  .btn-ghost:hover {
    color: var(--text-primary);
    border-color: var(--text-muted);
  }

  /* Accordion Layout */
  .accordion-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .accordion-item {
    background: var(--bg-card);
    border: 1px solid var(--border-color);
    border-radius: 10px;
    overflow: hidden;
  }

  .accordion-item[open] {
    border-color: rgba(99, 102, 241, 0.4);
  }

  .accordion-header {
    padding: 12px 14px;
    font-weight: 600;
    cursor: pointer;
    list-style: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    user-select: none;
    color: var(--text-primary);
  }

  .accordion-header::-webkit-details-marker {
    display: none;
  }

  .accordion-arrow {
    width: 6px;
    height: 6px;
    border-right: 2px solid var(--text-muted);
    border-bottom: 2px solid var(--text-muted);
    transform: rotate(45deg);
    transition: transform 0.2s ease;
    margin-right: 4px;
  }

  .accordion-item[open] .accordion-arrow {
    transform: rotate(-135deg);
    border-color: var(--accent-indigo);
  }

  .accordion-content {
    padding: 0 14px 14px 14px;
    border-top: 1px solid var(--border-color);
    animation: slideDown 0.25s ease-out;
  }

  /* Form Elements */
  .form-group {
    margin-top: 12px;
  }

  .form-group label {
    display: block;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-muted);
    margin-bottom: 4px;
  }

  .form-group.row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 12px;
  }

  .form-group.row .label-text {
    font-weight: 500;
    color: var(--text-muted);
  }

  .form-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 14px;
    gap: 12px;
  }

  .status-text {
    font-size: 11px;
    color: var(--accent-emerald);
  }

  input[type="number"],
  input[type="password"],
  select,
  textarea {
    display: block;
    width: 100%;
    background: var(--bg-input);
    border: 1px solid var(--border-color);
    border-radius: 6px;
    padding: 8px 10px;
    color: var(--text-primary);
    font-family: inherit;
    font-size: 12px;
    transition: all 0.2s ease;
  }

  input:focus,
  select:focus,
  textarea:focus {
    outline: none;
    border-color: var(--border-focus);
    box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.15);
    background: rgba(15, 23, 42, 0.4);
  }

  textarea {
    resize: vertical;
  }

  .provider-info {
    font-size: 10px;
    color: var(--text-muted);
    margin-top: 4px;
  }

  /* Toggle Switch */
  .toggle-switch {
    position: relative;
    display: inline-block;
    width: 36px;
    height: 20px;
  }

  .toggle-switch input {
    opacity: 0;
    width: 0;
    height: 0;
  }

  .toggle-slider {
    position: absolute;
    cursor: pointer;
    top: 0; left: 0; right: 0; bottom: 0;
    background-color: var(--bg-input);
    border: 1px solid var(--border-color);
    transition: .3s;
    border-radius: 20px;
  }

  .toggle-slider:before {
    position: absolute;
    content: "";
    height: 12px;
    width: 12px;
    left: 3px;
    bottom: 3px;
    background-color: var(--text-muted);
    transition: .3s;
    border-radius: 50%;
  }

  .toggle-switch input:checked + .toggle-slider {
    background-color: var(--accent-indigo);
    border-color: var(--accent-indigo);
  }

  .toggle-switch input:checked + .toggle-slider:before {
    transform: translateX(16px);
    background-color: white;
  }

  /* History list */
  .history-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 12px;
    margin-bottom: 8px;
  }

  .history-list {
    list-style-position: inside;
    max-height: 220px;
    overflow-y: auto;
    padding-right: 4px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .history-list::-webkit-scrollbar {
    width: 4px;
  }

  .history-list::-webkit-scrollbar-track {
    background: transparent;
  }

  .history-list::-webkit-scrollbar-thumb {
    background: var(--border-color);
    border-radius: 10px;
  }

  .history-list li {
    background: rgba(30, 41, 59, 0.3);
    border: 1px solid var(--border-color);
    border-radius: 6px;
    padding: 8px;
    list-style-type: none;
    font-size: 11px;
  }

  .history-list li strong {
    color: var(--accent-indigo);
  }

  .history-list li details {
    margin-top: 4px;
    border-top: 1px dashed var(--border-color);
    padding-top: 4px;
  }

  .history-list li summary {
    cursor: pointer;
    color: var(--text-muted);
    font-size: 10px;
  }

  .history-list li ul {
    margin-top: 4px;
    padding-left: 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .history-list li ul li {
    background: rgba(15, 23, 42, 0.4);
    padding: 4px 6px;
    border: none;
  }

  /* Animations */
  @keyframes pulse {
    0% { transform: scale(0.3); opacity: 0; }
    50% { opacity: 0.5; }
    100% { transform: scale(1.1); opacity: 0; }
  }

  @keyframes pulse-danger {
    0% { transform: scale(0.3); opacity: 0; }
    50% { opacity: 0.5; }
    100% { transform: scale(1.1); opacity: 0; }
  }

  @keyframes slideDown {
    from { opacity: 0; transform: translateY(-4px); }
    to { opacity: 1; transform: translateY(0); }
  }
  ```

---

### Task 3: Map Elements and Update Logic
**Files:**
- Modify: `src/popup.js`

- [ ] **Step 1: Update javascript variables and layout initialization**
  Adjust the selector mapping, hook the active status indicators to the new UI classes, sync the two auto-cleanup checkbox inputs (`#auto` and `#autoStatus`) so that modifying either updates both, and ensure data loads on start.

  Replace lines 13-42 of `src/popup.js` with the unified bindings and status dots logic:

  ```javascript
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
    autoStatus: document.getElementById('autoStatus'),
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

  // Sync checkboxes: #auto (AI settings toggle) and #autoStatus (invisible input used by refreshStatus)
  els.auto.addEventListener('change', () => {
    els.autoStatus.checked = els.auto.checked;
    els.autoStatus.dispatchEvent(new Event('change'));
  });
  
  els.autoStatus.addEventListener('change', () => {
    els.auto.checked = els.autoStatus.checked;
  });

  // Accordion details toggle listeners: refresh history only when the History accordion is expanded
  els.accordionHistory.addEventListener('toggle', () => {
    if (els.accordionHistory.open) {
      refreshHistory();
    }
  });
  ```

- [ ] **Step 2: Update status indicators in refreshStatus function**
  Modify the `refreshStatus()` function in `src/popup.js` to change the colors and pulsing of the hero status dot and header status dot based on whether cleanup is active.

  Target content to replace (around lines 115-126):
  ```javascript
  async function refreshStatus() {
    const { ok, settings, history } = await send({ type: 'get-status' });
    if (!ok || !settings) return;
    els.autoStatus.checked = settings.autoCleanup;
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
  ```

- [ ] **Step 3: Auto-initialize views on load**
  Modify the bottom of `src/popup.js` (around line 158) to run all data updates on startup.

  Replace:
  ```javascript
  loadSettings();
  ```

  With:
  ```javascript
  // Load and refresh everything on launch
  async function init() {
    await loadSettings();
    await refreshStatus();
    await refreshHistory();
  }
  init();
  ```

---

### Task 4: Build and Verify Code correctness
**Files:**
- Test: Local Chrome popup check
- Run: Build task

- [ ] **Step 1: Build the extension**
  Run `pnpm run build` to copy the redesigned popup structure to `dist/`.

  Run: `pnpm run build`
  Expected: Successful compilation message from esbuild.

- [ ] **Step 2: Run tests**
  Run `pnpm test` to ensure that all background and system logic tests continue to pass.

  Run: `pnpm test`
  Expected: All 37 tests PASS.
