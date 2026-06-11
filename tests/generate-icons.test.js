import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url)) + '/..';

describe('icon files', () => {
  it('16, 48, and 128 PNGs exist in src/icons', () => {
    for (const size of [16, 48, 128]) {
      const p = join(root, 'src', 'icons', `icon-${size}.png`);
      expect(existsSync(p), `missing ${p}`).toBe(true);
    }
  });

  it('each PNG starts with the PNG magic bytes', () => {
    const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const size of [16, 48, 128]) {
      const p = join(root, 'src', 'icons', `icon-${size}.png`);
      const buf = readFileSync(p);
      expect(buf.subarray(0, 8).equals(magic), `bad magic in ${p}`).toBe(true);
    }
  });

  it('icon sizes match the file dimensions encoded in IHDR', () => {
    for (const size of [16, 48, 128]) {
      const p = join(root, 'src', 'icons', `icon-${size}.png`);
      const buf = readFileSync(p);
      // IHDR width is at bytes 16..19 (big-endian), height at 20..23
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      expect(w).toBe(size);
      expect(h).toBe(size);
    }
  });
});
