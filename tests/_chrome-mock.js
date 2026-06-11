// Minimal in-memory chrome.* mock for unit tests. Not a complete polyfill —
// only covers the surface our modules actually use.

export function createChromeMock() {
  const store = new Map();
  const listeners = { onAlarm: [] };
  const alarms = new Map();

  const storage = {
    local: {
      async clear() { store.clear(); },
      async get(keys) {
        if (keys == null) return Object.fromEntries(store);
        if (typeof keys === 'string') {
          return store.has(keys) ? { [keys]: store.get(keys) } : {};
        }
        if (Array.isArray(keys)) {
          const out = {};
          for (const k of keys) if (store.has(k)) out[k] = store.get(k);
          return out;
        }
        return Object.fromEntries(store);
      },
      async set(obj) {
        for (const [k, v] of Object.entries(obj)) store.set(k, v);
      },
      async remove(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        for (const k of list) store.delete(k);
      },
    },
  };

  const api = {
    storage,
    alarms: {
      async create(name, info) { alarms.set(name, info); },
      async clear(name) { alarms.delete(name); },
      async get(name) { return alarms.get(name); },
      onAlarm: {
        addListener(fn) { listeners.onAlarm.push(fn); },
      },
      // Test-only helper to fire an alarm manually.
      async trigger(name) {
        // Always include the alarm name so handlers can branch on it,
        // matching the shape of real Chrome alarm events.
        const info = { name, ...(alarms.get(name) ?? {}) };
        for (const fn of listeners.onAlarm) await fn(info);
      },
    },
  };
  return api;
}
