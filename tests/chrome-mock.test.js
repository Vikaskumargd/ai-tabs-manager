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
