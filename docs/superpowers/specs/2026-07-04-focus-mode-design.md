# Focus Mode — Design Spec

**Date:** 2026-07-04
**Status:** Approved (brainstormed 2026-07-04)
**Author:** User + agent (brainstorming skill)

## Summary

Add a new **Focus Mode** to the AI Tab Manager extension. While enabled, the user provides a free-text description of what they are working on (the "focus goal"). Every tab opened *after* Focus Mode starts is, after a configurable delay (default 30 seconds), evaluated by the AI against the goal. Tabs judged **irrelevant** are closed automatically, with a Restore notification. Tabs judged **relevant** are kept. Focus Mode never opens tabs — it only keeps or closes the ones the user opens themselves. It runs as an open-ended toggle (no fixed duration), persists across browser/service-worker restarts, and is visibly active via the toolbar badge and a popup "hero" swap.

Existing tabs are **untouched** when Focus Mode starts — there is no initial sweep. The existing periodic inactive-tab cleanup runs independently and is not modified.

## Scope and non-goals

**In scope**
- Start/stop Focus Mode from the popup (free-text goal + configurable delay).
- Per-tab one-shot alarm: each newly-opened tab gets its own 30s (configurable) timer; the alarm fires once and evaluates that single tab.
- AI verdict per new tab using the focus goal as context.
- Close irrelevant tabs immediately, with one notification carrying a Restore button. Maintain a per-session closed-count.
- Persist the active focus session across service-worker/browser restarts; rebuild listeners on `onStartup`.
- Visibly active state: toolbar badge `F`, recolored action icon, popup hero swap to Focus Mode view.
- Focus sessions appended to the existing Closed Tabs History with `source: 'focus'`.

**Non-goals (explicitly excluded, per design decisions)**
- No initial sweep of already-open tabs when Focus Mode starts (existing tabs untouched).
- No proactive opening of tabs by the AI (keep/close only).
- No timed/pomodoro-style sessions — open-ended toggle only.
- No separate side panel surface — all UI lives within the existing popup.
- No changes to the existing `cleanup-engine.js` cleanup pipeline or its tests. The two features run independently in parallel.

## Decisions (from brainstorming)

| # | Decision | Rationale |
|---|----------|-----------|
| 1 | Scope: new tabs only on start; no initial sweep | Least disruptive entry into focus; existing context preserved. |
| 2 | Focus input: free-text goal ("what I'm working on") | Most flexible; mirrors describing a task to a coworker. |
| 3 | Timer: per-tab one-shot alarm, 30s default, configurable | Predictable — each new tab gets its own clock, independent of burst timing. |
| 4 | On AI close: close immediately + one notification with Restore action | Recoverable; matches existing notification pattern. |
| 5 | Auto-open: none — keep/close only | Predictable; no surprise tabs; zero risk of AI opening the wrong thing. |
| 6 | Lifecycle: open-ended toggle, persists across restarts | Simplest mental model; survives SW/browser crash. |
| 7 | UI: popup hero swap + toolbar badge `F` + recolored action icon | One glance tells you focus is on; no new surface. |

Additional clarification during design: **active tabs are not exempt** from AI evaluation. The AI is called for every eligible new tab whether or not the user is currently viewing it. The notification's Restore button is the safety net for the case where the AI closes the visibly-active tab.

## Architecture (Approach A — standalone module)

A new pure, dependency-injected `focus-mode.js` module owns the entire Focus Mode loop. It mirrors the conventions of `cleanup-engine.js` (ESM, async/await, injected `chrome`/`storage`/`ai`, no module-level mutable state, plain functions, unit-testable in Node). The existing cleanup feature is **not modified**; the two run in parallel on independent alarms.

### File changes

```
src/
├── focus-mode.js          NEW   — start/stop, evaluateTab, listener wiring helpers (pure, DI)
├── ai-client.js           EDIT  — add getFocusDecision({model, goal, tab}) (single-tab verdict)
├── storage.js             EDIT  — focus config in DEFAULT_SETTINGS; focusSession CRUD helpers
├── notifications.js       EDIT  — add notifyFocusClosed(title, notifId) w/ Restore button
├── background.js          EDIT  — wire onCreated + per-tab alarms + onMessage cases + onStartup rebuild + icon/badge swap
├── popup.html             EDIT  — Focus hero block + Focus Mode accordion
├── popup.css              EDIT  — focus hero variant styles, dot--focus
├── popup.js               EDIT  — focus message handlers, hero swap render, storage.onChanged live update
└── (tab-state.js, domain-rules.js, cleanup-engine.js UNCHANGED)

tests/
├── focus-mode.test.js     NEW
├── storage.test.js        EDIT  — focusSession CRUD cases
└── ai-client.test.js      EDIT  — getFocusDecision cases
```

### Runtime loop

```
User clicks "Start Focus" in popup (types goal, sets delaySeconds)
   → popup sends {type:'focus-start', payload:{goal, delaySeconds}}
   → background.focusMode.startFocus():
       save focusSession {active:true, goal, startedAt:now, delaySeconds, closedCount:0, pendingTabIds:[]}
       set badge "F" + amber bg, swap action icon to focus variant (data-URL via OffscreenCanvas)
       register chrome.tabs.onCreated listener (focus handle)
       (NO initial sweep — existing tabs untouched)

New tab opens anywhere
   → background onCreated({id, ...tab}) fires
       append tabId to focusSession.pendingTabIds
       chrome.alarms.create(`aitm-focus-${tabId}`, { delayInMinutes: delaySeconds/60 })  // one-shot

Per-tab alarm fires (name `aitm-focus-${tabId}`)
   → focus-mode.evaluateTab({tabId, chrome, storage, ai}):
       if focusSession null / not active         → bail (focus stopped while SW was down)
       if tabId not in focusSession.pendingTabIds → bail (already handled or tab closed)
       chrome.tabs.get(tabId):
         missing/gone                              → drop from pending, done
         if tab.pinned                             → KEEP (explicit user keep), no AI
         if tab.audible                            → KEEP (playing media), no AI
         if matchHost(hostname, whitelistHosts)    → KEEP, no AI
         if matchHost(hostname, blacklistHosts)    → CLOSE, no AI
         else                                      → call ai.getFocusDecision({model, goal, tab metadata})
                                                      (regardless of tab.active — active tabs ARE judged)
         AI verdict keep  → drop from pending, done
         AI verdict close → last-tab safety (never close the final tab in its window),
                            chrome.tabs.remove(tabId),
                            notifyFocusClosed(title, notifId) with Restore button,
                            focusSession.closedCount++
       drop tabId from pendingTabIds in all paths

User clicks "Stop Focus" (popup) — or context menu / keyboard command if added later
   → background.focusMode.stopFocus():
       // `chrome.alarms.clear(name)` accepts only an exact name — no wildcard.
       // Clear per-name for each pending tab; do NOT use clearAll() (would nuke the
       // existing cleanup alarm `aitm-cleanup`).
       for (const tabId of session.pendingTabIds) {
         await chrome.alarms.clear(`aitm-focus-${tabId}`);
       }
       remove the onCreated listener
       clear badge, restore default action icon
       append one summary session to history:
         { timestamp, activeTab:null, activeWindowId:null,
           closedCount: session.closedCount, closedTabs: [], source:'focus',
           goal, startedAt, endedAt: now }
       clearFocusSession()
```

### Service-worker ephemerality

No state lives in module variables. `focusSession` lives in `chrome.storage.local`. On `onStartup`, `background.js` reads `focusSession`; if `active`, it re-registers the onCreated listener, re-applies the badge + icon, and re-seeds one-shot alarms for any `pendingTabIds` whose alarm was lost. (`chrome.alarms` generally persist across SW restarts, so this is defensive.) If `focusSession` is `null` or `active:false`, any stray `aitm-focus-*` alarm fire is ignored.

### Reuse and non-duplication

Focus Mode reuses, unchanged:
- `storage.js` settings/history primitives and `appendSession` (focus summary sessions use the same history; individual closes are NOT appended as separate sessions — each close fires a Restore notification instead, and the per-session `closedTabs` array is left empty for the summary entry).
- `domain-rules.js` `matchHost`, `normalizeHostname` — whitelist/blacklist hard rules apply identically to Focus Mode.
- `ai-client.js` provider creation and model catalog — the user's existing apiKey/model selection is reused. Focus Mode requires both to be configured (see Validation).
- The badge + notification UI mechanisms in `notifications.js`.

The only deliberate duplication is a small last-tab-safety check scoped to a single window (`Math.max(0, tabsInWindow(tab.windowId) - 1)`), inlined into `focus-mode.js` rather than extracted, to keep `cleanup-engine.js` untouched (YAGNI — Approach A).

## Data model

### `focusSession` (in `chrome.storage.local`, under `settings.focusSession`)

```js
// DEFAULT_SETTINGS additions:
focusDelaySeconds: 30,
focusSession: null,   // active session object, or null when off
```

Active session shape:

```js
{
  active: true,
  goal: 'Debugging the auth flow in the payments service — need Stripe webhook docs and my local logs.',
  startedAt: 1719900000000,
  delaySeconds: 30,
  closedCount: 12,
  pendingTabIds: [101, 102, 105],   // tabs with a one-shot alarm outstanding right now
}
```

`pendingTabIds` is stored in chrome.storage (not module memory) because one-shot alarms can fire after a SW suspension/restart; the handler reads this set from storage to confirm the tab is still expected before doing AI work.

### New `storage.js` functions

```js
getFocusSession()            // returns settings.focusSession object or null
saveFocusSession(session)     // whole-session replace: saveFocusSession replaces settings.focusSession with session (caller builds full object)
updateFocusSession(patch)    // shallow merge into settings.focusSession: read-modify-write under one set call; no-op if session is null
clearFocusSession()           // sets settings.focusSession = null; preserves all other settings fields
```
Internally each reads/writes the existing `settings` key (no new storage key) — the session is a nested field of settings so it shares persistence and the existing settings-load helpers.

### History entry appended on stop

```js
{
  timestamp,
  activeTab: null,
  activeWindowId: null,
  closedCount: session.closedCount,
  closedTabs: [],            // empty by design: individual closes are surfaced via
                             // Restore notifications at close time, NOT duplicated here
  source: 'focus',
  goal: session.goal,
  startedAt: session.startedAt,
  endedAt: now,
}
```

`closedTabs: []` is intentionally empty — focus summary sessions record only the
aggregate `closedCount` (what the popup hero already showed live). The per-tab
detail for each close is delivered transiently via the Restore notification at the
moment of closure; it is not persisted to history. (The existing cleanup feature
populates `closedTabs` per session; focus does not, and the history renderer must
hide the nested tab list for `source:'focus'` rows.)

## AI integration — `getFocusDecision`

A new single-tab verdict function in `ai-client.js` (separate from the existing batched `getAIDecisions`).

```js
const FocusDecisionSchema = z.object({
  verdict: z.enum(['keep', 'close']),
  reason: z.string().min(1),
});

export async function getFocusDecision({ model, goal, tab }) {
  const { output } = await generateText({
    model,
    output: Output.object({ schema: FocusDecisionSchema }),
    prompt: buildFocusPrompt(goal, tab),
  });
  return { verdict: output.verdict, reason: output.reason };
}
```

Prompt (`buildFocusPrompt(goal, tab)`):

```
You help a user stay focused on a single task by deciding whether a
newly-opened browser tab is relevant to their current goal.

The user's current focus goal is:
"<goal text>"

A new tab was opened {delaySeconds} seconds ago and is still open.
Decide if it supports the focus goal.

Prefer to KEEP tabs that are directly useful for the goal: relevant
documentation, code repos, issue trackers, search results for the goal,
reference material, tools the goal requires.
Prefer to CLOSE tabs that are distractions, social media, unrelated
news/entertainment, or off-topic searches — even if the user is
currently looking at them.

Return a JSON object: { "verdict": "keep" | "close", "reason": "<brief>" }

New tab:
- title: <title>
- url: <url>
- hostname: <hostname>
- activeRightNow: <true|false>
```

`activeRightNow` is sent as context (so the AI knows it's the currently-visible tab) but the prompt explicitly instructs the AI to close off-topic tabs regardless of visibility, per the user's clarification that active tabs should be judged too.

**Privacy (unchanged from existing feature):** only tab metadata (title, url, hostname, activeRightNow) plus the goal text leave the browser. No page content is ever sent.

**Fail-safe:** if `getFocusDecision` throws (no apiKey/model configured, network error, schema-parse failure), `evaluateTab` logs the error and **KEEPS** the tab. We never close on an AI error. The tab is dropped from `pendingTabIds`; we do not retry. This matches the defensive posture of the existing `cleanup-engine.js` `catch` block.

### Validation in popup

- Empty goal → Start button disabled, hint: "Describe what you're working on first."
- No `apiKey` or no `model` configured → Start disabled, hint: "Configure AI Engine below first." Focus Mode requires AI to make judgments; blacklist/whitelist hard rules alone are not the feature the user asked for.
- Delay → numeric input, min 10s, max 300s, default pre-filled from `focusDelaySeconds`.

### Delay setting persistence (`focusDelaySeconds` vs. session `delaySeconds`)

`focusDelaySeconds` (in `DEFAULT_SETTINGS`) is the **persistent user preference**. The popup accordion's delay input is bound to it: changing the input and persisting it (the Start Focus flow calls `saveSettings({ focusDelaySeconds })` so the next open pre-fills with the last-used value — consistent with how the existing Cleanup section persists threshold/interval on Save). On `startFocus`, the session captures **a snapshot** of the current `focusDelaySeconds` into `focusSession.delaySeconds`, so changing the setting mid-session does NOT affect already-scheduled alarms (each one-shot alarm was created with a fixed `delayInMinutes` at open time). New tabs opened after the setting change use the new value because `startFocus`/`onCreated` re-read `focusDelaySeconds` from storage.

Net: input → persists to `focusDelaySeconds`; session stores a copy at start; mid-session setting changes apply only to subsequently-opened tabs, not retroactively.

## UI

### Popup hero swap

When `focusSession.active`, the existing status-hero block swaps to a Focus hero:

```
┌───────────────────────────────────┐  popup (360px, dark theme)
│ ●  AI Tab Manager                 │
├───────────────────────────────────┤
│        (pulse rings, recolored)   │
│           ●  FOCUSED              │  status dot turns amber (dot--focus)
│                                   │
│  Debugging auth flow in payments  │  goal text (truncated, 2 lines)
│  service — need Stripe webhook    │
│  docs and local logs.             │
│                                   │
│  Tabs closed this session: 12     │  live closedCount
│  Delay: 30s · 3 pending          │  delaySeconds + pendingTabIds.length
│                                   │
│  [   Stop Focus   ]               │  replaces "Clean Up Inactive Tabs Now"
└───────────────────────────────────┘
   …existing 3 accordions below, unchanged…
```

When focus is off, the existing hero and "Clean Up Inactive Tabs Now" button show unchanged. A new 4th accordion (collapsed by default, consistent with the existing accordion pattern) hosts the focus controls:

```
┌ ► Start Focus Mode                ┐  accordion
└───────────────────────────────────┘
   expands to:
    What are you working on?
    [textarea: "Debugging auth flow in payments service…"]
    Delay before auto-close (seconds): [30]
    [   Start Focus   ]
    (disabled if goal empty OR apiKey/model unset → shows hint inline)
```

### Re-render logic in popup.js

The popup already asks background for `get-status` on open. Extend that handler to also return `focusSession`. On render:
- `focusSession.active` → render Focus hero, hide the cleanup hero + Start controls, show Stop button.
- else → render the cleanup hero, hide Focus hero, show Start controls.

Live `closedCount` updates while the popup is open via a new **`chrome.storage.onChanged`** listener (the global event, NOT `chrome.storage.local.onChanged` which does not exist). It filters `changes.areaName === 'local'` and checks that `changes.settings` was modified (specifically the `focusSession` nested field) before re-rendering the hero. Listener is registered on popup open and removed on popup close to avoid leaks.

## Observability

### Toolbar visibility (background.js)

Three signals while Focus Mode is on:

1. **Badge text `F`** + amber background (`#F59E0B`) via `chrome.action.setBadgeText` / `setBadgeBackgroundColor`. Cleared on stop.
2. **Action icon swap** to a focus-colored variant via `chrome.action.setIcon`. Implemented with the data-URL technique (OffscreenCanvas tint of the existing `icon-128.png`), avoiding shipping a second PNG set — per the chrome-extensions skill's "iconUrl must reference a real file (or use a data URL)" rule. Cleared/restored on stop.
3. **Popup status dot** recolored via CSS class `dot--focus`.

On `onStartup`, if `focusSession.active`, re-apply badge + icon, re-register the onCreated listener, and defensively re-seed one-shot alarms for `pendingTabIds` whose alarms may have been lost.

### Restore notification

Per-close notification via `chrome.notifications.create` with `type: 'basic'` and `buttons: [{ title: 'Restore' }]`. Body: `Closed a tab not on-focus: "<title>"`. A `chrome.notifications.onButtonClicked` listener opens the stashed URL in a new active tab. **This listener MUST be registered synchronously at the top level of `background.js`** (alongside the existing `chrome.alarms.onAlarm` and `chrome.tabs.onCreated` registrations) — never dynamically inside `focus-mode.js` — so it survives SW suspension/restart. Restart-safe: the handler reads the stash from `chrome.storage.session` by notification id, so it needs no in-memory state.

Notification id template: `aitm-focus-restore-${tabId}-${Date.now()}` (tabId segment aids debugging; Date.now() guarantees uniqueness for repeated closes of same-URL tabs).

Stash lives in `chrome.storage.session` (short-lived, no SW-state violation) keyed by the full notification id:

```
chrome.notifications.onButtonClicked.addListener(async (notifId, buttonIndex) => {
  if (!notifId.startsWith('aitm-focus-restore-') || buttonIndex !== 0) return;
  const stash = await chrome.storage.session.get(notifId);
  const url = stash[notifId]?.url;
  if (url) await chrome.tabs.create({ url, active: true });
  await chrome.notifications.clear(notifId);
  await chrome.storage.session.remove(notifId);
});
```

### Existing history

Closed Tabs History accordion (popup section 3) renders focus summary sessions (appended on stop). Render logic must handle the `source: 'focus'` row variant (show goal + closedCount + duration; `closedTabs` is empty, so the nested per-tab list is hidden for focus rows).

### Logging

`console.warn`/`console.error` with `tabId` on every keep/close/error decision path, matching the existing codebase pattern for diagnostics.

## Tests

### `tests/focus-mode.test.js` (new, vitest + DI)

**Mock note (from spec review):** the existing `tests/_chrome-mock.js` mocks `chrome.storage.local` and `chrome.alarms` only. Focus-mode tests use it as a **base** and extend the injected `chrome` object per-case with stubs for `chrome.tabs` (query/get/remove/create), `chrome.notifications` (create/clear + onButtonClicked listener array), `chrome.action` (setBadgeText/setBadgeBackgroundColor/setIcon), and `chrome.windows` (getLastFocused). Because `focus-mode.js` is fully DI, no global chrome is required.

1. `startFocus` — sets `focusSession` {active:true, goal, startedAt, delaySeconds: snapshot, closedCount:0, pendingTabIds:[]}; schedules no alarms; **applies badge `'F'` with amber bg** and swaps the action icon.
2. `onCreated` — schedules a one-shot alarm named `aitm-focus-<tabId>` at `delaySeconds`, records tabId in pendingTabIds.
3. `evaluateTab` — pinned → KEEP, no AI call, **dropped from pendingTabIds**.
4. `evaluateTab` — audible → KEEP, no AI call, **dropped from pending**.
5. `evaluateTab` — whitelist host → KEEP, no AI call, **dropped from pending**.
6. `evaluateTab` — blacklist host → CLOSE, no AI call, removed, closedCount++, notification fired.
7. `evaluateTab` — AI verdict `keep` (with `tab.active === true`) → keep, no `tab.remove`, **dropped from pending**. **Asserts AI is called even when the tab is active.**
8. `evaluateTab` — AI verdict `close` (active tab) → tab removed, notification fired with Restore button (assert `buttons:[{title:'Restore'}]`), stash written to `chrome.storage.session` keyed by `notifId`, closedCount++.
9. `evaluateTab` — AI throws → tab kept (fail-safe), error logged, **dropped from pending**. **Assert `tab.remove` is NOT called.**
10. `evaluateTab` — tab already gone (`chrome.tabs.get` resolves missing) → no-op, no AI call, no notification, **dropped from pending**.
11. `evaluateTab` — last-tab safety: removing would close the final tab in its window → keep.
12. `evaluateTab` — `focusSession` null / `active:false` → bail, no AI, no close.
13. **Restore button click handler** (`chrome.notifications.onButtonClicked` synchronous top-level listener) — given a stash `{url}` in `chrome.storage.session` under `aitm-focus-restore-<tabId>-<ts>`, clicking button index 0 fires `chrome.tabs.create({url, active:true})`, then clears the notification and removes the stash. Non-focus notification ids and button index ≠ 0 are ignored.
14. `stopFocus` — for each `pendingTabIds` entry calls `chrome.alarms.clear(\`aitm-focus-<id>\`)` (no wildcard), leaves `aitm-cleanup` untouched; removes the onCreated listener; appends one `source:'focus'` summary session to history; clears `focusSession`; **badge cleared + default action icon restored**.
15. `onStartup` rebuild — given a stored active `focusSession` with pendingTabIds, re-registers listeners, **re-applies badge 'F' + amber bg AND swaps the action icon**, and re-seeds one-shot alarms for each pending tabId (assert `chrome.alarms.create` called per pending id) without re-sweeping existing tabs.
16. **Delay snapshot semantics** — change `focusDelaySeconds` to 60 mid-session; tabs already-opened with their alarm scheduled at 30s are unaffected; a new tab opened after the change gets a 60s alarm. Asserts session.delaySeconds is a snapshot taken at start, while new onCreated reads the live `focusDelaySeconds`.

### `tests/storage.test.js` (edit)

- `getFocusSession` returns null by default.
- `saveFocusSession` replaces the whole object.
- `updateFocusSession(patch)` shallow-merges a patch (e.g. `{closedCount: 5}`) into `settings.focusSession` without touching other settings fields; behaves like read-modify-write under one storage write.
- `clearFocusSession` sets `settings.focusSession` to null and preserves other settings.
- `focusDelaySeconds` default is 30 and merges through `getSettings`; `saveSettings({focusDelaySeconds: 60})` persists it for next popup open.

### `tests/ai-client.test.js` (edit)

- `getFocusDecision` returns `{ verdict, reason }` from a `MockLanguageModelV3`.
- `getFocusDecision` fail-safe on schema parse failure (throws) — caller keeps the tab.
- `buildFocusPrompt` includes the goal text, the tab metadata fields (title/url/hostname), AND `activeRightNow` (explicit boolean assertion — critical for the active-tab clarification).

## Architecture-level risks (flagged, not blockers)

1. **Closing the active tab mid-view** is slightly jarring even with the Restore button. If too aggressive in practice, the cheapest later tweak is a one-line guard in `evaluateTab`. Per the user's explicit instruction, we ship with **no active-tab exemption**.
2. **Sub-minute `chrome.alarms` one-shots.** Chrome currently honors fractional `delayInMinutes` (e.g. `0.5` for 30s); historically alarms <1 min were sometimes coerced to ~1 min. Default 30s should work; if real-world tests show a ~60s floor, bump the default to 60s. Worth a manual smoke test during implementation.
3. **AI cost/noise.** Every new tab = one AI call (no batching). Opening a burst of 10 tabs = 10 calls after the delay. This is inherent to the per-tab one-shot design (decision #3). The existing batched cleanup is unaffected and continues on its 15-min cadence in parallel.

## Out of scope for this spec (potential later work)

- Timed/pomodoro focus sessions.
- Context menu entry to toggle Focus Mode on the current tab's host.
- Side-panel "suggestions" surface (AI-proposed relevant links).
- Batching multiple new tabs into one AI call to reduce cost/noise.

These are intentionally deferred (YAGNI) and not part of this implementation.