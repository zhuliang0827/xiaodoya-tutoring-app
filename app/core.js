/* 小豆芽 · 核心运行时：状态、日期、路由、降级弹层、埋点 */
(function () {
  'use strict';

  var PREFIX = 'xiaodoya:v1:';
  var XDY = window.XDY = {};

  XDY.svg = {
    sprout: "<svg width='26' height='26' viewBox='0 0 26 26' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><path d='M13 23V12' stroke='#000000' stroke-width='2' stroke-linecap='round'/><path d='M13 13C7 13 4 9 5 4C10 4 13 7 13 13Z' fill='#23A094' stroke='#000000' stroke-width='2' stroke-linejoin='round'/><path d='M13 12C19 12 22 8 21 3C16 3 13 6 13 12Z' fill='#FFC900' stroke='#000000' stroke-width='2' stroke-linejoin='round'/></svg>",
    star: "<svg width='34' height='34' viewBox='0 0 28 28' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><path d='M14 2.5L17.2 10.2L25.5 10.8L19.2 16L21.3 24L14 19.5L6.7 24L8.8 16L2.5 10.8L10.8 10.2Z' fill='#FFC900' stroke='#000000' stroke-width='2' stroke-linejoin='round'/></svg>",
    starSmall: "<svg width='18' height='18' viewBox='0 0 28 28' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><path d='M14 2.5L17.2 10.2L25.5 10.8L19.2 16L21.3 24L14 19.5L6.7 24L8.8 16L2.5 10.8L10.8 10.2Z' fill='#FF90E8' stroke='#000000' stroke-width='2' stroke-linejoin='round'/></svg>",
    flame: "<svg width='22' height='22' viewBox='0 0 22 22' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><path d='M11 2C13 6 16 8 16 13A5 5 0 0 1 6 13C6 10 8 8 9 6C9.5 8 11 8.5 11 2Z' fill='#FF4D6D' stroke='#000000' stroke-width='1.8' stroke-linejoin='round'/></svg>",
    pencil: "<svg width='20' height='20' viewBox='0 0 20 20' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><path d='M3 17L4.5 12L14 2.5L17.5 6L8 15.5Z' fill='#FF90E8' stroke='#000000' stroke-width='1.8' stroke-linejoin='round'/><path d='M4.5 12L8 15.5' stroke='#000000' stroke-width='1.8'/></svg>",
    back: "<svg width='24' height='24' viewBox='0 0 24 24' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><path d='M15 4L7 12L15 20 M8 12H21' stroke='#000000' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/></svg>",
    clock: "<svg width='18' height='18' viewBox='0 0 18 18' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><circle cx='9' cy='9' r='7' stroke='#000000' stroke-width='1.8'/><path d='M9 5V9L12 11' stroke='#000000' stroke-width='1.8' stroke-linecap='round'/></svg>",
    room: "<svg width='18' height='18' viewBox='0 0 18 18' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><rect x='2' y='3' width='14' height='10' rx='2' stroke='#000000' stroke-width='1.8'/><path d='M6 15H12' stroke='#000000' stroke-width='1.8' stroke-linecap='round'/></svg>",
    avatar: "<svg class='avatar' viewBox='0 0 34 34' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><circle cx='17' cy='17' r='15' fill='#FFC900' stroke='#000000' stroke-width='2'/><circle cx='17' cy='13' r='5' fill='#FFFFFF' stroke='#000000' stroke-width='1.8'/><path d='M8 27Q17 20 26 27' stroke='#000000' stroke-width='1.8' stroke-linecap='round'/></svg>",
    underline: function (color) {
      return "<svg class='doodle' width='52' height='14' viewBox='0 0 64 16' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><path d='M2 10Q16 4 30 9T56 6' stroke='" + color + "' stroke-width='3' stroke-linecap='round'/><path d='M50 2L57 6L51 12' stroke='" + color + "' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'/></svg>";
    },
    checkbox: function (done) {
      return "<svg class='box' viewBox='0 0 18 18' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><rect x='1.5' y='1.5' width='15' height='15' rx='3' fill='" + (done ? '#23A094' : '#FFFFFF') + "' stroke='#000000' stroke-width='2'/>" + (done ? "<path d='M5 9.5L8 12.5L13.5 6' stroke='#000000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/>" : '') + "</svg>";
    },
    checkinDots: function (n) {
      var out = "<svg width='168' height='24' viewBox='0 0 168 24' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'>";
      for (var i = 0; i < 7; i++) {
        var x = 12 + i * 24;
        var done = i < n;
        out += "<circle cx='" + x + "' cy='12' r='8.5' fill='" + (done ? '#23A094' : '#FFFFFF') + "' stroke='#000000' stroke-width='2'/>";
        if (done) out += "<path d='M" + (x - 4) + " 12L" + (x - 1) + " 15L" + (x + 4) + " 9' stroke='#000000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/>";
      }
      return out + '</svg>';
    },
    tabs: [
      "<svg width='18' height='18' viewBox='0 0 18 18' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><path d='M2 8.5L9 2.5L16 8.5 M4 7.5V15.5H14V7.5 M7.5 15.5V11H10.5V15.5' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/></svg>",
      "<svg width='18' height='18' viewBox='0 0 18 18' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><path d='M2 3.5Q5.5 2.5 9 4.5Q12.5 2.5 16 3.5V14.5Q12.5 13.5 9 15.5Q5.5 13.5 2 14.5Z M9 4.5V15.5' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/></svg>",
      "<svg width='18' height='18' viewBox='0 0 18 18' fill='none' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'><path d='M2.5 15H15.5 M4.5 15V10.5 M9 15V4.5 M13.5 15V8' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/></svg>"
    ]
  };

  XDY.store = {
    get: function (key, fallback) {
      try {
        var raw = localStorage.getItem(PREFIX + key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (e) { return fallback; }
    },
    set: function (key, val) {
      try { localStorage.setItem(PREFIX + key, JSON.stringify(val)); } catch (e) {}
    },
    clear: function () {
      try {
        Object.keys(localStorage).forEach(function (k) {
          if (k.indexOf(PREFIX) === 0) localStorage.removeItem(k);
        });
      } catch (e) {}
    }
  };

  XDY.log = function (event, payload) {
    var q = XDY.store.get('events', []);
    q.push({ t: new Date().toISOString(), event: event, payload: payload || {} });
    if (q.length > 200) q = q.slice(-200);
    XDY.store.set('events', q);
  };

  XDY.todayKey = function () {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };

  function pad(n) { return String(n).padStart(2, '0'); }
  function fmtTime(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fmtMD(d) { return (d.getMonth() + 1) + '/' + d.getDate(); }

  XDY.runtime = function () {
    var mock = window.MOCK;
    var now = new Date();
    var stateParam = new URLSearchParams(location.search).get('state');
    var checkinDone = XDY.store.get('checkinDate', '') === XDY.todayKey();
    var goalOverrides = XDY.store.get('goals', {});
    var weekOffset = XDY.view.weekOffset || 0;

    var courses = mock.courses.map(function (c) {
      var start = new Date(now.getTime() + c.offsetMinutes * 60000);
      var end = new Date(start.getTime() + c.duration * 60000);
      var status = c.status;
      var badgeText = status === 'ended' ? '已完成' : (c.id === 'c_math_01' ? '即将开始' : '待上课');
      var badgeClass = status === 'ended' ? 'done' : (c.id === 'c_math_01' ? 'soon' : '');
      return Object.assign({}, c, {
        startAt: start.toISOString(),
        timeText: fmtTime(start) + '–' + fmtTime(end),
        displayStatus: status,
        badgeText: badgeText,
        badgeClass: badgeClass
      });
    });

    var goals = mock.goals.map(function (g) {
      return Object.assign({}, g, { done: Object.prototype.hasOwnProperty.call(goalOverrides, g.id) ? !!goalOverrides[g.id] : g.done });
    });

    var baseReport = weekOffset === 0 ? mock.report : {
      weekOffset: -1, hours: 7.0, hoursDelta: -1.5, completion: 88,
      mastery: { math: 78, chinese: 86, english: 72 },
      wrongPending: 9, checkinDays: 4
    };
    var rep = Object.assign({}, baseReport, {
      weekStart: fmtMD(new Date(now.getTime() + (weekOffset * 7 - 6) * 86400000)),
      weekEnd: fmtMD(new Date(now.getTime() + weekOffset * 7 * 86400000))
    });

    var notes = mock.teacherNotes.map(function (n) {
      return Object.assign({}, n, { dateText: fmtMD(new Date(now.getTime() + n.offsetDays * 86400000)) });
    });

    var doneCount = courses.filter(function (c) { return c.displayStatus === 'ended'; }).length;

    return {
      now: now,
      student: Object.assign({}, mock.student, { streak: mock.student.streak + (checkinDone ? 1 : 0) }),
      courses: courses,
      goals: goals,
      report: rep,
      wrongItems: mock.wrongItems,
      teacherNotes: notes,
      copy: mock.copy,
      checkinDone: checkinDone,
      doneCount: doneCount,
      totalCount: courses.length,
      stateParam: stateParam
    };
  };

  XDY.view = { tab: 'home', courseId: 'c_math_01', weekOffset: 0, scroll: { home: 0, class: 0, report: 0 } };

  XDY.toast = function (msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(XDY._toastTimer);
    XDY._toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  };

  XDY.sheet = function (opts) {
    var overlay = document.getElementById('overlay');
    var box = document.getElementById('sheet');
    var html = "<div class='row between'><div class='t-display sheet-title'>" + opts.title + '</div>';
    html += "<button class='badge' data-close='1' aria-label='关闭'>✕</button></div>";
    if (opts.body) html += "<div class='t-body'>" + opts.body + '</div>';
    if (opts.list) {
      html += "<div class='sheet-list'>";
      opts.list.forEach(function (item) {
        html += "<div class='card row between' style='padding:10px 12px;box-shadow:none'>";
        html += "<div><div class='t-body' style='font-weight:700'>" + item.title + "</div><div class='t-meta'>" + item.meta + '</div></div>';
        html += "<span class='badge error'>待复习 " + item.pending + ' 题</span></div>';
      });
      html += '</div>';
    }
    if (opts.actions) {
      html += "<div class='row' style='justify-content:flex-end;gap:8px'>";
      opts.actions.forEach(function (a) {
        html += "<button class='badge" + (a.primary ? ' soon' : '') + "' data-act='" + a.id + "'>" + a.label + '</button>';
      });
      html += '</div>';
    }
    box.innerHTML = html;
    overlay.classList.add('open');
    box.onclick = function (e) {
      var close = e.target.closest('[data-close]');
      var act = e.target.closest('[data-act]');
      if (close || e.target === overlay) { XDY.closeSheet(); return; }
      if (act && opts.onAction) opts.onAction(act.getAttribute('data-act'));
    };
    overlay.onclick = function (e) { if (e.target === overlay) XDY.closeSheet(); };
    XDY._sheetOpen = true;
  };

  XDY.closeSheet = function () {
    document.getElementById('overlay').classList.remove('open');
    XDY._sheetOpen = false;
  };

  XDY.navigate = function (tab, courseId, skipHistory) {
    XDY.view.scroll[XDY.view.tab] = document.getElementById('content').scrollTop;
    XDY.view.tab = tab;
    if (courseId) XDY.view.courseId = courseId;
    var hash = '#/' + tab + (tab === 'class' ? '/' + XDY.view.courseId : '');
    if (location.hash !== hash) {
      if (skipHistory) location.replace(hash);
      else location.hash = hash;
    } else {
      XDY.render();
    }
  };

  XDY.parseHash = function () {
    var h = (location.hash || '#/home').replace(/^#\/?/, '');
    var parts = h.split('/');
    var tab = ['home', 'class', 'report'].indexOf(parts[0]) >= 0 ? parts[0] : 'home';
    var courseId = parts[1] || XDY.view.courseId;
    if (tab !== XDY.view.tab) {
      XDY.view.scroll[XDY.view.tab] = document.getElementById('content').scrollTop;
    }
    XDY.view.tab = tab;
    if (courseId) XDY.view.courseId = courseId;
    XDY.render();
  };

  XDY.renderTabs = function () {
    var tabs = [
      { id: 'home', label: 'HOME' },
      { id: 'class', label: 'CLASS' },
      { id: 'report', label: 'REPORT' }
    ];
    var pill = document.getElementById('tab-pill');
    pill.innerHTML = tabs.map(function (t, i) {
      var active = XDY.view.tab === t.id;
      return "<button class='tab-item" + (active ? ' active' : '') + "' data-tab='" + t.id + "' aria-current='" + (active ? 'page' : 'false') + "'>" +
        XDY.svg.tabs[i] + "<span class='tab-label'>" + t.label + '</span></button>';
    }).join('');
    pill.querySelectorAll('[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        XDY.log('tab_switch', { to: btn.getAttribute('data-tab') });
        XDY.navigate(btn.getAttribute('data-tab'));
      });
    });
  };

  XDY.render = function () {
    var ctx = XDY.runtime();
    var page = window.Pages[XDY.view.tab];
    var content = document.getElementById('content');
    content.innerHTML = page.render(ctx);
    page.bind(content, ctx);
    XDY.renderTabs();
    content.scrollTop = XDY.view.scroll[XDY.view.tab] || 0;
    document.title = '小豆芽 · ' + ({ home: '今日学习', class: '课程详情', report: '本周成长' }[XDY.view.tab]);
    XDY.log('page_view', { page: XDY.view.tab });
  };

  XDY.back = function () {
    if (XDY._sheetOpen) { XDY.closeSheet(); return true; }
    if (XDY.view.tab !== 'home') { XDY.navigate('home'); return true; }
    var now = Date.now();
    if (XDY._lastBack && now - XDY._lastBack < 2000) {
      if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
        window.Capacitor.Plugins.App.exitApp();
      } else {
        XDY.toast('已回到首页');
      }
      return true;
    }
    XDY._lastBack = now;
    XDY.toast('再按一次返回键退出');
    return false;
  };

  XDY.init = function () {
    function tick() {
      var d = new Date();
      document.getElementById('clock').textContent = pad(d.getHours()) + ':' + pad(d.getMinutes());
    }
    tick();
    setInterval(tick, 30000);
    window.addEventListener('hashchange', XDY.parseHash);
    document.addEventListener('backbutton', function (e) { e.preventDefault(); XDY.back(); });
    XDY.parseHash();
  };
})();
