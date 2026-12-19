#!/usr/bin/env node
/**
 * Build the loadable MV3 extension into extension/.
 * All runtime dependencies (mp4box.js, gifenc) are bundled locally by esbuild;
 * no remote scripts, CDNs or wasm are used.
 */
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src');
const outDir = path.join(root, 'extension');
const iconsDir = path.join(srcDir, 'assets', 'icons');

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const srcPath = path.join(from, entry.name);
    const destPath = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

if (!fs.existsSync(path.join(iconsDir, 'icon16.png'))) {
  console.error('缺少图标：请先运行 npm run icons 生成 src/assets/icons/*.png');
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// Static files: manifest, HTML, CSS and generated PNG icons.
copyDir(path.join(srcDir, 'static'), outDir);
copyDir(iconsDir, path.join(outDir, 'icons'));

const entries = [
  { name: 'content', entry: 'src/content/index.js' },
  { name: 'background', entry: 'src/background/index.js' },
  { name: 'converter', entry: 'src/converter/index.js' },
  { name: 'popup', entry: 'src/popup/index.js' },
];

await Promise.all(
  entries.map(({ name, entry }) =>
    build({
      entryPoints: [path.join(root, entry)],
      outfile: path.join(outDir, `${name}.js`),
      bundle: true,
      format: 'iife',
      platform: 'browser',
      target: ['chrome116'],
      minify: false,
      sourcemap: false,
      legalComments: 'eof',
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
    })
  )
);

// Report built files (sizes only; no hashes).
function walk(dir, prefix = '') {
  const rows = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) rows.push(...walk(full, `${prefix}${entry.name}/`));
    else rows.push({ file: `${prefix}${entry.name}`, bytes: fs.statSync(full).size });
  }
  return rows;
}

console.log('已构建扩展产物 -> extension/');
for (const row of walk(outDir)) {
  console.log(`  ${row.file.padEnd(20)} ${String(row.bytes).padStart(8)} bytes`);
}
