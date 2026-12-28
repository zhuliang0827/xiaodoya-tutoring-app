/* 小豆芽 · 启动入口 */
(function () {
  'use strict';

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

  // PWA 预览用 Service Worker（Capacitor 内不注册）
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.Capacitor) {
    navigator.serviceWorker.register('./sw.js').catch(function () {});
  }
})();
