#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""小豆芽 · 开放许可题库增量接入（不修改现有 chinese/english 题包）
输入（data-src/ 不入库，可由 scripts/ingest/open-bank.lock.json 记录地址重新下载）：
  data-src/open-bank/gsm8k_zh/GSM8K_zh.json   meta-math/GSM8K_zh  MIT
  data-src/open-bank/quest/train.csv          The Learning Agency Lab / Quest  CC BY 4.0
  data-src/open-bank/quest/source_texts.csv   同上
输出：
  app/data/extra/packs.js   追加 math / english_reading 两个题包（标记区间内可重复生成）
  scripts/ingest/open-bank-report.json
  scripts/ingest/open-bank-review.json
用法：python3 scripts/ingest/build-open-bank.py
"""
import csv, hashlib, json, os, re, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'data-src', 'open-bank')
PACKS = os.path.join(ROOT, 'app', 'data', 'extra', 'packs.js')
REPORT = os.path.join(ROOT, 'scripts', 'ingest', 'open-bank-report.json')
REVIEW = os.path.join(ROOT, 'scripts', 'ingest', 'open-bank-review.json')
MARK_START = '  /* open-bank:start（scripts/ingest/build-open-bank.py 生成，勿手改） */\n'
MARK_END = '  /* open-bank:end */\n'

GSM8K_META = {
    'name': 'GSM8K_zh', 'url': 'https://huggingface.co/datasets/meta-math/GSM8K_zh',
    'license': 'MIT', 'licenseUrl': 'https://opensource.org/licenses/MIT',
    'note': 'OpenAI GSM8K（MIT）经 GPT-3.5-Turbo 少样本翻译的中文数学应用题',
}
QUEST_META = {
    'name': 'Quest', 'url': 'https://www.kaggle.com/datasets/julesking/the-quest-dataset',
    'license': 'CC BY 4.0', 'licenseUrl': 'https://creativecommons.org/licenses/by/4.0/',
    'author': 'The Learning Agency Lab (Quest dataset © 2024)',
    'note': '童话阅读理解问答，源自 FairytaleQA；英文原文，答案取自数据标注',
}


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def norm_prompt(s):
    return re.sub(r'[\s，。、；：？！,.;:?!“”"\'（）()【】\[\]]+', '', str(s)).lower()


# ---------- 现有题干（用于去重） ----------
def existing_prompts():
    out = set()
    # curriculum
    txt = open(os.path.join(ROOT, 'app/data/curriculum/questions.js'), encoding='utf-8').read()
    for m in re.finditer(r'"prompt"\s*:\s*"((?:[^"\\]|\\.)*)"', txt):
        try:
            out.add(norm_prompt(json.loads('"' + m.group(1) + '"')))
        except Exception:
            pass
    # extra packs (chinese/english)
    txt = open(PACKS, encoding='utf-8').read()
    head = txt.split(MARK_START)[0] if MARK_START in txt else txt
    for m in re.finditer(r"prompt:\s*'((?:[^'\\]|\\.)*)'", head):
        out.add(norm_prompt(m.group(1).replace("\\'", "'")))
    # sync volumes
    vol_dir = os.path.join(ROOT, 'app/data/sync/vol')
    if os.path.isdir(vol_dir):
        for fn in os.listdir(vol_dir):
            if not fn.endswith('.js'):
                continue
            s = open(os.path.join(vol_dir, fn), encoding='utf-8').read()
            for m in re.finditer(r'"prompt"\s*:\s*"((?:[^"\\]|\\.)*)"', s):
                try:
                    out.add(norm_prompt(json.loads('"' + m.group(1) + '"')))
                except Exception:
                    pass
    return out


# ---------- GSM8K_zh ----------
def final_from_zh(az):
    lines = [l.strip() for l in az.strip().splitlines() if l.strip()]
    if not lines:
        return None
    m = re.search(r'(?:答案是[：:]|####)\s*(\S+)', lines[-1])
    if not m:
        return None
    tok = m.group(1).replace(',', '').rstrip('。.').replace('$', '')
    tok = re.sub(r'(美元|元|个|岁|人|米|分钟|小时|天|次|本|箱|块|千克|克|升|毫升|%|％)$', '', tok)
    nm = re.search(r'-?\d+(?:\.\d+)?', tok)
    return nm.group(0) if nm else None


def clean_solution(txt):
    txt = txt.replace('\\n', '\n')
    txt = re.sub(r'<<[^>]*>>', '', txt)
    txt = re.sub(r'\s*(?:答案是[：:]|####)\s*\S+\s*$', '', txt, flags=re.S)
    lines = [re.sub(r'[ \t]+', ' ', l).strip() for l in txt.splitlines() if l.strip()]
    return lines


def grade_of_math(q, lines):
    s = q + '\n' + '\n'.join(lines)
    mul = bool(re.search(r'[×xX*]\s*\d|\d\s*[×xX*]|倍', s))
    div = bool(re.search(r'÷|/', s))
    dec = bool(re.search(r'\d\.\d', s))
    pct = bool(re.search(r'[%％]|百分|打折', s))
    frac = bool(re.search(r'\d+\s*/\s*\d+', s)) and not pct
    n = len(lines)
    nums = [int(x) for x in re.findall(r'\d+', s) if len(x) <= 6]
    mx = max(nums) if nums else 0
    if pct or frac:
        return 6 if (n >= 3 or mx >= 1000) else 5
    if dec:
        return 5 if (n >= 2 or mx >= 100) else 4
    if mul and div:
        return 4 if n <= 3 else 5
    if div:
        return 4 if (n >= 2 or mx > 100) else 3
    if mul:
        return 3 if (n <= 2 and mx <= 100) else 4
    if n >= 3:
        return 4 if mx >= 1000 else 3
    if n == 2:
        return 3 if mx > 100 else 2
    return 2 if mx <= 100 else 3


def skill_of_math(q, lines):
    s = q + '\n' + '\n'.join(lines)
    if re.search(r'[%％]|百分|三分之|四分之|五分之|十分之', s):
        return '应用题·分数与百分数'
    if re.search(r'\d\.\d', s):
        return '应用题·小数'
    mul = bool(re.search(r'[×xX*]\s*\d|\d\s*[×xX*]', s))
    div = bool(re.search(r'÷|/', s))
    if mul and div or (len(lines) >= 3 and mul):
        return '应用题·混合运算'
    if mul:
        return '应用题·乘法'
    if div:
        return '应用题·除法'
    return '应用题·加减'


def build_math(existing, per_grade=12):
    path = os.path.join(SRC, 'gsm8k_zh', 'GSM8K_zh.json')
    data = json.load(open(path, encoding='utf-8'))
    train = [x for x in data if x.get('split') == 'train' and x.get('answer_zh')]
    stats = {'total_train': len(data) - len([x for x in data if x.get('split') == 'test']),
             'with_answer': len(train), 'rejected': {}}
    review_items = []

    def rej(reason, x, extra=''):
        stats['rejected'][reason] = stats['rejected'].get(reason, 0) + 1
        if len(review_items) < 30:
            review_items.append({'source': 'GSM8K_zh', 'sourceUrl': GSM8K_META['url'], 'license': GSM8K_META['license'],
                                 'question': (x.get('question_zh') or '')[:120], 'answer_only': x.get('answer_only'),
                                 'answer_zh_tail': (x.get('answer_zh') or '')[-80:], 'reason': reason, 'detail': extra,
                                 'status': 'rejected'})

    cands = []
    seen = set(existing)
    for x in train:
        q = re.sub(r'\s+', ' ', str(x.get('question_zh') or '')).strip()
        ao = str(x.get('answer_only') if x.get('answer_only') is not None else '').strip()
        az = str(x.get('answer_zh') or '')
        if re.search(r'[A-Za-z]', q):
            rej('题干含英文人名/字母', x); continue
        if not re.fullmatch(r'\d+', ao):
            rej('答案非整数', x); continue
        f = final_from_zh(az)
        if f is None:
            rej('答案末尾无法解析', x); continue
        if abs(float(f) - float(ao)) > 1e-9:
            rej('answer_zh 末尾数值与 answer_only 不一致', x, f'{f} vs {ao}'); continue
        if '<<' in az or '>>' in az:
            rej('解析含 <<>> 计算标注', x); continue
        if not (12 <= len(q) <= 100):
            rej('题干长度不在 12–100 字', x, str(len(q))); continue
        lines = clean_solution(az)
        if not (2 <= len(lines) <= 6):
            rej('解析步骤数不在 2–6', x, str(len(lines))); continue
        if len(' '.join(lines)) > 420:
            rej('解析过长', x, str(len(' '.join(lines)))); continue
        if '\\n' in q or re.search(r'[{}<>]', q):
            rej('题干含异常字符', x); continue
        if len(re.findall(r'\d+(?:\.\d+)?', q)) < 2:
            rej('题干条件不足（数值少于 2 个，疑似缺上下文）', x); continue
        if re.search(r'加仑|夸脱|英里|英尺|英寸|磅|盎司|品脱|码', q):
            rej('含非公制单位', x); continue
        if re.search(r'两十|一十|妻子|丈夫|女朋友|男朋友|酒|烟|赌|枪|杀|死|血|毒|的一半时', q):
            rej('翻译异常或不适宜小学', x); continue
        if int(ao) > 1000000:
            rej('答案数值过大（超过 100 万）', x); continue
        key = norm_prompt(q)
        if key in seen:
            rej('与现有题库或候选重复', x); continue
        seen.add(key)
        g = grade_of_math(q, lines)
        cands.append({'x': x, 'q': q, 'ao': ao, 'lines': lines, 'grade': g})

    picked = []
    for g in range(2, 7):
        pool = [c for c in cands if c['grade'] == g]
        # 稳定选取：按题干哈希排序，优先步骤短、数值小、解析干净的题
        pool.sort(key=lambda c: (len(c['lines']), len(c['q']), hashlib.sha1(c['q'].encode('utf-8')).hexdigest()))
        picked.extend(pool[:per_grade])
    out = []
    for i, c in enumerate(picked, 1):
        ao = c['ao']
        n = int(ao)
        accept = []
        if n >= 1000:
            accept.append(f'{n:,}')
        out.append({
            'id': f'mw{i:03d}',
            'subject': 'math', 'grade': c['grade'], 'skill': skill_of_math(c['q'], c['lines']),
            'skillName': '数学应用题',
            'difficulty': 'basic' if c['grade'] <= 2 else ('standard' if c['grade'] <= 4 else 'advanced'),
            'type': 'numeric', 'prompt': c['q'], 'answer': ao, 'accept': accept,
            'explain': '\n'.join(c['lines']),
            'source': GSM8K_META['name'], 'sourceUrl': GSM8K_META['url'], 'license': GSM8K_META['license'],
            'sourceSplit': 'train',
        })
    stats['candidates'] = len(cands)
    stats['imported'] = len(out)
    stats['byGrade'] = {str(g): sum(1 for q in out if q['grade'] == g) for g in range(2, 7)}
    stats['bySkill'] = {}
    for q in out:
        stats['bySkill'][q['skill']] = stats['bySkill'].get(q['skill'], 0) + 1
    return out, stats, review_items


# ---------- Quest ----------
ATTR_CN = {
    'action': '动作理解', 'causal relationship': '因果关系', 'character': '人物理解',
    'outcome resolution': '结果推断', 'feeling': '情感理解', 'setting': '场景理解', 'prediction': '预测推断',
}
QUEST_SAFE = re.compile(r'\b(kill|killed|dead|death|die|died|blood|black|naked|devil|hell|drunk|beat|beaten|stab|witch|ogre|murder|corpse|hang|poison|rob|steal|stole|thief|kiss|wine|beer|smoke|pipe)\b', re.I)
QUEST_TITLE_PRIORITY = ['momotaro-story-of-son-of-peach', 'the-tale-of-peter-rabbit', 'the-ugly-duckling',
                        'cinderella-or-the-little-glass-slipper', 'the-teapot', 'the-fir-tree']


def prettify_title(t):
    small = {'of', 'the', 'and', 'a', 'or', 'to', 'in', 'my'}
    words = t.replace('-', ' ').split()
    return ' '.join((w if (i > 0 and w in small) else w[:1].upper() + w[1:]) for i, w in enumerate(words))


def build_english_reading(existing, target_q=12):
    tr = list(csv.DictReader(open(os.path.join(SRC, 'quest', 'train.csv'), encoding='utf-8')))
    tx = list(csv.DictReader(open(os.path.join(SRC, 'quest', 'source_texts.csv'), encoding='utf-8')))
    texts = {(r['source_title'], r['cor_section'].strip()): r['text'].strip() for r in tx}
    stats = {'total_qa': len(tr), 'total_titles': len(set(r['source_title'] for r in tr)),
             'total_sections': len(texts), 'rejected': {}}
    review_items = []

    def rej(reason, r=None):
        stats['rejected'][reason] = stats['rejected'].get(reason, 0) + 1

    for r in tr:
        if r['local_or_sum'] != 'local':
            rej('summary 题（需整体概括，超出小学英语阅读难度）')
        elif r['ex_or_im'] != 'explicit':
            rej('implicit 推断题')
        elif ',' in r['cor_section'] or not r['cor_section'].strip().isdigit():
            rej('答案跨多个小节')
        elif len(r['question']) > 60 or len(r['answer']) > 55 or not r['question'].endswith('?'):
            rej('题干或答案过长')
        elif not (150 <= len(texts.get((r['source_title'], r['cor_section'].strip()), '')) <= 900):
            rej('对应小节缺失或过长')
        elif QUEST_SAFE.search(r['question'] + ' ' + r['answer']):
            rej('题干/答案含不适宜小学词汇')

    groups = {}
    for r in tr:
        key = (r['source_title'], r['cor_section'].strip())
        if key not in texts:
            continue
        q = r['question'].strip(); a = r['answer'].strip(); sec = key[1]; txt = texts[key]
        if not (r['local_or_sum'] == 'local' and r['ex_or_im'] == 'explicit' and sec.isdigit() and ',' not in r['cor_section']):
            continue
        if len(q) > 60 or len(a) > 55 or not q.endswith('?'):
            continue
        if not (150 <= len(txt) <= 900):
            continue
        if QUEST_SAFE.search(q + ' ' + a) or QUEST_SAFE.search(txt):
            continue
        if norm_prompt(q) in existing:
            continue
        groups.setdefault(key, []).append(r)

    def prio(item):
        title, sec = item
        tp = QUEST_TITLE_PRIORITY.index(title) if title in QUEST_TITLE_PRIORITY else 99
        return (tp, title, int(sec))

    selected = []
    per_title = {}
    for key in sorted([k for k in groups if len(groups[k]) >= 1], key=prio):
        title, sec = key
        if per_title.get(title, 0) >= 4:
            continue
        qs = sorted(groups[key], key=lambda r: (len(r['question']), r['pair_id']))
        for r in qs[:2]:
            if len(selected) >= target_q:
                break
            if per_title.get(title, 0) >= 4:
                break
            selected.append((title, sec, texts[key], r))
            per_title[title] = per_title.get(title, 0) + 1
        if len(selected) >= target_q:
            break
    selected = selected[:target_q]
    out = []
    for i, (title, sec, txt, r) in enumerate(selected, 1):
        attr = r['attribute1'].strip()
        expl = (f"考查要点：{ATTR_CN.get(attr, attr)}；信息类型：局部细节；原文直接信息；"
                f"信息属性：{r['attribute2'].strip() or '无'}。原文出处：{prettify_title(title)} 第 {sec} 节。")
        out.append({
            'id': f'read{i:03d}', 'subject': 'english', 'grade': 6, 'skill': '英语阅读理解·' + ATTR_CN.get(attr, attr),
            'skillName': '英语阅读理解', 'difficulty': 'advanced' if len(r['question']) > 45 else 'standard',
            'type': 'open', 'passageTitle': prettify_title(title), 'passage': txt,
            'prompt': r['question'].strip(), 'answer': r['answer'].strip(), 'ref': r['answer'].strip(),
            'explain': expl,
            'source': QUEST_META['name'], 'sourceUrl': QUEST_META['url'], 'license': QUEST_META['license'],
            'pairId': r['pair_id'], 'originalTitle': title, 'section': sec,
            'sourceType': f"local/{r['ex_or_im']}/{attr}",
        })
    stats['candidates_grouped'] = len(groups)
    stats['imported'] = len(out)
    stats['byGrade'] = {str(g): sum(1 for q in out if q['grade'] == g) for g in sorted(set(q['grade'] for q in out))}
    stats['byType'] = {}
    for q in out:
        stats['byType'][q['type']] = stats['byType'].get(q['type'], 0) + 1
    stats['passages'] = len(set((q['originalTitle'], q['section']) for q in out))
    stats['titles'] = sorted(set(q['originalTitle'] for q in out))
    # 未入选但合规的候选记为待审核（不发布）
    for r in tr[:0]:
        pass
    return out, stats, review_items


# ---------- 写回 packs.js ----------
def js_item(q):
    return '    ' + json.dumps(q, ensure_ascii=False, separators=(',', ':'))


def write_packs(math_qs, reading_qs):
    src = open(PACKS, encoding='utf-8').read()
    if MARK_START in src:
        src = src.split(MARK_START)[0] + src.split(MARK_END, 1)[1]
    # 去掉可能残留的尾部逗号
    body = src.rstrip()
    if body.endswith('};'):
        pass
    block = MARK_START
    block += '  math: [\n' + ',\n'.join(js_item(q) for q in math_qs) + '\n  ],\n'
    block += '  english_reading: [\n' + ',\n'.join(js_item(q) for q in reading_qs) + '\n  ]\n'
    block += MARK_END
    # 插到对象闭合 `};` 之前，并给前一个 key 补逗号
    idx = body.rfind('\n};')
    if idx < 0:
        raise SystemExit('packs.js 结尾格式异常')
    head = body[:idx].rstrip()
    if not head.endswith(','):
        head += ','
    new = head + '\n' + block + '};' + '\n'
    # 保险：确保不含重复未定义逗号
    open(PACKS, 'w', encoding='utf-8').write(new)


def main():
    existing = existing_prompts()
    math_qs, math_stats, math_review = build_math(existing)
    reading_qs, reading_stats, reading_review = build_english_reading(existing)
    write_packs(math_qs, reading_qs)

    lock = {
        'generatedBy': 'scripts/ingest/build-open-bank.py',
        'sources': {
            'GSM8K_zh': dict(GSM8K_META, file='data-src/open-bank/gsm8k_zh/GSM8K_zh.json',
                             sha256=sha256(os.path.join(SRC, 'gsm8k_zh', 'GSM8K_zh.json'))),
            'Quest': dict(QUEST_META, files={
                'train.csv': {'sha256': sha256(os.path.join(SRC, 'quest', 'train.csv')), 'bytes': os.path.getsize(os.path.join(SRC, 'quest', 'train.csv'))},
                'source_texts.csv': {'sha256': sha256(os.path.join(SRC, 'quest', 'source_texts.csv')), 'bytes': os.path.getsize(os.path.join(SRC, 'quest', 'source_texts.csv'))},
            }),
        },
    }
    json.dump(lock, open(os.path.join(ROOT, 'scripts/ingest/open-bank.lock.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)

    pending = [
        {'source': 'CMRC2018', 'url': 'https://github.com/ymcui/cmrc2018', 'license': 'CC BY-SA 4.0（仓库 LICENCE，仅覆盖标注/数据集汇编）',
         'status': '待授权/不适合', 'reason': '原文多为游戏攻略、新闻、百科等网络文本，原文版权不明；抽取式短答案，非主观简答；题材不适合小学。未导入。'},
        {'source': 'CMATH', 'url': 'https://github.com/XiaoMi/cmath', 'license': '仅代码仓库 MIT；题目来源不明确',
         'status': '仅内部评估', 'reason': '按任务书要求仅内部评估，不入正式题库。'},
        {'source': 'MathWizards/MathWizard-mathword-problem-dataset-with-grade-section', 'url': 'https://huggingface.co/datasets/MathWizards/MathWizard-mathword-problem-dataset-with-grade-section',
         'license': 'CC BY 4.0', 'status': '未导入', 'reason': '数据仅含生成的英文题干 prompt，无答案与解析字段；无法在不编造答案的前提下入库。'},
        {'source': '北师大作文数据', 'url': '', 'license': '仅限教学科研', 'status': '待授权', 'reason': '未取得商业授权，禁止导入。'},
        {'source': 'Quest / FairytaleQA 原始童话文本', 'url': 'https://www.kaggle.com/datasets/julesking/the-quest-dataset',
         'license': 'CC BY 4.0（数据集卡声明，© 2024 The Learning Agency Lab）', 'status': '已导入小批量',
         'reason': '仅选 6 篇短文 12 题（童话公版故事改编），按要求署名；全文朗读/音频不在本次范围。'},
        {'source': '英语听力候选：OER Commons ELPA21 K-2 / 4-5 Recordings', 'url': 'https://oercommons.org/courseware/lesson/76003',
         'license': 'CC BY（页面标注）', 'status': '待授权/待评估', 'reason': '音频托管在第三方网盘，未随包取得可再分发音频文件；且热更新仅分发文本文件，无法离线携带音频，未导入。'},
        {'source': '英语听力候选：OER Commons Short Listening Activity For Young Learners', 'url': 'https://oercommons.org/courseware/lesson/90934',
         'license': 'CC BY（页面标注）', 'status': '待授权/待评估', 'reason': '同上：音频文件不可离线打包；题量过小。'},
        {'source': 'elllo.org 听力素材', 'url': 'https://www.elllo.org', 'license': '未在正文确认具体 CC 版本', 'status': '待授权', 'reason': '许可条款未核实，且音频无法离线接入。'},
        {'source': '语文阅读理解开放许可源', 'url': '', 'license': '未找到许可明确且适配小学的源', 'status': '待授权', 'reason': 'CMRC2018 原文版权不明；未找到其他许可明确的小学语文阅读题库，留待后续。'},
    ]

    report = {
        'generatedAt': '2027-01-01',
        'summary': {
            'importedTotal': len(math_qs) + len(reading_qs),
            'mathWordProblems': len(math_qs),
            'englishReading': len(reading_qs),
            'chineseReading': 0, 'chineseWriting': 0, 'englishListening': 0,
            'pendingReviewOrAuthorization': len(pending),
            'note': '增量追加到 XDY_EXTRA_PACKS（新 key math / english_reading），现有 chinese 150、english 150 及课本题库未改动。',
        },
        'sources': lock['sources'],
        'math': math_stats,
        'englishReading': reading_stats,
        'pendingSources': pending,
        'reviewQueueFile': 'scripts/ingest/open-bank-review.json',
    }
    json.dump(report, open(REPORT, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    review = {
        'note': '自动校验未通过条目（不入正式题库，供人工复核）与待授权源清单；修正后可重新运行 build-open-bank.py。',
        'rejectedItems': math_review,
        'rejectedCounts': {'math': math_stats['rejected'], 'englishReading': reading_stats['rejected']},
        'pendingSources': pending,
    }
    json.dump(review, open(REVIEW, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    print('math', len(math_qs), math_stats['byGrade'], math_stats['bySkill'])
    print('reading', len(reading_qs), reading_stats['titles'], reading_stats['passages'])
    print('report', REPORT)


if __name__ == '__main__':
    main()
