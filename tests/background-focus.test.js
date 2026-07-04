import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createChromeMock } from './_chrome-mock.js';
import * as storage from '../src/storage.js';

// We must set globalThis.chrome BEFORE importing background.js, then import it
// once (module evaluation registers listeners synchronously).

function buildChrome() {
  const c = createChromeMock();
  c.tabs = {
    _store: new Map(), _removed: [], _next: 100,
    async get(id){ return c.tabs._store.get(id) ?? Promise.reject(new Error('no tab')); },
    async remove(id){ c.tabs._store.delete(id); c.tabs._removed.push(id); },
    async query({ windowId } = {}){ const all=[...c.tabs._store.values()]; return windowId==null?all:all.filter(t=>t.windowId===windowId); },
    async create(o){ const id=c.tabs._next++; const t={id,windowId:1,...o}; c.tabs._store.set(id,t); return t; },
    onCreated: { _l:[], addListener(fn){this._l.push(fn);}, removeListener(fn){this._l=this._l.filter(x=>x!==fn);} },
    onActivated:{ _l:[], addListener(fn){this._l.push(fn);} },
    onUpdated:{ _l:[], addListener(fn){this._l.push(fn);} },
    onRemoved:{ _l:[], addListener(fn){this._l.push(fn);} },
  };
  c.windows = { async getLastFocused(){ return { id: 1 }; }, async getAll(){ return [{ id:1, type:'normal' }]; } };
  c.contextMenus = { async removeAll(){}, create(){}, onClicked: { _l: [], addListener(fn){ this._l.push(fn); } } };
  c.commands = { onCommand: { _l:[], addListener(fn){this._l.push(fn);} } };
  // createChromeMock already provides chrome.alarms (incl. onAlarm.addListener + trigger).
  c.action = { badge:{text:'',color:''}, icon:null,
    async setBadgeText({text}){this.badge.text=text;}, async setBadgeBackgroundColor({color}){this.badge.color=color;},
    async setIcon(o){this.icon=o;} };
  c.notifications = { _calls:[], create(id,o){this._calls.push({id,o});return Promise.resolve(id);}, clear(id){this._calls.push({clear:id});return Promise.resolve(true);}, onButtonClicked:{ _l:[], addListener(fn){this._l.push(fn);} } };
  c.runtime = { onInstalled:{ _l:[], addListener(fn){this._l.push(fn);} }, onStartup:{ _l:[], addListener(fn){this._l.push(fn);} }, onMessage:{ _l:[], addListener(fn){this._l.push(fn);} }, getURL:(p)=>`chrome-extension://test/${p}` };
  c.storage.session = { data:{}, async set(o){Object.assign(this.data,o);}, async get(k){return this.data[k]!==undefined?{[k]:this.data[k]}:{};}, async remove(k){delete this.data[k];} };
  return c;
}

describe('background focus wiring', () => {
  let chrome;
  beforeEach(async () => {
    chrome = buildChrome();
    globalThis.chrome = chrome;
    vi.resetModules();
    await import('../src/background.js');
    await chrome.storage.local.clear();
  });
  afterEach(() => { delete globalThis.chrome; });

  it('registers the focus restore button listener synchronously', () => {
    expect(chrome.notifications.onButtonClicked._l.length).toBeGreaterThanOrEqual(1);
  });

  it('routes focus-start via onMessage, returning ok and storing the session', async () => {
    const handler = chrome.runtime.onMessage._l[0];
    const sender = {}; let resp;
    await new Promise((resolve) => {
      handler({ type:'focus-start', payload:{ goal:'g', delaySeconds:30 } }, sender, (r)=>{ resp=r; resolve(); });
    });
    expect(resp.ok).toBe(true);
    const { settings } = await (async () => ({ settings: await storage.getSettings() }))();
    expect(settings.focusSession?.active).toBe(true);
  });

  it('routes focus-stop via onMessage, clearing the session and appending a source:focus history row', async () => {
    await storage.saveFocusSession({ active:true, goal:'g', startedAt:1, delaySeconds:30, closedCount:3, pendingTabIds:[] });
    const handler = chrome.runtime.onMessage._l[0];
    let resp;
    await new Promise((resolve) => {
      handler({ type:'focus-stop' }, {}, (r)=>{ resp=r; resolve(); });
    });
    expect(resp.ok).toBe(true);
    expect(await storage.getFocusSession()).toBeNull();
    const hist = await storage.getAllSessions();
    expect(hist[hist.length-1]).toMatchObject({ source:'focus', closedCount:3 });
  });

  it('get-status returns focusSession too', async () => {
    await storage.saveFocusSession({ active:true, goal:'g', startedAt:1, delaySeconds:30, closedCount:0, pendingTabIds:[] });
    const handler = chrome.runtime.onMessage._l[0];
    let resp;
    await new Promise((resolve) => {
      handler({ type:'get-status' }, {}, (r)=>{ resp=r; resolve(); });
    });
    expect(resp.ok).toBe(true);
    expect(resp.focusSession?.active).toBe(true);
  });

  it('dispatches a focus alarm to evaluateTab (tab not pending → safe no-op)', async () => {
    const trigger = chrome.alarms.trigger.bind(chrome.alarms);
    // no session active → evaluateTab bails; alarm fires without error
    await expect(trigger('aitm-focus-999')).resolves.toBeUndefined();
  });

  it('onStartup rebuilds badge/icon for an active session', async () => {
    await storage.saveFocusSession({ active:true, goal:'g', startedAt:1, delaySeconds:30, closedCount:0, pendingTabIds:[50] });
    chrome.tabs._store.set(50, { id:50, windowId:1, url:'https://x.com' });
    for (const fn of chrome.runtime.onStartup._l) await fn();
    expect(chrome.action.badge.text).toBe('F');
    expect(await chrome.alarms.get('aitm-focus-50')).toBeTruthy();
  });

  it('focus-start rejects goals longer than 500 characters', async () => {
    const handler = chrome.runtime.onMessage._l[0];
    const longGoal = 'a'.repeat(501);
    let resp;
    await new Promise((resolve) => {
      handler({ type:'focus-start', payload:{ goal: longGoal, delaySeconds:30 } }, {}, (r)=>{ resp=r; resolve(); });
    });
    expect(resp.ok).toBe(false);
    expect(resp.error).toMatch(/too long/i);
    // session should NOT have been created
    expect(await storage.getFocusSession()).toBeNull();
  });

  it('focus-start accepts goals up to 500 characters', async () => {
    const handler = chrome.runtime.onMessage._l[0];
    const goal = 'a'.repeat(500);
    let resp;
    await new Promise((resolve) => {
      handler({ type:'focus-start', payload:{ goal, delaySeconds:30 } }, {}, (r)=>{ resp=r; resolve(); });
    });
    expect(resp.ok).toBe(true);
  });
});
