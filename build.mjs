// 单文件构建：把 JS 与 CSS 内联进 index.html，双击即可离线打开。
// 用法：node build.mjs
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

const result = await build({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  outdir: path.join(root, '.tmp-build'),
  loader: { '.css': 'css' },
  alias: { three: path.join(root, 'vendor/three.module.js') },
  target: ['es2020'],
  legalComments: 'none',
  logLevel: 'warning',
});

let js = '';
let css = '';
for (const f of result.outputFiles) {
  if (f.path.endsWith('.js')) js = f.text;
  else if (f.path.endsWith('.css')) css = f.text;
}

const tpl = await fs.readFile(path.join(root, 'src/index.template.html'), 'utf8');
const html = tpl
  .replace('/*__CSS__*/', () => css)
  .replace('/*__JS__*/', () => js.replace(/<\/script/gi, '<\\/script'));

await fs.writeFile(path.join(root, 'index.html'), html, 'utf8');
console.log(
  `[build] index.html  ${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB  (js ${(
    Buffer.byteLength(js) / 1024
  ).toFixed(0)} KB, css ${(Buffer.byteLength(css) / 1024).toFixed(0)} KB)`
);
