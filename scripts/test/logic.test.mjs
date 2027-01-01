#!/usr/bin/env node
/* 小豆芽 · 核心逻辑测试（无浏览器、无依赖；node scripts/test/logic.test.mjs）
 * 覆盖：数据完整性、判题、能力模型、SRS 错题闭环、每日计划、周统计、打卡、状态迁移、
 *       备份恢复、分册懒加载、数学生成器、课外拓展、周考/月考、家长设置与时长、快照、报错与开放题
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/* --- 最小 DOM/存储桩 --- */
const mem = new Map();
const localStorageStub = {
  get length() { return mem.size; },
  key: (i) => Array.from(mem.keys())[i] ?? null,
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); }
};
const ctx = {
  console,
  localStorage: localStorageStub,
  document: {},
  location: { hash: '', hostname: '127.0.0.1', search: '' },
  navigator: { onLine: true }
};
ctx.window = ctx;
vm.createContext(ctx);

const load = (rel) => vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
['app/version.js', 'app/data/curriculum/meta.js', 'app/data/curriculum/topics.js', 'app/data/curriculum/questions.js',
  'app/data/sync/meta.js', 'app/extra.js', 'app/data/extra/packs.js', 'app/core.js'].forEach(load);
const XDY = ctx.XDY;

const pad2 = (n) => String(n).padStart(2, '0');
const dk = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const dateAfter = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return dk(d); };
const TODAY = XDY.todayKey();

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + (e && e.stack || e)); process.exitCode = 1; }
}

console.log('小豆芽核心逻辑测试');

/* 1. 数据完整性 */
test('数据包：小学语数英 1066 知识点 / 4264 题', () => {
  assert.equal(XDY.data.meta.stats.topics, 1066);
  assert.equal(XDY.data.meta.stats.questions, 4264);
  assert.equal(XDY.data.meta.stats.volumes, 32);
  let noQ = 0;
  for (const id of Object.keys(XDY.data.meta.subjects.reduce((acc, s) => {
    s.volumes.forEach(v => v.units.forEach(u => u.topics.forEach(t => { acc[t] = 1; })));
    return acc;
  }, {}))) { if (!XDY.data.questions(id).length) noQ++; }
  assert.equal(noQ, 0);
});

/* 2. 判题 */
test('判题：选择题 / 整数 / 小数 / 分数等价 / 全角逗号', () => {
  assert.equal(XDY.isCorrect({ type: 'choice', answer: 'C' }, 'C'), true);
  assert.equal(XDY.isCorrect({ type: 'choice', answer: 'C' }, 'A'), false);
  assert.equal(XDY.numEqual('48', '48'), true);
  assert.equal(XDY.numEqual('0.5', '1/2'), true);
  assert.equal(XDY.numEqual('2/16', '1/8'), true);
  assert.equal(XDY.numEqual('2，3', '2,3'), true);
  assert.equal(XDY.numEqual('3', '4'), false);
  assert.equal(XDY.numEqual('', '1'), false);
});

/* 3. 档案与状态 */
test('档案：最多两个、切换与按年级取册次', () => {
  XDY.children.save([
    { id: 'kid1', name: '朵朵', grade: 3, semester: '上' },
    { id: 'kid2', name: '小宝', grade: 1, semester: '上' }
  ]);
  XDY.children.setCurrent('kid2');
  assert.equal(XDY.children.current().name, '小宝');
  assert.equal(XDY.children.volumes(XDY.children.current()).length, 2); // 一年级无英语
  XDY.children.setCurrent('kid1');
  assert.equal(XDY.children.volumes(XDY.children.current()).length, 3);
});

test('能力模型：schemaVersion=5；连续答对 4 次标准题才掌握，有提示则打折', () => {
  let st = XDY.state.get('kid1');
  assert.equal(st.schemaVersion, 5);
  assert.equal(XDY.topicStatus(st, 'cnm_p074'), 'u');
  for (let i = 0; i < 3; i++) XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q' + i, true, { difficulty: 'standard' });
  st = XDY.state.get('kid1');
  assert.equal(XDY.topicStatus(st, 'cnm_p074'), 'l', '3 次答对 p<0.8 仍为学习中');
  assert.ok(Math.abs(st.topics.cnm_p074.p - 0.8078) < 1e-3);
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q3', true, { difficulty: 'standard' });
  st = XDY.state.get('kid1');
  assert.equal(XDY.topicStatus(st, 'cnm_p074'), 'm', '第 4 次答对掌握');
  assert.equal(st.topics.cnm_p074.n, 4);
  assert.equal(st.topics.cnm_p074.lv, 1);
  assert.equal(st.topics.cnm_p074.halfLife, 7);
  assert.equal(st.topics.cnm_p074.due, dateAfter(7), '掌握后安排 7 天后复习');
  // 提示折扣：同样 4 次答对但都用了提示 → 不掌握
  for (let i = 0; i < 4; i++) XDY.recordAnswer('kid1', 'cnm_p003', 'cnm_p003_q' + i, true, { difficulty: 'standard', hint: 1 });
  assert.notEqual(XDY.topicStatus(XDY.state.get('kid1'), 'cnm_p003'), 'm', '用提示增益 ×0.6 不应掌握');
});

test('SRS 错题：答错入本 due 明天 → 对 1/2 次间隔 3/7 天 → 对 3 次毕业', () => {
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q1', false, { difficulty: 'standard', picked: 'A', tag: 'careless' });
  let st = XDY.state.get('kid1');
  let w = st.wrong['cnm_p074_q1'];
  assert.ok(w);
  assert.equal(w.reps, 0);
  assert.equal(w.ease, 2.5);
  assert.equal(w.iv, 1);
  assert.equal(w.due, dateAfter(1));
  assert.equal(w.tag, 'careless');
  assert.equal(XDY.topicStatus(st, 'cnm_p074'), 'l', '答错后掌握度回退');
  assert.ok(st.errlog.some(e => e.qid === 'cnm_p074_q1' && e.picked === 'A'));
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q1', true);
  w = XDY.state.get('kid1').wrong['cnm_p074_q1'];
  assert.equal(w.reps, 1); assert.equal(w.iv, 3); assert.equal(w.due, dateAfter(3));
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q1', true);
  w = XDY.state.get('kid1').wrong['cnm_p074_q1'];
  assert.equal(w.reps, 2); assert.equal(w.iv, 7);
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q1', true);
  st = XDY.state.get('kid1');
  assert.equal(st.wrong['cnm_p074_q1'], undefined, '连续答对 3 次应移出错题本');
  assert.equal(st.questions['cnm_p074_q1'], undefined);
});

test('每日计划：到期错题 / 到期知识点 / 新学', () => {
  const child = XDY.children.current();
  let plan = XDY.dailyPlan(child, XDY.state.get('kid1'));
  assert.equal(plan.dueWrong.length, 0);
  // 答错后 due 明天：今天不算到期
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q2', false, { difficulty: 'standard' });
  plan = XDY.dailyPlan(child, XDY.state.get('kid1'));
  assert.equal(plan.dueWrong.length, 0);
  // 把 due 改成今天 → 到期
  let st = XDY.state.get('kid1');
  st.wrong['cnm_p074_q2'].due = TODAY;
  st.topics.cnm_p074.due = TODAY;
  st.topics.cnm_p074.lv = 1;
  XDY.state.save('kid1', st);
  plan = XDY.dailyPlan(child, XDY.state.get('kid1'));
  assert.equal(plan.dueWrong.length, 1);
  assert.equal(plan.dueWrong[0].qid, 'cnm_p074_q2');
  assert.ok(plan.dueTopics.some(t => t.id === 'cnm_p074'));
  assert.ok(plan.nextLearn && plan.nextLearn.topic);
  // 清掉错题（答对 3 次）
  for (let i = 0; i < 3; i++) XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q2', true);
  plan = XDY.dailyPlan(child, XDY.state.get('kid1'));
  assert.equal(plan.dueWrong.length, 0);
  assert.equal(XDY.todayTask(child, XDY.state.get('kid1')).kind, 'learn');
});

test('抽题：4 题难度不降序含挑战题；同难度随机；变式题与报错过滤', () => {
  const qs = XDY.pickQuestions('cnm_p074');
  assert.equal(qs.length, 4);
  assert.equal(qs.filter(q => q.difficulty === 'challenge').length, 1);
  const rank = { basic: 0, standard: 1, advanced: 2, challenge: 3 };
  for (let i = 1; i < qs.length; i++) assert.ok(rank[qs[i].difficulty] >= rank[qs[i - 1].difficulty]);
  const keys = new Set();
  for (let n = 0; n < 20; n++) keys.add(XDY.pickQuestions('cnm_p074').map(q => q.id).join(','));
  assert.ok(keys.size > 1, '同难度题应随机排序');
  // 数学知识点追加 2 道变式生成题
  const mathTopic = XDY.data.volumeTopics(XDY.data.volume('math-3-1'))
    .find(t => t && XDY.extra.variantSkill(t));
  assert.ok(mathTopic, '三年级上册应有可识别为口算变式的数学知识点');
  const withV = XDY.pickQuestions(mathTopic.id, { variants: true });
  assert.equal(withV.length, XDY.data.questions(mathTopic.id).length + 2);
  assert.equal(withV.filter(q => q.variantOf === mathTopic.id && String(q.id).indexOf('gen:') === 0).length, 2);
  // 报错标记为 error 的题不再抽到
  const st = XDY.state.get('kid1');
  const banned = qs[0].id;
  XDY.report.add('kid1', { qid: banned, kind: 'error', note: '答案错' });
  const st2 = XDY.state.get('kid1');
  assert.equal(XDY.report.isFlagged(st2, banned), true);
  const after = XDY.pickQuestions('cnm_p074', { state: st2 });
  assert.equal(after.some(q => q.id === banned), false);
  assert.equal(after.length, 3);
  XDY.report.clear('kid1');
  assert.equal(XDY.report.isFlagged(XDY.state.get('kid1'), banned), false);
  assert.ok(st);
});

test('周统计与打卡：时长 / 提示计入当日与本周', () => {
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q4', true, { difficulty: 'standard', ms: 4000, hint: 1 });
  const ws = XDY.weekStats('kid1', 0);
  assert.ok(ws.questions >= 10, '至少记录了 10 次作答');
  assert.ok(ws.correct > 0 && ws.rate > 0 && ws.rate <= 100);
  assert.ok(ws.ms >= 4000);
  assert.ok(ws.hint >= 1);
  const st = XDY.state.get('kid1');
  const r1 = XDY.checkin(XDY.children.current(), st);
  const r2 = XDY.checkin(XDY.children.current(), XDY.state.get('kid1'));
  assert.equal(r1.streak >= 1, true);
  assert.equal(r2.done, true);
});

test('掌握度：按孩子当前年级册次统计（能力模型口径）', () => {
  const m = XDY.subjectMastery('kid1');
  assert.equal(m.length, 3);
  const math = m.find(x => x.id === 'math');
  const st = XDY.state.get('kid1');
  let learned = 0, mastered = 0;
  math.volume.units.forEach(u => u.topics.forEach(t => {
    const s = XDY.topicStatus(st, t);
    if (s !== 'u') learned++;
    if (s === 'm') mastered++;
  }));
  assert.equal(math.learned, learned);
  assert.equal(math.mastered, mastered);
  assert.equal(math.total, 31);
  assert.ok(mastered >= 1);
});

/* 3.5 同步练（分册懒加载 + 聪聪学堂） */
test('分册懒加载：未加载时 loaded=false，attach 单册后仅该册可用', () => {
  const sm = XDY.sync.meta;
  assert.ok(sm && sm.stats && sm.stats.lessons === 2039 && sm.stats.questions === 13895);
  assert.equal(XDY.sync.loaded('math-1-1'), false, '初始未加载任何分册');
  assert.equal(XDY.sync.lesson('g1up-2026-u1-exam'), null);
  const volDir = path.join(ROOT, 'app/data/sync/vol');
  const files = fs.readdirSync(volDir).filter(f => f.endsWith('.js')).sort();
  assert.equal(files.length, 32, '32 册各一个数据文件');
  load('app/data/sync/vol/math-1-1.js');
  const obj = ctx.XDY_SYNC_VOL['math-1-1'];
  assert.ok(obj && Object.keys(obj).length > 0);
  XDY.sync.attach(obj);
  assert.equal(XDY.sync.loaded('math-1-1'), true);
  assert.equal(XDY.sync.loaded('math-3-1'), false, '其他册仍未加载');
  assert.ok(XDY.sync.lesson('g1up-2026-u1-exam'), '已加载册次课次可查');
  // 加载全部册次
  files.forEach((f) => {
    load('app/data/sync/vol/' + f);
    Object.keys(ctx.XDY_SYNC_VOL).forEach((vid) => { if (ctx.XDY_SYNC_VOL[vid]) XDY.sync.attach(ctx.XDY_SYNC_VOL[vid]); });
  });
  assert.equal(XDY.sync.loaded('math-3-1'), true);
  assert.equal(Object.keys(ctx.XDY_SYNC_LESSONS).length, 2039);
});

test('同步练数据：课时/题目/知识点讲解与题型覆盖', () => {
  const sm = XDY.sync.meta;
  const lessons = ctx.XDY_SYNC_LESSONS;
  const ids = Object.keys(lessons);
  assert.equal(sm.stats.lessons, ids.length);
  const types = new Set();
  let withKn = 0, qCount = 0;
  ids.forEach((id) => {
    const l = lessons[id];
    assert.ok(l.title && l.volumeId && Array.isArray(l.questions));
    if (l.knowledge && l.knowledge.core) withKn++;
    l.questions.forEach((q) => { types.add(q.type); qCount++; });
  });
  assert.equal(sm.stats.questions, qCount);
  assert.ok(withKn > 0, '应有带讲解的课次');
  ['choice', 'true_false', 'numeric', 'text', 'matching', 'word_order'].forEach((t) => {
    assert.ok(types.has(t), '缺少题型 ' + t);
  });
});

test('课文预习卡：观潮 handout 结构与注入位置', () => {
  const tp = ctx.XDY_SYNC_META.topicPassages || {};
  const hits = Object.keys(tp).filter((tid) => tp[tid].some((p) => p.title === '观潮' && p.handout && p.handout.id === 'chinese-g4up-p1'));
  assert.ok(hits.length >= 4, '观潮知识点应挂预习卡，实际 ' + hits.length);
  const h = tp[hits[0]].find((p) => p.handout).handout;
  assert.equal(h.title, '观潮');
  assert.equal(h.write.length, 15);
  assert.equal(h.recognize.length, 12);
  assert.ok(h.polyphones.length >= 8 && h.polyphones.every((x) => x.readings.some((r) => r.here)));
  assert.ok(h.words.length >= 15 && h.words.every((w) => w.w && w.d));
  assert.equal(h.parts.length, 5);
  assert.ok(h.theme && h.preview.length >= 3 && h.basis);
  const volTxt = fs.readFileSync(path.join(ROOT, 'app/data/sync/vol/chinese-4-1.js'), 'utf8');
  assert.ok((volTxt.match(/"handout":\{"id":"chinese-g4up-p1"/g) || []).length >= 3, '观潮课次应注入 handout');
});

test('课文预习卡渲染：无 handout 返回空串，有则各区块齐全且转义', () => {
  assert.equal(XDY.handoutCard({ title: '无' }), '');
  const html = XDY.handoutCard({ title: '<b>x</b>', handout: {
    id: 't', title: '<script>alert(1)</script>',
    preview: ['读3遍'], write: [{ c: '潮', py: 'cháo', rad: '氵', st: 15, words: ['潮水'] }],
    recognize: [], polyphones: [{ c: '观', readings: [{ py: 'guān', words: ['观潮'], here: true }, { py: 'guàn', words: ['道观'] }] }],
    words: [{ w: '奇观', d: '少见的景象' }], parts: [{ part: '第1自然段', label: '总起', text: '点题' }], theme: '热爱山河', basis: '测试'
  } });
  assert.ok(!html.includes('<script>'), '应转义标题');
  ['预习卡', '预习任务', '重点字', '潮', '氵部 · 15画', '多音字', '本课', '词语解释', '段意总结', '中心思想', '热爱山河'].forEach((k) => {
    assert.ok(html.includes(k), '预习卡缺少 ' + k);
  });
});

test('同步练判题：判断 / 文字 / 连线 / 词块排序', () => {
  assert.equal(XDY.isCorrect({ type: 'true_false', answer: '对' }, '对'), true);
  assert.equal(XDY.isCorrect({ type: 'true_false', answer: '对' }, '错'), false);
  assert.equal(XDY.isCorrect({ type: 'text', answer: 'welcome' }, '  Welcome '), true);
  assert.equal(XDY.isCorrect({ type: 'text', answer: '看清楚' }, '看清楚'), true);
  assert.equal(XDY.isCorrect({ type: 'matching', answer: 'A-4,B-2,C-3,D-1' }, 'A-4, B-2 ,C-3,D-1'), true);
  assert.equal(XDY.isCorrect({ type: 'matching', answer: 'A-4,B-2,C-3,D-1' }, 'A-4,B-2,C-3,D-2'), false);
  assert.equal(XDY.isCorrect({ type: 'word_order', answer: 'Good,morning,teacher' }, 'Good,morning,teacher'), true);
  assert.equal(XDY.isCorrect({ type: 'word_order', answer: 'Good,morning,teacher' }, 'morning,Good,teacher'), false);
});

test('同步练：答错进错题本（伪知识点）→ 对 3 次毕业，不影响原知识点掌握度', () => {
  const lid = Object.keys(ctx.XDY_SYNC_LESSONS).find((id) => ctx.XDY_SYNC_LESSONS[id].questions.length > 0);
  const lesson = ctx.XDY_SYNC_LESSONS[lid];
  const q = lesson.questions[0];
  const tid = 'sync:' + lid;
  const before = JSON.stringify(XDY.state.get('kid1').topics.cnm_p074);
  XDY.recordAnswer('kid1', tid, q.id, false);
  const hit = XDY.wrongList('kid1').find((w) => w.qid === q.id);
  assert.ok(hit, '错题应进入错题本');
  assert.equal(hit.topic.name, lesson.title);
  assert.equal(hit.topic.pseudo, true);
  assert.ok(XDY.data.topic(tid));
  assert.equal(JSON.stringify(XDY.state.get('kid1').topics.cnm_p074), before);
  XDY.recordAnswer('kid1', tid, q.id, true);
  XDY.recordAnswer('kid1', tid, q.id, true);
  assert.ok(XDY.wrongList('kid1').some((w) => w.qid === q.id), '答对 2 次仍保留');
  XDY.recordAnswer('kid1', tid, q.id, true);
  assert.ok(!XDY.wrongList('kid1').some((w) => w.qid === q.id), '答对 3 次移出');
});

test('错因标注：answerTag 写入错题与错因日志', () => {
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q3', false, { difficulty: 'standard' });
  XDY.answerTag('kid1', 'cnm_p074_q3', 'unknown');
  const st = XDY.state.get('kid1');
  assert.equal(st.wrong['cnm_p074_q3'].tag, 'unknown');
  assert.equal(st.errlog[st.errlog.length - 1].tag, 'unknown');
  assert.ok(XDY.ERR_TAGS.some(t => t.id === 'unknown'));
});

/* 4. 数据版本迁移 */
test('迁移：v1/v3 旧状态自动升级到 v5 并保留内容', () => {
  XDY.store.set('state:kid_old', {
    topics: { cnm_p074: { ok: 2, bad: 0, st: 'm', t: 1 } },
    wrong: { 'cnm_p074_q1': { n: 2, c: 1, topicId: 'cnm_p074', t: 1 } },
    days: { '2026-01-01': { q: 3, ok: 2, ms: undefined, hint: undefined } },
    checkin: { last: '', streak: 2 }
  });
  const s = XDY.state.get('kid_old');
  assert.equal(s.schemaVersion, 5);
  assert.equal(s.topics.cnm_p074.ok, 2);
  assert.ok(Math.abs(s.topics.cnm_p074.p - 0.86) < 1e-9);
  assert.equal(s.topics.cnm_p074.lv, 1);
  assert.equal(s.topics.cnm_p074.halfLife, 7);
  assert.equal(s.topics.cnm_p074.n, 2);
  assert.equal(s.wrong['cnm_p074_q1'].reps, 1);
  assert.equal(s.wrong['cnm_p074_q1'].ease, 2.5);
  assert.equal(s.checkin.streak, 2);
  assert.equal(s.days['2026-01-01'].ms, 0);
  assert.equal(s.days['2026-01-01'].hint, 0);
  assert.equal(s.settings.dailyLimitMin, 20);
  assert.equal(s.settings.restEveryMin, 20);
  assert.ok(Array.isArray(s.exams) === false && typeof s.exams === 'object');
  assert.ok(Array.isArray(s.reports) && Array.isArray(s.errlog) && Array.isArray(s.open));
});

test('迁移：更高版本数据先备份不清空，返回空状态', () => {
  XDY.store.set('state:kid_new', { schemaVersion: 99, topics: { x: { ok: 1 } } });
  const s = XDY.state.get('kid_new');
  assert.equal(s.schemaVersion, 5);
  assert.equal(Object.keys(s.topics).length, 0);
  const bk = XDY.store.get('statebackup:kid_new', null);
  assert.ok(bk && bk.schemaVersion === 99, '原文应备份到 statebackup:kid_new');
});

/* 5. 备份导出 / 导入 */
test('备份：导出 → 清空 → 导入，档案与进度完整恢复', () => {
  const backup = JSON.parse(JSON.stringify(XDY.backup.build()));
  assert.equal(backup.kind, 'xiaodoya-backup');
  assert.equal(backup.schemaVersion, 5);
  assert.equal(backup.children.length, 2);
  const beforeState = JSON.stringify(XDY.state.get('kid1').topics);
  const beforeCurrent = XDY.children.current().id;
  XDY.store.clear();
  assert.equal(XDY.children.list().length, 0);
  const info = XDY.backup.validate(backup);
  assert.deepEqual(info.children, ['朵朵', '小宝']);
  XDY.backup.apply(backup);
  assert.equal(XDY.children.list().length, 2);
  assert.equal(XDY.children.current().id, beforeCurrent);
  assert.equal(JSON.stringify(XDY.state.get('kid1').topics), beforeState);
});

test('备份：损坏/更新版本的备份被拒绝且不破坏现有数据', () => {
  assert.throws(() => XDY.backup.validate(null));
  assert.throws(() => XDY.backup.validate({ kind: 'other' }));
  assert.throws(() => XDY.backup.validate({ kind: 'xiaodoya-backup', schemaVersion: 99, children: [{ id: 'a', name: 'a', grade: 1 }] }));
  const count = XDY.children.list().length;
  assert.equal(count, 2);
});

/* 6. V4：课外拓展 */
test('数学生成器：确定性、答案正确、按年级可选', () => {
  const a = XDY.extra.generate('math_g1_add20', 'seed-1');
  const b = XDY.extra.generate('math_g1_add20', 'seed-1');
  assert.deepEqual(a, b);
  assert.equal(a.id, 'gen:math_g1_add20:seed-1');
  assert.equal(a.type, 'numeric');
  assert.equal(a.pool, 'extra');
  const m = a.prompt.match(/(\d+)\s*([+−])\s*(\d+)/);
  assert.ok(m);
  assert.equal(Number(a.answer), m[2] === '+' ? Number(m[1]) + Number(m[3]) : Number(m[1]) - Number(m[3]));
  assert.equal(XDY.extra.generate('math_g1_add20', 'seed-2').answer, undefined === 1 ? 0 : XDY.extra.generate('math_g1_add20', 'seed-2').answer);
  const g3 = XDY.extra.skillsForGrade(3);
  assert.ok(g3.includes('math_g3_mul1') && g3.includes('math_g2_mul'));
  assert.ok(!g3.includes('math_g6_percent'));
  assert.equal(XDY.extra.skillsForGrade(3).includes('math_g5_fraction'), false);
  // 通过 core 解析生成题
  const ref = XDY.data.questionById('gen:math_g2_mul:abc');
  assert.ok(ref && ref.q.id === 'gen:math_g2_mul:abc' && ref.topicId === 'extra:math_g2_mul');
  assert.equal(XDY.data.topic('extra:math_g2_mul').pseudo, true);
});

test('静态拓展题包：语文 150 + 英语 150 题可解析且题目自洽', () => {
  const packs = ctx.XDY_EXTRA_PACKS;
  assert.equal(packs.chinese.length, 150);
  assert.equal(packs.english.length, 150);
  const ids = new Set();
  const grades = {};
  ['chinese', 'english'].forEach(function (sid) {
    const prompts = new Set();
    packs[sid].forEach(function (q) {
      assert.ok(q.id && !ids.has(q.id), 'id 唯一：' + q.id);
      ids.add(q.id);
      assert.ok(['basic', 'standard', 'advanced', 'challenge'].indexOf(q.difficulty) >= 0, q.id + ' difficulty');
      assert.ok(q.skill && q.prompt && q.explain, q.id + ' 字段完整');
      if (q.grade !== undefined) {
        assert.ok(q.grade >= 1 && q.grade <= 6, q.id + ' grade 1-6');
        const k = sid + ':' + q.grade;
        grades[k] = (grades[k] || 0) + 1;
      }
      assert.equal(prompts.has(q.prompt), false, q.id + ' 题干与前面重复：' + q.prompt);
      prompts.add(q.prompt);
      if (q.type === 'choice') {
        assert.equal(q.choices.length, 4, q.id + ' 4 个选项');
        const keys = q.choices.map(c => c.key);
        assert.equal(keys.join(','), 'A,B,C,D', q.id + ' 选项 key');
        assert.equal(new Set(q.choices.map(c => c.text)).size, 4, q.id + ' 选项不重复');
        assert.ok(keys.indexOf(q.answer) >= 0, q.id + ' answer 在选项中');
      } else {
        assert.equal(q.type, 'true_false', q.id + ' type');
        assert.ok(q.answer === '对' || q.answer === '错', q.id + ' true_false answer');
      }
    });
  });
  // 新题按年级分布：语文 1-6 年级各 20 题；英语 3-6 年级各 30 题
  [1, 2, 3, 4, 5, 6].forEach(g => assert.equal(grades['chinese:' + g], 20, '语文 grade ' + g));
  [3, 4, 5, 6].forEach(g => assert.equal(grades['english:' + g], 30, '英语 grade ' + g));
  const q = XDY.data.questionById('extra:cn01');
  assert.ok(q && q.q.id === 'extra:cn01' && q.topicId.indexOf('extra:chinese:') === 0);
  const list = XDY.data.questions('extra:chinese:成语');
  assert.ok(list.length >= 1 && list.every(x => x.id.indexOf('extra:') === 0));
});

test('静态拓展题包：新题按年级过滤（只出当前年级及以下）', () => {
  function packQs(grade) {
    const child = { id: 'kidG' + grade, grade: grade, semester: '上' };
    const seen = {};
    for (let i = 0; i < 800; i++) {
      XDY.extra.pickExtra(child, 24, 'g' + grade + '-' + i, []).forEach(q => {
        if (q.id.indexOf('extra:cn') === 0 || q.id.indexOf('extra:en') === 0) seen[q.id] = q;
      });
    }
    return seen;
  }
  const g1 = packQs(1);
  Object.keys(g1).forEach(id => assert.ok(!g1[id].grade || g1[id].grade <= 1, id + ' 不应出现在一年级'));
  assert.ok(g1['extra:cn31'], '一年级应能抽到一年级新题');
  assert.equal(g1['extra:cn71'], undefined, '一年级不应抽到三年级新题（cn71）');
  assert.equal(Object.keys(g1).some(id => id.indexOf('extra:en') === 0), false, '一年级没有英语题');
  const g6 = packQs(6);
  Object.keys(g6).forEach(id => assert.ok(!g6[id].grade || g6[id].grade <= 6));
  assert.ok(g6['extra:cn131'], '六年级应能抽到六年级语文新题');
  assert.ok(g6['extra:en121'], '六年级应能抽到六年级英语新题');
  assert.ok(Object.keys(g6).length > Object.keys(g1).length, '高年级可见题池应更大');
});

test('课外一套题：数量、确定性、一半生成题 + 静态题 + 跨册挑战、排除已用', () => {
  const child = { id: 'kid1', grade: 3, semester: '上' };
  const a = XDY.extra.pickExtra(child, 10, 'seedA', []);
  const b = XDY.extra.pickExtra(child, 10, 'seedA', []);
  assert.equal(a.length, 10);
  assert.deepEqual(a.map(q => q.id), b.map(q => q.id));
  assert.equal(new Set(a.map(q => q.id)).size, 10, '不重复');
  const gen = a.filter(q => String(q.id).indexOf('gen:') === 0);
  const chal = a.filter(q => q.pool === 'challenge');
  assert.ok(gen.length >= 4, '约一半为生成题');
  assert.ok(chal.length >= 1, '应有跨册挑战题');
  chal.forEach(q => assert.ok(q.originTopicId && q.pool === 'challenge'));
  const excluded = [a[0].id];
  const c = XDY.extra.pickExtra(child, 10, 'seedA', excluded);
  assert.equal(c.some(q => q.id === excluded[0]), false);
  // 一年级没有英语题
  const c1 = XDY.extra.pickExtra({ id: 'kid2', grade: 1, semester: '上' }, 6, 's1', []);
  assert.equal(c1.length, 6);
  assert.equal(c1.some(q => q.subject === 'english'), false);
});

/* 7. V4：周期与考核 */
test('周期 key 与范围：ISO 周 / 自然月', () => {
  const d = new Date(2026, 11, 31); // 2026-12-31 周四
  assert.equal(XDY.period.weekKey(d), 'w:2026-W53');
  assert.equal(XDY.period.monthKey(d), 'm:2026-12');
  const r = XDY.period.range('w:2026-W53');
  assert.equal(dk(r.start), '2026-12-28');
  assert.equal(dk(r.end), '2027-01-03');
  const rm = XDY.period.range('m:2026-12');
  assert.equal(dk(rm.start), '2026-12-01');
  assert.equal(dk(rm.end), '2026-12-31');
  assert.equal(XDY.period.key('week'), XDY.period.weekKey());
  assert.equal(XDY.period.key('month'), XDY.period.monthKey());
});

test('周考：15 题（课内 10 + 课外 5）、组卷确定、一次计分、错题入错题本、分科/分池统计', () => {
  XDY.children.save(XDY.children.list().concat([{ id: 'ex1', name: '考考', grade: 3, semester: '上' }]));
  const child = { id: 'ex1', name: '考考', grade: 3, semester: '上' };
  const key = XDY.period.key('week');
  const p1 = XDY.exam.buildPaper(child, 'week', key);
  const p2 = XDY.exam.buildPaper(child, 'week', key);
  assert.equal(p1.length, 15);
  assert.deepEqual(p1.map(q => q.id), p2.map(q => q.id), '同一周期组卷确定');
  assert.equal(p1.filter(q => q.pool === 'in').length, 10);
  assert.equal(p1.filter(q => q.pool === 'out').length, 5);
  p1.forEach((q, i) => assert.equal(q.idx, i));
  assert.equal(new Set(p1.map(q => q.id)).size, 15);
  const rec = XDY.exam.start('ex1', 'week');
  assert.equal(rec.key, key);
  assert.equal(rec.status, 'ongoing');
  assert.equal(rec.qs.length, 15);
  const again = XDY.exam.start('ex1', 'week');
  assert.equal(again.status, 'ongoing');
  assert.deepEqual(again.qs.map(q => q.id), rec.qs.map(q => q.id), '重复开始不重新组卷');
  assert.equal(XDY.exam.get('ex1', key).qs.length, 15);
  // 答对前 10 题，第 11 题答错，其余不答
  for (let i = 0; i < 10; i++) XDY.exam.answer('ex1', key, i, true, 'X');
  XDY.exam.answer('ex1', key, 10, false, 'Y', { hint: true });
  XDY.exam.answer('ex1', key, 10, true, 'Z'); // 同题重复作答不计
  let cur = XDY.exam.get('ex1', key);
  assert.equal(cur.score, 10);
  assert.equal(Object.keys(cur.answers).length, 11);
  const fin = XDY.exam.finish('ex1', key);
  assert.equal(fin.status, 'done');
  assert.equal(fin.score, 10);
  assert.equal(fin.total, 15);
  assert.equal(fin.rate, 67);
  const bd = XDY.exam.breakdown(fin);
  assert.equal(bd.byPool.in.n, 10);
  assert.equal(bd.byPool.out.n, 5);
  assert.equal(bd.byPool.in.ok + bd.byPool.out.ok, 10);
  assert.equal(Object.keys(bd.bySubject).length >= 2, true);
  // 交卷后再答无效
  XDY.exam.answer('ex1', key, 11, true, 'X');
  assert.equal(XDY.exam.get('ex1', key).score, 10);
  // 错题进入错题本（exam 伪知识点）
  const wrong = XDY.wrongList('ex1');
  assert.ok(wrong.some(w => w.qid === p1[10].id), '答错的考核题应进入错题本');
  const we = wrong.find(w => w.qid === p1[10].id);
  assert.ok(we.topicId === 'exam:' + key || (we.topic && !we.topic.pseudo), '错题归属考核或原知识点');
  assert.ok(we.question && we.question.id === p1[10].id, '错题可还原题目');
  assert.ok(XDY.data.findQuestion(XDY.state.get('ex1'), p1[10].id));
  // 历史
  const hist = XDY.exam.history('ex1');
  assert.equal(hist.length, 1);
  assert.equal(hist[0].rate, 67);
  assert.equal(hist[0].status, 'done');
  assert.equal(XDY.exam.latestDone('ex1', 'week').key, key);
  // 周考完成后再 start 返回已交卷记录
  assert.equal(XDY.exam.start('ex1', 'week').status, 'done');
});

test('月考：30 题（课内 20 + 课外 10）', () => {
  const child = { id: 'ex1', name: '考考', grade: 3, semester: '上' };
  const key = XDY.period.key('month');
  const rec = XDY.exam.start('ex1', 'month');
  assert.equal(rec.key, key);
  assert.equal(rec.qs.length, 30);
  assert.equal(rec.qs.filter(q => q.pool === 'in').length, 20);
  assert.equal(rec.qs.filter(q => q.pool === 'out').length, 10);
  assert.equal(new Set(rec.qs.map(q => q.id)).size, 30);
});

/* 8. V4：家长设置、时长、开放题、快照 */
test('家长设置：时长限制范围与生效', () => {
  const s = XDY.parent.set('kid1', { dailyLimitMin: 999, restEveryMin: -5 });
  assert.equal(s.dailyLimitMin, 180);
  assert.equal(s.restEveryMin, 0);
  const s2 = XDY.parent.set('kid1', { dailyLimitMin: 1, restEveryMin: 15 });
  assert.equal(s2.dailyLimitMin, 1);
  assert.equal(s2.restEveryMin, 15);
  assert.equal(XDY.parent.get('kid1').dailyLimitMin, 1);
  assert.equal(XDY.parent.get('kid2').dailyLimitMin, 20, '其他孩子不受影响');
  // 时长统计：累加 61 秒 → 超过 1 分钟上限即 blocked
  XDY.time._acc = 0;
  XDY.time._last = Date.now() - 61000;
  XDY.time.tick(true);
  assert.equal(XDY.time.blocked('kid1'), true);
  XDY.time.flush('kid1');
  assert.ok(XDY.state.get('kid1').days[TODAY].ms >= 60000);
  assert.equal(XDY.time._acc, 0);
  XDY.time.blocked('kid2');
  assert.equal(XDY.time.blocked('kid2'), false, '默认 20 分钟未到');
  XDY.parent.set('kid1', { dailyLimitMin: 0, restEveryMin: 20 });
  assert.equal(XDY.time.blocked('kid1'), false, '0 表示不限');
});

test('开放题：提交 → 待批阅 → 家长批阅', () => {
  const it = XDY.open.add('kid1', { qid: 'q-open', topicId: 'cnm_p074', prompt: '说说你的想法', text: '我的想法是……', ref: '参考答案' });
  assert.equal(it.status, 'pending');
  assert.equal(XDY.open.pendingCount('kid1'), 1);
  assert.equal(XDY.open.list('kid1', 'pending').length, 1);
  XDY.open.grade('kid1', it.id, true, '写得很清楚');
  assert.equal(XDY.open.pendingCount('kid1'), 0);
  const done = XDY.open.list('kid1', 'done');
  assert.equal(done[0].ok, true);
  assert.equal(done[0].comment, '写得很清楚');
});

test('自动快照：保存后可列出并恢复覆盖', () => {
  const ts = 1700000000123;
  const snapState = JSON.parse(JSON.stringify(XDY.state.get('kid1')));
  snapState.topics.cnm_p074.p = 0.123;
  XDY.snapshots.save('kid_snap', snapState);
  const list = XDY.snapshots.list('kid_snap');
  assert.equal(list.length, 1);
  assert.ok(list[0].ts > 0);
  XDY.store.set('state:kid_snap', { schemaVersion: 5, topics: { cnm_p074: { p: 0.99, n: 10 } } });
  assert.equal(XDY.snapshots.restore('kid_snap', list[0].ts), true);
  assert.equal(XDY.state.get('kid_snap').topics.cnm_p074.p, 0.123);
  assert.equal(XDY.snapshots.restore('kid_snap', ts), false, '不存在的快照返回 false');
  // 清理测试残留
  XDY.store.remove('snaps:kid_snap');
});


test('开放题库：数学应用题 60 题（GSM8K_zh，MIT）字段完整、许可标注、答案可判', () => {
  const packs = ctx.XDY_EXTRA_PACKS;
  assert.equal(packs.math.length, 60);
  const ids = new Set(), prompts = new Set(), byGrade = {};
  const existingPrompts = new Set([...(packs.chinese || []), ...(packs.english || [])].map(q => q.prompt));
  packs.math.forEach(q => {
    assert.ok(q.id && !ids.has(q.id), 'id 唯一：' + q.id);
    ids.add(q.id);
    assert.equal(q.subject, 'math');
    assert.ok(q.grade >= 2 && q.grade <= 6, q.id + ' grade');
    byGrade[q.grade] = (byGrade[q.grade] || 0) + 1;
    assert.ok(q.skill && q.prompt && /^\d+$/.test(q.answer) && q.explain, q.id + ' 字段完整');
    assert.equal(q.type, 'numeric', q.id + ' type');
    assert.equal(q.source, 'GSM8K_zh', q.id + ' source');
    assert.ok(/^https?:\/\//.test(q.sourceUrl), q.id + ' sourceUrl');
    assert.equal(q.license, 'MIT', q.id + ' license');
    assert.equal(prompts.has(q.prompt), false, q.id + ' 题干重复');
    prompts.add(q.prompt);
    assert.equal(existingPrompts.has(q.prompt), false, q.id + ' 与旧题包重复');
    assert.equal(XDY.isCorrect(q, q.answer), true, q.id + ' 标准答案应判对');
    assert.equal(XDY.isCorrect(q, String(Number(q.answer) + 1)), false, q.id + ' 错误答案应判错');
  });
  [2, 3, 4, 5, 6].forEach(g => assert.equal(byGrade[g], 12, '数学应用题 grade ' + g));
});

test('开放题库：英语阅读理解 12 题（Quest，CC BY 4.0）含短文关联多题与参考答案', () => {
  const list = ctx.XDY_EXTRA_PACKS.english_reading;
  assert.equal(list.length, 12);
  const ids = new Set(), groups = {};
  list.forEach(q => {
    assert.ok(q.id && !ids.has(q.id), 'id 唯一：' + q.id);
    ids.add(q.id);
    assert.equal(q.subject, 'english');
    assert.equal(q.grade, 6);
    assert.ok(q.passage && q.passage.length > 100 && q.passageTitle, q.id + ' 短文');
    assert.equal(q.type, 'open', q.id + ' 开放题');
    assert.ok(q.prompt && q.ref && q.answer === q.ref, q.id + ' 题干与参考答案');
    assert.ok(q.explain, q.id + ' 解析');
    assert.equal(q.source, 'Quest');
    assert.equal(q.license, 'CC BY 4.0');
    assert.ok(/^https?:\/\//.test(q.sourceUrl));
    const key = q.originalTitle + '#' + q.section;
    groups[key] = (groups[key] || 0) + 1;
  });
  assert.ok(Object.values(groups).some(n => n >= 2), '同一篇短文应关联多题');
  assert.ok(Object.keys(groups).length >= 4, '至少 4 篇短文');
  // 题包映射：subject 归一到 english，topicId 带题包 key
  const mapped = XDY.extra.packQuestions('english_reading');
  assert.equal(mapped.length, 12);
  assert.ok(mapped.every(q => q.subject === 'english' && q.topicId.indexOf('extra:english_reading:') === 0));
  const mm = XDY.extra.packQuestions('math');
  assert.ok(mm.every(q => q.subject === 'math' && q.topicId.indexOf('extra:math:') === 0));
});

test('开放题库：按年级过滤，低年级不出应用题/阅读，高年级可抽到', () => {
  function seenFor(grade) {
    const seen = {};
    const child = { id: 'kidOB' + grade, grade: grade, semester: '上' };
    for (let i = 0; i < 120; i++) {
      XDY.extra.pickExtra(child, 24, 'ob' + grade + '-' + i, []).forEach(q => { seen[q.id] = q; });
    }
    return seen;
  }
  const g1 = seenFor(1);
  assert.equal(Object.keys(g1).some(id => id.indexOf('extra:mw') === 0), false, '一年级不应有数学应用题（题包从二年级起）');
  assert.equal(Object.keys(g1).some(id => id.indexOf('extra:read') === 0), false, '一年级不应有英语阅读理解');
  const g6 = seenFor(6);
  assert.ok(Object.keys(g6).some(id => id.indexOf('extra:mw') === 0), '六年级应能抽到数学应用题');
  assert.ok(Object.keys(g6).some(id => id.indexOf('extra:read') === 0), '六年级应能抽到英语阅读理解');
  Object.keys(g6).forEach(id => {
    const q = g6[id];
    if (id.indexOf('extra:mw') === 0 || id.indexOf('extra:read') === 0) assert.ok(q.grade <= 6, id);
  });
  const g3 = seenFor(3);
  Object.keys(g3).forEach(id => {
    if (id.indexOf('extra:mw') === 0) assert.ok(g3[id].grade <= 3, id + ' 不应超年级');
  });
});

test('开放题库：语文阅读理解 56 题（15 篇短文，原创 8 篇 + 公版小古文 7 篇）来源如实标注', () => {
  const list = ctx.XDY_EXTRA_PACKS.chinese_reading;
  assert.equal(list.length, 56);
  const ids = new Set(), prompts = new Set(), byGrade = {}, byType = {}, bySourceType = {}, passages = {};
  const oldPrompts = new Set([...(ctx.XDY_EXTRA_PACKS.chinese || []), ...(ctx.XDY_EXTRA_PACKS.english || [])].map(q => q.prompt));
  list.forEach(q => {
    assert.ok(q.id && !ids.has(q.id), 'id 唯一：' + q.id);
    ids.add(q.id);
    assert.ok(q.grade >= 1 && q.grade <= 6, q.id + ' grade');
    byGrade[q.grade] = (byGrade[q.grade] || 0) + 1;
    byType[q.type] = (byType[q.type] || 0) + 1;
    bySourceType[q.sourceType] = (bySourceType[q.sourceType] || 0) + 1;
    assert.equal(q.skill, '阅读理解', q.id + ' skill');
    assert.ok(q.prompt && q.explain && q.explain.length >= 6, q.id + ' 题干/解析');
    assert.ok(q.passage && q.passage.length >= 60 && q.passageTitle && q.passageId, q.id + ' 短文');
    assert.equal(prompts.has(q.prompt), false, q.id + ' 题干重复');
    prompts.add(q.prompt);
    assert.equal(oldPrompts.has(q.prompt), false, q.id + ' 与旧题包重复');
    if (q.type === 'choice') {
      const keys = q.choices.map(c => c.key);
      assert.ok(keys.length >= 2 && new Set(keys).size === keys.length, q.id + ' 选项键');
      assert.ok(keys.includes(q.answer), q.id + ' 答案在选项内');
      assert.equal(XDY.isCorrect(q, q.answer), true, q.id + ' 标准答案判对');
      const wrong = keys.find(k => k !== q.answer);
      assert.equal(XDY.isCorrect(q, wrong), false, q.id + ' 错误答案判错');
    } else {
      assert.equal(q.type, 'open', q.id + ' 题型仅 choice/open');
      assert.ok(q.ref && q.answer === q.ref && q.refReveal === true, q.id + ' 开放题参考答案');
      assert.ok(!('accept' in q) && !('steps' in q), q.id + ' 开放题不带自动判分字段');
    }
    if (q.sourceType === 'original') {
      assert.equal(q.source, '小豆芽原创', q.id + ' 原创来源');
      assert.equal(q.sourceUrl, '', q.id + ' 原创无外链');
      assert.equal(q.license, '原创（项目自有，无第三方版权）', q.id + ' 原创许可');
    } else {
      assert.equal(q.sourceType, 'public_domain', q.id + ' sourceType');
      assert.ok(/^公版古文《.+》$/.test(q.source), q.id + ' 公版来源');
      assert.ok(q.sourceUrl.indexOf('https://ctext.org/') === 0, q.id + ' 公版原文链接');
      assert.ok(q.license.indexOf('原文公版') === 0, q.id + ' 公版许可');
    }
    const g = passages[q.passageId] || (passages[q.passageId] = { n: 0, passage: q.passage, title: q.passageTitle, grade: q.grade, types: {} });
    assert.equal(g.passage, q.passage, q.id + ' 同篇短文正文一致');
    assert.equal(g.title, q.passageTitle, q.id + ' 同篇标题一致');
    assert.equal(g.grade, q.grade, q.id + ' 同篇年级一致');
    g.n++; g.types[q.type] = 1;
  });
  assert.equal(Object.keys(passages).length, 15);
  Object.keys(passages).forEach(pid => {
    assert.ok(passages[pid].n >= 3, pid + ' 每篇至少 3 题');
    assert.ok(passages[pid].types.choice && passages[pid].types.open, pid + ' 每篇兼有选择与开放题');
  });
  assert.deepEqual(byGrade, { 1: 6, 2: 6, 3: 8, 4: 12, 5: 12, 6: 12 });
  assert.deepEqual(byType, { choice: 30, open: 26 });
  assert.deepEqual(bySourceType, { original: 28, public_domain: 28 });
  const mapped = XDY.extra.packQuestions('chinese_reading');
  assert.equal(mapped.length, 56);
  assert.ok(mapped.every(q => q.subject === 'chinese' && q.topicId.indexOf('extra:chinese_reading:') === 0));
});

test('开放题库：语文习作 12 题（每年级 2 题，题目/要求/评分标准/范文齐全，原创）', () => {
  const list = ctx.XDY_EXTRA_PACKS.chinese_writing;
  assert.equal(list.length, 12);
  const ids = new Set(), byGrade = {};
  const minSample = { 3: 250, 4: 350, 5: 400, 6: 450 };
  const oldPrompts = new Set([...(ctx.XDY_EXTRA_PACKS.chinese || []), ...(ctx.XDY_EXTRA_PACKS.english || [])].map(q => q.prompt));
  list.forEach(q => {
    assert.ok(q.id && !ids.has(q.id), 'id 唯一：' + q.id);
    ids.add(q.id);
    byGrade[q.grade] = (byGrade[q.grade] || 0) + 1;
    assert.equal(q.type, 'open', q.id + ' type');
    assert.equal(q.kind, 'writing', q.id + ' kind');
    assert.equal(q.skill, '习作', q.id + ' skill');
    assert.ok(q.title && q.prompt && q.requirements && q.rubric && q.sample && q.explain, q.id + ' 字段完整');
    assert.ok(q.requirements.indexOf('①') === 0 && q.requirements.indexOf('\n②') > 0, q.id + ' 习作要求分条');
    assert.ok(q.rubric.indexOf('评分标准') === 0 && q.rubric.indexOf('★') > 0, q.id + ' 评分标准');
    assert.equal(q.answer, q.sample, q.id + ' answer=范文');
    assert.equal(q.ref, q.sample, q.id + ' ref=范文');
    assert.equal(q.refReveal, true, q.id + ' 提交后可看范文');
    assert.ok(!('accept' in q) && !('steps' in q), q.id + ' 习作不带自动判分字段');
    if (minSample[q.grade]) assert.ok(q.sample.length >= minSample[q.grade], q.id + ' 范文长度 ' + q.sample.length);
    assert.equal(q.source, '小豆芽原创', q.id + ' source');
    assert.equal(q.sourceUrl, '', q.id + ' sourceUrl');
    assert.equal(q.license, '原创（项目自有，无第三方版权）', q.id + ' license');
    assert.equal(q.sourceType, 'original', q.id + ' sourceType');
    assert.equal(oldPrompts.has(q.prompt), false, q.id + ' 与旧题包重复');
  });
  assert.deepEqual(byGrade, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 });
  const mapped = XDY.extra.packQuestions('chinese_writing');
  assert.equal(mapped.length, 12);
  assert.ok(mapped.every(q => q.subject === 'chinese' && q.topicId.indexOf('extra:chinese_writing:') === 0));
});

test('开放题库：语文阅读理解/习作按年级过滤，一年级可抽到且不出高年级题', () => {
  function seenFor(grade) {
    const seen = {};
    const child = { id: 'kidZH' + grade, grade: grade, semester: '上' };
    for (let i = 0; i < 160; i++) {
      XDY.extra.pickExtra(child, 24, 'zh' + grade + '-' + i, []).forEach(q => { seen[q.id] = q; });
    }
    return seen;
  }
  const g1 = seenFor(1);
  const g1zh = Object.keys(g1).filter(id => id.indexOf('extra:cr') === 0 || id.indexOf('extra:cw') === 0);
  assert.ok(g1zh.some(id => id.indexOf('extra:cr') === 0), '一年级应能抽到语文阅读理解');
  assert.ok(g1zh.some(id => id.indexOf('extra:cw') === 0), '一年级应能抽到语文习作');
  g1zh.forEach(id => assert.equal(g1[id].grade, 1, id + ' 一年级不应出高年级题'));
  assert.ok(Object.keys(g1).every(id => !/^extra:c[wr]/.test(id) || g1[id].subject === 'chinese'));
  const g6 = seenFor(6);
  assert.ok(Object.keys(g6).some(id => id.indexOf('extra:cr') === 0 && g6[id].grade >= 4), '六年级应能抽到高年级阅读');
  assert.ok(Object.keys(g6).some(id => id.indexOf('extra:cw') === 0 && g6[id].grade === 6), '六年级应能抽到六年级习作');
  Object.keys(g6).forEach(id => {
    if (id.indexOf('extra:cr') === 0 || id.indexOf('extra:cw') === 0) assert.ok(g6[id].subject === 'chinese' && g6[id].grade <= 6, id);
  });
});

test('开放题：家长批阅队列保留 1000 字（容纳习作），超长截断', () => {
  const long = '字'.repeat(1200);
  const it = XDY.open.add('kid1', { qid: 'cw-test', topicId: 'extra:chinese_writing:习作', prompt: '习作', text: long, ref: '范文' });
  assert.equal(it.text.length, 1000);
  assert.equal(it.text, '字'.repeat(1000));
  XDY.open.grade('kid1', it.id, true, '');
});

console.log(passed + ' tests passed');
