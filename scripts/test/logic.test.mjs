#!/usr/bin/env node
/* 小豆芽 · 核心逻辑测试（无浏览器、无依赖；node scripts/test/logic.test.mjs）
 * 覆盖：数据完整性、判题、知识点状态机、错题闭环、今日任务、周统计、打卡、状态迁移、备份恢复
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
['app/version.js', 'app/data/curriculum/meta.js', 'app/data/curriculum/topics.js', 'app/data/curriculum/questions.js', 'app/data/sync/meta.js', 'app/data/sync/lessons.js', 'app/core.js'].forEach(load);
const XDY = ctx.XDY;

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

test('状态：初始 schemaVersion=3，答对 2 次升级为已掌握', () => {
  let st = XDY.state.get('kid1');
  assert.equal(st.schemaVersion, 3);
  assert.equal(XDY.topicStatus(st, 'cnm_p074'), 'u');
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q1', true);
  assert.equal(XDY.topicStatus(XDY.state.get('kid1'), 'cnm_p074'), 'l');
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q2', true);
  assert.equal(XDY.topicStatus(XDY.state.get('kid1'), 'cnm_p074'), 'm');
});

test('错题闭环：答错入本 → 对 1 次待巩固 → 对 2 次移出，且掌握度回退', () => {
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q3', false);
  let st = XDY.state.get('kid1');
  assert.equal(XDY.topicStatus(st, 'cnm_p074'), 'l');
  assert.equal(st.wrong['cnm_p074_q3'].n, 1);
  assert.equal(XDY.wrongList('kid1').length, 1);
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q3', true);
  st = XDY.state.get('kid1');
  assert.ok(st.wrong['cnm_p074_q3'], '答对 1 次应留在错题本');
  assert.equal(st.wrong['cnm_p074_q3'].c, 1);
  XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q3', true);
  st = XDY.state.get('kid1');
  assert.equal(st.wrong['cnm_p074_q3'], undefined, '答对 2 次应移出错题本');
});

test('今日任务：有错题先复习，否则给当前册次第一个未掌握知识点', () => {
  let task = XDY.todayTask(XDY.children.current(), XDY.state.get('kid1'));
  if (task.kind === 'review') {
    // 制造一条错题
    XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q4', false);
    task = XDY.todayTask(XDY.children.current(), XDY.state.get('kid1'));
    assert.equal(task.kind, 'review');
    // 清掉错题
    XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q4', true);
    XDY.recordAnswer('kid1', 'cnm_p074', 'cnm_p074_q4', true);
  }
  task = XDY.todayTask(XDY.children.current(), XDY.state.get('kid1'));
  assert.equal(task.kind, 'learn');
  const vol = XDY.data.volumeOf(task.subject, 3, '上');
  assert.ok(vol.units.some(u => u.topics.includes(task.topicId)));
});

test('抽题：每知识点 4 题全出、难度不降序且含挑战题', () => {
  const qs = XDY.pickQuestions('cnm_p074');
  assert.equal(qs.length, 4);
  assert.equal(qs.filter(q => q.difficulty === 'challenge').length, 1);
  const rank = { basic: 0, standard: 1, advanced: 2, challenge: 3 };
  for (let i = 1; i < qs.length; i++) assert.ok(rank[qs[i].difficulty] >= rank[qs[i - 1].difficulty]);
  // 多次抽样应出现不同的同难度顺序（随机）
  const keys = new Set();
  for (let n = 0; n < 20; n++) keys.add(XDY.pickQuestions('cnm_p074').map(q => q.id).join(','));
  assert.ok(keys.size > 1, '同难度题应随机排序');
});

test('周统计与打卡', () => {
  const ws = XDY.weekStats('kid1', 0);
  assert.ok(ws.questions >= 5, '至少记录了 5 次作答');
  assert.ok(ws.correct > 0 && ws.rate > 0 && ws.rate <= 100);
  let st = XDY.state.get('kid1');
  const r1 = XDY.checkin(XDY.children.current(), st);
  const r2 = XDY.checkin(XDY.children.current(), XDY.state.get('kid1'));
  assert.equal(r1.streak >= 1, true);
  assert.equal(r2.done, true);
});

test('掌握度：按孩子当前年级册次统计', () => {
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
});

/* 3.5 同步练（聪聪学堂） */
test('同步练数据：课时/题目/知识点讲解与题型覆盖', () => {
  const sm = XDY.sync.meta;
  assert.ok(sm && sm.stats && sm.stats.lessons > 0 && sm.stats.questions > 0);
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

test('同步练：答错进错题本（伪知识点）→ 对 2 次移出，不影响原知识点掌握度', () => {
  const lid = Object.keys(ctx.XDY_SYNC_LESSONS).find((id) => ctx.XDY_SYNC_LESSONS[id].questions.length > 0);
  const lesson = ctx.XDY_SYNC_LESSONS[lid];
  const q = lesson.questions[0];
  const tid = 'sync:' + lid;
  const before = JSON.stringify(XDY.state.get('kid1').topics);
  XDY.recordAnswer('kid1', tid, q.id, false);
  const hit = XDY.wrongList('kid1').find((w) => w.qid === q.id);
  assert.ok(hit, '错题应进入错题本');
  assert.equal(hit.topic.name, lesson.title);
  assert.equal(hit.topic.pseudo, true);
  assert.ok(XDY.data.topic(tid));
  // 原知识点记录不受影响（只有新增的 sync: 键）
  const st = XDY.state.get('kid1');
  const orig = Object.assign({}, st.topics); delete orig[tid];
  assert.equal(JSON.stringify(orig), before);
  XDY.recordAnswer('kid1', tid, q.id, true);
  assert.ok(XDY.wrongList('kid1').some((w) => w.qid === q.id), '答对 1 次仍保留');
  XDY.recordAnswer('kid1', tid, q.id, true);
  assert.ok(!XDY.wrongList('kid1').some((w) => w.qid === q.id), '答对 2 次移出');
});

/* 4. 数据版本迁移 */
test('迁移：无 schemaVersion 的旧状态自动补全并保留内容', () => {
  XDY.store.set('state:kid_old', { topics: { cnm_p074: { ok: 2, bad: 0, st: 'm', t: 1 } }, wrong: {}, days: {}, checkin: { last: '', streak: 2 } });
  const s = XDY.state.get('kid_old');
  assert.equal(s.schemaVersion, 3);
  assert.equal(s.topics.cnm_p074.ok, 2);
  assert.equal(s.checkin.streak, 2);
});

test('迁移：更高版本数据先备份不清空，返回空状态', () => {
  XDY.store.set('state:kid_new', { schemaVersion: 99, topics: { x: { ok: 1 } } });
  const s = XDY.state.get('kid_new');
  assert.equal(s.schemaVersion, 3);
  assert.equal(Object.keys(s.topics).length, 0);
  const bk = XDY.store.get('statebackup:kid_new', null);
  assert.ok(bk && bk.schemaVersion === 99, '原文应备份到 statebackup:kid_new');
});

/* 5. 备份导出 / 导入 */
test('备份：导出 → 清空 → 导入，档案与进度完整恢复', () => {
  const backup = JSON.parse(JSON.stringify(XDY.backup.build()));
  assert.equal(backup.kind, 'xiaodoya-backup');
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

console.log(passed + ' tests passed');
