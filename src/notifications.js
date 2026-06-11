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
