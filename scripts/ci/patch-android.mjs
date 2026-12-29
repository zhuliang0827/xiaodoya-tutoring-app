#!/usr/bin/env node
/* CI：给 npx cap add android 生成的 build.gradle 打补丁（版本号 + release 签名）
 * 依赖环境变量：KEYSTORE_PATH / KEYSTORE_PASSWORD / KEY_ALIAS / KEY_PASSWORD（Gradle 构建时读取）
 *               VERSION_CODE / VERSION_NAME（Gradle 构建时读取）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(ROOT, 'android', 'app', 'build.gradle');
if (!fs.existsSync(file)) { console.error('build.gradle not found:', file); process.exit(1); }
let s = fs.readFileSync(file, 'utf8');
const before = s;

// 1) versionCode / versionName 改为读环境变量
s = s.replace(/^(\s*)versionCode\s+1\s*$/m, '$1versionCode (System.getenv("VERSION_CODE") ?: "1").toInteger()');
s = s.replace(/^(\s*)versionName\s+"1\.0"\s*$/m, '$1versionName (System.getenv("VERSION_NAME") ?: "1.0")');

// 2) signingConfigs.release
if (!s.includes('signingConfigs {')) {
  const idx = s.indexOf('buildTypes {');
  if (idx < 0) { console.error('buildTypes not found in build.gradle'); process.exit(1); }
  const block = [
    '    signingConfigs {',
    '        release {',
    '            storeFile file(System.getenv("KEYSTORE_PATH"))',
    '            storePassword System.getenv("KEYSTORE_PASSWORD")',
    '            keyAlias System.getenv("KEY_ALIAS")',
    '            keyPassword System.getenv("KEY_PASSWORD")',
    '        }',
    '    }',
    ''
  ].join('\n');
  s = s.slice(0, idx) + block + s.slice(idx);
}

// 3) release buildType 用签名
if (!/signingConfig\s+signingConfigs\.release/.test(s)) {
  s = s.replace(/(buildTypes\s*\{[\s\S]*?release\s*\{)/, '$1\n                signingConfig signingConfigs.release');
}

// 4) 校验
const checks = {
  versionCodeEnv: s.includes('System.getenv("VERSION_CODE")'),
  versionNameEnv: s.includes('System.getenv("VERSION_NAME")'),
  signingConfigs: s.includes('signingConfigs {') && s.includes('storeFile file(System.getenv("KEYSTORE_PATH"))'),
  releaseSigning: /signingConfig\s+signingConfigs\.release/.test(s)
};
const failed = Object.keys(checks).filter(k => !checks[k]);
if (failed.length) {
  console.error('patch failed:', failed.join(', '));
  console.error('--- build.gradle ---\n' + s.slice(0, 3000));
  process.exit(1);
}
fs.writeFileSync(file, s);
console.log('patched build.gradle (changed=' + (s !== before) + '):', JSON.stringify(checks));
