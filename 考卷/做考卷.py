#!/usr/bin/env python3
"""把試算表匯出檔（.xlsx）變成語音考卷。

用法：
  python3 考卷/做考卷.py 匯出檔.xlsx 資料/真人考卷.json
  python3 考卷/做考卷.py 匯出檔.xlsx 資料/真人考卷.json --課程 1201對話機器人課程
  python3 考卷/做考卷.py 匯出檔.xlsx 資料/真人考卷.json --排除模擬

  加上第三個路徑，會另外做一份打字考卷：
  python3 考卷/做考卷.py 匯出檔.xlsx 資料/真人考卷.json 資料/真人打字考卷.json --排除模擬

接著：node 考卷/評分.cjs --考卷 資料/真人考卷.json
      node 考卷/評分打字.cjs --考卷 資料/真人打字考卷.json

注意：
- 真人資料的考卷請放在「資料」資料夾（不會進公開倉庫）。
- 只讀匯出檔，不連網路。匿名代碼換成流水號，音檔連結與代稱不寫進考卷。
- 只收現場錄音、有聲音數字、有個人校準、有目標語氣的列。
"""
import sys, re, json, html, zipfile, collections

十轉五 = {'喜悅興奮': '真心開心', '真誠溫暖': '真心開心', '平靜中性': '平靜自然', '反諷嘲弄': '冷淡嘲諷', '冷淡敷衍': '冷淡嘲諷',
       '憤怒激動': '激動生氣', '壓抑不滿': '激動生氣', '委屈難過': '放棄委屈', '疲倦無奈': '放棄委屈', '焦慮猶豫': '放棄委屈'}
五類 = ['真心開心', '平靜自然', '冷淡嘲諷', '激動生氣', '放棄委屈']


def 讀完整紀錄(xlsx):
    """每個頁籤 → 每列最後那格 JSON（雲端程式把整筆紀錄存在最後一欄）。"""
    z = zipfile.ZipFile(xlsx)
    字 = lambda x: html.unescape(''.join(re.findall(r'<t[^>]*>(.*?)</t>', x, re.S)))
    共用字串 = [字(s) for s in re.findall(r'<si>(.*?)</si>', z.read('xl/sharedStrings.xml').decode(), re.S)] \
        if 'xl/sharedStrings.xml' in z.namelist() else []
    頁籤 = [html.unescape(n) for n in re.findall(r'<sheet [^>]*name="([^"]+)"', z.read('xl/workbook.xml').decode())]
    結果 = {}
    for i, 名 in enumerate(頁籤, 1):
        列們 = []
        for row in re.findall(r'<row [^>]*>(.*?)</row>', z.read(f'xl/worksheets/sheet{i}.xml').decode(), re.S):
            最後 = None
            for attrs, body in re.findall(r'<c ([^>]*?)(?:/>|>(.*?)</c>)', row, re.S):
                if not body:
                    continue
                v = re.search(r'<v>(.*?)</v>', body, re.S)
                if 't="s"' in attrs and v:
                    s = 共用字串[int(v.group(1))]
                elif 't="inlineStr"' in attrs:
                    s = 字(body)
                elif v:
                    s = html.unescape(v.group(1))
                else:
                    continue
                if s.startswith('{'):
                    最後 = s
            if 最後:
                try:
                    列們.append(json.loads(最後))
                except ValueError:
                    pass
        結果[名] = 列們
    return 結果


def 是模擬(r):
    return str(r.get('classCode', '')).startswith('AI模擬') or str(r.get('who', '')).startswith('AI模擬') or '模擬' in str(r.get('classCode', ''))


def 做打字考卷(全部, 輸出, 課程, 排除模擬):
    """③ 打字節奏站：整筆紀錄留著（評分時要用同一個人的校準回合算平常節奏），拿掉逐鍵明細與可辨識的欄位。"""
    丟掉 = {'keys', 'snaps', 'commits', 'compSpans', 'pauses', 'who', 'sessionId', 'driveFileId', 'driveViewUrl', 'simProfile'}
    列, 流水 = {}, {}
    for 頁籤, 列們 in 全部.items():
        if not 頁籤.startswith('③'):
            continue
        for r in 列們:
            if (課程 and r.get('classCode') != 課程) or (排除模擬 and 是模擬(r)):
                continue
            if r.get('isDemo') or not r.get('uid') or not r.get('participantId') or not r.get('g'):
                continue
            q = {k: v for k, v in r.items() if k not in 丟掉}
            q['participantId'] = 流水.setdefault(r['participantId'], f'P{len(流水) + 1:02d}')
            q['who'] = q['participantId']
            列[r['uid']] = q
    題 = sorted(列.values(), key=lambda q: (q.get('classCode') or '', q['participantId'], q.get('timestamp') or ''))
    json.dump({'說明': f'由 做考卷.py 產生的打字考卷。課程：{課程 or "全部"}；排除模擬：{"是" if 排除模擬 else "否"}。', '題數': len(題), '題目': 題},
              open(輸出, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    print(f'寫入 {輸出}：{len(題)} 筆打字紀錄、{len(流水)} 人。')


def main():
    參數 = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(參數) < 2:
        sys.exit(__doc__)
    來源, 輸出 = 參數[:2]
    打字輸出 = 參數[2] if len(參數) > 2 else None
    課程 = sys.argv[sys.argv.index('--課程') + 1] if '--課程' in sys.argv else None
    排除模擬 = '--排除模擬' in sys.argv
    if 課程 and 課程 in 參數:
        參數.remove(課程)
        打字輸出 = 參數[2] if len(參數) > 2 else None
    題目, 略過 = [], collections.Counter()
    全部 = 讀完整紀錄(來源)
    if 打字輸出:
        做打字考卷(全部, 打字輸出, 課程, 排除模擬)
    for 頁籤, 列們 in 全部.items():
        站 = '①' if 頁籤.startswith('①') else '②' if 頁籤.startswith('②') else None
        if not 站:
            continue
        for r in 列們:
            if 課程 and r.get('classCode') != 課程:
                略過['不是指定課程'] += 1; continue
            if 排除模擬 and 是模擬(r):
                略過['模擬資料'] += 1; continue
            if r.get('isPreset') or r.get('inputMode') != 'microphone':
                略過['不是現場錄音'] += 1; continue
            if not r.get('acoustics') or not r.get('personalBaseline'):
                略過['沒有聲音數字或個人校準'] += 1; continue
            run = (r.get('runs') or [{}])[-1]
            if 站 == '①':
                目標 = 十轉五.get(r.get('selfIntent'))
                文字 = run.get('customLexText') or run.get('transcript') or ''
                當時 = 十轉五.get(run.get('topEmo'), run.get('topEmo'))
            else:
                目標 = r.get('intendedEmo')
                文字 = r.get('lexicalText') or r.get('transcript') or ''
                當時 = r.get('topEmo')
            if 目標 not in 五類:
                略過['沒有目標語氣'] += 1; continue
            if not 文字 or 文字.startswith('（'):
                文字 = ''
            校正 = 十轉五.get(r.get('confirmedEmotion'), r.get('confirmedEmotion'))
            題目.append({'id': r.get('uid'), '批次': r.get('classCode') or '課堂實測', '站': 站,
                       '人': r.get('participantId') or r.get('who') or '', '情境': r.get('sceneId', ''), '目標語氣': 目標, '文字': 文字,
                       '自己校正': 校正 if r.get('emotionFeedback') in ('fits', 'differs') and 校正 in 五類 else None,
                       '校正結果': r.get('emotionFeedback'), '當時機器答案': 當時,
                       '聲音': r['acoustics'], '校準': r['personalBaseline']})
    去重 = {q['id']: q for q in 題目}
    題目 = sorted(去重.values(), key=lambda q: (q['批次'], q['站'], q['人'], q['id'] or ''))
    流水 = {}
    for q in 題目:
        q['人'] = 流水.setdefault(q['人'], f'P{len(流水) + 1:02d}')
    json.dump({'說明': f'由 做考卷.py 從試算表匯出檔產生。課程：{課程 or "全部"}；排除模擬：{"是" if 排除模擬 else "否"}。',
               '題數': len(題目), '題目': 題目}, open(輸出, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    有音量 = sum(1 for q in 題目 if isinstance(q['校準'].get('rawMeanDb'), (int, float)))
    print(f'寫入 {輸出}：{len(題目)} 題、{len(流水)} 人；校準帶平常音量的 {有音量} 題。')
    print('各語氣題數：', dict(collections.Counter(q['目標語氣'] for q in 題目)))
    if 略過:
        print('沒收進考卷的列：', dict(略過))


if __name__ == '__main__':
    main()
