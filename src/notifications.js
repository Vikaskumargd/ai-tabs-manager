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

// ── Focus Mode helpers ──────────────────────────────────────────────

const FOCUS_BADGE_COLOR = '#F59E0B';

// Amber tint target — matches FOCUS_BADGE_COLOR (#F59E0B).
const FOCUS_TINT_RGB = Object.freeze({ r: 245, g: 158, b: 11 });
// Blend factor: 0 = original, 1 = pure amber. 0.4 keeps some of the original icon.
const FOCUS_TINT_BLEND = 0.4;

export async function setFocusBadge() {
  await chrome.action.setBadgeText({ text: 'F' });
  await chrome.action.setBadgeBackgroundColor({ color: FOCUS_BADGE_COLOR });
}

export async function clearFocusBadge() {
  await chrome.action.setBadgeText({ text: '' });
}

// Tint the existing 128px icon amber via OffscreenCanvas (service-worker-safe;
// no second PNG set shipped). Returns an ImageData for chrome.action.setIcon.
async function focusIconImageData() {
  const url = chrome.runtime.getURL('icons/icon-128.png');
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`focus icon fetch failed: ${response.status} ${response.statusText ?? ''}`);
  }
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  // Multiply-amber tint: set RGB toward amber, preserve alpha.
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    d[i]     = Math.min(255, d[i]     * FOCUS_TINT_BLEND + FOCUS_TINT_RGB.r * a);
    d[i + 1] = Math.min(255, d[i + 1] * FOCUS_TINT_BLEND + FOCUS_TINT_RGB.g * a);
    d[i + 2] = Math.min(255, d[i + 2] * FOCUS_TINT_BLEND + FOCUS_TINT_RGB.b * a);
  }
  ctx.putImageData(img, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export async function setFocusIcon() {
  try {
    const imageData = await focusIconImageData();
    await chrome.action.setIcon({ imageData });
  } catch (err) {
    console.warn('focus icon tint failed, falling back', err);
    await chrome.action.setIcon({
      path: {
        '16': chrome.runtime.getURL('icons/icon-16.png'),
        '48': chrome.runtime.getURL('icons/icon-48.png'),
        '128': chrome.runtime.getURL('icons/icon-128.png'),
      },
    });
  }
}

export async function restoreIcon() {
  await chrome.action.setIcon({
    path: {
      '16': chrome.runtime.getURL('icons/icon-16.png'),
      '48': chrome.runtime.getURL('icons/icon-48.png'),
      '128': chrome.runtime.getURL('icons/icon-128.png'),
    },
  });
}

export async function notifyFocusClosed(title, url, tabId) {
  const notifId = `aitm-focus-restore-${tabId}-${Date.now()}`;
  await chrome.storage.session.set({ [notifId]: { url } });
  // Sanitize title to prevent message-format injection (a malicious tab can
  // set its title to include quotes). Notifications are plain text so this
  // is cosmetic, not security-critical.
  const safeTitle = String(title ?? '').replace(/["`]/g, "'");
  await chrome.notifications.create(notifId, {
    type: 'basic',
    iconUrl: ICON,
    title: 'AI Tab Manager',
    message: `Closed a tab not on-focus: "${safeTitle}".`,
    buttons: [{ title: 'Restore' }],
  });
  return notifId;
}
