/* S-02 课程详情 · 分数应用题 */
(function () {
  'use strict';
  window.Pages = window.Pages || {};

  window.Pages['class'] = {
    render: function (ctx) {
      var course = ctx.courses.find(function (c) { return c.id === XDY.view.courseId; }) || ctx.courses[1];
      var goals = ctx.goals.filter(function (g) { return g.courseId === course.id; });
      var subjectEn = { math: 'MATH', chinese: 'CHINESE', english: 'ENGLISH' }[course.subject] || 'COURSE';
      var ctaText = course.displayStatus === 'ended' ? '查看课堂回放  →'
        : (course.displayStatus === 'ongoing' ? '正在上课 · 进入教室  →' : ctx.copy.classCta);

      var h = "<div class='row between' style='height:34px'>" +
        "<button class='row' id='back-btn' style='gap:8px;min-height:48px' aria-label='返回首页'>" +
        XDY.svg.back + "<span class='t-display t-22'>" + ctx.copy.classNav + '</span></button>' +
        "<button class='pressable' id='bookmark-btn' style='min-width:48px;min-height:48px' aria-label='收藏课程'>" +
        XDY.svg.star + '</button></div>';

      h += "<section class='hero col'>" +
        "<div class='row between'><span class='tag-dark'>" + subjectEn + ' · ' + course.char + '</span>' +
        "<span class='tag-light'>" + (course.lesson ? '第 ' + course.lesson + ' 讲' : '培优班') + '</span></div>' +
        "<div class='t-display t-30'>" + course.title.replace(/^[^·]+·\s*/, '') + '</div>' +
        "<div class='t-body' style='font-weight:600'>三年级 · 秋季" + ({ math: '数学', chinese: '语文', english: '英语' }[course.subject] || '学科') + '培优班</div>' +
        "<div class='row' style='gap:8px'>" + XDY.svg.avatar +
        "<div class='col' style='gap:2px'><div class='t-body' style='font-weight:700'>" + course.teacher + '</div>' +
        "<div class='t-meta'>" + (course.tutorYears || 8) + ' 年教龄 · ★ ' + (course.tutorRating || '4.8') + '</div></div></div>' +
        (course.preview ? "<span class='tag-preview'>" + course.preview + '</span>' : '') +
        '</section>';

      h += "<section class='card info-card col'>" +
        "<div class='row' style='gap:8px'>" + XDY.svg.clock +
        "<span class='t-body' style='font-weight:600'>今天 " + course.timeText + '（' + course.duration + ' 分钟）</span></div>' +
        "<div class='row' style='gap:8px'>" + XDY.svg.room +
        "<span class='t-body' style='font-weight:600'>线上直播 · " + (course.room || '教室 301') + '</span></div></section>';

      h += "<div class='row section-title' style='gap:8px'>" +
        "<span class='t-display t-22'>" + ctx.copy.goalsTitle + '</span>' + XDY.svg.underline('#23A094') + '</div>';

      h += "<section class='card checklist col'>";
      goals.forEach(function (g) {
        h += "<div class='row goal-row" + (g.done ? ' done' : '') + "' data-goal='" + g.id + "'>" +
          XDY.svg.checkbox(g.done) + "<span class='t-body goal-text'>" + g.text + '</span></div>';
      });
      h += '</section>';

      h += "<div class='sticky flat row' style='gap:8px;min-height:58px'>" + XDY.svg.pencil +
        "<span class='t-body grow' style='font-weight:600'>" + ctx.copy.classPrep + '</span></div>';

      h += "<button class='cta pressable pressable-pink' id='enter-cta'>" +
        "<span class='t-display'>" + ctaText + '</span></button>';
      return h;
    },

    bind: function (root, ctx) {
      root.querySelector('#back-btn').addEventListener('click', function () { XDY.navigate('home'); });
      root.querySelector('#bookmark-btn').addEventListener('click', function () {
        var key = 'bookmark:' + XDY.view.courseId;
        var on = !XDY.store.get(key, false);
        XDY.store.set(key, on);
        XDY.log('bookmark_toggle', { courseId: XDY.view.courseId, on: on });
        XDY.toast(on ? '已加入收藏 ★' : '已取消收藏');
      });

      root.querySelectorAll('[data-goal]').forEach(function (row) {
        row.addEventListener('click', function () {
          var id = row.getAttribute('data-goal');
          var overrides = XDY.store.get('goals', {});
          var g = ctx.goals.find(function (x) { return x.id === id; });
          overrides[id] = !g.done;
          XDY.store.set('goals', overrides);
          XDY.log('goal_toggle', { goalId: id, done: overrides[id] });
          XDY.render();
        });
      });

      root.querySelector('#enter-cta').addEventListener('click', function () {
        XDY.log('cta_enter_class', { courseId: XDY.view.courseId });
        XDY.sheet({
          title: '课堂入口',
          body: '上课前 5 分钟开放。当前为 V1 演示版，暂未接入直播推流。',
          actions: [{ id: 'ok', label: '知道了', primary: true }],
          onAction: function () { XDY.closeSheet(); }
        });
      });
    }
  };
})();
