#!/usr/bin/env python3
"""聪聪学堂同步练习 → 小豆芽 App 数据包
输入：data-src/congcong/<asset>/books/<bookId>/{outline.json,lessons/*.json}
输出：app/data/sync/meta.js、app/data/sync/vol/<vid>.js（按册拆分，App 懒加载）、scripts/ingest/sync-report.json
"""
import json, glob, os, re, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'data-src', 'congcong')
APP = os.path.join(ROOT, 'app')
OUT_DIR = os.path.join(APP, 'data', 'sync')

# 与 fetch-congcong.py 保持一致
VOLUMES = {
  'math-1-1': 'data-g1up-2026', 'math-1-2': 'data-g1down-2026', 'math-2-1': 'data-g2up-2026', 'math-2-2': 'data-g2down-2026',
  'math-3-1': 'data-g3up-2026', 'math-3-2': 'data-g3down-2026', 'math-4-1': 'data-g4up-2026', 'math-4-2': 'data-g4down',
  'math-5-1': 'data-g5up-2026', 'math-5-2': 'data-g5down', 'math-6-1': 'data-g6up-2026', 'math-6-2': 'data-g6down',
  'chinese-1-1': 'data-chinese-g1up', 'chinese-1-2': 'data-chinese-g1down', 'chinese-2-1': 'data-chinese-g2up-2026', 'chinese-2-2': 'data-chinese-g2down',
  'chinese-3-1': 'data-chinese-g3up-2026', 'chinese-3-2': 'data-chinese-g3down', 'chinese-4-1': 'data-chinese-g4up', 'chinese-4-2': 'data-chinese-g4down',
  'chinese-5-1': 'data-chinese-g5up-2026', 'chinese-5-2': 'data-chinese-g5down', 'chinese-6-1': 'data-chinese-g6up', 'chinese-6-2': 'data-chinese-g6down',
  'english-3-1': 'data-english-g3up-2026', 'english-3-2': 'data-english-g3down', 'english-4-1': 'data-english-g4up', 'english-4-2': 'data-english-g4down',
  'english-5-1': 'data-english-g5up', 'english-5-2': 'data-english-g5down', 'english-6-1': 'data-english-g6up', 'english-6-2': 'data-english-g6down',
}
SUBJECT_NAME = {'math': '数学', 'chinese': '语文', 'english': '英语'}
KIND_RANK = {1: 1, 2: 2, 3: 3, 4: 4}


def load_meta():
    txt = open(os.path.join(APP, 'data', 'curriculum', 'meta.js'), encoding='utf-8').read()
    body = txt[txt.index('window.XDY_META = ') + len('window.XDY_META = '):].rstrip().rstrip(';')
    return json.loads(body)


def norm_title(s):
    return re.sub(r'[\s·．.、，,：:（）()\-—]+', '', s or '')


def convert_question(q, lesson_id):
    t = q.get('type')
    qid = f"{lesson_id}:{q.get('id')}"
    base = {'id': qid, 'prompt': str(q.get('question') or q.get('prompt') or '').strip()}
    if q.get('hint'):
        base['hint'] = str(q['hint']).strip()
    if q.get('difficulty'):
        base['difficulty'] = int(q['difficulty'])
    base['explain'] = str(q.get('explanation') or '').strip()
    ans = q.get('answer')
    opts = q.get('options') or []
    if t == 'choice':
        keys = 'ABCDEFGH'[:len(opts)]
        base.update({'type': 'choice',
                     'choices': [{'key': keys[i], 'text': str(o)} for i, o in enumerate(opts)],
                     'answer': str(ans)})
    elif t == 'true_false':
        base.update({'type': 'true_false', 'answer': '对' if str(ans) in ('对', '正确', 'true', 'True') else '错'})
    elif t in ('fill_blank', 'calculation'):
        base.update({'type': 'numeric', 'answer': str(ans)})
    elif t == 'fill_blank_text':
        base.update({'type': 'text', 'answer': str(ans)})
    elif t == 'matching':
        half = len(opts) // 2
        base.update({'type': 'matching', 'left': [str(x) for x in opts[:half]], 'right': [str(x) for x in opts[half:]],
                     'answer': str(ans)})
    elif t == 'word_order':
        base.update({'type': 'word_order', 'chunks': [str(x) for x in opts], 'answer': str(ans)})
    else:
        return None
    return base


PUNCT_RE = re.compile(r'[\s·．.、，,：:；;（）()\-—《》「」『』“”"\'‘’!！?？]+')


def norm_txt(s):
    return PUNCT_RE.sub('', s or '')


def strip_paren(s):
    s = re.sub(r'^\s*\d+\s*[、.．]?\s*', '', s or '')
    return re.sub(r'[（(][^）)]*[）)]', '', s)


def cited(pt, text):
    """text 里是否明确写出《课文名》或《课文名（去掉括号补充）》。"""
    if not pt or not text:
        return False
    if f'《{pt}》' in text:
        return True
    base = re.sub(r'[（(].*$', '', pt).strip()
    return bool(base) and f'《{base}》' in text


HANDOUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'handouts')


def load_handouts():
    """scripts/ingest/handouts/<passageId>.json：课文预习卡（重点字、多音字、词语解释、段意、中心思想）。"""
    out = {}
    if os.path.isdir(HANDOUT_DIR):
        for fn in sorted(os.listdir(HANDOUT_DIR)):
            if not fn.endswith('.json'):
                continue
            h = json.load(open(os.path.join(HANDOUT_DIR, fn), encoding='utf-8'))
            if h.get('id'):
                out[h['id']] = h
    return out


HANDOUTS = load_handouts()


def passage_rec(p):
    sents = [str((s or {}).get('text') or '').strip() for s in (p.get('sentences') or [])]
    sents = [s for s in sents if s]
    if not sents:
        return None
    rec = {'title': p.get('title') or '', 'author': p.get('author') or '', 'kind': p.get('kind') or 'prose', 'sentences': sents}
    h = HANDOUTS.get(p.get('id'))
    if h:
        rec['handout'] = h
    return rec


def match_passages(passages, title, un, desc='', qtext='', claimed=None):
    """按课文标题把聪聪学堂的课文原文（passages.json）挂到同步练课次：
    - 主课文：去掉「（节选）」后标题出现在课次标题里（一课可含多篇，如「古诗三首」）；
      若课次标题匹配到更长的另一篇课文（如「夜书所见」里的「所见」）则不算；
    - 语文园地：同单元的 garden 篇目（日积月累）；
    - 习作例文：同单元的 writing_example 篇目；
    - 旧版册次（无 curriculumRole）课次标题是技能主题而非课文名，只认大纲知识点描述、
      课次讲解或题目里明确写出的《课文名》；同一单元多课引用同一篇可重复挂，
      跨单元只挂最先引用它的那一课（claimed: 课文标题 -> 单元号）。
    """
    nt = norm_txt(title)
    d_raw = desc or ''
    q_raw = qtext or ''
    if claimed is None:
        claimed = {}
    norms = [(p, norm_txt(strip_paren(p.get('title') or ''))) for p in passages]
    out = []
    for p, pn in norms:
        pt = p.get('title') or ''
        role = p.get('curriculumRole') or ''
        if role == 'optional':
            continue
        hit = False
        if role:
            if pn and len(pn) >= 2 and pn in nt:
                hit = not any(qn != pn and pn in qn and qn in nt for _, qn in norms if len(qn) > len(pn))
            elif pn and len(pn) == 1 and pn == nt:
                hit = True
            elif role == 'garden' and '语文园地' in title and p.get('unitNumber') == un:
                hit = True
            elif role == 'writing_example' and '习作例文' in title and p.get('unitNumber') == un:
                hit = True
        else:
            first = claimed.get(pt)
            same_unit = first is None or first == un
            if same_unit and cited(pt, d_raw):
                hit = True
            elif same_unit and cited(pt, q_raw):
                hit = True
        if not hit:
            continue
        rec = passage_rec(p)
        if rec:
            out.append(rec)
            if not role and pt not in claimed:
                claimed[pt] = un
    return out


def build():
    meta = load_meta()
    vol_units = {}
    for s in meta['subjects']:
        for v in s['volumes']:
            vol_units[v['id']] = [(u['id'], u['title']) for u in v['units']]

    sync_volumes = {}
    lessons_out = {}
    psg_by_vol = {}
    report = {'volumes': {}, 'missing': [], 'skipped_questions': 0, 'issues': [], 'passages': {}}

    for vid, asset in VOLUMES.items():
        dest = os.path.join(SRC, asset)
        book_dirs = glob.glob(os.path.join(dest, 'books', '*'))
        if not book_dirs:
            report['missing'].append(vid)
            continue
        book_dir = book_dirs[0]
        book_id = os.path.basename(book_dir)
        outline = json.load(open(os.path.join(book_dir, 'outline.json'), encoding='utf-8'))
        psg_src = []
        ppath = os.path.join(book_dir, 'passages.json')
        if os.path.exists(ppath):
            try:
                psg_src = json.load(open(ppath, encoding='utf-8')).get('passages') or []
            except Exception as e:
                report['issues'].append(f'{vid}: bad passages.json {e}')
        psg_used = set()
        psg_claimed = {}
        psg_attached = 0
        psg_by_vol[vid] = psg_src
        # 大纲知识点描述：旧版册次里唯一能明确指认课文名的地方（如「通过《绝句》《惠崇春江晚景》…」）
        kp_desc = {}
        for u in outline.get('units') or []:
            for kp in u.get('knowledge_points') or []:
                k = norm_txt(kp.get('name'))
                if k:
                    kp_desc[k] = (kp_desc.get(k, '') + ' ' + (kp.get('description') or '')).strip()
        def desc_of(t):
            nt = norm_txt(t)
            if nt in kp_desc:
                return kp_desc[nt]
            for k, v in kp_desc.items():
                if k and (k in nt or nt in k):
                    return v
            return ''
        our_units = vol_units.get(vid, [])
        our_by_num = {}
        for uid, utitle in our_units:
            m = re.search(r'-u(\d+)$', uid)
            if m:
                our_by_num[int(m.group(1))] = uid
        def ukey(uid):
            return uid[len(vid) + 1:] if uid.startswith(vid + '-') else uid
        our_p_units = [(uid, utitle) for uid, utitle in our_units if ukey(uid).startswith(('p-', 'r-', 'x-'))]

        groups = {}   # unitId -> [lessonMeta]
        extra = []
        counts = {'lessons': 0, 'questions': 0, 'kp': 0, 'exam': 0}

        lesson_files = sorted(glob.glob(os.path.join(book_dir, 'lessons', '*.json')))
        for lf in lesson_files:
            d = json.load(open(lf, encoding='utf-8'))
            lid = d.get('id') or os.path.basename(lf)[:-5]
            kind = 'exam' if lid.endswith('-exam') else 'kp'
            un = d.get('unitNumber')
            utitle = d.get('unitTitle') or ''
            # 目标单元
            target = None
            if isinstance(un, int) and un < 100 and un in our_by_num:
                target = our_by_num[un]
            else:
                nt = norm_title(utitle)
                for uid, title in our_p_units:
                    if nt and nt in norm_title(title):
                        target = uid
                        break
                if not target and isinstance(un, int) and un >= 100:
                    # 综合与实践：按出现顺序对应 p- 单元
                    idx = un - 101
                    ps = [uid for uid, _ in our_p_units if ukey(uid).startswith('p-')]
                    if 0 <= idx < len(ps):
                        target = ps[idx]
            qs = []
            for q in (d.get('questions') or []):
                cq = convert_question(q, lid)
                if cq:
                    qs.append(cq)
                else:
                    report['skipped_questions'] += 1
            if not qs:
                continue
            kn = d.get('knowledge') or None
            knowledge = None
            if kn:
                def txt(v):
                    v = (v or '').strip()
                    return '' if v in ('无', '无。', 'N/A', '-') else v
                knowledge = {
                    'core': txt(kn.get('core_concept')),
                    'formula': txt(kn.get('key_formula')),
                    'tips': txt(kn.get('tips')),
                    'mistakes': [str(x).strip() for x in (kn.get('common_mistakes') or []) if str(x).strip()]
                }
            rec = {
                'id': lid, 'title': d.get('title') or lid, 'subject': vid.split('-')[0], 'volumeId': vid,
                'unitTitle': utitle, 'kind': kind, 'knowledge': knowledge, 'questions': qs
            }
            if kind == 'kp' and psg_src:
                ktext = ''
                if knowledge:
                    ktext = ' '.join([knowledge.get('core') or '', knowledge.get('formula') or '', knowledge.get('tips') or ''] + (knowledge.get('mistakes') or []))
                qtext = ' '.join([str(q.get('prompt') or '') for q in qs])
                mp = match_passages(psg_src, rec['title'], un, desc_of(rec['title']) + ' ' + ktext, qtext, psg_claimed)
                if mp:
                    rec['passages'] = mp
                    psg_attached += len(mp)
                    for p in mp:
                        psg_used.add(p['title'])
            lessons_out[lid] = rec
            lm = {'id': lid, 'title': d.get('title') or lid, 'kind': kind, 'q': len(qs)}
            counts['lessons'] += 1; counts['questions'] += len(qs); counts[kind] += 1
            if target:
                groups.setdefault(target, []).append(lm)
            else:
                # 未匹配单元：归入 extra
                key = f'{vid}-x{un if un is not None else "0"}'
                if not any(g['unitId'] == key for g in extra):
                    extra.append({'unitId': key, 'title': (utitle or '其他'), 'lessons': []})
                for g in extra:
                    if g['unitId'] == key:
                        g['lessons'].append(lm)

        ordered_groups = []
        for uid, _ in our_units:
            if uid in groups:
                ordered_groups.append({'unitId': uid, 'lessons': groups[uid]})
        # 保持每个单元内 exam 在末尾
        for g in ordered_groups + extra:
            g['lessons'].sort(key=lambda x: (1 if x['kind'] == 'exam' else 0, x['title']))
        sync_volumes[vid] = {
            'bookId': book_id,
            'edition': outline.get('editionLabel') or outline.get('edition') or '',
            'textbook': outline.get('textbook') or '',
            'units': ordered_groups,
            'extraUnits': extra
        }
        report['volumes'][vid] = counts
        if psg_src:
            report['passages'][vid] = {
                'source': len(psg_src), 'attached': psg_attached,
                'unmatched': [p.get('title') for p in psg_src if p.get('title') not in psg_used]
            }

    total = {'lessons': sum(v['lessons'] for v in report['volumes'].values()),
             'questions': sum(v['questions'] for v in report['volumes'].values()),
             'volumes': len(report['volumes']), 'missing': len(report['missing'])}
    report['totals'] = total

    # 知识点练习页（app/data/curriculum/topics.js）里标题/章节/讲解写到《课文名》的语文知识点，也挂上课文原文
    topic_passages = {}
    topics_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'app', 'data', 'curriculum', 'topics.js')
    if os.path.exists(topics_path):
        try:
            ts = open(topics_path, encoding='utf-8').read()
            tjson = ts[ts.index('=', ts.index('window.')) + 1:].strip().rstrip(';')
            topics = json.loads(tjson)
            for tid, t in topics.items():
                if t.get('subject') != 'chinese':
                    continue
                arr = psg_by_vol.get(t.get('volumeId')) or []
                if not arr:
                    continue
                text = ' '.join([t.get('name') or '', t.get('chapter') or '', t.get('description') or ''])
                chapter = t.get('chapter') or ''
                out = []
                for p in arr:
                    pt = p.get('title') or ''
                    if p.get('curriculumRole') == 'optional':
                        continue
                    base = re.sub(r'[（(].*$', '', pt).strip()
                    if cited(pt, text) or (base and len(base) >= 2 and base in chapter):
                        rec = passage_rec(p)
                        if rec and not any(x['title'] == rec['title'] for x in out):
                            out.append(rec)
                if out:
                    topic_passages[tid] = out
        except Exception as e:
            report['issues'].append(f'topics passages: {e}')
    report['topics_passages'] = len(topic_passages)

    meta_obj = {
        'schemaVersion': 1,
        'generatedAt': time.strftime('%Y-%m-%d'),
        'source': {
            'name': '聪聪学堂',
            'repo': 'https://github.com/wuwangzhang1216/congcong-school',
            'release': 'v1.9.5-ios-resources',
            'license': 'AI 学习资料仅限非商业使用（家庭自用可免费使用，需署名“聪聪学堂”并保留许可）',
            'licenseUrl': 'https://github.com/wuwangzhang1216/congcong-school/blob/main/CONTENT-LICENSE.md',
            'modifications': '仅提取六三制语数英各册 lesson 的题目与知识点讲解，以及语文各册课文原文 passages（去掉音频、分数与课本图片）；按单元挂接到现有册次；统一题型与字段。'
        },
        'stats': total,
        'volumes': sync_volumes,
        'topicPassages': topic_passages
    }
    os.makedirs(OUT_DIR, exist_ok=True)
    vol_dir = os.path.join(OUT_DIR, 'vol')
    os.makedirs(vol_dir, exist_ok=True)
    for fn in os.listdir(vol_dir):
        if fn.endswith('.js'):
            os.remove(os.path.join(vol_dir, fn))
    banner = '/* 由 scripts/ingest/build-sync.py 自动生成，勿手改。来源：聪聪学堂（AI 学习资料仅限非商业使用） */\n'
    open(os.path.join(OUT_DIR, 'meta.js'), 'w', encoding='utf-8').write(banner + 'window.XDY_SYNC_META = ' + json.dumps(meta_obj, ensure_ascii=False, separators=(',', ':')) + ';\n')
    by_vol = {}
    for lid, l in lessons_out.items():
        by_vol.setdefault(l['volumeId'], {})[lid] = l
    for vid, obj in by_vol.items():
        body = (banner + 'window.XDY_SYNC_VOL = window.XDY_SYNC_VOL || {};\n'
                + 'window.XDY_SYNC_VOL[' + json.dumps(vid) + '] = ' + json.dumps(obj, ensure_ascii=False, separators=(',', ':')) + ';\n')
        open(os.path.join(vol_dir, vid + '.js'), 'w', encoding='utf-8').write(body)
    rep = {'generatedAt': meta_obj['generatedAt'], 'totals': total, 'missing': report['missing'], 'skippedQuestions': report['skipped_questions'],
           'volumes': report['volumes'], 'passages': report['passages'], 'issues': report['issues']}
    json.dump(rep, open(os.path.join(ROOT, 'scripts', 'ingest', 'sync-report.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('sync:', json.dumps(total, ensure_ascii=False))
    if report['missing']:
        print('missing:', ', '.join(report['missing']))
    print('meta.js', round(os.path.getsize(os.path.join(OUT_DIR, 'meta.js')) / 1024), 'KB')
    print('vol/*.js', len(by_vol), 'files,', round(sum(os.path.getsize(os.path.join(vol_dir, f)) for f in os.listdir(vol_dir)) / 1024), 'KB')


if __name__ == '__main__':
    build()
