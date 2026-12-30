/* 小豆芽 · 启动引导（壳层，不参与热更新）
 * 优先从 IndexedDB 读取已下载的热更新包；没有或失败则回退 APK 内置资源。
 */
(function () {
  'use strict';

  // 热更新镜像（按顺序尝试）
  window.XDY_UPDATE_BASES = [
    'https://cdn.jsdelivr.net/gh/zhuliang0827/xiaodoya-updates@main/',
    'https://raw.githubusercontent.com/zhuliang0827/xiaodoya-updates/main/',
    'https://zhuliang0827.github.io/xiaodoya-updates/'
  ];
  // 仅本机（localhost）允许用 ?upd= 覆盖更新源，方便测试
  try {
    if (location.hostname === '127.0.0.1' || location.hostname === 'localhost') {
      var ov = new URLSearchParams(location.search).get('upd');
      window.XDY_UPDATE_LOCAL_OVERRIDE = !!ov;
      if (ov) window.XDY_UPDATE_BASES = ov.split(',').map(function (b) { return b.charAt(b.length - 1) === '/' ? b : b + '/'; });
    }
  } catch (e) {}

  var FILES = [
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
  // 壳版本（= APK 内置 version.js 的版本；每次出 APK 需同步修改）
  // v4.0.0：新增 extra/load/exam/parent 文件并移除 data/sync/lessons.js（改为 data/sync/vol/*.js 懒加载），旧壳不兼容新热包
  var SHELL_VERSION = '4.0.0';
  function cmpVer(a, b) {
    var x = String(a || '0').split('-')[0].split('.').map(function (n) { return parseInt(n, 10) || 0; });
    var y = String(b || '0').split('-')[0].split('.').map(function (n) { return parseInt(n, 10) || 0; });
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }
  window.XDY_BOOT = { files: FILES, shellVersion: SHELL_VERSION, source: 'apk', activeVersion: null, hotVersion: null, hotFiles: null };
  window.__XDY_READY = false;

  /* ---- IndexedDB 热更包存储 ---- */
  var DB = 'xiaodoya-hot', STORE = 'kv', KEY = 'active';
  function openDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) return reject(new Error('no idb'));
      var req = indexedDB.open(DB, 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('idb error')); };
    });
  }
  function idbGet() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var r = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
        r.onsuccess = function () { resolve(r.result || null); };
        r.onerror = function () { reject(r.error); };
      });
    });
  }
  function idbPut(rec) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readwrite').objectStore(STORE).put(rec, KEY);
        tx.onsuccess = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function idbDel() {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction(STORE, 'readwrite').objectStore(STORE).delete(KEY);
        tx.onsuccess = function () { resolve(true); };
        tx.onerror = function () { resolve(false); };
      });
    }).catch(function () { return false; });
  }
  window.XDY_HOT = { get: idbGet, put: idbPut, del: idbDel };

  function failedVersion() {
    try { return localStorage.getItem('xiaodoya:v3:hotfail') || ''; } catch (e) { return ''; }
  }

  function loadLocal() {
    window.XDY_BOOT.source = 'apk';
    FILES.forEach(function (p) {
      var s = document.createElement('script');
      s.src = p;
      s.async = false;
      document.body.appendChild(s);
    });
  }

  function fail(rec, reason) {
    if (window.XDY_BOOT._failing) return;
    window.XDY_BOOT._failing = true;
    try { console.warn('[xiaodoya] hot bundle failed: ' + (reason || 'unknown')); } catch (e) {}
    try { localStorage.setItem('xiaodoya:v3:hotfail', rec.version || '1'); } catch (e) {}
    idbDel().then(function () {
      if (!window.__XDY_READY) location.reload();
    });
  }

  var hotBootError = false, hotBootMsg = '';
  window.addEventListener('error', function (e) {
    if (window.XDY_BOOT.source === 'hot' && !window.__XDY_READY) {
      hotBootError = true;
      hotBootMsg = (e && e.message) || 'script error';
    }
  });

  function loadHot(rec) {
    window.XDY_BOOT.source = 'hot';
    window.XDY_BOOT.hotFiles = rec.files; // load.js 按需内联 data/sync/vol/*.js
    window.XDY_BOOT.hotVersion = rec.version;
    window.XDY_BOOT.activeVersion = rec.version;
    hotBootError = false;
    try {
      FILES.forEach(function (p) {
        var code = rec.files[p];
        if (typeof code !== 'string') throw new Error('hot file missing: ' + p);
        var s = document.createElement('script');
        s.textContent = code;
        document.body.appendChild(s);
      });
    } catch (e) {
      fail(rec, e.message);
      return;
    }
    setTimeout(function () {
      if (!window.__XDY_READY || hotBootError) fail(rec, hotBootMsg || 'not ready after boot');
    }, 2500);
  }

  function boot() {
    idbGet().then(function (rec) {
      if (rec && rec.version && rec.files) {
        // APK 升级后，旧的热更包版本可能低于或等于壳版本：弃用并从 APK 内置资源启动
        if (cmpVer(rec.version, SHELL_VERSION) <= 0) { idbDel(); loadLocal(); return; }
        if (rec.version === failedVersion()) { idbDel(); loadLocal(); return; }
        loadHot(rec);
        return;
      }
      loadLocal();
    }).catch(function () { loadLocal(); });
  }
  boot();
})();
