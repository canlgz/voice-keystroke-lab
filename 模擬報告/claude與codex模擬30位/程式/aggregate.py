"""Build the report (markdown + CSV) from logs/*.json. usage: python3 -I aggregate.py <out_dir>"""
import csv, json, os, re, statistics as st, sys, collections

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
PERS = {p['id']: p for p in json.load(open(os.path.join(HERE, 'personas.json')))}
ids = ['AI模擬%02d' % i for i in range(1, 32)]
logs = {}
for pid in ids:
    f = os.path.join(HERE, 'logs', pid + '.json')
    if os.path.exists(f):
        logs[pid] = json.load(open(f))
manifest = {pid: json.load(open(os.path.join(HERE, 'clips', pid, 'manifest.json'))) for pid in ids if os.path.exists(os.path.join(HERE, 'clips', pid, 'manifest.json'))}
MAP10 = {'喜悅興奮': '真心開心', '真誠溫暖': '真心開心', '平靜中性': '平靜自然', '反諷嘲弄': '冷淡嘲諷', '憤怒激動': '激動生氣', '委屈難過': '放棄委屈'}
fb = {'fits': '對', 'differs': '不對', 'unsure': '說不準'}

L = []
L.append('# claude與codex模擬30位測試者：執行報告\n')
L.append('課程代碼 `claude與codex模擬30位測試者`，代稱 AI模擬01–31（06 中斷，同一組人物改由 31 重做）。人物表與 ① 台詞由 Codex 設計，自動操作與執行由 Claude 寫。\n')

# 1 persona table
L.append('## 1. 人物表\n')
L.append('| 代稱 | 身分 | 聲音 | 音高(半音) | 語速 | 表現力 | 口音 | 輸入法 | 打字方式 | 每字毫秒(設定) | 按鍵停留 | 回刪機率 | 校正傾向 | 錄音環境 |')
L.append('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
for pid in ids:
    p = manifest.get(pid, {}).get('persona') or PERS.get(pid)
    if not p: continue
    pitch = f"{p['pitchSemitone']}" + (f"（原設 {p['pitchSemitoneSet']}）" if p.get('pitchSemitoneSet') is not None else '')
    L.append(f"| {pid} | {p['age']} | {p['voice']} | {pitch} | {p['speed']}({p['rateWpm']}) | {p['expressiveness']} | {p['accent']} | {p['ime']} | {p['typing']} | {p['msPerChar']} | {p['dwellMs']} | {p['backspaceRate']} | {p['correction']} | {p['environment']} |")
L.append('\n音高欄有「原設」的人：原本設得太低（約 84–93 Hz），網站校準回「可追蹤的語音音高不足」，所以把平常音高調到約 105 Hz 以上。\n')

# 2 completion
L.append('## 2. 每位完成核對\n')
import datetime
def span(pid, k):
    """Minutes spent in a station, summed over runs (a resumed tester has several segments)."""
    mark = {'v1': '①', 'v2': '②', 'typing': '③'}[k]
    total, start, last = 0.0, None, None
    for e in logs[pid]['events']:
        m = re.match(r'\[(\d+):(\d+):(\d+)\]', e)
        if not m: continue
        t = int(m[1]) * 3600 + int(m[2]) * 60 + int(m[3])
        if f'{mark} 開始' not in e: last = t
        if f'{mark} 開始' in e:
            if start is not None: total += ((last - start) % 86400) / 60  # previous run was stopped without a closing line
            start = t
        elif start is not None and (f'{mark} 完成' in e or '中斷' in e):
            total += ((t - start) % 86400) / 60; start = None
    return round(total, 1) if total else ''
L.append('各站分鐘數：從進入該站到該站完成（程式記錄的時間）。中斷後接續的人，把每一段加起來，不含中間停下的時間。\n')
L.append('| 代稱 | ① 筆 | ② 筆 | ③ 回合 | 已送達(①②) | 重錄 | 接續 | ① 分 | ② 分 | ③ 分 |')
L.append('|---|---|---|---|---|---|---|---|---|---|')
for pid in ids:
    d = logs.get(pid)
    if not d: continue
    v1 = [r for r in d['v1'] if r.get('saved')]
    v2 = [r for r in d['v2'] if r.get('saved')]
    ty = [r for r in d['typing'] if not r.get('retried')]
    sent = sum(1 for r in v1 + v2 if re.search('已送到|並送到', r.get('saved', '')))
    retakes = sum(r.get('retakes', 0) for r in d['v1'] + d['v2'])
    resumed = sum(1 for e in d['events'] if '接續' in e) > 0
    L.append(f"| {pid} | {len(v1)} | {len(v2)} | {len(ty)} | {sent}/{len(v1)+len(v2)} | {retakes} | {'是' if resumed else ''} | {span(pid,'v1')} | {span(pid,'v2')} | {span(pid,'typing')} |")

# 3 voice detail CSV
rows = []
for pid in ids:
    d = logs.get(pid)
    if not d: continue
    for r in d['v1'] + d['v2']:
        if not r.get('saved'): continue
        site = r.get('site') or {}
        machine = site.get('machine', '')
        rows.append({'代稱': pid, '站別': '②' if r.get('scene') else '①', '情境': r.get('scene', ''), '目標語氣': r['emo'],
                     '念的句子': r['text'], '辨識逐字稿': r.get('recognized', ''), '網站記到的逐字稿': site.get('transcript', ''),
                     '逐字稿來源': '備案：Mac 本機語音辨識（交給頁面的語音辨識）', '機器判讀': MAP10.get(machine, machine),
                     '自己校正': fb.get(r['correction']['value'], '') + ('→' + r['correction']['confirmed'] if r['correction']['value'] == 'differs' else ''),
                     '貼切度': {'good': '貼切', 'mid': '普通', 'miss': '沒懂我'}.get(r.get('fit', ''), ''), '重錄次數': r.get('retakes', 0),
                     '上傳狀態': r.get('saved', '')})
with open(os.path.join(OUT, '語音明細.csv'), 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
L.append(f'\n## 3. 語音明細\n\n共 {len(rows)} 句，見同資料夾的 `語音明細.csv`（念的句子、辨識逐字稿、網站記到的逐字稿分三欄）。\n')
hit = collections.Counter((r['站別'], r['目標語氣'], r['機器判讀'] == r['目標語氣']) for r in rows)
L.append('機器判讀和目標語氣一樣的句數：\n')
L.append('| 目標語氣 | ① 一樣/總數 | ② 一樣/總數 |'); L.append('|---|---|---|')
for e in ['真心開心', '平靜自然', '冷淡嘲諷', '激動生氣', '放棄委屈']:
    c = lambda s: f"{hit[(s, e, True)]}/{hit[(s, e, True)] + hit[(s, e, False)]}"
    L.append(f'| {e} | {c("①")} | {c("②")} |')
empty = sum(1 for r in rows if not r['網站記到的逐字稿'])
L.append(f'\n網站記到的逐字稿是空的：{empty} 句。\n')

# 4 typing
L.append('## 4. 打字摘要\n')
L.append('| 代稱 | 輸入法／打字方式 | 平均每字毫秒 | 起手等待範圍(毫秒) | 回刪次數 | 入戲度 1/3 |')
L.append('|---|---|---|---|---|---|')
imm = collections.Counter()
for pid in ids:
    d = logs.get(pid)
    if not d or not d['typing']: continue
    ty = [r for r in d['typing'] if not r.get('retried')]
    p = PERS[pid]
    ims = collections.Counter(r.get('immersion') for r in ty); imm.update(ims)
    L.append(f"| {pid} | {p['ime']}／{p['typing']} | {round(st.mean(r['msPerChar'] for r in ty))} | {min(r['firstKeyMs'] for r in ty)}–{max(r['firstKeyMs'] for r in ty)} | {sum(r['dels'] or 0 for r in ty)} | {ims.get(1,0)}/{ims.get(3,0)} |")
L.append(f'\n入戲度全體：1 有 {imm.get(1,0)} 次、2 有 {imm.get(2,0)} 次、3 有 {imm.get(3,0)} 次。網站的 ③ 把入戲度直接由校正決定（對＝3，其他＝1），所以不會出現 2。\n')

# 5 ratios
L.append('## 5. 實際得出的自己校正比例\n')
for name, src in [('①', [r for pid in ids if pid in logs for r in logs[pid]['v1'] if r.get('saved')]),
                  ('②', [r for pid in ids if pid in logs for r in logs[pid]['v2'] if r.get('saved')]),
                  ('③', [r for pid in ids if pid in logs for r in logs[pid]['typing'] if not r.get('retried')])]:
    c = collections.Counter(r['correction']['value'] for r in src); n = sum(c.values()) or 1
    L.append(f"- {name}：對 {c['fits']}（{c['fits']*100//n}%）、不對 {c['differs']}（{c['differs']*100//n}%）、說不準 {c['unsure']}（{c['unsure']*100//n}%），共 {n}")
open(os.path.join(OUT, '報告.md'), 'w').write('\n'.join(L) + '\n')
print('\n'.join(L[-12:]))
