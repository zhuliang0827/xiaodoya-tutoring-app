#!/usr/bin/env node
/* 单一数据源构建：mock.json -> mock.js、字体子集、App 图标、SVG 资产 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(root, 'app');

function run(cmd, args) {
  execFileSync(cmd, args, { stdio: 'inherit', cwd: root });
}

// 1. mock.json -> mock.js
const mock = JSON.parse(fs.readFileSync(path.join(app, 'data', 'mock.json'), 'utf8'));
fs.writeFileSync(path.join(app, 'data', 'mock.js'),
  '/* 由 mock.json 自动生成，勿手改 */\nwindow.MOCK = ' + JSON.stringify(mock, null, 2) + ';\n');
console.log('generated app/data/mock.js');

// 2. 字体源文件（仅构建期需要）
const sources = {
  '/tmp/ZCOOLKuaiLe.ttf': 'https://fonts.gstatic.com/s/zcoolkuaile/v22/tssqApdaRQokwFjFJjvM6h2Wpg.ttf',
  '/tmp/Outfit-Bold.ttf': 'https://fonts.gstatic.com/s/outfit/v15/QGYyz_MVcBeNP4NjuGObqx1XmO1I4deyC4E.ttf',
  '/tmp/Outfit-SemiBold.ttf': 'https://fonts.gstatic.com/s/outfit/v15/QGYyz_MVcBeNP4NjuGObqx1XmO1I4e6yC4E.ttf'
};
for (const [dst, url] of Object.entries(sources)) {
  if (!fs.existsSync(dst)) run('curl', ['-sL', '--max-time', '30', url, '-o', dst]);
}

// 3. 字体子集 + 图标
run('python3', [path.join(root, 'scripts', 'subset-fonts.py')]);
run('python3', [path.join(root, 'scripts', 'generate-icons.py')]);

// 4. 科目与贴纸 SVG
const svgDir = path.join(app, 'assets', 'stickers');
fs.mkdirSync(svgDir, { recursive: true });
const svgs = {
  'subject-chinese.svg': "<svg width='52' height='52' viewBox='0 0 52 52' fill='none' xmlns='http://www.w3.org/2000/svg'><rect x='1' y='1' width='50' height='50' rx='4' fill='#23A094' stroke='#000' stroke-width='2'/><text x='26' y='36' text-anchor='middle' font-size='26' fill='#000'>语</text></svg>",
  'subject-math.svg': "<svg width='52' height='52' viewBox='0 0 52 52' fill='none' xmlns='http://www.w3.org/2000/svg'><rect x='1' y='1' width='50' height='50' rx='4' fill='#FF90E8' stroke='#000' stroke-width='2'/><text x='26' y='36' text-anchor='middle' font-size='26' fill='#000'>数</text></svg>",
  'subject-english.svg': "<svg width='52' height='52' viewBox='0 0 52 52' fill='none' xmlns='http://www.w3.org/2000/svg'><rect x='1' y='1' width='50' height='50' rx='4' fill='#FFC900' stroke='#000' stroke-width='2'/><text x='26' y='36' text-anchor='middle' font-size='26' fill='#000'>英</text></svg>",
  'sticker-star.svg': "<svg width='34' height='34' viewBox='0 0 28 28' fill='none' xmlns='http://www.w3.org/2000/svg'><path d='M14 2.5L17.2 10.2L25.5 10.8L19.2 16L21.3 24L14 19.5L6.7 24L8.8 16L2.5 10.8L10.8 10.2Z' fill='#FFC900' stroke='#000' stroke-width='2' stroke-linejoin='round'/></svg>",
  'sticker-flame.svg': "<svg width='22' height='22' viewBox='0 0 22 22' fill='none' xmlns='http://www.w3.org/2000/svg'><path d='M11 2C13 6 16 8 16 13A5 5 0 0 1 6 13C6 10 8 8 9 6C9.5 8 11 8.5 11 2Z' fill='#FF4D6D' stroke='#000' stroke-width='1.8' stroke-linejoin='round'/></svg>",
  'sticker-sprout.svg': "<svg width='26' height='26' viewBox='0 0 26 26' fill='none' xmlns='http://www.w3.org/2000/svg'><path d='M13 23V12' stroke='#000' stroke-width='2' stroke-linecap='round'/><path d='M13 13C7 13 4 9 5 4C10 4 13 7 13 13Z' fill='#23A094' stroke='#000' stroke-width='2'/><path d='M13 12C19 12 22 8 21 3C16 3 13 6 13 12Z' fill='#FFC900' stroke='#000' stroke-width='2'/></svg>",
  'sticker-pin.svg': "<svg width='20' height='20' viewBox='0 0 20 20' fill='none' xmlns='http://www.w3.org/2000/svg'><circle cx='10' cy='7' r='5' fill='#FF90E8' stroke='#000' stroke-width='1.8'/><path d='M10 12V19' stroke='#000' stroke-width='1.8' stroke-linecap='round'/></svg>",
  'sticker-pencil.svg': "<svg width='20' height='20' viewBox='0 0 20 20' fill='none' xmlns='http://www.w3.org/2000/svg'><path d='M3 17L4.5 12L14 2.5L17.5 6L8 15.5Z' fill='#FF90E8' stroke='#000' stroke-width='1.8' stroke-linejoin='round'/><path d='M4.5 12L8 15.5' stroke='#000' stroke-width='1.8'/></svg>"
};
for (const [name, content] of Object.entries(svgs)) {
  fs.writeFileSync(path.join(svgDir, name), content);
}
console.log('generated', Object.keys(svgs).length, 'SVG assets');
console.log('build complete');
