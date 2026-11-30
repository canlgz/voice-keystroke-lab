#!/usr/bin/env python3
"""讀本批模擬操作日誌與彙總成績；從不讀真人原始紀錄。"""
import json,pathlib,csv,math,collections,sys
HERE=pathlib.Path(__file__).resolve().parent
ROOT=HERE.parents[2]
import os
WORK=pathlib.Path(os.environ.get('WORK',ROOT/'資料/codex模擬30位-work')).resolve()
OUT=pathlib.Path(sys.argv[1]).resolve() if len(sys.argv)>1 else HERE.parent
if not WORK.is_relative_to(ROOT/'資料'):raise SystemExit('WORK 必須在資料內')
if not OUT.is_relative_to(HERE.parent):raise SystemExit('報告只能輸出到這一批資料夾內')
OUT.mkdir(parents=True,exist_ok=True)
people=json.loads((HERE/'personas.json').read_text());ids=[p['id'] for p in people]
summary=json.loads((WORK/'offline-summary.json').read_text()) if (WORK/'offline-summary.json').exists() else {}
def readlog(folder,pid):
 p=WORK/folder/(pid+'.json');return json.loads(p.read_text()) if p.exists() else {}
logs={pid:readlog('logs',pid) for pid in ids};r2={pid:readlog('logs-r2',pid) for pid in ids}
def f(x):return '未量到' if x is None else f'{x:.6f}'
def recalls(s):return '／'.join(f'{x:.3f}' for x in s.get('recall') or []) or '未量到'
L=['# codex模擬30位：程式、人物與離線驗證','',
'目前狀態：**未完成驗收，不可當成已讓小聆變準。** 基準已對帳；本機 say 與 Chrome 受限，沒有新語音量測，也沒有成功操作的現場紀錄。打字八個固定種子已達本次標準，但真人固定考卷全部變差，結果如下。沒有對公開網站或雲端送資料。','',
'## 1. 對帳與合併分數','',
'範圍是全部課程。直接 require 倉庫兩個模型；③數字執行目前頁面的 extractMetrics。表中 recall 順序固定是開心、平靜、嘲諷、生氣、委屈。','',
'| 資料 | 位數 | 採用筆數 | macro-F1 | 五類 recall | 發布門檻 | 本次標準 |','|---|---:|---:|---:|---|---|---|']
for k,name in [('voice','原有語音'),('typing','原有打字')]:
 s=summary.get('baseline',{}).get(k,{})
 L.append(f"| {name} | {s.get('users','')} | {s.get('samples','')} | {f(s.get('macroF1'))} | {recalls(s)} | {'通過' if s.get('passed') else '未完成'} | 基準重現 |")
s=summary.get('voice')
if s:L.append(f"| 合併語音 | {s['users']} | {s['samples']} | {f(s.get('macroF1'))} | {recalls(s)} | {'通過' if s['passed'] else '未過'} | {'通過' if s['goalPassed'] else '未過'} |")
else:L.append('| 合併語音 | 未量到 | 未量到 | 未量到 | 未量到 | 未驗 | 未驗 |')
for s in summary.get('typing',[]):
 L.append(f"| 合併打字・種子{s['seed']} | {s['users']} | {s['samples']} | {f(s.get('macroF1'))} | {recalls(s)} | {'通過' if s['passed'] else '未過'} | {'通過' if s['goalPassed'] else '未過'} |")
t=summary.get('typingSummary',{})
L+=['',f"打字八種子最低 {f(t.get('minimum'))}（種子 {t.get('minimumSeed','')}），平均 {f(t.get('mean'))}；逐類最差 recall：{'／'.join(f'{x:.3f}' for x in t.get('recallFloor',[]))}。八次全部過關：{'是' if t.get('allPassed') else '否'}。",'',
'基準語音 0.746452、打字 0.676371，人數與筆數完全一致，五類 recall 到小數第三位也一致。程式對帳不合即停止，禁止帶錯基準往下算。','',
'### 真人固定考卷（holdout）','',
'考卷不進訓練，也不拿考卷分數挑打法。這次兩模態各只有一個真人匿名代碼入卷，不能當作廣泛真人成效。','',
'| 資料 | 位數／筆數 | 加入前 macro-F1 | 加入後 macro-F1 |','|---|---|---:|---:|']
for k,name in [('voice','語音'),('typing','打字')]:
 h=summary.get('baseline',{}).get(k,{}).get('holdout',{})
 aft=summary.get('voice',{}).get('holdout',{}).get('macroF1') if k=='voice' and summary.get('voice') else None
 L.append(f"| {name} | {h.get('users','')}／{h.get('samples','')} | {f(h.get('macroF1'))} | {f(aft) if k=='voice' else '見各種子下表'} |")
L+=['','| 打字種子 | 加入後 holdout macro-F1 |','|---|---:|']
for s in summary.get('typing',[]):L.append(f"| {s['seed']} | {f(s.get('holdout',{}).get('macroF1'))} |")
L+=['','### 調整過的版本','','所有人物配額與連續個別差異都保留。只使用整體驗證成績調打法，沒有讀真人逐筆數值來仿造。','',
'| 版本 | 改動 | 打字最低／平均 |','|---|---|---|']
notes={'v1':'沿用上一批打法，加入新人物與第二輪','v2':'開心更輕快、生氣按鍵更重、敷衍更快；句內停頓／回刪數改為依個人習慣密度抽位置','v3':'試改相近標籤列表；已撤回，不採用這版，最後仍用原校正規則','v4':'縮短一般改字的猶豫時間，降低平常節奏的偶然波動','v5':'改為逐回合固定按鍵種子，校正使用獨立固定種子，調打法不會換校正答案','search_v5':'固定種子後搜尋100組速度、停留、起手、關鍵字停頓倍率仍未過；這組倍率已撤回','v6':'校正值逐筆不變，約3%演成別的回合確實用另一種打法演，避免把不同標籤貼在原目標節奏上；倍率重置','final':'採用v6，8種子全部達標；語音仍沒有有效音檔，整批未通過'}
for key,note in notes.items():
 p=WORK/('offline-'+key+'.json')
 if p.exists():
  s=json.loads(p.read_text()).get('typingSummary',{});L.append(f"| {key} | {note} | {f(s.get('minimum'))}／{f(s.get('mean'))} |")
L+=['','較早版的種子串與計時不同，不能把其分數當作最後版八種子的成績。搜尋只改打法，沒有搜尋或篩選校正答案。v6保留相同人物差異與校正答案，把「實際演錯」和「本人標錯」分開；這是模擬設計的假設，不是從真人推得的事實。','',
'## 2. 匿名代碼、共同模型與資料保護','',
'- `共用.js` 的 `sampleIdentity` 用 `emotion-user-v1:` 加去除 `#R數字` 的完整代稱，產生並保存 `u-UUID`。room 不在身分鍵裡；改 room 本身不能保證換人。',
'- 新代稱含 C，與 AI模擬01–30 的鍵不同；本批又使用 WORK/profiles/AI模擬Cxx 的獨立設定檔。三站每筆檢查同一 participantId；第二輪保留該代碼，不能再算一位。模型按 participantId 分人，30人第二輪仍是30人。',
'- 兩個模型的 isSimulated 看 room 或代稱是否 AI模擬 開頭。本批 room 固定 codex模擬30位，靠代稱 AI模擬Cxx（含 #R2 仍符合）標成模擬。',
'- 雲端 submit_voice／submit_prosody／submit_typing 把 COMMUNITY_DIRTY 設為1；下一個公開 community_model 讀取，距上次重算超過30秒且取得鎖，才重算。不是每次上傳後固定30秒背景排程。④開頁就讀、之後每5分鐘自動讀；也可按「再讀一次雲端現況」。',
'- 公開讀模型不需通行碼；切範圍與立即重算需要老師通行碼。此批沒有連該服務。公開狀態網址是雲端設定.js 的 DEFAULT_GAS_URL 加 ?action=community_model，會回彙總的 status、model、typing.status、typing.model。',
'- ④的 sceneId=bot、sourceLabel=機器人直接實測、bot_ UID 會改道到④頁籤，原來落在②③的舊列也排除訓練。',
'- 匯出檔、完整JSON、原始考卷與衍生記錄只在資料內。報告只輸出彙總及本批模擬資料；沒有真人姓名、音檔網址或逐筆數字。','',
'## 3. 本機試跑','',
'執行 `node run_tester.mjs AI模擬C01 --dev --fast`：**沒跑成**。Chrome 回報 `CDP timeout Target.getTargets`，stderr 是空字串，還沒進①。第二輪③另執行相同參數加 TYPING_ROUND=2／--only=typing，也受同一 Chrome 限制。',
'執行備音：say 印出 `sandbox_extension_issue_file failed for /usr/bin: 1 (Operation not permitted)`，退出碼雖為0卻只有零秒空音檔；新版明確拋錯，不產生成功 manifest。另試了NSSpeechSynthesizer與AVSpeechSynthesizer本機合成，前者仍空檔，後者frames=0，兩者也報sandbox extension Operation not permitted，沒有可用人聲。',
'因此：①校準與5句、②6句、③兩輪、每筆校正、貼切度、實際擊鍵與離線數字吻合、聲波暫存與重新開頁、雲端送達，都**沒有完成瀏覽器實測**。④依規定沒有先跑。語音的加入後分數也無法量。',
'純程式核對及結果見 WORK/validation.json；十一項通過。另提供的Swift本機ASR工具已編譯成功，但沒有執行辨識；這些不能替代上述現場驗收。','',
'## 4. 對應 v4.51 的流程修改','',
'| 頁面／變動 | 本批處理 |','|---|---|',
'| ① 校正後進分析，五步會切 hidden/inert | 確認這筆 labState.record 的校正值與confirmedEmotion，並確認stepBody5；存檔狀態只查該UID |',
'| ①②「往本人聲音靠」、分析重建／暫存聲波 | 不改拉桿或個人聲音模型；每句錄完只走本人校正；先取新UID，再找該筆狀態，不拿前一句暫存或卡片數當完成 |',
'| ② 第二句校正卡會被換成分析卡 | 比較 latestTurnUid 是否改變，確認情境與目標；按該UID的外層data-ecard，完成看records該筆 |',
'| ② 貼切度曾誤點前一句 | 外層data-sim-uid綁UID，校正重建內層後仍沿用；每句都點一次，隨後讀同UID的fitRating核對 |',
'| ② 逐字稿／「就是這句」 | 只在缺文字時補，與實際念句相同才點建議；不同就輸入本人原句，原辨識逐字稿另存 |',
'| ③ 完成頁、重打與保留校準第二輪 | 檢查11個不重複trialId、該筆UID、校正與roundNo；校準失敗最多再打一次，保留原筆 |',
'| ③ 真實時間表與度量 | 現場與離線共用makeTrial；離線直接執行頁面的extractMetrics；實際送鍵仍待Chrome驗證 |',
'| ④寬螢幕卡片搬至右側 | 依botTurns該則的cardEl找按鈕，保存本人標註與回饋後再核對同UID |',
'| 共用換頁帶room／匿名代碼 | 所有網址由固定room組成，每頁檢查；dev用.invalid來源、全請求攔截及黑洞proxy，與正式profile隔離 |','',
'## 5. 新人物表','',
'配額：男女聲各15；低／中／高9／12／9；慢／中／快9／12／9；平／中／誇張6／15／9；大學生／研究生／在職21／6／3。各面向獨立打散。口音、年齡是標記，沒有宣稱合成出真口音。平常音高112–255Hz，低於此區間容易追不到，高音開心再上升可能超過430Hz；各句實際追蹤仍待備音。','',
'| 代稱 | 身分／聲音 | 平常Hz | 語速 | 表現力 | 口音 | 輸入法／方式 | 每字ms／停留ms／回刪率 | 校正 | 環境 |','|---|---|---:|---|---|---|---|---|---|---|']
old={'Eddy':119,'Reed':106,'Rocko':86.5,'Grandpa':94,'Grandma':115,'Meijia':216,'Flo':222,'Sandy':250,'Shelley':168}
for p in people:
 hz=min(255,max(112,old[p['voice']]*2**(p['pitchSemitone']/12)))
 L.append(f"| {p['id']} | {p['age']}／{p['voiceGender']} {p['voice']} | {hz:.1f} | {p['speed']} {p['rateWpm']} | {p['expressiveness']} {p['expressScale']} | {p['accent']} | {p['ime']}／{p['typing']} | {p['msPerChar']}／{p['dwellMs']}／{p['backspaceRate']} | {p['correction']} | {p['environment']} |")
L+=['','## 6. 實際操作完成核對與語音明細','',
'下面只算正式 logs 與 logs-r2；離線模擬不算已操作或已送達。①沒有貼切度按鈕，③用本人校正與入戲度，②才有貼切／普通／沒懂我。','',
'| 代稱 | ① | ② | ②貼切度已核對 | ③第一輪 | ③第二輪 | ①②送達 | ④ | ①／②／③／③二輪分鐘 |','|---|---:|---:|---:|---:|---:|---:|---:|---|']
voice_rows=[]
fields=['代稱','站別','情境','目標語氣','念的句子','辨識逐字稿','網站記到的逐字稿','逐字稿來源','機器判讀','自己校正','貼切度','UID','上傳狀態']
for pid in ids:
 d=logs[pid];one=d.get('v1',[]);two=d.get('v2',[]);ty=[r for r in d.get('typing',[]) if not r.get('retried')];ty2=[r for r in r2[pid].get('typing',[]) if not r.get('retried')]
 bot=WORK/'logs'/(pid+'-bot.jsonl');nBot=len(bot.read_text().strip().splitlines()) if bot.exists() else 0
 sent=sum('送到雲端' in r.get('saved','') or '已送到' in r.get('saved','') for r in one+two)
 L.append(f"| {pid} | {len(one)} | {len(two)} | {sum(r.get('verified',False) and bool(r.get('site',{}).get('fit')) for r in two)} | {len(ty)} | {len(ty2)} | {sent} | {nBot} | {'／'.join(str(x) if x is not None else '未跑' for x in [d.get('timing',{}).get('v1Min'),d.get('timing',{}).get('v2Min'),d.get('timing',{}).get('typingMin'),r2[pid].get('timing',{}).get('typingMin')])} |")
 for r in one+two:
  site=r.get('site') or {};c=r.get('correction') or {}
  voice_rows.append(dict(zip(fields,[pid,'②' if r.get('scene') else '①',r.get('scene',''),r.get('emo',''),r.get('text',''),r.get('recognized',''),site.get('transcript',''),'Mac本機ASR交給頁面SpeechRecognition（僅有實際辨識才填）',site.get('machine',''),c.get('value','')+' '+c.get('confirmed',''),site.get('fit',''),site.get('uid',''),r.get('saved','')])))
with (OUT/'語音明細.csv').open('w',encoding='utf-8-sig',newline='') as fp:
 w=csv.DictWriter(fp,fieldnames=fields);w.writeheader();w.writerows(voice_rows)
L+=['','### 本人校正比例（正式操作）','']
for key,name in [('v1','①'),('v2','②'),('typing','③第一輪')]:
 c=collections.Counter(r.get('correction',{}).get('value','') for d in logs.values() for r in d.get(key,[]) if not r.get('retried'))
 L.append(f"- {name}：對{c['fits']}／不對{c['differs']}／說不準{c['unsure']}。")
c=collections.Counter(r.get('correction',{}).get('value','') for d in r2.values() for r in d.get('typing',[]) if not r.get('retried'))
L.append(f"- ③第二輪：對{c['fits']}／不對{c['differs']}／說不準{c['unsure']}。")
sim=WORK/'sim-typing-seed0.json'
if sim.exists():
 c=collections.Counter(r.get('emotionFeedback') for r in json.loads(sim.read_text()))
 L.append(f"- 離線打字種子0（含校準重打，並非已送雲端）：對{c['fits']}／不對{c['differs']}／說不準{c['unsure']}；不對占{c['differs']/sum(c.values()):.1%}。")
L+=['',f'語音明細.csv目前有{len(voice_rows)}筆；沒有錄成就只留欄名，不能填預期結果充數。','',
'## 7. 指令、時間與風險','',
'完整步驟在 `程式/README.md`。這批先停在離線驗收：目前 `--require-pass` 應以非零退出；達標之前不應上線。預估正式第一輪每人15–23分鐘、第二輪6–9分鐘、④4–8分鐘；先只跑1位驗收，通過才建議最多4位並行。30位兩輪與④約需4–6小時，備音／辨識另計1–3小時，依電腦而變。',
'最大風險：Mac聲音或ASR工具缺少、Chrome啟不來、頁面更新後選擇器改動、同時送鍵使實際節奏延遲、個人校準不過、第二輪未正確加#R2、雲端等待鎖或仍保留舊模型。程式遇到逐筆核對不符會停止；沒有宣稱這次已實測成功。']
(OUT/'報告.md').write_text('\n'.join(L)+'\n')
print(f'產生報告與語音明細（{len(voice_rows)}筆實際模擬語音紀錄）')
