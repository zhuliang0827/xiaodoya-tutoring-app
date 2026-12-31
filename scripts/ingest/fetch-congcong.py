#!/usr/bin/env python3
"""聪聪学堂（wuwangzhang1216/congcong-school）教材同步练习数据抓取
不下载整包（整包含课本图片，单册 10–67MB）：用 HTTP Range 只取 zip 中央目录 + lessons/*.json + outline.json + 语文 passages.json。
用法：python3 scripts/ingest/fetch-congcong.py [--only math-3-1,chinese-3-1] [--workers 4]
输出：data-src/congcong/<asset>/books/<bookId>/{outline.json, lessons/*.json, passages.json（语文）}
"""
import concurrent.futures as cf
import glob, json, os, re, struct, subprocess, sys, time, zlib

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'data-src', 'congcong')
TAG = 'v1.9.5-ios-resources'
REPO = 'wuwangzhang1216/congcong-school'
URL_TMPL = 'https://github.com/' + REPO + '/releases/download/' + TAG + '/{asset}.zip'

# 32 册（六三制语数英），优先 2026 修订版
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

ASSET_SIZES = {
    'data-chinese-g1down': 12462190,
    'data-chinese-g1up': 10619937,
    'data-chinese-g2down': 13651270,
    'data-chinese-g2up-2026': 51628194,
    'data-chinese-g3down': 12791890,
    'data-chinese-g3up-2026': 50272568,
    'data-chinese-g4down': 14801617,
    'data-chinese-g4up': 13820294,
    'data-chinese-g5down': 15134361,
    'data-chinese-g5up-2026': 67459059,
    'data-chinese-g6down': 13761526,
    'data-chinese-g6up': 14716365,
    'data-english-g3down': 6187110,
    'data-english-g3up-2026': 37277664,
    'data-english-g4down': 8159331,
    'data-english-g4up': 7088495,
    'data-english-g5down': 9110644,
    'data-english-g5up': 7943787,
    'data-english-g6down': 7643997,
    'data-english-g6up': 9538395,
    'data-g1down-2026': 236905,
    'data-g1up-2026': 237099,
    'data-g2down-2026': 264124,
    'data-g2up-2026': 189239,
    'data-g3down-2026': 272581,
    'data-g3up-2026': 257875,
    'data-g4down': 358693,
    'data-g4up-2026': 306742,
    'data-g5down': 352339,
    'data-g5up-2026': 381557,
    'data-g6down': 270022,
    'data-g6up-2026': 380943,
}

def curl_range(url, start, end, tries=6):
    """取 url 的 [start, end] 字节；大区间自动拆分重试"""
    want = end - start + 1
    last = ''
    for i in range(tries):
        p = subprocess.run(['curl', '-sL', '--max-time', '120', '-r', f'{start}-{end}', url], capture_output=True)
        if p.returncode == 0 and len(p.stdout) == want:
            return p.stdout
        last = f'rc={p.returncode} got={len(p.stdout)}'
        time.sleep(1 + i * 1.5)
    if want > 65536:
        mid = (start + end) // 2
        return curl_range(url, start, mid, tries) + curl_range(url, mid + 1, end, tries)
    raise RuntimeError(f'range fetch failed {start}-{end} ({last}): {url}')

def curl_size(url, tries=4):
    for i in range(tries):
        p = subprocess.run(['curl', '-sIL', '--max-time', '60', url], capture_output=True, text=True)
        if p.returncode == 0 and p.stdout:
            sizes = re.findall(r'(?im)^content-length:\s*(\d+)\s*$', p.stdout)
            if sizes:
                return int(sizes[-1])
        time.sleep(1 + i)
    raise RuntimeError('HEAD size failed: ' + url)

def parse_eocd(tail):
    idx = tail.rfind(b'PK\x05\x06')
    if idx < 0:
        raise RuntimeError('EOCD not found')
    _, disk, cd_disk, n_disk, n_total, cd_size, cd_offset, clen = struct.unpack_from('<4sHHHHIIH', tail, idx)
    if n_total == 0xFFFF or cd_size == 0xFFFFFFFF or cd_offset == 0xFFFFFFFF:
        loc = tail.rfind(b'PK\x06\x07', 0, idx)
        if loc < 0:
            raise RuntimeError('zip64 locator missing')
        _, z_disk, z_off, z_total = struct.unpack_from('<4sIQI', tail, loc)
        # zip64 EOCD 可能在 tail 之外，重新取 56 字节
        return ('zip64', z_off)
    return ('normal', n_total, cd_size, cd_offset)

def parse_central(cd, zip64_off=None):
    entries = []
    i = 0; n = len(cd)
    while i + 46 <= n and cd[i:i + 4] == b'PK\x01\x02':
        (version, vneed, flag, method, mtime, mdate, crc, csize, usize,
         nlen, elen, clen, dstart, iattr, eattr, local) = struct.unpack_from('<HHHHHHIIIHHHHHII', cd, i + 4)
        name_raw = cd[i + 46:i + 46 + nlen]
        name = name_raw.decode('utf-8', 'replace')
        extra = cd[i + 46 + nlen:i + 46 + nlen + elen]
        if csize == 0xFFFFFFFF or usize == 0xFFFFFFFF or local == 0xFFFFFFFF:
            # zip64 extra
            p = 0
            while p + 4 <= len(extra):
                tag, sz = struct.unpack_from('<HH', extra, p)
                if tag == 0x0001:
                    vals = list(struct.unpack_from('<' + 'Q' * (sz // 8), extra, p + 4))
                    k = 0
                    if usize == 0xFFFFFFFF: usize = vals[k]; k += 1
                    if csize == 0xFFFFFFFF: csize = vals[k]; k += 1
                    if local == 0xFFFFFFFF: local = vals[k]; k += 1
                p += 4 + sz
        entries.append({'name': name, 'method': method, 'csize': csize, 'usize': usize, 'local': local})
        i += 46 + nlen + elen + clen
    return entries

def list_entries(url, total):
    tail_len = min(total, 262144)
    tail = curl_range(url, total - tail_len, total - 1)
    # 若 zip64，先取 zip64 EOCD
    e = parse_eocd(tail)
    if e[0] == 'zip64':
        z_off = e[1]
        z = curl_range(url, z_off, z_off + 55)
        _, _, _, _, n_disk, n_total, cd_size, cd_offset = struct.unpack_from('<4sQHHIIQQ', z, 0)
    else:
        _, n_total, cd_size, cd_offset = e
    cd = curl_range(url, cd_offset, cd_offset + cd_size - 1)
    return parse_central(cd)

def fetch_entries(url, total, want):
    """按 zip 中央目录，用 HTTP Range 只取 want 列出的条目的内容 → {name: bytes}"""
    if not want:
        return {}
    # 合并为若干连续区间（间隔 < 256KB 合并）
    want = sorted(want, key=lambda x: x['local'])
    clusters = []
    for ent in want:
        start = ent['local']
        end = ent['local'] + 30 + len(ent['name'].encode('utf-8')) + 4096 + ent['csize']  # 头部+数据（extra 上限 4KB）
        if clusters and start <= clusters[-1][1] + 262144:
            clusters[-1][1] = max(clusters[-1][1], end)
            clusters[-1][2].append(ent)
        else:
            clusters.append([start, end, [ent]])
    for c in clusters:
        c[1] = min(c[1], total - 1)
    buf = {}
    for start, end, ents in clusters:
        data = curl_range(url, start, min(end - 1, total - 1))
        for ent in ents:
            rel = ent['local'] - start
            if data[rel:rel + 4] != b'PK\x03\x04':
                raise RuntimeError('bad local header: ' + ent['name'])
            nlen, elen = struct.unpack_from('<HH', data, rel + 26)
            dstart = rel + 30 + nlen + elen
            raw = data[dstart:dstart + ent['csize']]
            if ent['method'] == 0:
                content = raw
            elif ent['method'] == 8:
                content = zlib.decompress(raw, -15)
            else:
                raise RuntimeError('unsupported method %s for %s' % (ent['method'], ent['name']))
            buf[ent['name']] = content
    return buf

def extract_volume(vid, asset):
    url = URL_TMPL.format(asset=asset)
    dest = os.path.join(OUT, asset)
    meta_path = os.path.join(dest, '_meta.json')
    if os.path.exists(meta_path):
        return f'{vid}: cached'
    total = ASSET_SIZES.get(asset) or curl_size(url)
    entries = list_entries(url, total)
    want = [x for x in entries if re.match(r'^books/[^/]+/(lessons/[^/]+\.json|outline\.json)$', x['name'])]
    if not want:
        raise RuntimeError(f'no lesson json in {asset}; entries={len(entries)} sample={[x["name"] for x in entries[:5]]}')
    buf = fetch_entries(url, total, want)
    for name, content in buf.items():
        fp = os.path.join(dest, name)
        os.makedirs(os.path.dirname(fp), exist_ok=True)
        with open(fp, 'wb') as f:
            f.write(content)
    json.dump({'asset': asset, 'url': url, 'size': total, 'files': len(buf), 'fetchedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())},
              open(meta_path, 'w'), ensure_ascii=False, indent=1)
    return f'{vid}: {asset} {total // 1024}KB, {len(buf)} files'

def fetch_passages(vid, asset):
    """语文各册补拉 books/<book>/passages.json（课文原文）；已存在则跳过。数/英册没有该文件时静默跳过。"""
    dest = os.path.join(OUT, asset)
    if glob.glob(os.path.join(dest, 'books', '*', 'passages.json')):
        return f'{vid}: passages cached'
    url = URL_TMPL.format(asset=asset)
    total = ASSET_SIZES.get(asset) or curl_size(url)
    entries = list_entries(url, total)
    want = [x for x in entries if re.match(r'^books/[^/]+/passages\.json$', x['name'])]
    if not want:
        return f'{vid}: no passages.json'
    buf = fetch_entries(url, total, want)
    for name, content in buf.items():
        fp = os.path.join(dest, name)
        os.makedirs(os.path.dirname(fp), exist_ok=True)
        with open(fp, 'wb') as f:
            f.write(content)
    return f'{vid}: passages {len(buf)} file(s), {sum(len(v) for v in buf.values()) // 1024}KB'

def _job(vid, asset):
    parts = [extract_volume(vid, asset)]
    if vid.startswith('chinese-'):
        parts.append(fetch_passages(vid, asset))
    return ' | '.join(parts)

def main():
    only = None; workers = 4
    args = sys.argv[1:]
    for i, a in enumerate(args):
        if a == '--only': only = set(args[i + 1].split(','))
        if a == '--workers': workers = int(args[i + 1])
    os.makedirs(OUT, exist_ok=True)
    jobs = [(v, a) for v, a in VOLUMES.items() if (not only or v in only)]
    ok = 0; fail = []
    with cf.ThreadPoolExecutor(max_workers=workers) as ex:
        futs = {ex.submit(_job, v, a): (v, a) for v, a in jobs}
        for fut in cf.as_completed(futs):
            v, a = futs[fut]
            try:
                print('ok', fut.result()); ok += 1
            except Exception as e:
                print('FAIL', v, a, repr(e)[:200]); fail.append((v, a, str(e)))
    print(f'done ok={ok} fail={len(fail)}')
    if fail:
        print(json.dumps(fail, ensure_ascii=False)[:500]); sys.exit(1)

if __name__ == '__main__':
    main()
