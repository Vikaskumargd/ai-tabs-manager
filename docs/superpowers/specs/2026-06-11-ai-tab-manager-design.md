# AI Tab Manager — Chrome Extension Design Spec

**Date:** 2026-06-11
**Status:** Revised after review
**Approach:** Metadata-only AI matching using AI SDK + OpenAI-compatible provider (no page content access)

---

## Purpose

A Chrome extension that automatically closes inactive tabs using AI-driven relevance analysis.
The extension only uses tab metadata: title, URL, hostname, and inactivity age. It never reads page DOM content.

The AI compares the currently active tab with inactive candidate tabs and recommends which inactive tabs to close. Tabs in the blacklist are closed automatically once they are inactive long enough. Tabs in the whitelist are never closed.

---

## Final Design Decisions

- **Extension type:** Chrome extension, Manifest V3 only
- **AI integration:** Use the `ai` package with an OpenAI-compatible provider package during implementation
- **Provider endpoint:** Fixed provider base URL: `https://opencode.ai/zen/go/v1`
- **Chat completions endpoint:** `https://opencode.ai/zen/go/v1/chat/completions`
- **Model catalog endpoint:** `https://opencode.ai/zen/go/v1/models`
- **Model selection:** User chooses from the live model list fetched from the provider
- **Build workflow:** Add a lightweight JS bundle step so npm packages can be used in the extension
- **Privacy boundary:** Only tab metadata is sent to the AI endpoint; no page content, cookies, or DOM data

---

## Architecture

### 1. Build & Packaging

Because the extension will use npm packages (`ai` and an OpenAI-compatible provider package), the project will use a small build step.

**Build design:**
- Source files live in `src/`
- Bundled extension output lives in `dist/`
- A lightweight bundler packages the service worker and popup scripts for MV3
- Static files such as HTML, CSS, and icons are copied to `dist/`
- `manifest.json` is also emitted into `dist/` so all runtime paths are relative to the loaded extension root
- Chrome loads the unpacked extension from `dist/`

**Why this is included in the design:**
Without bundling, importing npm packages directly into the extension would be unreliable. Adding a minimal build step increases setup slightly but reduces implementation risk and makes AI SDK usage straightforward.

### 2. Service Worker (Background Entry Point)

The service worker is the orchestration layer. It does not keep state in globals.

**Responsibilities:**
- Register all listeners synchronously at top level
- Track tab activity timestamps
- Maintain normalized tab metadata in storage
- Run scheduled cleanup via `chrome.alarms`
- Run manual cleanup on command or popup request
- Resolve multi-window cleanup scope and the AI comparison baseline
- Apply exclusion rules
- Call the AI decision engine for AI-eligible tabs
- Close approved tabs
- Persist session history
- Show notifications and temporary badge updates
- Handle context menu actions

**Important lifecycle rules:**
- No state in global variables
- Use `chrome.storage.local` for persistent data
- Use `chrome.alarms` for both scheduled cleanup and short badge-clear follow-up work
- Read settings fresh on each cleanup run

### 3. Multi-Window Rule

Cleanup spans all **normal browser windows**.

- Every active tab in every normal window is always excluded from closure
- Pinned and audible tabs are also excluded regardless of window
- The AI comparison baseline is the active tab in the **last focused normal window**
- Inactive candidate tabs may come from any normal window
- Non-normal windows such as devtools, app, or popup windows are ignored

This keeps behavior predictable while still allowing a single cleanup pass across the browser.

### 4. Internal Modules

To keep the implementation plan focused and testable, the service worker logic is split into small modules:

- `storage.js` — read/write settings, tab activity, model catalog, and session history
- `tab-state.js` — normalize tab snapshots and update activity metadata
- `cleanup-engine.js` — candidate selection, exclusion rules, last-tab safety, and execution flow
- `ai-client.js` — provider setup, model-list fetch, and AI decision requests
- `domain-rules.js` — hostname normalization and whitelist/blacklist matching
- `notifications.js` — cleanup and confirmation notifications, badge updates
- `background.js` — event wiring and orchestration only

### 5. Popup UI

A single popup with three tabs:

#### Settings Tab
- Inactivity threshold in minutes
- Cleanup check interval in minutes
- Auto-cleanup toggle
- API key input (password field)
- Read-only provider label showing `opencode.ai`
- Model dropdown populated from the live `/models` endpoint
- Refresh Models button
- Whitelist hostnames textarea
- Blacklist hostnames textarea
- Save button

#### Status Tab
- Auto-cleanup quick toggle
- “Next check in: X minutes” summary
- “Last cleanup: closed N tabs at TIME” summary
- “Manual Clean Up Now” button
- Keyboard shortcut hint: `Ctrl+Shift+K` runs manual cleanup

#### History Tab
- Newest-first cleanup sessions
- Each session shows timestamp and number of closed tabs
- Expandable list of closed tabs with title, URL, and reason
- Clear History button

### 6. AI Decision Engine

The AI decision engine uses the AI SDK instead of manual fetch/parsing logic.

**Implementation intent:**
- Use `generateText()` from `ai`
- Use an OpenAI-compatible provider package configured with base URL `https://opencode.ai/zen/go/v1`
- Use schema-validated structured output instead of asking for raw JSON text
- The structured output is an array of decisions: `{ tabId, reason }`

**Why structured output matters:**
This removes brittle manual JSON parsing and gives the implementation a clear validation boundary.

### 7. Context Menu & Notifications

**Context menu:**
- Right-click page context only
- Item: `Keep this tab (add host to whitelist)`
- Action: add the clicked tab’s hostname to the whitelist if not already present
- Feedback: show a confirmation notification such as `Added github.com to whitelist`

**Cleanup notifications:**
- Shown only when one or more tabs were closed
- Informational only
- Example: `AI Tab Manager: Closed 5 tabs`

**Badge behavior:**
- Show count of closed tabs temporarily after cleanup
- Clear the badge via a short follow-up alarm, not `setTimeout`

---

## State Management

All persistent state is stored in `chrome.storage.local`.

### Settings

```ts
interface Settings {
  thresholdMinutes: number;
  checkIntervalMinutes: number;
  autoCleanup: boolean;
  apiKey: string;
  model: string;
  whitelistHosts: string[];
  blacklistHosts: string[];
}
```

### Tab Activity

```ts
interface TabActivityRecord {
  lastActiveAt: number;
  title: string;
  url: string;
  hostname: string;
}

type TabActivity = Record<number, TabActivityRecord>;
```

### Model Catalog Cache

```ts
interface ModelCatalog {
  models: string[];
  fetchedAt: number;
}
```

### Cleanup History

```ts
interface ClosedTabRecord {
  tabId: number;
  title: string;
  url: string;
  reason: string;
  source: 'ai' | 'blacklist';
}

interface CleanupSession {
  timestamp: number;
  activeTab: { title: string; url: string; hostname: string } | null;
  activeWindowId: number | null;
  closedCount: number;
  closedTabs: ClosedTabRecord[];
}
```

**Retention:**
- Keep the newest 100 cleanup sessions
- Drop the oldest sessions when the limit is exceeded

---

## Tab Activity Rules

### Activity Tracking

- `chrome.tabs.onActivated` updates `lastActiveAt` for the newly active tab
- `chrome.tabs.onUpdated` updates stored title, URL, and hostname metadata, but does **not** count as user activity by itself
- When the extension first sees a tab with no activity record, it seeds that record with the current timestamp

### Missing Activity Record Rule

This is the explicit rule for install/reload/browser restart cases:

- If a tab has no `lastActiveAt` record during a cleanup run, the extension writes a fresh record using `Date.now()` and excludes that tab from closure during that same run
- The tab only becomes eligible after it exceeds the configured inactivity threshold on a later run

This avoids accidentally closing long-open tabs immediately after extension install or service worker restart.

---

## Cleanup Algorithm

1. Read settings from `chrome.storage.local`
2. If `autoCleanup` is false and the trigger is an alarm, stop
3. Query all tabs with `chrome.tabs.query({})`
4. Determine all active tabs in normal windows and identify the active tab in the last focused normal window as the AI baseline
5. Seed missing `tabActivity` records and exclude newly seeded tabs from this run
6. Build the inactive candidate list using `thresholdMinutes`
7. Apply exclusion rules in order
8. Add blacklist-matched inactive tabs directly to the close set
9. Send remaining AI-eligible tabs to the AI decision engine
10. If the AI call fails, keep AI-eligible tabs open but still continue with blacklist closures
11. Merge blacklist closures and AI-approved closures
12. Apply last-tab safety: never close the final remaining browser tab
13. Close tabs with `chrome.tabs.remove()`
14. Persist a cleanup session if any tabs were closed
15. Show a cleanup notification and temporary badge count if any tabs were closed

---

## AI Request Design

### AI Input

```ts
interface AITabInput {
  tabId: number;
  title: string;
  url: string;
  hostname: string;
  minutesSinceActive: number;
}

interface AIPromptInput {
  activeTab: {
    title: string;
    url: string;
    hostname: string;
  } | null;
  inactiveTabs: AITabInput[];
}
```

### AI Output

```ts
interface AIDecision {
  tabId: number;
  reason: string;
}
```

### Prompt Intent

The prompt instructs the model to:
- compare inactive tabs to the current active tab context
- prefer keeping tabs related to the current task, research, or project
- prefer closing old distractions or clearly unrelated tabs
- consider inactivity age as an additional signal
- return only structured decisions for tabs that should be closed

### Failure Boundary

- AI output that fails schema validation is treated as an AI failure
- AI failure does **not** block blacklist closures
- AI failure creates no cleanup history session unless tabs were still closed via blacklist

---

## Whitelist / Blacklist Matching

The extension uses **hostname suffix matching**, not “registered domain” heuristics.

### Normalization

For both user-entered rules and tab URLs:
- lowercase the hostname
- strip scheme, path, port, query, and fragment
- ignore empty or invalid values

### Match Rule

A configured rule matches a tab if either:
- `tabHostname === ruleHostname`, or
- `tabHostname.endsWith('.' + ruleHostname)`

### Examples

- Rule `github.com` matches:
  - `github.com`
  - `www.github.com`
  - `api.github.com`
- Rule `mail.google.com` matches:
  - `mail.google.com`
  - `foo.mail.google.com`
- Rule `google.com` does **not** match `notgoogle.com`

This rule is simple, explicit, and implementable without public-suffix logic.

---

## Exclusion Rules

Exclusions are applied in this order:

1. **Any active tab in a normal window** — never close
2. **Pinned tabs** — never close
3. **Audible tabs** — never close
4. **Whitelisted hosts** — never close
5. **Blacklisted hosts** — close automatically once inactive long enough
6. **Last-tab safety** — never close the final remaining tab

---

## Provider & Model Behavior

### Fixed Provider

The first version of the extension is locked to the OpenCode Zen Go OpenAI-compatible endpoint:
- Base URL: `https://opencode.ai/zen/go/v1`
- Host permission: `https://opencode.ai/*`
- Notification icon path uses the emitted extension asset `icons/icon-128.png`, which must exist in `dist/`

This removes the permission ambiguity from the original draft and keeps the first implementation focused.

### Live Model Catalog

- The popup fetches the full model list from `https://opencode.ai/zen/go/v1/models`
- The fetched model IDs are cached in storage with `fetchedAt`
- The user picks one model from the refreshed list
- The extension does not hardcode a single model ID in the design

If model refresh fails, the popup keeps showing the last cached list if one exists.

---

## Manifest Requirements

```json
{
  "manifest_version": 3,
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
    "default_popup": "popup.html"
  },
  "commands": {
    "manual-cleanup": {
      "suggested_key": {
        "default": "Ctrl+Shift+K"
      },
      "description": "Run AI tab cleanup now"
    }
  }
}
```

### Permission Justifications

- `tabs`: read tab metadata and close approved tabs
- `storage`: persist settings, model catalog, activity state, and history
- `alarms`: scheduled cleanup and delayed badge clearing
- `notifications`: cleanup and whitelist confirmation feedback
- `contextMenus`: add the whitelist shortcut on page right-click
- `host_permissions`: call the fixed OpenCode Zen Go API endpoints
- Notification icon files must exist as real emitted assets in `dist/icons/`

---

## Error Handling

| Scenario | Behavior |
|----------|----------|
| API key missing | Skip AI-based cleanup, continue blacklist closures only, and show settings guidance notification |
| Model not selected | Skip AI-based cleanup, continue blacklist closures only, and show settings guidance notification |
| Model catalog refresh fails | Keep cached model list if available; otherwise show error in popup |
| AI request fails (timeout, 401, 429, 500) | Log error, skip AI-based closures, continue blacklist closures only |
| AI output fails schema validation | Treat as AI failure; skip AI-based closures |
| No inactive tabs after filtering | Silent skip |
| All inactive tabs excluded | Silent skip |
| Tab already closed externally | Catch error and continue |
| Closing would leave zero tabs | Keep one tab open and close the rest of the approved set |
| Invalid whitelist/blacklist entry | Ignore invalid entry during normalization |

---

## Testing Strategy

| Test | Approach |
|------|----------|
| Activity tracking | Unit test `onActivated` updates `lastActiveAt` |
| Metadata refresh | Unit test `onUpdated` refreshes title/URL/hostname without changing `lastActiveAt` |
| Missing activity seed | Unit test tabs with no record are seeded and excluded that run |
| Inactivity filter | Unit test candidate selection by age |
| Whitelist matching | Unit test hostname suffix matching |
| Blacklist matching | Unit test inactive blacklist tabs are auto-closed |
| AI structured output | Unit test valid structured decisions are accepted |
| AI failure fallback | Unit test blacklist tabs still close when AI fails |
| Last-tab safety | Unit test final remaining tab is preserved |
| History persistence | Unit test newest 100 sessions retained |
| Model catalog refresh | Unit test `/models` results cached correctly |
| Notification flow | Unit test cleanup and whitelist notifications |
| Badge clear alarm | Unit test badge is cleared through alarm flow |

---

## Security & Privacy

- API key is stored in `chrome.storage.local`
- Only tab metadata is sent to the AI endpoint:
  - title
  - URL
  - hostname
  - inactivity age
- No DOM content, page text, form data, cookies, or screenshots are read or transmitted
- No analytics or telemetry are included
- All non-AI data remains local to the extension

---

## File Structure

```text
ai-tab-manager/
├── manifest.json              # source manifest/template used by the build
├── package.json
├── pnpm-lock.yaml
├── build.mjs
├── src/
│   ├── background.js
│   ├── storage.js
│   ├── tab-state.js
│   ├── cleanup-engine.js
│   ├── ai-client.js
│   ├── domain-rules.js
│   ├── notifications.js
│   ├── popup.html
│   ├── popup.js
│   ├── popup.css
│   └── icons/
│       ├── icon-16.png
│       ├── icon-48.png
│       └── icon-128.png
├── dist/
│   ├── manifest.json
│   ├── background.js
│   ├── popup.html
│   ├── popup.js
│   ├── popup.css
│   └── icons/
├── docs/
│   └── superpowers/
│       └── specs/
│           └── 2026-06-11-ai-tab-manager-design.md
└── CHROMEWEBSTORE.md
```

---

## Open Questions (Now Resolved)

1. **AI endpoint strategy:** Fixed to OpenCode Zen Go for v1
2. **AI integration style:** AI SDK with lightweight build step
3. **Model choice:** User selects from the live `/models` response
4. **No-activity tabs:** Seed on first sight and exclude for that run
5. **AI failure behavior:** Blacklist closures still proceed
6. **Domain matching:** Explicit hostname suffix matching
7. **Whitelist context-menu feedback:** Notification, not page toast
8. **Last-session summary:** Closed-tab count only, not “kept M”
9. **Keyboard shortcut:** `Ctrl+Shift+K` triggers manual cleanup
