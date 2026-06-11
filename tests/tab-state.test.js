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
