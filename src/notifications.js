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

export async function setFocusBadge() {
  await chrome.action.setBadgeText({ text: 'F' });
  await chrome.action.setBadgeBackgroundColor({ color: FOCUS_BADGE_COLOR });
}

export async function clearFocusBadge() {
  await chrome.action.setBadgeText({ text: '' });
}

// Tint the existing 128px icon amber via OffscreenCanvas (service-worker-safe;
// no second PNG set shipped). Returns an ImageData-compatible data URL.
async function focusIconImageData() {
  const url = chrome.runtime.getURL('icons/icon-128.png');
  const blob = await (await fetch(url)).blob();
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  // Multiply-amber tint: set RGB toward amber, preserve alpha.
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i]     = Math.min(255, d[i] * 0.4 + 245 * (d[i + 3] / 255)); // R
    d[i + 1] = Math.min(255, d[i + 1] * 0.4 + 158 * (d[i + 3] / 255)); // G
    d[i + 2] = Math.min(255, d[i + 2] * 0.4 + 11  * (d[i + 3] / 255)); // B
  }
  ctx.putImageData(img, 0, 0);
  return canvas.transferToImageBitmap ? ctx.getImageData(0, 0, canvas.width, canvas.height) : img;
}

export async function setFocusIcon() {
  try {
    const imageData = await focusIconImageData();
    await chrome.action.setIcon({ imageData });
  } catch (err) {
    console.warn('focus icon tint failed, falling back', err);
    await chrome.action.setIcon({ path: chrome.runtime.getURL('icons/icon-128.png') });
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
  await chrome.notifications.create(notifId, {
    type: 'basic',
    iconUrl: ICON,
    title: 'AI Tab Manager',
    message: `Closed a tab not on-focus: "${title}".`,
    buttons: [{ title: 'Restore' }],
  });
  return notifId;
}
