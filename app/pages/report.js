/* S-03 学习报告 · 本周成长 */
(function () {
  'use strict';
  window.Pages = window.Pages || {};

  var MASTERY = [
    { key: 'math', label: '数学', color: '#FF90E8', width: 193 },
    { key: 'chinese', label: '语文', color: '#23A094', width: 209 },
    { key: 'english', label: '英语', color: '#FFC900', width: 177 }
  ];

  window.Pages.report = {
    render: function (ctx) {
      var r = ctx.report;
      var weekLabel = (r.weekOffset === 0 ? '本周' : '上周') + ' ' + r.weekStart + ' – ' + r.weekEnd;
      var delta = r.hoursDelta >= 0 ? '↑ 比上周 +' + r.hoursDelta.toFixed(1) + 'h'
        : '↓ 比上周 ' + r.hoursDelta.toFixed(1) + 'h';
      var note = ctx.teacherNotes[0];

      var h = "<div class='row between' style='height:36px'>" +
        "<span class='t-display t-24'>" + ctx.copy.reportTitle + '</span>' +
        "<button class='chip' id='week-btn' style='min-height:48px'>" + weekLabel + ' ▾</button></div>';

      h += "<div class='kpi-row'>" +
        "<section class='card kpi col'><div class='t-title'>学习时长</div>" +
        "<div class='t-num kpi-value'>" + r.hours.toFixed(1) + ' h</div>' +
        "<div class='t-body' style='font-weight:700;color:var(--teal)'>" + delta + '</div></section>' +
        "<section class='card kpi pink col'><div class='t-title'>任务完成</div>" +
        "<div class='t-num kpi-value'>" + r.completion + '%</div>' +
        "<div class='t-body' style='font-weight:700'>连续打卡 " + ctx.student.streak + ' 天</div></section></div>';

      h += "<div class='row section-title' style='gap:8px'>" +
        "<span class='t-display t-22'>" + ctx.copy.masteryTitle + '</span>' + XDY.svg.underline('#FFC900') + '</div>';

      h += "<section class='card mastery col'>";
      MASTERY.forEach(function (m) {
        var val = r.mastery[m.key];
        h += "<div class='row mastery-row' style='gap:8px'>" +
          "<span class='mastery-name'>" + m.label + '</span>' +
          "<div class='mastery-track'><div class='mastery-fill' style='--target:" + (val / 100 * 100) + "%;background:" + m.color + "'></div></div>" +
          "<span class='t-num mastery-pct'>" + val + '%</span></div>';
      });
      h += '</section>';

      h += "<button class='card pressable entry-card row between' id='wrong-btn' style='width:100%;text-align:left'>" +
        "<span class='row' style='gap:8px'><span class='badge error'>待复习 " + r.wrongPending + ' 题</span>' +
        "<span class='t-body' style='font-weight:700'>错题本</span></span>" +
        "<span class='t-body' style='font-weight:600'>去订正 →</span></button>";

      h += "<section class='card checkin-card row between'>" +
        "<span class='t-body' style='font-weight:600'>本周打卡&nbsp; " + r.checkinDays + '/7 天</span>' +
        XDY.svg.checkinDots(r.checkinDays) + '</section>';

      h += "<section class='sticky note-card col' style='transform:rotate(-2deg)'>" +
        "<div class='row between'><span class='t-display' style='font-size:16px'>" + ctx.copy.noteTitle + '</span>' +
        XDY.svg.starSmall + '</div>' +
        "<div class='t-body' style='width:300px'>" + note.text + '</div>' +
        "<div class='t-meta' style='color:var(--ink-2)'>—— " + note.teacher + ' · ' + note.dateText + '</div></section>';

      return h;
    },

    bind: function (root, ctx) {
      root.querySelector('#week-btn').addEventListener('click', function () {
        XDY.view.weekOffset = XDY.view.weekOffset === 0 ? -1 : 0;
        XDY.log('report_week_switch', { weekOffset: XDY.view.weekOffset });
        XDY.render();
        XDY.toast(XDY.view.weekOffset === 0 ? '已切到本周' : '已切到上周');
      });

      root.querySelector('#wrong-btn').addEventListener('click', function () {
        XDY.log('wrongbook_open', {});
        XDY.sheet({
          title: '错题本',
          body: 'V1 仅展示 mock 错题数量与科目，订正页在 V1.1 开放。',
          list: ctx.wrongItems.map(function (w) {
            return { title: w.title, meta: ({ math: '数学', chinese: '语文', english: '英语' }[w.subject] || '科目'), pending: w.pending };
          }),
          actions: [{ id: 'ok', label: '关闭', primary: true }],
          onAction: function () { XDY.closeSheet(); }
        });
      });
    }
  };
})();
