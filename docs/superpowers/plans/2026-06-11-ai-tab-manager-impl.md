# AI Tab Manager Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Build a Manifest V3 Chrome extension that uses an AI model over an OpenAI-compatible endpoint to automatically close inactive tabs while respecting whitelist/blacklist rules and an "active tab" baseline.

**Architecture:** Service-worker orchestrator (`background.js`) coordinates pure modules: `storage.js` (chrome.storage.local CRUD), `tab-state.js` (activity tracking), `domain-rules.js` (hostname suffix matching), `ai-client.js` (AI SDK + provider setup + model list), `cleanup-engine.js` (candidate selection + exclusion rules + AI/blacklist merge + last-tab safety), `notifications.js` (notifications + badge alarm). A small esbuild step bundles `src/` into `dist/` so we can use the `ai` and `@ai-sdk/openai-compatible` npm packages. Popup is a static HTML/CSS/JS page with three tabs (Settings, Status, History) that talks to the service worker via `chrome.runtime.sendMessage`.

**Tech Stack:**
- JavaScript (ESM), no TypeScript (keeps bundle simple)
- `ai` (already installed: `^6.0.199`) + `@ai-sdk/openai-compatible` for the AI call
- `esbuild` for bundling `src/*.js` → `dist/*.js`
- `vitest` for unit tests (Node-only, no jsdom)
- pnpm workspace, existing `pnpm-lock.yaml`

**Source-of-truth files (read first when starting a task):**
- Design spec: `docs/superpowers/specs/2026-06-11-ai-tab-manager-design.md`
- AGENTS: `AGENTS.md` (project), `src/AGENTS.md` (src rules — note: this file references a `prompt.js` that the design spec supersedes; the spec is authoritative)

**Working directory for every shell command:** `D:/Projects/ai-tabs-manager`

---

## File Structure

Files this plan creates or modifies. Each file has a single clear responsibility.

**Build & config**
- `package.json` — adds esbuild, vitest, @ai-sdk/openai-compatible, plus npm scripts
- `build.mjs` — esbuild bundler that emits `dist/background.js` and `dist/popup.js`, copies static assets and `manifest.json`
- `vitest.config.js` — vitest config (node env, `tests/` dir)
- `manifest.json` — source manifest (also emitted to `dist/`)
- `tools/generate-icons.mjs` — Node script that writes 16/48/128 px solid-color PNG icons into `src/icons/`

**Source modules (`src/`, bundled into `dist/`)**
- `src/background.js` — event wiring only: alarms, command, context menu, onMessage, onInstalled
- `src/storage.js` — `chrome.storage.local` CRUD: settings, tabActivity, modelCatalog, history
- `src/tab-state.js` — `recordActivity(tabId)`, `refreshMetadata(tab)`, `seedMissing(tabIds)`, `prune(tabIds)`
- `src/domain-rules.js` — `normalizeHostname(input)`, `matchesRule(host, rule)`, `matchHost(host, rules)`
- `src/ai-client.js` — `createProvider(apiKey)`, `fetchModelCatalog(apiKey)`, `getAIDecisions({activeTab, inactiveTabs, model, apiKey})`
- `src/cleanup-engine.js` — `runCleanup({trigger})` returns `{closedCount, closedTabs, activeTab, activeWindowId}`
- `src/notifications.js` — `notifyClosed(count)`, `notifyWhitelisted(host)`, `setBadgeCount(text, alarmName)`
- `src/popup.html` — three-tab popup markup
- `src/popup.js` — popup logic; talks to background via `chrome.runtime.sendMessage`
- `src/popup.css` — popup styles
- `src/icons/icon-16.png`, `icon-48.png`, `icon-128.png` — real PNG assets

**Tests (`tests/`, run by vitest in Node, do not require Chrome)**
- `tests/_chrome-mock.js` — small in-memory mock for `chrome.storage.local`, `chrome.alarms`, `chrome.tabs`, `chrome.windows`, `chrome.notifications`, `chrome.action`, `chrome.contextMenus`, `chrome.runtime`
- `tests/storage.test.js`
- `tests/domain-rules.test.js`
- `tests/tab-state.test.js`
- `tests/cleanup-engine.test.js`
- `tests/ai-client.test.js`
- `tests/notifications.test.js`

**Docs**
- `CHROMEWEBSTORE.md` — store listing metadata + permission justifications
- `docs/superpowers/plans/2026-06-11-ai-tab-manager-impl.md` — this plan

**Generated (gitignored later, not committed yet)**
- `dist/` — built extension; loaded via "Load unpacked" pointing at `dist/`
- `node_modules/` — already present

---

## Conventions for Every Task

- Run commands from `D:/Projects/ai-tabs-manager` using `pwsh` (per `AGENTS.md`).
- After every green step, commit with a focused message (`chore: ...`, `feat: ...`, `test: ...`).
- TDD order: failing test → run to confirm red → minimal impl → run to confirm green → commit.
- Do not introduce dependencies not listed in this plan. If you need one, stop and ask.
- All `chrome.*` calls use `async/await` and have a `catch` that logs and returns a safe default. No `.then()` chains. No state in module-level globals.

---

## Task 1: Add Build and Test Dependencies

**Files:**
- Modify: `package.json`
- Create: `vitest.config.js`
- Create: `build.mjs` (skeleton; populated in later tasks)
- Create: `tests/.keep` (placeholder so `vitest` finds the dir)

- [x] **Step 1: Write the failing test command expectation (sanity check)**

Open `package.json`. It currently has only `ai` as a runtime dep. We will add dev dependencies for esbuild and vitest, a runtime dep for `@ai-sdk/openai-compatible`, and npm scripts. There is no separate "test" yet — confirm by running:

```bash
pwsh -NoLogo -Command "pnpm run"
```

Expected: a "Missing script" error or an empty `scripts` listing (the project has no `scripts` block today).

- [x] **Step 2: Add dev/runtime dependencies and scripts**

Replace `package.json` with the following exact content:

```json
{
  "devEngines": {
    "packageManager": {
      "name": "pnpm",
      "version": "^11.1.2",
      "onFail": "download"
    }
  },
  "type": "module",
  "scripts": {
    "build": "node build.mjs",
    "watch": "node build.mjs --watch",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "ai": "^6.0.199",
    "@ai-sdk/openai-compatible": "^2.0.0"
  },
  "devDependencies": {
    "esbuild": "^0.25.0",
    "vitest": "^2.1.0"
  }
}
```

- [x] **Step 3: Install**

```bash
pwsh -NoLogo -Command "pnpm install"
```

Expected: installs `esbuild`, `vitest`, `@ai-sdk/openai-compatible` and their deps without error.

- [x] **Step 4: Add a placeholder test to confirm the runner works**

Create `tests/.keep` (empty file). Create `vitest.config.js` with this exact content:

```js
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    globals: false,
  },
});
```

Run:

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: `No test files found` or `0 tests passed` — exit code 0 or a known vitest "no tests" message. If it complains about a missing config, double-check `vitest.config.js` is at the project root.

- [x] **Step 5: Commit**

```bash
git init -q
git add package.json pnpm-lock.yaml vitest.config.js tests/.keep
git commit -m "chore: add esbuild, vitest, @ai-sdk/openai-compatible deps and test runner"
```

(If `pnpm-lock.yaml` has no `git` history yet, this is fine; the repo is not yet under version control per `git status` in the working dir — initialize it here so subsequent commits are clean.)

---

## Task 2: Create the Chrome Mock for Tests

**Files:**
- Create: `tests/_chrome-mock.js`

The mock provides an in-memory `chrome` object so we can unit-test pure modules without a real browser. We export a `createChromeMock()` factory and a `useChromeMock()` helper that swaps it onto `globalThis.chrome` for the duration of a test.

- [x] **Step 1: Write the failing test for the mock factory**

Create `tests/chrome-mock.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest';
import { createChromeMock } from './_chrome-mock.js';

describe('chrome mock', () => {
  let chrome;
  beforeEach(() => { chrome = createChromeMock(); });

  it('stores and retrieves a value via storage.local', async () => {
    await chrome.storage.local.set({ foo: 1 });
    const got = await chrome.storage.local.get('foo');
    expect(got).toEqual({ foo: 1 });
  });

  it('returns an empty object for missing keys', async () => {
    const got = await chrome.storage.local.get('missing');
    expect(got).toEqual({});
  });

  it('records created alarms and fires them on trigger', async () => {
    let fired = 0;
    await chrome.alarms.create('a', { periodInMinutes: 1 });
    chrome.alarms.onAlarm.addListener(() => { fired++; });
    await chrome.alarms.trigger('a');
    expect(fired).toBe(1);
  });

  it('clears all storage on clear()', async () => {
    await chrome.storage.local.set({ foo: 1, bar: 2 });
    await chrome.storage.local.clear();
    const all = await chrome.storage.local.get();
    expect(all).toEqual({});
  });
});
```

- [x] **Step 2: Run, confirm red**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: `FAIL tests/chrome-mock.test.js` with `Cannot find module './_chrome-mock.js'`.

- [x] **Step 3: Implement the mock**

Create `tests/_chrome-mock.js`:

```js
// Minimal in-memory chrome.* mock for unit tests. Not a complete polyfill —
// only covers the surface our modules actually use.

export function createChromeMock() {
  const store = new Map();
  const listeners = { onAlarm: [] };
  const alarms = new Map();

  const storage = {
    local: {
      async clear() { store.clear(); },
      async get(keys) {
        if (keys == null) return Object.fromEntries(store);
        if (typeof keys === 'string') {
          return store.has(keys) ? { [keys]: store.get(keys) } : {};
        }
        if (Array.isArray(keys)) {
          const out = {};
          for (const k of keys) if (store.has(k)) out[k] = store.get(k);
          return out;
        }
        return Object.fromEntries(store);
      },
      async set(obj) {
        for (const [k, v] of Object.entries(obj)) store.set(k, v);
      },
      async remove(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        for (const k of list) store.delete(k);
      },
    },
  };

  const api = {
    storage,
    alarms: {
      async create(name, info) { alarms.set(name, info); },
      async clear(name) { alarms.delete(name); },
      async get(name) { return alarms.get(name); },
      onAlarm: {
        addListener(fn) { listeners.onAlarm.push(fn); },
      },
      // Test-only helper to fire an alarm manually.
      async trigger(name) {
        const info = alarms.get(name) ?? { name };
        for (const fn of listeners.onAlarm) await fn(info);
      },
    },
  };
  return api;
}
```

- [x] **Step 4: Run, confirm green**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: `3 passed`.

- [x] **Step 5: Commit**

```bash
git add tests/_chrome-mock.js tests/chrome-mock.test.js
git commit -m "test: add in-memory chrome mock for unit tests"
```

---

## Task 3: Source Manifest and Icon Generation

**Files:**
- Create: `manifest.json` (source)
- Create: `tools/generate-icons.mjs`
- Create: `src/icons/icon-16.png`, `src/icons/icon-48.png`, `src/icons/icon-128.png`

The manifest is the source of truth for permissions; `build.mjs` will copy it verbatim into `dist/`. Icons are real PNG bytes generated by a Node script (no extra deps, uses `zlib` only).

- [x] **Step 1: Write the failing test for icon generation**

Create `tests/generate-icons.test.js`:

```js
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url)) + '/..';

describe('icon files', () => {
  it('16, 48, and 128 PNGs exist in src/icons', () => {
    for (const size of [16, 48, 128]) {
      const p = join(root, 'src', 'icons', `icon-${size}.png`);
      expect(existsSync(p), `missing ${p}`).toBe(true);
    }
  });

  it('each PNG starts with the PNG magic bytes', () => {
    const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const size of [16, 48, 128]) {
      const p = join(root, 'src', 'icons', `icon-${size}.png`);
      const buf = readFileSync(p);
      expect(buf.subarray(0, 8).equals(magic), `bad magic in ${p}`).toBe(true);
    }
  });

  it('icon sizes match the file dimensions encoded in IHDR', () => {
    for (const size of [16, 48, 128]) {
      const p = join(root, 'src', 'icons', `icon-${size}.png`);
      const buf = readFileSync(p);
      // IHDR width is at bytes 16..19 (big-endian), height at 20..23
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      expect(w).toBe(size);
      expect(h).toBe(size);
    }
  });
});
```

- [x] **Step 2: Run, confirm red**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: failures for missing `src/icons/icon-*.png` files.

- [x] **Step 3: Write the source manifest**

Create `manifest.json` at the project root with this exact content:

```json
{
  "manifest_version": 3,
  "name": "AI Tab Manager",
  "version": "0.1.0",
  "description": "Closes inactive tabs by comparing them to your active tab using an AI model.",
  "permissions": [
    "tabs",
    "storage",
    "alarms",
    "notifications",
    "contextMenus"
  ],
  "host_permissions": [
    "https://opencode.ai/*"
  ],
  "background": {
    "service_worker": "background.js",
    "type": "module"
  },
  "action": {
    "default_popup": "popup.html",
    "default_title": "AI Tab Manager",
    "default_icon": {
      "16": "icons/icon-16.png",
      "48": "icons/icon-48.png",
      "128": "icons/icon-128.png"
    }
  },
  "icons": {
    "16": "icons/icon-16.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  },
  "commands": {
    "manual-cleanup": {
      "suggested_key": { "default": "Ctrl+Shift+K" },
      "description": "Run AI tab cleanup now"
    }
  }
}
```

- [x] **Step 4: Write the icon generator**

Create `tools/generate-icons.mjs`:

```js
// Generates solid-color PNGs at the three required sizes. Uses only Node
// built-ins. Run with: node tools/generate-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url)) + '/..';
const outDir = join(root, 'src', 'icons');
mkdirSync(outDir, { recursive: true });

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function makePng(size, [r, g, b, a]) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;        // bit depth
  ihdr[9] = 6;        // color type: RGBA
  ihdr[10] = 0;       // compression
  ihdr[11] = 0;       // filter
  ihdr[12] = 0;       // interlace
  // Raw image: filter byte (0) + RGBA per pixel, per row.
  const row = Buffer.alloc(1 + size * 4);
  for (let x = 0; x < size; x++) {
    row[1 + x * 4 + 0] = r;
    row[1 + x * 4 + 1] = g;
    row[1 + x * 4 + 2] = b;
    row[1 + x * 4 + 3] = a;
  }
  const raw = Buffer.alloc(row.length * size);
  for (let y = 0; y < size; y++) row.copy(raw, y * row.length);
  const idat = deflateSync(raw);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// Solid dark-blue square. Replace later with real artwork.
const color = [29, 78, 216, 255]; // tailwind blue-700
for (const size of [16, 48, 128]) {
  const path = join(outDir, `icon-${size}.png`);
  writeFileSync(path, makePng(size, color));
  console.log(`wrote ${path}`);
}
```

Note: `crc32` is exported from `node:zlib` in Node 20+. If your Node version does not export it, replace the two `crc32(...)` calls with this inline implementation:

```js
function crc32(buf) {
  let c, table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
```

- [x] **Step 5: Generate the icons**

```bash
pwsh -NoLogo -Command "node tools/generate-icons.mjs"
```

Expected: prints three `wrote …` lines.

- [x] **Step 6: Run tests, confirm green**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: all icon and chrome-mock tests pass.

- [x] **Step 7: Commit**

```bash
git add manifest.json tools/generate-icons.mjs src/icons tests/generate-icons.test.js
git commit -m "feat: add MV3 manifest and placeholder icon generator"
```

---

## Task 4: Build Script Skeleton (esbuild)

**Files:**
- Create: `build.mjs`

The build step bundles `src/background.js` and `src/popup.js` into `dist/`, copies `manifest.json`, `popup.html`, `popup.css`, and the `icons/` folder, and supports `--watch`.

- [x] **Step 1: Write the build script**

Create `build.mjs`:

```js
// Bundles src/ into dist/ for the MV3 extension.
import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const srcDir = join(root, 'src');
const distDir = join(root, 'dist');

const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  format: 'esm',
  target: 'chrome120',
  platform: 'browser',
  sourcemap: 'linked',
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
};

const entries = [
  { in: 'src/background.js', out: 'background.js' },
  { in: 'src/popup.js',      out: 'popup.js' },
];

function copyRecursive(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from)) {
    const srcPath = join(from, entry);
    const dstPath = join(to, entry);
    if (statSync(srcPath).isDirectory()) copyRecursive(srcPath, dstPath);
    else copyFileSync(srcPath, dstPath);
  }
}

function copyStatic() {
  mkdirSync(distDir, { recursive: true });
  copyFileSync(join(root, 'manifest.json'), join(distDir, 'manifest.json'));
  copyFileSync(join(srcDir, 'popup.html'),   join(distDir, 'popup.html'));
  copyFileSync(join(srcDir, 'popup.css'),    join(distDir, 'popup.css'));
  copyRecursive(join(srcDir, 'icons'),       join(distDir, 'icons'));
}

async function run() {
  if (watch) {
    const ctx = await esbuild.context({
      ...common,
      entryPoints: entries,
      outdir: distDir,
    });
    copyStatic();
    await ctx.watch();
    console.log('watching...');
  } else {
    await esbuild.build({
      ...common,
      entryPoints: entries,
      outdir: distDir,
      plugins: [{
        name: 'copy-static',
        setup(b) {
          b.onEnd(() => copyStatic());
        },
      }],
    });
  }
}

run().catch((err) => { console.error(err); process.exit(1); });
```

- [x] **Step 2: Create minimal placeholders so the build does not error**

Create `src/popup.html` (we will replace in Task 12):

```html
<!doctype html>
<meta charset="utf-8">
<title>AI Tab Manager</title>
<script type="module" src="popup.js"></script>
<p>loading…</p>
```

Create `src/popup.js`:

```js
console.log('popup placeholder');
```

Create `src/popup.css`:

```css
body { font: 14px/1.4 system-ui, sans-serif; }
```

- [x] **Step 3: Run the build**

```bash
pwsh -NoLogo -Command "pnpm run build"
```

Expected: esbuild reports two outputs, `dist/manifest.json`, `dist/popup.html`, `dist/popup.css`, and `dist/icons/icon-*.png` are all present.

Verify with:

```bash
pwsh -NoLogo -Command "Get-ChildItem -Recurse dist | Select-Object -ExpandProperty FullName"
```

Expected listing includes `dist/background.js`, `dist/popup.js`, `dist/manifest.json`, `dist/popup.html`, `dist/popup.css`, `dist/icons/icon-16.png`, `dist/icons/icon-48.png`, `dist/icons/icon-128.png`.

- [x] **Step 4: Commit**

```bash
git add build.mjs src/popup.html src/popup.js src/popup.css
git commit -m "chore: add esbuild bundler that copies manifest, html, css, icons"
```

---

## Task 5: Storage Module

**Files:**
- Create: `src/storage.js`
- Create: `tests/storage.test.js`

- [x] **Step 1: Write the failing tests**

Create `tests/storage.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest';
import { createChromeMock } from './_chrome-mock.js';

const chrome = createChromeMock();
globalThis.chrome = chrome;

const storage = await import('../src/storage.js');

const DEFAULTS = {
  thresholdMinutes: 30,
  checkIntervalMinutes: 15,
  autoCleanup: true,
  apiKey: '',
  model: '',
  whitelistHosts: [],
  blacklistHosts: [],
};

describe('storage', () => {
  beforeEach(async () => { await chrome.storage.local.clear?.(); });

  it('returns default settings when nothing is stored', async () => {
    const s = await storage.getSettings();
    expect(s).toEqual(DEFAULTS);
  });

  it('merges partial settings on save', async () => {
    await storage.saveSettings({ thresholdMinutes: 5 });
    const s = await storage.getSettings();
    expect(s.thresholdMinutes).toBe(5);
    expect(s.checkIntervalMinutes).toBe(15);
  });

  it('stores and retrieves tab activity records', async () => {
    const record = { lastActiveAt: 100, title: 't', url: 'https://x', hostname: 'x' };
    await storage.setTabActivity(7, record);
    const got = await storage.getTabActivity(7);
    expect(got).toEqual(record);
  });

  it('returns all tab activity as a record map', async () => {
    await storage.setTabActivity(1, { lastActiveAt: 1, title: '', url: '', hostname: '' });
    await storage.setTabActivity(2, { lastActiveAt: 2, title: '', url: '', hostname: '' });
    const all = await storage.getAllTabActivity();
    expect(Object.keys(all).sort()).toEqual(['1', '2']);
  });

  it('caches and reads the model catalog with fetchedAt', async () => {
    await storage.setModelCatalog({ models: ['a', 'b'], fetchedAt: 99 });
    const c = await storage.getModelCatalog();
    expect(c).toEqual({ models: ['a', 'b'], fetchedAt: 99 });
  });

  it('appends a cleanup session and caps history at 100', async () => {
    for (let i = 0; i < 105; i++) {
      await storage.appendSession({ timestamp: i, activeTab: null, activeWindowId: null, closedCount: 0, closedTabs: [] });
    }
    const all = await storage.getAllSessions();
    expect(all.length).toBe(100);
    expect(all[0].timestamp).toBe(5);
    expect(all[99].timestamp).toBe(104);
  });
});
```

- [x] **Step 2: Run, confirm red**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: `Cannot find module '../src/storage.js'`.

- [x] **Step 3: Implement storage.js**

Create `src/storage.js`:

```js
// Thin wrappers around chrome.storage.local. All settings/history reads
// fall back to defaults so callers never have to null-check.

const DEFAULT_SETTINGS = Object.freeze({
  thresholdMinutes: 30,
  checkIntervalMinutes: 15,
  autoCleanup: true,
  apiKey: '',
  model: '',
  whitelistHosts: [],
  blacklistHosts: [],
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
  all.unshift(session);
  if (all.length > MAX_HISTORY) all.length = MAX_HISTORY;
  await chrome.storage.local.set({ [KEYS.history]: all });
}

export async function clearHistory() {
  await chrome.storage.local.set({ [KEYS.history]: [] });
}
```

- [x] **Step 4: Run, confirm green**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: all storage tests pass.

- [x] **Step 5: Commit**

```bash
git add src/storage.js tests/storage.test.js
git commit -m "feat(storage): add settings, activity, model-catalog, and history CRUD"
```

---

## Task 6: Domain Rules Module

**Files:**
- Create: `src/domain-rules.js`
- Create: `tests/domain-rules.test.js`

- [x] **Step 1: Write the failing tests**

Create `tests/domain-rules.test.js`:

```js
import { describe, it, expect } from 'vitest';
import { normalizeHostname, matchHost } from '../src/domain-rules.js';

describe('normalizeHostname', () => {
  it('lowercases and strips scheme/path/port', () => {
    expect(normalizeHostname('HTTPS://Example.com/x?y=1#z')).toBe('example.com');
    expect(normalizeHostname('example.com:8080/path')).toBe('example.com');
  });

  it('returns null for empty or invalid input', () => {
    expect(normalizeHostname('')).toBe(null);
    expect(normalizeHostname('   ')).toBe(null);
    expect(normalizeHostname(null)).toBe(null);
    expect(normalizeHostname(undefined)).toBe(null);
  });
});

describe('matchHost (suffix match)', () => {
  it('matches an exact rule', () => {
    expect(matchHost('github.com', ['github.com'])).toBe(true);
  });

  it('matches a subdomain', () => {
    expect(matchHost('api.github.com', ['github.com'])).toBe(true);
    expect(matchHost('foo.mail.google.com', ['mail.google.com'])).toBe(true);
  });

  it('does NOT match a different domain that ends with the rule as a string', () => {
    expect(matchHost('notgoogle.com', ['google.com'])).toBe(false);
    expect(matchHost('evil-github.com', ['github.com'])).toBe(false);
  });

  it('returns false when no rules match', () => {
    expect(matchHost('example.com', ['github.com', 'gitlab.com'])).toBe(false);
  });

  it('skips empty or invalid rules', () => {
    expect(matchHost('github.com', ['', null, 'github.com'])).toBe(true);
  });
});
```

- [x] **Step 2: Run, confirm red**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: missing `src/domain-rules.js`.

- [x] **Step 3: Implement domain-rules.js**

Create `src/domain-rules.js`:

```js
// Hostname normalization and suffix-rule matching. Pure functions, no chrome.*.

export function normalizeHostname(input) {
  if (input == null) return null;
  let s = String(input).trim().toLowerCase();
  if (!s) return null;
  // Strip scheme.
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  // Strip path / query / fragment.
  const slash = s.indexOf('/');
  if (slash >= 0) s = s.slice(0, slash);
  // Strip port.
  const colon = s.indexOf(':');
  if (colon >= 0) s = s.slice(0, colon);
  if (!s) return null;
  // Basic sanity: must look like a hostname.
  if (!/^[a-z0-9.-]+$/.test(s)) return null;
  return s;
}

export function matchesRule(host, rule) {
  if (!host || !rule) return false;
  return host === rule || host.endsWith('.' + rule);
}

export function matchHost(host, rules) {
  if (!host) return false;
  for (const raw of rules ?? []) {
    const rule = normalizeHostname(raw);
    if (rule && matchesRule(host, rule)) return true;
  }
  return false;
}
```

- [x] **Step 4: Run, confirm green**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: all domain-rules tests pass.

- [x] **Step 5: Commit**

```bash
git add src/domain-rules.js tests/domain-rules.test.js
git commit -m "feat(domain-rules): add hostname normalization and suffix matching"
```

---

## Task 7: Tab State Module

**Files:**
- Create: `src/tab-state.js`
- Create: `tests/tab-state.test.js`

- [x] **Step 1: Write the failing tests**

Create `tests/tab-state.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest';
import { createChromeMock } from './_chrome-mock.js';

const chrome = createChromeMock();
globalThis.chrome = chrome;
const storage = await import('../src/storage.js');
const tabState = await import('../src/tab-state.js');

function tab(over = {}) {
  return { id: 1, title: 'T', url: 'https://example.com/x', ...over };
}

describe('tab-state', () => {
  beforeEach(async () => { await chrome.storage.local.clear?.(); });

  it('seeds a missing activity record without setting lastActiveAt from a fake date', async () => {
    const seeded = await tabState.seedMissingFor([tab()]);
    expect(seeded).toEqual([1]);
    const record = await storage.getTabActivity(1);
    expect(record.title).toBe('T');
    expect(record.url).toBe('https://example.com/x');
    expect(record.hostname).toBe('example.com');
    expect(typeof record.lastActiveAt).toBe('number');
  });

  it('returns an empty array when every tab already has a record', async () => {
    await storage.setTabActivity(1, { lastActiveAt: 1, title: '', url: '', hostname: '' });
    const seeded = await tabState.seedMissingFor([tab()]);
    expect(seeded).toEqual([]);
  });

  it('refreshMetadata updates title/url/hostname but never touches lastActiveAt', async () => {
    await storage.setTabActivity(1, { lastActiveAt: 100, title: 'old', url: 'https://old', hostname: 'old' });
    await tabState.refreshMetadata(tab({ id: 1, title: 'new', url: 'https://new.example.com/y' }));
    const r = await storage.getTabActivity(1);
    expect(r.lastActiveAt).toBe(100);
    expect(r.title).toBe('new');
    expect(r.url).toBe('https://new.example.com/y');
    expect(r.hostname).toBe('new.example.com');
  });

  it('recordActivity sets lastActiveAt to now and keeps metadata', async () => {
    await tabState.refreshMetadata(tab({ id: 1, title: 'T', url: 'https://example.com' }));
    const before = (await storage.getTabActivity(1)).lastActiveAt;
    await new Promise(r => setTimeout(r, 5));
    await tabState.recordActivity(1);
    const after = (await storage.getTabActivity(1)).lastActiveAt;
    expect(after).toBeGreaterThan(before);
  });

  it('prune removes records for tabs that no longer exist', async () => {
    await storage.setTabActivity(1, { lastActiveAt: 1, title: '', url: '', hostname: '' });
    await storage.setTabActivity(2, { lastActiveAt: 2, title: '', url: '', hostname: '' });
    await tabState.pruneTo([1]);
    const all = await storage.getAllTabActivity();
    expect(Object.keys(all).sort()).toEqual(['1']);
  });
});
```

- [x] **Step 2: Run, confirm red**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: missing `src/tab-state.js`.

- [x] **Step 3: Implement tab-state.js**

Create `src/tab-state.js`:

```js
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

export async function pruneTo(tabs) {
  const ids = tabs.map(t => t.id).filter(id => id != null);
  await pruneTabActivity(ids);
}
```

- [x] **Step 4: Run, confirm green**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: all tab-state tests pass.

- [x] **Step 5: Commit**

```bash
git add src/tab-state.js tests/tab-state.test.js
git commit -m "feat(tab-state): track activity timestamps and refresh metadata without resetting them"
```

---

## Task 8: AI Client Module

**Files:**
- Create: `src/ai-client.js`
- Create: `tests/ai-client.test.js`

The AI client is a thin wrapper around the AI SDK. It exposes:
- `createProvider(apiKey)` → returns a model factory
- `fetchModelCatalog(apiKey)` → calls the provider's `/models` endpoint via `fetch`
- `getAIDecisions({...})` → calls `generateText` with `Output.object({schema})`

- [x] **Step 1: Write the failing tests**

Create `tests/ai-client.test.js`:

```js
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MockLanguageModelV3 } from 'ai/test';

const aiClient = await import('../src/ai-client.js');

describe('ai-client.getAIDecisions', () => {
  it('returns parsed decisions from the structured output', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: 'text', text: JSON.stringify({ decisions: [
          { tabId: 11, reason: 'old and unrelated' },
          { tabId: 22, reason: 'closed by AI' },
        ] }) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens:  { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      }),
    });

    const out = await aiClient.getAIDecisions({
      model,
      activeTab: { title: 'A', url: 'https://a.com', hostname: 'a.com' },
      inactiveTabs: [
        { tabId: 11, title: 'X', url: 'https://x.com', hostname: 'x.com', minutesSinceActive: 60 },
        { tabId: 22, title: 'Y', url: 'https://y.com', hostname: 'y.com', minutesSinceActive: 90 },
      ],
    });

    expect(out).toEqual([
      { tabId: 11, reason: 'old and unrelated' },
      { tabId: 22, reason: 'closed by AI' },
    ]);
  });

  it('returns [] when the model output is empty', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: 'text', text: JSON.stringify({ decisions: [] }) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens:  { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      }),
    });
    const out = await aiClient.getAIDecisions({
      model,
      activeTab: null,
      inactiveTabs: [{ tabId: 1, title: '', url: '', hostname: '', minutesSinceActive: 0 }],
    });
    expect(out).toEqual([]);
  });
});

describe('ai-client.fetchModelCatalog', () => {
  const originalFetch = globalThis.fetch;
  beforeEach(() => { globalThis.fetch = vi.fn(); });
  afterEach(() => { globalThis.fetch = originalFetch; });

  it('returns a sorted list of model ids from the /models endpoint', async () => {
    globalThis.fetch.mockResolvedValue(new Response(JSON.stringify({
      data: [{ id: 'b-model' }, { id: 'a-model' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } }));

    const list = await aiClient.fetchModelCatalog('k');
    expect(list).toEqual(['a-model', 'b-model']);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('https://opencode.ai/zen/go/v1/models');
    expect(init.headers.Authorization).toBe('Bearer k');
  });

  it('throws a clear error when the response is not ok', async () => {
    globalThis.fetch.mockResolvedValue(new Response('boom', { status: 500 }));
    await expect(aiClient.fetchModelCatalog('k')).rejects.toThrow(/500/);
  });
});
```

- [x] **Step 2: Run, confirm red**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: missing `src/ai-client.js`.

- [x] **Step 3: Implement ai-client.js**

Create `src/ai-client.js`:

```js
// AI SDK wrapper for the fixed OpenCode Zen Go endpoint.
// Uses the AI SDK's structured-output (`Output.object`) with a Zod schema so
// we never have to JSON.parse raw model text.

import { generateText, Output } from 'ai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { z } from 'zod';

export const PROVIDER_BASE_URL = 'https://opencode.ai/zen/go/v1';
export const MODELS_URL = `${PROVIDER_BASE_URL}/models`;

export function createProvider(apiKey) {
  return createOpenAICompatible({ apiKey, baseURL: PROVIDER_BASE_URL });
}

export async function fetchModelCatalog(apiKey) {
  const res = await fetch(MODELS_URL, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) {
    throw new Error(`Model catalog request failed: ${res.status} ${res.statusText}`);
  }
  const json = await res.json();
  const data = Array.isArray(json) ? json : (json.data ?? []);
  const ids = data
    .map(d => (typeof d?.id === 'string' ? d.id : null))
    .filter(Boolean)
    .sort();
  return ids;
}

const DecisionSchema = z.object({
  decisions: z.array(
    z.object({
      tabId: z.number().int(),
      reason: z.string().min(1),
    }),
  ),
});

function buildPrompt(activeTab, inactiveTabs) {
  const activePart = activeTab
    ? `The user's currently active tab is:\n- title: ${activeTab.title}\n- url: ${activeTab.url}\n- hostname: ${activeTab.hostname}`
    : 'The user has no active tab right now.';
  const list = inactiveTabs
    .map(t => `- tabId=${t.tabId} | title=${t.title} | url=${t.url} | hostname=${t.hostname} | minutesSinceActive=${t.minutesSinceActive}`)
    .join('\n');
  return [
    'You help decide which inactive browser tabs to close.',
    'Compare each inactive tab to the active tab context. Prefer to KEEP tabs related to the current task, research, or project. Prefer to CLOSE old distractions or clearly unrelated tabs. Use inactivity age as an additional signal.',
    'Return decisions ONLY for tabs that should be closed. Do not include tabs to keep.',
    activePart,
    'Inactive candidates:',
    list,
  ].join('\n\n');
}

export async function getAIDecisions({ model, activeTab, inactiveTabs }) {
  if (!inactiveTabs?.length) return [];
  const { output } = await generateText({
    model,
    output: Output.object({ schema: DecisionSchema }),
    prompt: buildPrompt(activeTab, inactiveTabs),
  });
  return (output?.decisions ?? []).map(d => ({ tabId: d.tabId, reason: d.reason }));
}
```

- [x] **Step 4: Run, confirm green**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: all ai-client tests pass.

- [x] **Step 5: Commit**

```bash
git add src/ai-client.js tests/ai-client.test.js
git commit -m "feat(ai-client): add OpenCode Zen Go provider, model catalog fetch, and structured-output decisions"
```

---

## Task 9: Notifications Module

**Files:**
- Create: `src/notifications.js`
- Create: `tests/notifications.test.js`

- [x] **Step 1: Write the failing tests**

Create `tests/notifications.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest';
import { createChromeMock } from './_chrome-mock.js';

const chrome = createChromeMock();
// Add the minimal surface notifications.js uses.
chrome.notifications = {
  calls: [],
  create(id, opts) { this.calls.push({ id, opts }); return Promise.resolve(id); },
};
chrome.action = { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} };
globalThis.chrome = chrome;

const notif = await import('../src/notifications.js');

describe('notifications', () => {
  beforeEach(() => { chrome.notifications.calls = []; });

  it('notifyClosed fires a basic notification with the count', async () => {
    await notif.notifyClosed(5);
    expect(chrome.notifications.calls).toHaveLength(1);
    const call = chrome.notifications.calls[0];
    expect(call.opts.type).toBe('basic');
    expect(call.opts.title).toBe('AI Tab Manager');
    expect(call.opts.message).toMatch(/5/);
    expect(call.opts.iconUrl).toMatch(/icon-128\.png$/);
  });

  it('notifyWhitelisted fires a basic notification naming the host', async () => {
    await notif.notifyWhitelisted('github.com');
    const call = chrome.notifications.calls[0];
    expect(call.opts.message).toMatch(/github\.com/);
  });
});
```

- [x] **Step 2: Run, confirm red**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: missing `src/notifications.js`.

- [x] **Step 3: Implement notifications.js**

Create `src/notifications.js`:

```js
// Cleanup and whitelist confirmation notifications, plus badge updates.

const ICON = chrome.runtime.getURL('icons/icon-128.png');

export async function notifyClosed(count) {
  const message = `Closed ${count} tab${count === 1 ? '' : 's'} of inactivity.`;
  await chrome.notifications.create('aitm-cleanup', {
    type: 'basic',
    iconUrl: ICON,
    title: 'AI Tab Manager',
    message,
  });
}

export async function notifyWhitelisted(host) {
  await chrome.notifications.create('aitm-whitelist', {
    type: 'basic',
    iconUrl: ICON,
    title: 'AI Tab Manager',
    message: `Added ${host} to whitelist`,
  });
}

export async function setBadgeCount(text) {
  await chrome.action.setBadgeText({ text: String(text) });
  await chrome.action.setBadgeBackgroundColor({ color: '#1D4ED8' });
}

export async function clearBadge() {
  await chrome.action.setBadgeText({ text: '' });
}
```

- [x] **Step 4: Run, confirm green**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: all notification tests pass.

- [x] **Step 5: Commit**

```bash
git add src/notifications.js tests/notifications.test.js
git commit -m "feat(notifications): add cleanup, whitelist notifications and badge helpers"
```

---

## Task 10: Cleanup Engine

**Files:**
- Create: `src/cleanup-engine.js`
- Create: `tests/cleanup-engine.test.js`

This is the heart of the extension. It is a pure async function `runCleanup({ trigger })` that takes injected dependencies (so tests do not need a real `chrome`).

- [x] **Step 1: Write the failing tests**

Create `tests/cleanup-engine.test.js`:

```js
import { describe, it, expect, vi } from 'vitest';
import { runCleanup } from '../src/cleanup-engine.js';

function fakeChrome(tabs, windows = [], lastFocusedWindowId = null) {
  return {
    tabs: {
      async query() { return tabs; },
    },
    windows: {
      async getAll() { return windows; },
      async getLastFocused() { return { id: lastFocusedWindowId }; },
    },
    storage: { local: {
      data: {},
      async get(k) { return k == null ? { ...this.data } : (this.data[k] !== undefined ? { [k]: this.data[k] } : {}); },
      async set(o) { Object.assign(this.data, o); },
      async remove(k) { delete this.data[k]; },
    } },
  };
}

function makeTab(over = {}) {
  return {
    id: Math.floor(Math.random() * 1e6),
    title: 'T',
    url: 'https://example.com/x',
    active: false,
    pinned: false,
    audible: false,
    windowId: 1,
    ...over,
  };
}

describe('cleanup-engine.runCleanup', () => {
  it('returns no closure when autoCleanup is off and trigger is alarm', async () => {
    const chrome = fakeChrome([]);
    const storage = { settings: { autoCleanup: false, thresholdMinutes: 30, checkIntervalMinutes: 15, apiKey: '', model: '', whitelistHosts: [], blacklistHosts: [] }, tabActivity: {}, history: [] };
    chrome.storage.local.data = { settings: storage.settings };
    const result = await runCleanup({ trigger: 'alarm', chrome, storage: await import('../src/storage.js'), ai: { getAIDecisions: vi.fn() } });
    expect(result.closedCount).toBe(0);
  });

  it('excludes active, pinned, and audible tabs', async () => {
    const active = makeTab({ id: 1, active: true,  windowId: 1, lastActiveAt: 0 });
    const pinned = makeTab({ id: 2, pinned: true,  windowId: 1, lastActiveAt: 0 });
    const audible= makeTab({ id: 3, audible: true, windowId: 1, lastActiveAt: 0 });
    const old    = makeTab({ id: 4, windowId: 1, lastActiveAt: 0 });
    // Provide a 60-min-old inactive tab in the active tab's window
    const chrome = fakeChrome([active, pinned, audible, old], [{ id: 1, focused: true, type: 'normal' }], 1);
    chrome.storage.local.data = {
      settings: { autoCleanup: true, thresholdMinutes: 30, checkIntervalMinutes: 15, apiKey: '', model: '', whitelistHosts: [], blacklistHosts: [] },
      tabActivity: { 1: { lastActiveAt: Date.now(), title: '', url: '', hostname: 'example.com' },
                     2: { lastActiveAt: 0,        title: '', url: '', hostname: 'example.com' },
                     3: { lastActiveAt: 0,        title: '', url: '', hostname: 'example.com' },
                     4: { lastActiveAt: 0,        title: '', url: '', hostname: 'example.com' } },
    };
    const removed = [];
    chrome.tabs.remove = async (id) => { removed.push(id); };
    const aiGet = vi.fn().mockResolvedValue([]);
    const result = await runCleanup({ trigger: 'manual', chrome, storage: await import('../src/storage.js'), ai: { getAIDecisions: aiGet } });
    expect(removed).toEqual([4]);
    expect(result.closedCount).toBe(1);
  });

  it('blacklisted inactive tabs are auto-closed even if AI is not called', async () => {
    const active = makeTab({ id: 1, active: true,  windowId: 1 });
    const bad    = makeTab({ id: 2, url: 'https://ads.example.com/x', windowId: 1, lastActiveAt: 0 });
    const chrome = fakeChrome([active, bad], [{ id: 1, focused: true, type: 'normal' }], 1);
    chrome.storage.local.data = {
      settings: { autoCleanup: true, thresholdMinutes: 30, checkIntervalMinutes: 15, apiKey: '', model: '', whitelistHosts: [], blacklistHosts: ['ads.example.com'] },
      tabActivity: { 1: { lastActiveAt: Date.now(), title: '', url: '', hostname: 'example.com' },
                     2: { lastActiveAt: 0,        title: '', url: 'https://ads.example.com/x', hostname: 'ads.example.com' } },
    };
    const removed = [];
    chrome.tabs.remove = async (id) => { removed.push(id); };
    const aiGet = vi.fn();
    const result = await runCleanup({ trigger: 'alarm', chrome, storage: await import('../src/storage.js'), ai: { getAIDecisions: aiGet } });
    expect(removed).toEqual([2]);
    expect(aiGet).not.toHaveBeenCalled(); // no AI call needed
    expect(result.closedTabs[0].source).toBe('blacklist');
  });

  it('whitelisted hosts are never closed', async () => {
    const active = makeTab({ id: 1, active: true,  windowId: 1 });
    const wl     = makeTab({ id: 2, url: 'https://keep.example.com/x', windowId: 1 });
    const chrome = fakeChrome([active, wl], [{ id: 1, focused: true, type: 'normal' }], 1);
    chrome.storage.local.data = {
      settings: { autoCleanup: true, thresholdMinutes: 30, checkIntervalMinutes: 15, apiKey: '', model: '', whitelistHosts: ['keep.example.com'], blacklistHosts: [] },
      tabActivity: { 1: { lastActiveAt: Date.now(), title: '', url: '', hostname: 'example.com' },
                     2: { lastActiveAt: 0,        title: '', url: 'https://keep.example.com/x', hostname: 'keep.example.com' } },
    };
    const removed = [];
    chrome.tabs.remove = async (id) => { removed.push(id); };
    const result = await runCleanup({ trigger: 'alarm', chrome, storage: await import('../src/storage.js'), ai: { getAIDecisions: vi.fn() } });
    expect(removed).toEqual([]);
  });

  it('AI failure does not block blacklist closures', async () => {
    const active = makeTab({ id: 1, active: true,  windowId: 1 });
    const bad    = makeTab({ id: 2, url: 'https://ads.example.com/x', windowId: 1 });
    const good   = makeTab({ id: 3, url: 'https://other.com/x',       windowId: 1 });
    const chrome = fakeChrome([active, bad, good], [{ id: 1, focused: true, type: 'normal' }], 1);
    chrome.storage.local.data = {
      settings: { autoCleanup: true, thresholdMinutes: 30, checkIntervalMinutes: 15, apiKey: 'k', model: 'm', whitelistHosts: [], blacklistHosts: ['ads.example.com'] },
      tabActivity: { 1: { lastActiveAt: Date.now(), title: '', url: '', hostname: 'example.com' },
                     2: { lastActiveAt: 0,        title: '', url: 'https://ads.example.com/x', hostname: 'ads.example.com' },
                     3: { lastActiveAt: 0,        title: '', url: 'https://other.com/x',       hostname: 'other.com' } },
    };
    const removed = [];
    chrome.tabs.remove = async (id) => { removed.push(id); };
    const aiGet = vi.fn().mockRejectedValue(new Error('boom'));
    const fakeProvider = () => 'fake-model';
    const result = await runCleanup({
      trigger: 'alarm', chrome,
      storage: await import('../src/storage.js'),
      ai: { getAIDecisions: aiGet },
      createProvider: fakeProvider,
    });
    expect(removed).toEqual([2]); // only blacklist closed
    expect(result.closedCount).toBe(1);
  });

  it('keeps at least one tab open (last-tab safety)', async () => {
    const t = makeTab({ id: 1, windowId: 1 });
    const chrome = fakeChrome([t], [{ id: 1, focused: true, type: 'normal' }], 1);
    chrome.storage.local.data = {
      settings: { autoCleanup: true, thresholdMinutes: 30, checkIntervalMinutes: 15, apiKey: '', model: '', whitelistHosts: [], blacklistHosts: ['example.com'] },
      tabActivity: { 1: { lastActiveAt: 0, title: '', url: 'https://example.com/x', hostname: 'example.com' } },
    };
    const removed = [];
    chrome.tabs.remove = async (id) => { removed.push(id); };
    const result = await runCleanup({ trigger: 'alarm', chrome, storage: await import('../src/storage.js'), ai: { getAIDecisions: vi.fn() } });
    expect(removed).toEqual([]);
    expect(result.closedCount).toBe(0);
  });
});
```

- [x] **Step 2: Run, confirm red**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: missing `src/cleanup-engine.js`.

- [x] **Step 3: Implement cleanup-engine.js**

Create `src/cleanup-engine.js`:

```js
// Pure cleanup pipeline. All chrome.* and storage.* access is injected so
// the function is fully unit-testable in Node.

import { matchHost } from './domain-rules.js';
import { getSettings, getAllTabActivity, appendSession } from './storage.js';

const MS_PER_MINUTE = 60_000;
const NORMAL_WINDOW_TYPES = new Set(['normal']);

/**
 * Run one cleanup pass. Returns a result object describing what happened.
 *
 * @param {Object} params
 * @param {'alarm'|'manual'} params.trigger
 * @param {Object} params.chrome   chrome.* shim (testable)
 * @param {Object} params.storage  storage module (testable)
 * @param {Object} params.ai       { getAIDecisions, createProvider }
 * @returns {Promise<{closedCount:number, closedTabs:Array, activeTab:any, activeWindowId:number|null}>}
 */
export async function runCleanup({ trigger, chrome, storage, ai }) {
  const settings = await storage.getSettings();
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
  const missingSeedIds = await seedMissing(allTabs, storage);
  const activity = await storage.getAllTabActivity();
  const now = Date.now();

  // Candidates: inactive for >= threshold, not active, not pinned, not audible.
  const candidates = [];
  for (const tab of allTabs) {
    if (tab.id == null) continue;
    if (activeTabIds.has(tab.id)) continue;
    if (tab.pinned) continue;
    if (tab.audible) continue;
    if (missingSeedIds.includes(tab.id)) continue; // newly seeded
    const rec = activity[tab.id];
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

  // Persist a session only if something closed (or blacklist did and AI was unavailable).
  const closedTabs = toClose.map(c => ({
    tabId: c.tab.id,
    title: c.tab.title ?? '',
    url: c.tab.url ?? '',
    reason: c.reason,
    source: c.source,
  }));

  if (closedTabs.length > 0) {
    await storage.appendSession({
      timestamp: Date.now(),
      activeTab: activeTab ? { title: activeTab.title ?? '', url: activeTab.url ?? '', hostname: safeHost(activeTab.url) } : null,
      activeWindowId,
      closedCount: closedTabs.length,
      closedTabs,
    });
  }

  return { closedCount: closedTabs.length, closedTabs, activeTab, activeWindowId };
}

function pickActiveTab(allTabs, activeWindowId) {
  const inWindow = allTabs.find(t => t.active && t.windowId === activeWindowId);
  if (inWindow) return inWindow;
  return allTabs.find(t => t.active) ?? null;
}

function safeHost(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

async function seedMissing(allTabs, storage) {
  const activity = await storage.getAllTabActivity();
  const now = Date.now();
  const seeded = [];
  for (const tab of allTabs) {
    if (tab.id == null) continue;
    if (activity[tab.id]) continue;
    activity[tab.id] = {
      lastActiveAt: now,
      title: tab.title ?? '',
      url: tab.url ?? '',
      hostname: safeHost(tab.url),
    };
    seeded.push(tab.id);
  }
  if (seeded.length) {
    // Persist via the injected chrome shim (same pattern as tab-state.js).
    await chrome.storage.local.set({ tabActivity: activity });
  }
  return seeded;
}
```

- [x] **Step 4: Run, confirm green**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: all cleanup-engine tests pass.

- [x] **Step 5: Commit**

```bash
git add src/cleanup-engine.js tests/cleanup-engine.test.js
git commit -m "feat(cleanup-engine): candidate selection, exclusion rules, last-tab safety, AI + blacklist merge"
```

---

## Task 11: Background Service Worker

**Files:**
- Create: `src/background.js`

`background.js` wires events to the modules. No global state, no business logic — pure orchestration.

- [x] **Step 1: Write the file**

Create `src/background.js`:

```js
// Service worker: registers listeners synchronously, then orchestrates
// cleanup and tab-activity updates. No state lives in this file.

import * as storage from './storage.js';
import * as tabState from './tab-state.js';
import * as ai from './ai-client.js';
import * as cleanup from './cleanup-engine.js';
import * as notif from './notifications.js';

const ALARM_CLEANUP = 'aitm-cleanup';
const ALARM_BADGE_CLEAR = 'aitm-badge-clear';
const BADGE_CLEAR_DELAY_MIN = 1;

// ---- One-time setup ----
chrome.runtime.onInstalled.addListener(async () => {
  await storage.getSettings(); // ensures defaults exist
  await chrome.alarms.create(ALARM_CLEANUP, { periodInMinutes: 15 });
  await ensureContextMenu();
  await scheduleCleanupAlarm();
});

chrome.runtime.onStartup.addListener(async () => {
  await scheduleCleanupAlarm();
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
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await tabState.recordActivity(tabId);
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.title != null || changeInfo.url != null || changeInfo.status === 'complete') {
    await tabState.refreshMetadata({ id: tabId, title: tab.title, url: tab.active ? tab.url : (changeInfo.url ?? tab.url) });
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const all = await storage.getAllTabActivity();
  delete all[tabId];
  await chrome.storage.local.set({ tabActivity: all });
});

// ---- Popup messages ----
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'get-status': {
          const settings = await storage.getSettings();
          const history  = await storage.getAllSessions();
          return sendResponse({ ok: true, settings, history });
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
async function runAndReport(trigger) {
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
```

- [x] **Step 2: Rebuild and confirm dist/ contains an updated background.js**

```bash
pwsh -NoLogo -Command "pnpm run build"
```

Expected: esbuild reports rebuilding. `dist/background.js` exists and references the imported modules.

- [x] **Step 3: Commit**

```bash
git add src/background.js
git commit -m "feat(background): wire alarms, command, context menu, tab events, popup messages"
```

---

## Task 12: Popup UI (HTML + CSS + JS)

**Files:**
- Modify: `src/popup.html`
- Modify: `src/popup.css`
- Create: `src/popup.js`

- [x] **Step 1: Replace popup.html**

Overwrite `src/popup.html`:

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>AI Tab Manager</title>
  <link rel="stylesheet" href="popup.css">
</head>
<body>
  <header class="tabs" role="tablist">
    <button class="tab" data-tab="settings" role="tab" aria-selected="true">Settings</button>
    <button class="tab" data-tab="status"   role="tab" aria-selected="false">Status</button>
    <button class="tab" data-tab="history"  role="tab" aria-selected="false">History</button>
  </header>

  <main>
    <section data-panel="settings" class="panel" hidden>
      <label>Threshold (minutes)
        <input id="threshold" type="number" min="1" step="1">
      </label>
      <label>Check interval (minutes)
        <input id="interval" type="number" min="1" step="1">
      </label>
      <label class="row">
        <input id="auto" type="checkbox"> Auto-cleanup
      </label>
      <label>API key
        <input id="apiKey" type="password" autocomplete="off">
      </label>
      <p class="muted">Provider: opencode.ai</p>
      <label>Model
        <select id="model"></select>
      </label>
      <div class="row">
        <button id="refreshModels" class="ghost">Refresh Models</button>
      </div>
      <label>Whitelist hosts (one per line)
        <textarea id="whitelist" rows="4"></textarea>
      </label>
      <label>Blacklist hosts (one per line)
        <textarea id="blacklist" rows="4"></textarea>
      </label>
      <div id="settingsStatus" class="muted" aria-live="polite"></div>
      <button id="save" class="primary">Save</button>
    </section>

    <section data-panel="status" class="panel" hidden>
      <label class="row">
        <input id="autoStatus" type="checkbox"> Auto-cleanup
      </label>
      <p id="nextCheck" class="muted"></p>
      <p id="lastCleanup" class="muted"></p>
      <p class="muted">Shortcut: Ctrl+Shift+K runs a manual cleanup.</p>
      <button id="runNow" class="primary">Manual Clean Up Now</button>
    </section>

    <section data-panel="history" class="panel" hidden>
      <div class="row space">
        <strong>Last 100 sessions</strong>
        <button id="clearHistory" class="ghost">Clear History</button>
      </div>
      <ol id="historyList" class="history"></ol>
    </section>
  </main>

  <script type="module" src="popup.js"></script>
</body>
</html>
```

- [x] **Step 2: Replace popup.css**

Overwrite `src/popup.css`:

```css
* { box-sizing: border-box; }
body {
  font: 13px/1.4 system-ui, sans-serif;
  margin: 0;
  min-width: 320px;
  background: #fff;
  color: #111;
}
.tabs {
  display: flex;
  border-bottom: 1px solid #e5e7eb;
}
.tabs .tab {
  flex: 1;
  background: none;
  border: 0;
  padding: 10px 8px;
  font: inherit;
  cursor: pointer;
  color: #555;
  border-bottom: 2px solid transparent;
}
.tabs .tab[aria-selected="true"] {
  color: #1d4ed8;
  border-bottom-color: #1d4ed8;
}
main { padding: 12px; }
.panel label { display: block; margin-bottom: 10px; font-weight: 500; }
.panel input[type="number"],
.panel input[type="password"],
.panel select,
.panel textarea {
  display: block;
  width: 100%;
  margin-top: 4px;
  padding: 6px 8px;
  font: inherit;
  border: 1px solid #d1d5db;
  border-radius: 4px;
}
.panel .row { display: flex; align-items: center; gap: 8px; }
.panel .row.space { justify-content: space-between; }
.muted { color: #6b7280; font-size: 12px; }
button { font: inherit; padding: 6px 10px; border-radius: 4px; border: 1px solid #1d4ed8; background: #fff; color: #1d4ed8; cursor: pointer; }
button.primary { background: #1d4ed8; color: #fff; }
button.ghost { background: #fff; color: #1d4ed8; }
.history { padding-left: 18px; max-height: 360px; overflow: auto; }
.history li { margin-bottom: 8px; }
.history details { margin-top: 4px; }
```

- [x] **Step 3: Write popup.js**

Overwrite `src/popup.js`:

```js
// Popup logic. Reads/writes through the service worker via chrome.runtime.sendMessage.

const send = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));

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
  const { settings, history } = await send({ type: 'get-status' });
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
  const { history } = await send({ type: 'get-status' });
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
        cli.innerHTML = `<div>${escapeHtml(c.title || '(no title)')}</div><div class="muted">${escapeHtml(c.url)}</div><div class="muted">[${c.source}] ${escapeHtml(c.reason)}</div>`;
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
```

- [x] **Step 4: Rebuild and inspect dist/**

```bash
pwsh -NoLogo -Command "pnpm run build"
```

Expected: `dist/popup.html`, `dist/popup.css`, `dist/popup.js` are updated.

- [x] **Step 5: Commit**

```bash
git add src/popup.html src/popup.css src/popup.js
git commit -m "feat(popup): settings, status, and history tabs with message-passing to background"
```

---

## Task 13: Chrome Web Store Metadata

**Files:**
- Create: `CHROMEWEBSTORE.md`

This file is the single source of truth for store listing copy, permission justifications, and privacy disclosures. We do not publish yet — the user owns that step. The file is committed so the justifications are reviewable and re-usable.

- [x] **Step 1: Write the file**

Create `CHROMEWEBSTORE.md`:

```markdown
# AI Tab Manager — Chrome Web Store Listing

> Single source of truth for store metadata, permission justifications, and privacy disclosures. Update this file every time the manifest, host_permissions, or data handling change.

## Identity
- **Name:** AI Tab Manager
- **Version:** 0.1.0
- **Category:** Productivity
- **Language:** English

## Short Description (≤132 chars)
Closes inactive browser tabs by comparing them to your active tab using an AI model you configure.

## Detailed Description
AI Tab Manager keeps your browser tidy by closing tabs that you are unlikely to return to.

How it works:
- After a configurable inactivity threshold, the extension asks an AI model (OpenCode Zen Go) to compare your currently active tab with each inactive candidate tab.
- The model returns a small set of tabs to close, each with a short reason. You can review the reasons in the popup's History tab.
- Hostnames you add to the whitelist are never closed. Hostnames in the blacklist are closed automatically once they are inactive long enough.
- Press Ctrl+Shift+K to run a manual cleanup at any time.

Privacy:
- Only tab metadata is sent to the AI endpoint: the tab title, URL, hostname, and how long it has been inactive. Page content, cookies, form data, and screenshots are never read or transmitted.
- Your API key stays in your browser's local extension storage. There is no analytics, no telemetry, and no remote logging by this extension.

## Permissions Justifications
- **tabs** — read tab metadata (title, URL, hostname, active/pinned/audible state) and close approved tabs.
- **storage** — persist settings, model catalog, tab activity, and cleanup history in `chrome.storage.local`.
- **alarms** — schedule periodic cleanups and delayed badge clearing. We do not use `setTimeout`/`setInterval` because they are not reliable in a service worker.
- **notifications** — show informational notifications when a cleanup runs and when a host is added to the whitelist.
- **contextMenus** — provide a "Keep this tab (add host to whitelist)" item on the page right-click menu.
- **host_permissions: https://opencode.ai/*** — call the fixed OpenCode Zen Go API endpoints for chat completions and the model catalog. The extension is locked to this host in v1.

## Privacy & Data Use
- Data sent off-device: tab title, URL, hostname, and inactivity age, sent to the user-configured `https://opencode.ai/zen/go/v1` endpoint.
- Data stored locally: settings (including the user's API key), tab activity timestamps, model catalog cache, cleanup history (newest 100 sessions).
- Data NOT collected: page content, cookies, form data, screenshots, browsing history beyond the tab metadata above, analytics, telemetry.

## Version History
- **0.1.0** — Initial implementation: settings, status, and history popup; scheduled and manual cleanup; whitelist and blacklist; structured-output AI decisions; OpenCode Zen Go provider.

## Assets Checklist
- Icons: 16, 48, 128 px (committed under `src/icons/`, copied to `dist/icons/` by the build).
- Screenshots: TODO before submission.
```

- [x] **Step 2: Commit**

```bash
git add CHROMEWEBSTORE.md
git commit -m "docs: add CHROMEWEBSTORE.md with listing copy and permission justifications"
```

---

## Task 14: Build, Smoke Test, and .gitignore

**Files:**
- Create: `.gitignore`
- Modify: (none — verify dist/ exists)

- [x] **Step 1: Add .gitignore**

Create `.gitignore`:

```
node_modules/
dist/
.DS_Store
*.log
```

- [x] **Step 2: Rebuild from a clean dist**

```bash
pwsh -NoLogo -Command "Remove-Item -Recurse -Force dist; pnpm run build"
```

Expected: esbuild creates a fresh `dist/` with `manifest.json`, `background.js`, `popup.js`, `popup.html`, `popup.css`, and `icons/`.

- [x] **Step 3: Run all tests**

```bash
pwsh -NoLogo -Command "pnpm test"
```

Expected: all suites pass.

- [ ] **Step 4: Manual smoke test checklist (load unpacked)** — *requires user action in a real Chrome browser*

> The following cannot be automated by a script in this environment. The implementer (or reviewer) must do it in a Chrome browser.

1. Open `chrome://extensions/`, enable Developer mode, click "Load unpacked", select the `dist/` directory.
2. Confirm the extension loads with no manifest errors and the action icon shows in the toolbar.
3. Open the popup. Settings tab should be visible. Save defaults without an API key → popup should report a non-fatal save.
4. Open several tabs (e.g., `https://example.com`, `https://github.com`, `https://example.org`). Add `example.com` to the whitelist, `example.org` to the blacklist. Save.
5. Click "Refresh Models" with a valid API key → dropdown should populate. If it fails, the popup should display the error.
6. Set the threshold to 1 minute. Wait 2 minutes, then click "Manual Clean Up Now" (or press Ctrl+Shift+K). Expect: blacklist tab closes, whitelist tab remains, AI decisions applied to remaining candidates, history entry written.
7. Confirm a `chrome.notifications` basic notification appears (if Chrome notifications are allowed for the extension) and the action badge shows the count for ~1 minute, then clears.
8. Right-click on any page, choose "Keep this tab (add host to whitelist)". Confirm the host is added to the whitelist and a confirmation notification fires.
9. Open DevTools for the service worker (chrome://extensions → service worker link). Confirm no uncaught errors during the cleanup run.

- [x] **Step 5: Commit**

No commit needed — `.gitignore` was already created and committed in the baseline (`305cf1d chore: initial project baseline`).

---

## Spec Coverage Self-Review

Cross-checking this plan against `docs/superpowers/specs/2026-06-11-ai-tab-manager-design.md`:

- **Build & packaging** (dist/, manifest copy, icons copy, esbuild) — Task 4.
- **Service worker responsibilities (alarms, activity, exclusion rules, AI call, close, history, notifications, context menu, commands)** — Task 11.
- **Multi-window rule (active tabs excluded; baseline is last-focused normal window)** — Task 10 (cleanup-engine).
- **Internal modules (storage, tab-state, cleanup-engine, ai-client, domain-rules, notifications, background)** — Tasks 5–11.
- **Popup UI (Settings, Status, History tabs with all listed fields)** — Task 12.
- **AI decision engine (AI SDK + OpenAI-compatible provider + structured output)** — Task 8.
- **Context menu & notifications** — Task 11 (context menu) + Task 9 (notifications).
- **State management shapes (Settings, TabActivity, ModelCatalog, CleanupSession)** — Task 5 (storage) and Task 10 (cleanup history).
- **Tab activity rules (onActivated updates, onUpdated refreshes metadata without resetting timestamp, seed missing)** — Task 7.
- **Cleanup algorithm (15 steps from the spec)** — Task 10.
- **AI input/output types and failure boundary** — Task 8.
- **Hostname normalization and suffix matching with examples** — Task 6 (tests pin all spec examples).
- **Exclusion order** — Task 10.
- **Fixed provider, live model catalog, notification icon path** — Task 3 (manifest host permission + icon), Task 8 (catalog), Task 9 (icon URL).
- **Manifest, permissions, command** — Task 3.
- **Error handling rows** — Task 10 (last-tab safety, AI failure, blacklist continues; Task 8 covers missing key + schema failure; Task 12 popup surfaces refresh errors; Task 7 ignores invalid hostnames).
- **Testing strategy (each row in the spec's table)** — Tasks 2, 5, 6, 7, 8, 9, 10 cover the listed unit tests.
- **Security & privacy** — Manifest permissions are minimal and scoped to `https://opencode.ai/*`; API key in `chrome.storage.local`; only metadata sent (see Task 8 prompt builder).
- **CHROMEWEBSTORE.md** — Task 13.
