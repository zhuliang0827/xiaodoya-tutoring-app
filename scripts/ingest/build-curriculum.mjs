#!/usr/bin/env node
/* 小豆芽 V3 · 离线数据管线
 * 数据源：xiaoyang111222/cn-math-taxonomy（CC BY-NC 4.0），Pin 到固定 commit。
 * 输出：app/data/curriculum/{meta,topics,questions}.js + scripts/ingest/report.json
 * 用法：npm run ingest
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(ROOT, 'data-src', 'cn-math-taxonomy');
const OUT_DIR = path.join(ROOT, 'app', 'data', 'curriculum');
const LOCK_PATH = path.join(HERE, 'sources.lock.json');

const SOURCE = {
  repo: 'xiaoyang111222/cn-math-taxonomy',
  commit: '1c04d5d75176ea0871a0becbebe99783d311f1ab',
  license: 'CC BY-NC 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-nc/4.0/',
  repoUrl: 'https://github.com/xiaoyang111222/cn-math-taxonomy',
  files: [
    { local: 'topics.json', remote: 'data/topics.json' },
    { local: 'dependencies.json', remote: 'data/dependencies.json' },
    { local: 'questions/math.json', remote: 'data/questions/math.json' },
    { local: 'questions/chinese.json', remote: 'data/questions/chinese.json' },
    { local: 'questions/english.json', remote: 'data/questions/english.json' }
  ]
};

const SUBJECTS = [
  { id: 'chinese', name: '语文', short: '语', color: '#23A094' },
  { id: 'math', name: '数学', short: '数', color: '#FF90E8' },
  { id: 'english', name: '英语', short: '英', color: '#FFC900' }
];
const SUBJECT_IDS = new Set(SUBJECTS.map(s => s.id));
const DIFF_RANK = { basic: 0, standard: 1, advanced: 2, challenge: 3 };
const CN_NUM = ['', '一', '二', '三', '四', '五', '六'];

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

async function download(file) {
  const mirrors = [
    `https://cdn.jsdelivr.net/gh/${SOURCE.repo}@${SOURCE.commit}/${file}`,
    `https://raw.githubusercontent.com/${SOURCE.repo}/${SOURCE.commit}/${file}`
  ];
  let lastErr;
  for (const base of mirrors) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(base, { signal: AbortSignal.timeout(90000) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 100) throw new Error('too small: ' + buf.length);
        return buf;
      } catch (e) {
        lastErr = e;
        console.warn(`  retry ${attempt} ${base.split('/')[2]} ${file}: ${e.message}`);
      }
    }
  }
  throw new Error('download failed: ' + file + ' :: ' + (lastErr && lastErr.message));
}

async function loadSources() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const lock = fs.existsSync(LOCK_PATH) ? readJson(LOCK_PATH) : { repo: SOURCE.repo, commit: SOURCE.commit, files: {} };
  let dirty = false;
  for (const file of SOURCE.files) {
    const dst = path.join(CACHE_DIR, file.local);
    const locked = lock.files[file.local];
    let buf = null;
    if (fs.existsSync(dst)) {
      const cur = fs.readFileSync(dst);
      if (!locked || sha256(cur) === locked.sha256) { buf = cur; }
    }
    if (!buf) {
      console.log('fetch', file.remote);
      buf = await download(file.remote);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, buf);
    }
    const hash = sha256(buf);
    if (locked && locked.sha256 !== hash) {
      throw new Error(`sha256 mismatch for ${file.local}: expected ${locked.sha256}, got ${hash}`);
    }
    if (!locked) {
      lock.files[file.local] = { sha256: hash, bytes: buf.length, path: file.remote };
      dirty = true;
    }
  }
  if (dirty) {
    lock.fetchedAt = new Date().toISOString();
    fs.writeFileSync(LOCK_PATH, JSON.stringify(lock, null, 2) + '\n');
    console.log('wrote', path.relative(ROOT, LOCK_PATH));
  }
  return {
    topics: readJson(path.join(CACHE_DIR, 'topics.json')),
    deps: readJson(path.join(CACHE_DIR, 'dependencies.json')),
    questions: {
      math: readJson(path.join(CACHE_DIR, 'questions/math.json')),
      chinese: readJson(path.join(CACHE_DIR, 'questions/chinese.json')),
      english: readJson(path.join(CACHE_DIR, 'questions/english.json'))
    }
  };
}

function subjectOf(t) {
  if (t.subject) return t.subject;
  return String(t.id || '').startsWith('cnm_') ? 'math' : '';
}

function parseChapter(t) {
  const ch = String(t.chapter || '').trim();
  const m = ch.match(/^(.+?)年级(上|下)册\s*(.*)$/);
  const rest = m ? m[3].trim() : ch;
  const um = rest.match(/^第(\d+)单元\s*(.*)$/);
  if (um) {
    const n = Number(um[1]);
    const lesson = um[2].trim();
    return {
      key: 'u' + n, order: n,
      title: t.subject === 'chinese' || !lesson ? `第${n}单元` : `第${n}单元 ${lesson}`
    };
  }
  if (rest.startsWith('综合与实践')) return { key: 'p-' + rest, order: 1000, title: rest };
  if (rest.startsWith('复习')) return { key: 'r-' + rest, order: 2000, title: rest };
  return { key: 'x-' + rest, order: 3000, title: rest || '其他' };
}

function build(data) {
  const byId = new Map();
  const primary = [];
  for (const t of data.topics) {
    const subject = subjectOf(t);
    if (!SUBJECT_IDS.has(subject)) continue;
    if (!t.grade || t.grade > 6) continue;
    if (byId.has(t.id)) continue;
    const copy = Object.assign({}, t, { subject });
    byId.set(t.id, copy);
    primary.push(copy);
  }
  const primaryIds = new Set(byId.keys());

  // 先修关系（仅保留小学内部边）
  const prereq = new Map();
  for (const d of data.deps) {
    if (!primaryIds.has(d.topicId) || !primaryIds.has(d.prerequisiteId)) continue;
    if (!prereq.has(d.topicId)) prereq.set(d.topicId, []);
    prereq.get(d.topicId).push({ id: d.prerequisiteId, s: d.strength === 'soft' ? 'soft' : 'hard' });
  }
  for (const list of prereq.values()) list.sort((a, b) => (a.s === b.s ? 0 : a.s === 'hard' ? -1 : 1));

  // 册次与单元（按数据出现顺序）
  const volumesBySubject = new Map(SUBJECTS.map(s => [s.id, new Map()]));
  const units = new Map(); // unitId -> {id, title, order, topics: []}
  for (const t of primary) {
    const sem = t.semester === '下' ? '下' : '上';
    const vid = `${t.subject}-${t.grade}-${sem === '上' ? 1 : 2}`;
    const vMap = volumesBySubject.get(t.subject);
    if (!vMap.has(vid)) {
      vMap.set(vid, {
        id: vid, subject: t.subject, grade: t.grade, semester: sem,
        title: `${CN_NUM[t.grade] || t.grade}年级${sem}册`, units: []
      });
    }
    const vol = vMap.get(vid);
    const p = parseChapter(t);
    const uid = `${vid}-${p.key}`;
    if (!units.has(uid)) {
      const unit = { id: uid, title: p.title, order: p.order, topics: [] };
      units.set(uid, unit);
      vol.units.push(unit);
    }
    units.get(uid).topics.push(t.id);
  }

  const metaVolumes = {};
  const metaSubjects = SUBJECTS.map(s => {
    const vols = [...volumesBySubject.get(s.id).values()].map(v => {
      v.units.sort((a, b) => a.order - b.order);
      return {
        id: v.id, subject: v.subject, grade: v.grade, semester: v.semester, title: v.title,
        units: v.units.map(u => ({ id: u.id, title: u.title, topics: u.topics }))
      };
    }).sort((a, b) => a.grade - b.grade || (a.semester === '上' ? -1 : 1));
    return { id: s.id, name: s.name, short: s.short, color: s.color, volumes: vols };
  });

  // 精简知识点
  const topics = {};
  for (const t of primary) {
    const sem = t.semester === '下' ? '下' : '上';
    const vid = `${t.subject}-${t.grade}-${sem === '上' ? 1 : 2}`;
    const p = parseChapter(t);
    const did = t.diagnostic_question || {};
    topics[t.id] = {
      id: t.id,
      subject: t.subject,
      name: t.canonical_name || t.name || t.title || '',
      grade: t.grade,
      semester: sem,
      volumeId: vid,
      unitId: `${vid}-${p.key}`,
      chapter: t.chapter || '',
      domain: t.domain || '',
      type: t.type || '',
      description: String(t.description || '').trim(),
      mastery: Array.isArray(t.mastery_criteria) ? t.mastery_criteria.slice(0, 4) : [],
      diagnostic: did.question ? { q: String(did.question), a: String(did.answer == null ? '' : did.answer) } : null,
      prereq: prereq.get(t.id) || []
    };
  }

  // 题库
  const questions = {};
  const stats = { topics: 0, questions: 0, bySubject: {}, issues: [] };
  for (const s of SUBJECTS) stats.bySubject[s.id] = { topics: 0, questions: 0, volumes: 0, units: 0 };
  const qsByTopic = new Map();
  for (const s of SUBJECTS) {
    for (const q of data.questions[s.id]) {
      if (!primaryIds.has(q.topicId)) continue;
      const type = q.type;
      if (type !== 'choice' && type !== 'numeric') continue;
      if (!q.prompt || q.answer == null || String(q.answer) === '') continue;
      if (type === 'choice') {
        const choices = Array.isArray(q.choices) ? q.choices : [];
        if (choices.length < 2) continue;
        if (!choices.some(c => c.key === q.answer)) continue;
      }
      if (!qsByTopic.has(q.topicId)) qsByTopic.set(q.topicId, []);
      qsByTopic.get(q.topicId).push(q);
    }
  }
  for (const id of Object.keys(topics)) {
    const t = topics[id];
    stats.topics++;
    stats.bySubject[t.subject].topics++;
    let list = (qsByTopic.get(id) || []).slice();
    list.sort((a, b) => (DIFF_RANK[a.difficulty] ?? 9) - (DIFF_RANK[b.difficulty] ?? 9));
    // 单知识点最多保留 6 题，防止异常数据
    list = list.slice(0, 6);
    if (!list.length) {
      stats.issues.push('no_question:' + id);
      continue;
    }
    questions[id] = list.map(q => {
      const out = {
        id: q.id,
        type: q.type,
        difficulty: q.difficulty || 'basic',
        prompt: String(q.prompt),
        answer: String(q.answer),
        explanation: String(q.explanation || '')
      };
      if (q.figure) out.figure = String(q.figure);
      if (q.type === 'choice') {
        out.choices = q.choices.map(c => {
          const cc = { key: c.key, text: String(c.text == null ? '' : c.text) };
          if (c.figure) cc.figure = String(c.figure);
          return cc;
        });
        if (q.hideChoiceText) out.hideChoiceText = true;
      }
      if (Array.isArray(q.accept) && q.accept.length) out.accept = q.accept.map(String);
      return out;
    });
    stats.questions += list.length;
    stats.bySubject[t.subject].questions += list.length;
  }
  for (const s of SUBJECTS) {
    const sv = metaSubjects.find(m => m.id === s.id);
    stats.bySubject[s.id].volumes = sv.volumes.length;
    stats.bySubject[s.id].units = sv.volumes.reduce((n, v) => n + v.units.length, 0);
  }
  const noQ = Object.values(topics).filter(t => !questions[t.id]).length;
  if (noQ) stats.topicsWithoutQuestions = noQ;

  return { meta: metaSubjects, topics, questions, stats };
}

function writeOutputs({ meta, topics, questions, stats }) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const generatedAt = new Date().toISOString().slice(0, 10);
  const metaObj = {
    schemaVersion: 3,
    generatedAt,
    appVersion: '3.0.0',
    source: {
      name: 'cn-math-taxonomy',
      author: 'xiaoyang111222（cn-math-taxonomy 项目）',
      repo: SOURCE.repoUrl,
      commit: SOURCE.commit,
      commitShort: SOURCE.commit.slice(0, 7),
      license: SOURCE.license,
      licenseUrl: SOURCE.licenseUrl,
      modifications: '仅保留小学 1–6 年级语文/数学/英语；裁剪字段；题目按难度重排；章节解析为册次与单元；未改动题干与答案。'
    },
    subjects: meta,
    stats: { topics: stats.topics, questions: stats.questions, volumes: meta.reduce((n, s) => n + s.volumes.length, 0), units: meta.reduce((n, s) => n + s.volumes.reduce((m, v) => m + v.units.length, 0), 0) }
  };
  const banner = '/* 由 scripts/ingest/build-curriculum.mjs 自动生成，勿手改。数据源：xiaoyang111222/cn-math-taxonomy（CC BY-NC 4.0，非商业） */\n';
  fs.writeFileSync(path.join(OUT_DIR, 'meta.js'), banner + 'window.XDY_META = ' + JSON.stringify(metaObj, null, 1) + ';\n');
  fs.writeFileSync(path.join(OUT_DIR, 'topics.js'), banner + 'window.XDY_TOPICS = ' + JSON.stringify(topics) + ';\n');
  fs.writeFileSync(path.join(OUT_DIR, 'questions.js'), banner + 'window.XDY_QUESTIONS = ' + JSON.stringify(questions) + ';\n');
  const report = {
    generatedAt: metaObj.generatedAt, source: metaObj.source, stats, issues: stats.issues.slice(0, 50)
  };
  fs.writeFileSync(path.join(HERE, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const size = f => (fs.statSync(path.join(OUT_DIR, f)).size / 1024).toFixed(0) + ' KB';
  console.log(`meta.js ${size('meta.js')} · topics.js ${size('topics.js')} · questions.js ${size('questions.js')}`);
  console.log('stats', JSON.stringify(metaObj.stats));
  console.log('issues', stats.issues.length);
}

const data = await loadSources();
const built = build(data);
writeOutputs(built);
