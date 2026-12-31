#!/usr/bin/env node
/* 发布热更新包（Web 层）到静态托管目录
 * 用法：npm run publish:hot -- --version 3.0.2 --note "修复说明" [--out <dir>]
 * 产物：<out>/hot.json 与 <out>/v/<version>/<相对路径>
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'app');

const HOT_FILES = [
  'version.js',
  'data/curriculum/meta.js',
  'data/curriculum/topics.js',
  'data/curriculum/questions.js',
  'data/sync/meta.js',
  'extra.js',
  'data/extra/packs.js',
  'core.js',
  'load.js',
  'pages/onboarding.js',
  'pages/today.js',
  'pages/textbook.js',
  'pages/topic.js',
  'pages/practice.js',
  'pages/wrong.js',
  'pages/report.js',
  'pages/exam.js',
  'pages/parent.js',
  'pages/about.js',
  'pages/lesson.js',
  'updater.js',
  'app.js'
];
// 分册数据（懒加载）：app/data/sync/vol/*.js 自动纳入热更包
const VOL_DIR = path.join(APP, 'data/sync/vol');
const VOL_FILES = fs.existsSync(VOL_DIR)
  ? fs.readdirSync(VOL_DIR).filter((f) => f.endsWith('.js')).sort().map((f) => 'data/sync/vol/' + f)
  : [];
// 样式：热更包里带 styles/tokens.css，启动时由 app.js 注入 <style> 覆盖 APK 内置样式（旧壳 4.0.0 也能用）
const STYLE_FILES = ['styles/tokens.css'];
const ALL_FILES = HOT_FILES.concat(STYLE_FILES, VOL_FILES);

function arg(name) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}
function fail(msg) { console.error('ERROR:', msg); process.exit(1); }
function parseVer(v) {
  const p = String(v || '').split('-')[0].split('.').map(n => parseInt(n, 10));
  if (p.length !== 3 || p.some(n => isNaN(n))) fail('version 必须是 x.y.z 形式：' + v);
  return p;
}
function cmp(a, b) {
  const x = parseVer(a), y = parseVer(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

const version = arg('version');
if (!version) fail('缺少 --version，例如：npm run publish:hot -- --version 3.0.2 --note "修复若干问题"');
parseVer(version);
const note = arg('note') || '';
const outDir = path.resolve(arg('out') || process.env.UPDATES_REPO || path.join(ROOT, '..', 'xiaodoya-updates'));
fs.mkdirSync(outDir, { recursive: true });

// 不允许版本回退或重复
const hotJsonPath = path.join(outDir, 'hot.json');
if (fs.existsSync(hotJsonPath)) {
  const prev = JSON.parse(fs.readFileSync(hotJsonPath, 'utf8'));
  if (prev.version && cmp(version, prev.version) <= 0) {
    fail(`新版本 ${version} 必须大于当前线上 hot.json 版本 ${prev.version}`);
  }
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const outVerDir = path.join(outDir, 'v', version);
fs.mkdirSync(outVerDir, { recursive: true });

const files = {};
for (const rel of ALL_FILES) {
  const src = path.join(APP, rel);
  if (!fs.existsSync(src)) fail('缺少文件：app/' + rel);
  let buf = fs.readFileSync(src);
  if (rel === 'version.js') {
    buf = Buffer.from(`/* 热更新包版本 */\nwindow.XDY_VERSION = '${version}';\n`, 'utf8');
  }
  const dst = path.join(outVerDir, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, buf);
  files[rel] = { sha256: sha256(buf), size: buf.length };
}

const manifest = {
  version,
  publishedAt: new Date().toISOString(),
  note,
  files
};
fs.writeFileSync(hotJsonPath, JSON.stringify(manifest, null, 2) + '\n');

const total = Object.values(files).reduce((n, f) => n + f.size, 0);
console.log(`published hot bundle v${version} (base app v${pkg.version})`);
console.log(`files: ${ALL_FILES.length} (vol ${VOL_FILES.length}), total ${(total / 1024).toFixed(0)} KB -> ${outDir}`);
console.log('next: git -C "' + outDir + '" add -A && git -C "' + outDir + '" commit -m "hot ' + version + '" && git -C "' + outDir + '" push');
