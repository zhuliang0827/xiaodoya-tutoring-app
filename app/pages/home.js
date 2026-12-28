/* S-01 首页 · 今日学习 */
(function () {
  'use strict';
  window.Pages = window.Pages || {};

  function dateLine(d) {
    var weeks = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + weeks[d.getDay()] + '　课后时光';
  }

  window.Pages.home = {
    render: function (ctx) {
      if (ctx.stateParam === 'empty') {
        return "<div class='row between brand'><span class='row' style='gap:6px'>" + XDY.svg.sprout + "<span class='t-display brand-name'>小豆芽</span></span>" +
          "<span class='chip'>" + ctx.student.name + ' · ' + ctx.student.grade + '年级</span></div>' +
          "<div class='card empty-state col'><div class='t-display t-26'>今天没有课</div>" +
          "<div class='t-meta'>好好休息，明天继续加油鸭 ✦</div></div>";
      }
      if (ctx.stateParam === 'error') {
        return "<div class='row between brand'><span class='row' style='gap:6px'>" + XDY.svg.sprout + "<span class='t-display brand-name'>小豆芽</span></span>" +
          "<span class='chip'>" + ctx.student.name + ' · ' + ctx.student.grade + '年级</span></div>' +
          "<div class='card empty-state col'><div class='t-display t-26'>数据读取异常</div>" +
          "<div class='t-meta'>本地数据暂时不可用</div>" +
          "<button class='badge soon' id='retry-load'>重新加载</button></div>";
      }

      var pct = Math.round(ctx.doneCount / ctx.totalCount * 100);
      var remaining = ctx.totalCount - ctx.doneCount;
      var h = "<div class='row between brand'><span class='row' style='gap:6px'>" + XDY.svg.sprout +
        "<span class='t-display brand-name'>" + ctx.copy.brand + '</span></span>' +
        "<span class='chip'>" + ctx.student.name + ' · ' + ctx.student.grade + '年级</span></div>';

      h += "<div class='col greeting'><div class='t-display t-26'>" + ctx.copy.greeting + '</div>' +
        "<div class='t-meta'>" + dateLine(ctx.now) + '</div></div>';

      h += "<section class='card progress-card col' aria-label='今日任务进度'>" +
        "<div class='row between progress-top'>" +
        "<div class='col' style='gap:2px'><div class='t-title'>" + ctx.copy.progressTitle + '</div>' +
        "<div class='t-muted'>已完成 " + ctx.doneCount + ' 节 · 还剩 ' + remaining + ' 节</div></div>' +
        "<div class='grow' style='text-align:right'>" +
        "<span class='t-num' style='font-size:34px'>" + ctx.doneCount + '/' + ctx.totalCount + '</span>' +
        "<span id='progress-star' style='display:inline-block;vertical-align:middle;margin-left:6px'>" + XDY.svg.star + '</span></div></div>' +
        "<div class='track'><div class='track-fill' style='--target:" + pct + "%'></div></div>" +
        "<div class='t-meta'>" + ctx.copy.progressNote + '</div></section>';

      h += "<div class='row between section-title'><div class='row' style='gap:8px'>" +
        "<span class='t-display t-22'>" + ctx.copy.scheduleTitle + '</span>' +
        XDY.svg.underline('#FF90E8') + "</div><span class='t-muted'>共 " + ctx.totalCount + ' 节</span></div>';

      ctx.courses.forEach(function (c) {
        h += "<button class='card pressable course-card' data-course='" + c.id + "'>" +
          "<span class='subject-box " + c.subject + "'>" + c.char + '</span>' +
          "<span class='col grow' style='gap:4px'><span class='course-title'>" + c.title + '</span>' +
          "<span class='course-meta'>" + c.timeText + ' · ' + c.teacher + '</span></span>' +
          "<span class='badge " + c.badgeClass + "'>" + c.badgeText + '</span></button>';
      });

      h += "<button class='sticky pressable row between' id='checkin-btn' style='width:100%;min-height:48px;text-align:left'>" +
        "<span class='row' style='gap:8px'>" + XDY.svg.flame +
        "<span class='sticky-text'>连续打卡 " + ctx.student.streak + ' 天！</span></span>' +
        "<span class='t-body' style='font-weight:600'>" + (ctx.checkinDone ? '今日已打卡 ✓' : '去打卡 →') + '</span></button>';

      return h;
    },

    bind: function (root, ctx) {
      root.querySelectorAll('[data-course]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-course');
          XDY.log('course_open', { courseId: id });
          XDY.navigate('class', id);
        });
      });

      var checkin = root.querySelector('#checkin-btn');
      if (checkin) {
        checkin.addEventListener('click', function () {
          if (XDY.store.get('checkinDate', '') === XDY.todayKey()) {
            XDY.toast('今天已经打过卡啦 ✓');
            return;
          }
          XDY.store.set('checkinDate', XDY.todayKey());
          XDY.log('checkin_tap', { ok: true });
          XDY.render();
          var star = document.getElementById('progress-star');
          if (star) star.classList.add('star-pop');
          XDY.toast('打卡成功！连续打卡 ' + (ctx.student.streak + 1) + ' 天 ✦');
        });
      }

      var retry = root.querySelector('#retry-load');
      if (retry) retry.addEventListener('click', function () { location.href = location.pathname; });
    }
  };
})();
