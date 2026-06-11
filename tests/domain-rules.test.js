import { describe, it, expect } from 'vitest';
import { normalizeHostname, matchHost } from '../src/domain-rules.js';

describe('normalizeHostname', () => {
  it('lowercases and strips scheme/path/port', () => {
    expect(normalizeHostname('HTTPS://Example.com/x?y=1#z')).toBe('example.com');
    expect(normalizeHostname('example.com:8080/path')).toBe('example.com');
  });

  it('returns null for empty or invalid input', () => {
    expect(normalizeHostname('')).toBe(null);
    expect(normalizeHostname('   ')).toBe(null);
    expect(normalizeHostname(null)).toBe(null);
    expect(normalizeHostname(undefined)).toBe(null);
  });
});

describe('matchHost (suffix match)', () => {
  it('matches an exact rule', () => {
    expect(matchHost('github.com', ['github.com'])).toBe(true);
  });

  it('matches a subdomain', () => {
    expect(matchHost('api.github.com', ['github.com'])).toBe(true);
    expect(matchHost('foo.mail.google.com', ['mail.google.com'])).toBe(true);
  });

  it('does NOT match a different domain that ends with the rule as a string', () => {
    expect(matchHost('notgoogle.com', ['google.com'])).toBe(false);
    expect(matchHost('evil-github.com', ['github.com'])).toBe(false);
  });

  it('returns false when no rules match', () => {
    expect(matchHost('example.com', ['github.com', 'gitlab.com'])).toBe(false);
  });

  it('skips empty or invalid rules', () => {
    expect(matchHost('github.com', ['', null, 'github.com'])).toBe(true);
  });
});
