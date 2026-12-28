/* 小豆芽 · 启动入口 */
(function () {
  'use strict';

  var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform &&
    window.Capacitor.isNativePlatform());
  document.body.classList.add(isNative ? 'native' : 'preview');

  XDY.init();

  var focus = new URLSearchParams(location.search).get('focus');
  if (focus) {
    setTimeout(function () {
      var el = document.getElementById(focus);
      if (el) el.scrollIntoView({ block: 'center' });
    }, 50);
  }

  document.addEventListener('backbutton', function (e) {
    e.preventDefault();
    XDY.back();
  });

  // Capacitor Android 物理返回键
  function bindCapacitorBack() {
    var cap = window.Capacitor;
    if (!cap || !cap.Plugins || !cap.Plugins.App) return;
    cap.Plugins.App.addListener('backButton', function () {
      XDY.back();
    });
  }
  if (window.Capacitor) bindCapacitorBack();
  else window.addEventListener('capacitorready', bindCapacitorBack);

  // Capacitor 状态栏：纸色底 + 深色图标；Android 15+ edge-to-edge 时读原生高度补顶部安全区
  function bindStatusBar() {
    var plugins = window.Capacitor && window.Capacitor.Plugins;
    var sb = plugins && plugins.StatusBar;
    if (!sb) return;
    function safe(fn) {
      try {
        var p = fn();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      } catch (e) {}
    }
    safe(function () { return sb.setStyle({ style: 'LIGHT' }); });
    safe(function () { return sb.setBackgroundColor({ color: '#FCFAF2' }); });
    safe(function () { return sb.setOverlaysWebView({ overlay: false }); });
    safe(function () {
      return sb.getInfo().then(function (info) {
        if (info && info.overlays && info.height > 0) {
          document.documentElement.style.setProperty('--status-top', info.height + 'px');
        }
      });
    });
  }
  if (window.Capacitor) bindStatusBar();
  else window.addEventListener('capacitorready', bindStatusBar);

  // PWA 预览用 Service Worker（Capacitor 内不注册）
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.Capacitor) {
    navigator.serviceWorker.register('./sw.js').catch(function () {});
  }
})();
