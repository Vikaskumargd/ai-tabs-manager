# Design Spec: Chrome Extension Popup Redesign

## Overview
This specification details the redesign of the Chrome extension popup for the AI Tab Manager. The goal is to replace the current basic, grey light-themed multi-tab popup with a premium, high-fidelity **Modern Dark (Indigo Glow)** theme and a **Unified Status Dashboard** layout.

---

## Architecture & Layout Design
Instead of a three-tab navigation that hides information, the popup is redesigned as a unified single-page status dashboard.

```
+------------------------------------------+
|  ● AI Tab Manager                        |
+------------------------------------------+
|                                          |
|                (  ●  )                   |
|         Auto-Cleanup Active              |
|      Next check in: 15 minutes           |
|                                          |
|     [ Clean Up Inactive Tabs Now ]       |
|                                          |
+------------------------------------------+
|  > Cleanup Rules                         |
+------------------------------------------+
|  > AI Engine Settings                    |
+------------------------------------------+
|  > Closed Tabs History                   |
+------------------------------------------+
```

### 1. Header Area
- Displays a small glowing colored indicator dot (`#10b981` when auto-cleanup is enabled, `#ef4444` when disabled) next to the extension title "AI Tab Manager".

### 2. Live Dashboard Card
- A hero area at the top of the popup showing the current status:
  - Pulsating active ring animation.
  - Primary text: Status summary (e.g. "Auto-Cleanup Active" or "Auto-Cleanup Inactive").
  - Muted secondary text: Status details (e.g. "Next check in ~15 mins" or "Last cleanup closed 4 tabs").
  - Main Action Button: A prominent, gradient-filled button for **"Clean Up Inactive Tabs Now"** with active states and hover glows.

### 3. Settings & History Accordions
Three styled collapsible sections:
- **Cleanup Rules Accordion:**
  - Inactive minutes threshold input.
  - Check interval input.
  - Whitelist hosts (textarea).
  - Blacklist hosts (textarea).
  - Save button (changes applied directly).
- **AI Engine Accordion:**
  - Auto-cleanup toggle switch (styled premium checkbox toggle).
  - API Key password field.
  - Model dropdown selection.
  - Refresh Models button.
- **Closed Tabs History Accordion:**
  - Session statistics (e.g. "Last 100 sessions").
  - History list of closed tabs (scrollable view).
  - "Clear History" ghost action button.

---

## Design System (Vanilla CSS)
The visual stylesheet (`src/popup.css`) will implement the following tokens and custom styles:

### 1. Styling Tokens (CSS Variables)
```css
:root {
  --bg-base: #090d16;
  --bg-card: #111827;
  --bg-input: #1f2937;
  --bg-input-focus: #111827;
  --border-color: rgba(255, 255, 255, 0.08);
  --border-color-focus: #6366f1;
  
  --text-primary: #f8fafc;
  --text-muted: #94a3b8;
  
  --accent-indigo: #6366f1;
  --accent-indigo-gradient: linear-gradient(135deg, #6366f1, #4f46e5);
  --accent-indigo-glow: rgba(99, 102, 241, 0.35);
  
  --accent-emerald: #10b981;
  --accent-emerald-glow: rgba(16, 185, 129, 0.3);
  
  --accent-danger: #ef4444;
}
```

### 2. Key Animation Styles
- **Pulse Ring:** A keyframe animation generating two concentric expanding glowing rings behind the status dot to give it a living, premium feel.
- **Accordion Transitions:** Max-height and opacity transitions for smooth accordion opening/closing.

---

## JavaScript Changes (`src/popup.js`)
To maintain complete functionality, the existing JS bindings and message passing mechanisms must be preserved:
- Preserve element mappings for existing IDs (`threshold`, `interval`, `auto`, `apiKey`, `model`, `refreshModels`, `whitelist`, `blacklist`, `save`, `settingsStatus`, `autoStatus`, `nextCheck`, `lastCleanup`, `runNow`, `historyList`, `clearHistory`).
- Replace tab click event listeners with simple accordion toggle listeners.
- Automatically run `loadSettings()`, `refreshStatus()`, and `refreshHistory()` on start so all data is populated in the unified interface.
- Add event listeners to the details elements to trigger specific refresh commands on open (e.g. history triggers `refreshHistory()` when the history accordion is expanded).

---

## Verification Plan
1. **Visual Walkthrough:** Ensure that visual spacing, scrollbars, input fields, and accordions render correctly without overflow or layout brokenness.
2. **Behavior Verification:**
   - Verify that clicking "Save" stores variables in background storage.
   - Verify that "Refresh Models" updates the dropdown.
   - Verify that "Clean Up Inactive Tabs Now" displays loading feedback and closes mock/inactive tabs.
   - Verify that accordions open and close smoothly.
