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
