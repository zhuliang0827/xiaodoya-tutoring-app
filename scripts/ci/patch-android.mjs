#!/usr/bin/env node
/* CI：给 npx cap add android 生成的 build.gradle 打补丁（版本号 + release 签名）
 * Gradle 构建时读取环境变量：KEYSTORE_PATH / KEYSTORE_PASSWORD / KEY_ALIAS / KEY_PASSWORD / VERSION_CODE / VERSION_NAME
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(ROOT, 'android', 'app', 'build.gradle');
if (!fs.existsSync(file)) { console.error('build.gradle not found:', file); process.exit(1); }
let s = fs.readFileSync(file, 'utf8');

// 1) 在 android { 前定义局部变量（避免 Groovy 方法链解析歧义）
if (!s.includes('def xdyVersionCode')) {
  const vars = [
    "def xdyVersionCode = (System.getenv('VERSION_CODE') ?: '1').toInteger()",
    "def xdyVersionName = System.getenv('VERSION_NAME') ?: '1.0'",
    "def xdyStorePath = System.getenv('KEYSTORE_PATH')",
    "def xdyStorePass = System.getenv('KEYSTORE_PASSWORD')",
    "def xdyKeyAlias = System.getenv('KEY_ALIAS')",
    "def xdyKeyPass = System.getenv('KEY_PASSWORD')",
    '',
    ''
  ].join('\n');
  const m = s.match(/^android\s*\{/m);
  if (!m) { console.error('android { block not found'); process.exit(1); }
  s = s.slice(0, m.index) + vars + s.slice(m.index);
}

// 2) versionCode / versionName 用变量
s = s.replace(/^(\s*)versionCode\s+\S+\s*$/m, '$1versionCode xdyVersionCode');
s = s.replace(/^(\s*)versionName\s+\S+\s*$/m, '$1versionName xdyVersionName');

// 3) signingConfigs.release
if (!s.includes('signingConfigs {')) {
  const idx = s.indexOf('buildTypes {');
  if (idx < 0) { console.error('buildTypes not found'); process.exit(1); }
  const block = [
    '    signingConfigs {',
    '        release {',
    '            storeFile file(xdyStorePath)',
    '            storePassword xdyStorePass',
    '            keyAlias xdyKeyAlias',
    '            keyPassword xdyKeyPass',
    '        }',
    '    }',
    ''
  ].join('\n');
  s = s.slice(0, idx) + block + s.slice(idx);
}

// 4) release buildType 使用签名
if (!/signingConfig\s+signingConfigs\.release/.test(s)) {
  s = s.replace(/(buildTypes\s*\{[\s\S]*?release\s*\{)/, '$1\n                signingConfig signingConfigs.release');
}

// 5) 校验
const checks = {
  vars: s.includes('def xdyVersionCode') && s.includes('xdyStorePath = System.getenv'),
  versionCode: /versionCode xdyVersionCode/.test(s),
  versionName: /versionName xdyVersionName/.test(s),
  signingConfigs: s.includes('signingConfigs {') && s.includes('storeFile file(xdyStorePath)'),
  releaseSigning: /signingConfig\s+signingConfigs\.release/.test(s)
};
const failed = Object.keys(checks).filter(k => !checks[k]);
if (failed.length) {
  console.error('patch failed:', failed.join(', '));
  console.error(s.split('\n').slice(0, 70).join('\n'));
  process.exit(1);
}
fs.writeFileSync(file, s);
console.log('patched build.gradle:', JSON.stringify(checks));
console.log('--- head ---');
console.log(s.split('\n').slice(0, 42).join('\n'));
