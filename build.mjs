// Bundles src/ into dist/ for the MV3 extension.
import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const srcDir = join(root, 'src');
const distDir = join(root, 'dist');

const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  format: 'esm',
  target: 'chrome120',
  platform: 'browser',
  sourcemap: 'linked',
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
};

const entries = [
  { in: 'src/background.js', out: 'background' },
  { in: 'src/popup.js',      out: 'popup' },
];

function copyRecursive(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from)) {
    const srcPath = join(from, entry);
    const dstPath = join(to, entry);
    if (statSync(srcPath).isDirectory()) copyRecursive(srcPath, dstPath);
    else copyFileSync(srcPath, dstPath);
  }
}

function copyStatic() {
  mkdirSync(distDir, { recursive: true });
  copyFileSync(join(root, 'manifest.json'), join(distDir, 'manifest.json'));
  copyFileSync(join(srcDir, 'popup.html'),   join(distDir, 'popup.html'));
  copyFileSync(join(srcDir, 'popup.css'),    join(distDir, 'popup.css'));
  copyRecursive(join(srcDir, 'icons'),       join(distDir, 'icons'));
}

async function run() {
  if (watch) {
    const ctx = await esbuild.context({
      ...common,
      entryPoints: entries,
      outdir: distDir,
    });
    copyStatic();
    await ctx.watch();
    console.log('watching...');
  } else {
    await esbuild.build({
      ...common,
      entryPoints: entries,
      outdir: distDir,
      plugins: [{
        name: 'copy-static',
        setup(b) {
          b.onEnd(() => copyStatic());
        },
      }],
    });
  }
}

run().catch((err) => { console.error(err); process.exit(1); });
