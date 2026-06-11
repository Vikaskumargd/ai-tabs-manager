// Hostname normalization and suffix-rule matching. Pure functions, no chrome.*.

export function normalizeHostname(input) {
  if (input == null) return null;
  let s = String(input).trim().toLowerCase();
  if (!s) return null;
  // Strip scheme.
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  // Strip path / query / fragment.
  const slash = s.indexOf('/');
  if (slash >= 0) s = s.slice(0, slash);
  // Strip port.
  const colon = s.indexOf(':');
  if (colon >= 0) s = s.slice(0, colon);
  if (!s) return null;
  // Basic sanity: must look like a hostname.
  if (!/^[a-z0-9.-]+$/.test(s)) return null;
  return s;
}

export function matchesRule(host, rule) {
  if (!host || !rule) return false;
  return host === rule || host.endsWith('.' + rule);
}

export function matchHost(host, rules) {
  if (!host) return false;
  for (const raw of rules ?? []) {
    const rule = normalizeHostname(raw);
    if (rule && matchesRule(host, rule)) return true;
  }
  return false;
}
