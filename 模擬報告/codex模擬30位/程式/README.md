# codex模擬30位：離線先驗收，再由操作者上線

## 交辦3更新（以下標準取代交辦2）

操作者在沙盒外跑完舊27組，5分18秒，全部未過。最接近 A0S1H2 的 macro-F1 是0.784159，但開心 recall 約0.836，仍低於本次基準0.8424。A1/A2生氣調法會反向傷分，因此不再沿用。原始say快取已有真正合成人聲。

**門檻由使用者在交辦3改訂**：原本0.79是使用者自己訂的希望目標，實際要求是高於原基準macro-F1約0.746，而且五類都不能退步。本輪落實為合併macro-F1 **≥0.780**，五類recall依開心／平靜／嘲諷／生氣／委屈順序 **≥0.8424／0.7727／0.6771／0.6731／0.7240**。直接比較未四捨五入的分數；例如0.842399999仍不過。**0.790只列「希望達到」**，未到不算失敗。仍須通過原模型發布門檻；打字的0.72及原五類門檻不變。搜尋和完整驗收共用 `voice_gate.json`，`offline_combined.cjs --require-pass` 已同步。

從倉庫根目錄，沙盒外執行：

```sh
python3 模擬報告/codex模擬30位/程式/tune_voice.py
```

主搜尋最多400組／9分鐘，保留最多200組／6分鐘做穩定度；**包含擾動與逾時候選，整個搜尋最多600組或15分鐘，先到先停**。先按類別逐參數做低／中／高三點座標下降，再用固定種子重組；60%從最佳版換1–2類，40%重組四類。相同類別版本重用wav／特徵快取，避免幾百組重念幾百套。

| 語氣 | 本輪搜尋範圍 | 依據 |
|---|---|---|
| 生氣 | 尾落補量−1.2～0半音、空隙長度×0.45～1、重音包絡次方0.85～1.15、增益−2～+1dB | A1/A2提高音高、收窄曲線、加長空隙已傷分；原診斷顯示錯判平靜者尾落較弱，錯判嘲諷者停頓較密。保留原音高／曲線，另試短空隙與小幅音量起伏。 |
| 開心 | 曲線×0.78～0.98、音高補−0.45～+0.20半音、尾揚補0～1.10半音 | 新開心中心偏高、跨度較大；獨立收斂，不靠改生氣間接救開心。保留H0、H2起點。 |
| 嘲諷 | 曲線×0.72～0.90、音高補−0.50～−0.20、尾落補−0.50～0、平表現力尾落補−1.50～−0.60、空隙×0.76～0.96 | 以有效的S1（0.80／−0.35／−0.25／−1.20／0.85）為中心細分，避開傷分的S2大幅縮短。 |
| 委屈 | 曲線×0.90～1.04、音高補0～0.40、尾補0～0.30、空隙×0.90～1.10、包絡次方0.90～1.10 | 目前recall有餘裕，只做小修；診斷顯示新中心較低、較慢，仍保留個人差異。 |

補音高／收尾仍依本人表現力縮放。平靜、人物配額與連續差異、本人校正亂數串都不改；委屈也只改演法，不換校正答案。生氣增益只改假麥克風實際增益，不直接改聲學特徵。絕對音量並非模型獨立特徵，效果可能小，仍以wav實際重算決定。

本輪只搜後製，不需要新say文字／語速。`prep_audio.py` 原有的「聲音＋整數語速＋文字」快取仍生效；若缺鍵會自動呼叫 `say`／`afconvert`，不是遇缺鍵就跳過。每段say有40秒、轉檔20秒的單次防卡死限制；候選還受整體15分鐘搜尋截止控制。缺快取會拖慢，屆時可能完不成幾百組，會照實列完成／嘗試數。

### 穩定度與定版

過關版依合併macro-F1由高到低挑，不以holdout選版。最高分候選的 **17項搜尋參數，各往正負方向動一小步，共34項擾動**，都由wav重新量測；即使在搜尋邊界，也不把擾動截掉。步長：音高0.05半音、曲線倍率0.02；開心尾部0.10、生氣尾部0.15、嘲諷尾部0.10／平表現力尾部0.15、委屈尾部0.05半音；生氣空隙0.05／包絡0.05／增益0.5dB，嘲諷空隙0.02，委屈空隙與包絡各0.025。

輸出每項擾動的F1、五類recall及變化量，並列總範圍。只要一項掉回未過，就改審核鄰近的過關候選（各軸差距不超過該軸搜尋跨度1/4，先試一步鄰居，再試附近主搜尋候選）；最多審核5個中心。只從完整通過34項的版本選最高F1。若時間／組數不足，或附近沒有穩定過關版，本輪就算未過，不會把不完整檢查當通過。

選出後才備份、寫回 `acting_voice.json`，從say快取**強制完整重做30位510段**，再跑完整 `offline_combined.cjs --require-pass`；核對本人校正、人物差異、語音分數重現、8個打字種子逐項未變。只有最後 **allPassed=true** 才算過。定版前撤下舊summary的allPassed，避免中途失敗仍沿用舊通過結果。

- 完整逐組：`WORK/voice-search.jsonl`（runId區分不同執行，含完整參數、分數與holdout記錄）。
- 本次結果／失敗原因：`WORK/voice-search-result.json`；開始即標running，異常與中斷會改failed。
- 擾動明細：`WORK/voice-search-logs/<runId>/stability.json`；結果檔也含每個審核中心的範圍及全部擾動。
- 無穩定過關版：退出2，印最接近三組與缺口、保留 `voice-search-best-not-passed.json`，正式設定與clips不動。
- 定版程序錯誤退出1；完整驗收未過退出2。兩者都不能算過。

預估有現成人聲快取時，搜尋與擾動約 **8–15分鐘**；成功後重做及驗收另約 **1–3分鐘**，整趟約 **9–18分鐘**。最終定版另有10分鐘防卡死上限，所以整趟硬上限約25分鐘；15分鐘上限指搜尋（含穩定度），不包含成功後必須完整重做與驗收。新候選第一次後製／量特徵會比舊組合的0.5秒慢，不能直接用600×0.5秒估整趟。

### ③兩個現場發現

操作者本機Chrome的C01試跑已完成①5句、②6句，②每筆校正與貼切度均綁正確UID；③第一輪11回合與第二輪11回合皆走完。這是操作者回報的本機結果，沒有上雲。

1. 保留操作者修正的 `typingRoundComplete() && simDone存在且沒有hidden`；完成後 `typingContinueBtn` 留在隱藏的simChat中是正常的。迴圈內另一處完成判斷也統一使用這個條件，先判完成，再看有效輸入框；不會因舊按鈕仍存在而卡住，也不會把提早結束頁當完整。
2. 同profile已做完同一輪後再跑，先辨識完成頁，跳過等待開始按鈕與送鍵，接著走和正常完成相同的11回合驗收：完整劇本ID、11個不同UID、本人校正、participantId及roundNo。驗完才記 `typingCompleted`／`typingResumedComplete=true`，照常保存與檢查頁首雲端狀態；不按「重打一輪」。原有紀錄不冒充這次重新輸入，`out.typing`仍只記這次實際輸入。

沙盒內回歸指令：

```sh
node 模擬報告/codex模擬30位/程式/selftest_round3.mjs
python3 模擬報告/codex模擬30位/程式/tune_voice.py --selftest
```

`selftest_round3.mjs` 已通過15項：含第一輪預設不設TYPING_ROUND、第二輪完成後重跑、隱藏舊按鈕，以及缺筆、重複回合／UID、錯輪、錯身分、缺校正等拒絕案例；使用原頁面的完成函式與模擬頁面狀態，沒有啟動Chrome，不能替代改版後的Chrome回歸。

`--selftest` 在資料內建立隔離 `voice-selftest-*`，12組主搜尋加一個中心的34項雙向擾動，測選版／脆弱改選／預算流程，再強制重做510段與完整離線驗收；用既有wav假裝say，不呼叫say、ASR、Chrome或網路。假音標selftest=true，最終allPassed=false、驗收退出2屬預期，流程正確才由selftest退出0；正式設定、clips與summary不動。**本輪完整自測通過，耗時8分54秒（534.12秒），沿用先前建立的隔離自測快取。** 12組主搜尋＋34組擾動共46組都完整計分，34項檢查沒有省略；最終重做30位510段，330個①②回合仍有9個「說成別的」（2.73%），本人校正與人物差異保留，八個打字種子的macro-F1／五類recall逐項未變。假音最終驗收退出2、allPassed=false，整個selftest退出0。正式設定、summary及30位clips共542個檔案雜湊未變。

自測結果：`資料/codex模擬30位-work/voice-selftest-20261130-204210-1538e3/voice-selftest-result.json`；完整控制台：`資料/codex模擬30位-work/voice-selftest-round3-verified.out`。另測過0候選／時間用盡會明確失敗，未動正式設定；選版15項、穩定改選7項及原有11項核對均通過。前兩次開發中自測已中止，不當作完整通過紀錄。

本輪沒有正式搜完新範圍，所以尚不能宣稱找到穩定過關版。局部34項擾動只是降低邊界湊分的風險，仍無法證明真人泛化；holdout只記錄，不拿來調參。Chrome修正後的實機續跑仍需操作者驗一次。

以下保留較早執行紀錄；與本節矛盾的「say空音檔、Chrome失敗、語音未量到、0.79必達」均為歷史狀態。

## 上一輪保留紀錄

（2026-12-01 更新）這一批已離線過關並上線完成，最後結果見上一層 報告.md 第 0 節。下面保留 Codex 當時的操作說明；文中「尚未通過」「勿跑」是上線前的狀態。

只改這一批程式；沒有改根目錄網站、tests、上一批、進度與發想，沒有上傳、commit、push。此 README 的上線指令只供操作者日後執行，這次沒有執行。

## 環境與資料位置

需要 macOS、已安裝的台灣中文系統聲音、Google Chrome、Node（本次 v24）、Python3＋numpy；正式逐字稿另需本機 ASR。不要使用線上 TTS／ASR 處理匯出檔。

從倉庫根目錄：

```sh
export WORK="$PWD/資料/codex模擬30位-work"
cd 模擬報告/codex模擬30位/程式
```

不設 WORK 也會使用這個路徑。匯出檔預設是 `資料/試算表匯出-1130晚-開始前.xlsx`。替換匯出檔時用 `EXPORT_XLSX` 指定資料內的絕對路徑。任何真人原始／衍生紀錄只保存在資料內；該資料夾原本就被 gitignore 排除。

- `personas.json`：全新30人，AI模擬C01–C30；男女聲各15，低／中／高9／12／9，慢／中／快9／12／9，表現力6／15／9；其他配額也是提示詞的3倍。每個面向獨立打散，不把輸入法和打法綁死。
- `lines.json`：全新①台詞，與上一批無重複；②照網站情境，③照網站劇本。④五種語氣用同一句新台詞，檢查語氣而非句子記憶。
- `WORK/clips/<代稱>`：校準＋①5句＋②6句＋④5句，共17段；wav 與 manifest。
- `WORK/profiles/<代稱>`：正式瀏覽器，跨站、第二輪、④都沿用。`profiles-dev` 是隔離的本機試跑，不能拿來上線。
- `WORK/logs`：正式第一輪 json、控制台 .out、④每位10行的 `AI模擬Cxx-bot.jsonl`。
- `WORK/logs-r2`：第二輪③json。`logs-dev`／`logs-dev-r2` 只算本機，不算雲端完成。
- `WORK/existing.json`：包含真人的完整資料，只供本機模型重算，不可外移。
- `WORK/offline-summary.json`：只有彙總結果；每種子模擬原始數字另存 `sim-typing-seedN.json`。

## 1. 對帳、備音與完整離線驗收（不連網）

```sh
node offline_combined.cjs --baseline-only
```

先讀匯出檔最後欄JSON，照雲端用課堂代碼儲存格覆寫 classCode；排除④、舊④列與 `__real__` 保留名稱。直接 require 共同模型.js／打字共同模型.js，不另寫建模、採用或計分公式。對帳必須是語音33位326筆0.746452、打字31位399筆0.676371；人數、筆數、F1到小數第二位和五類recall不符就拋錯，不能繼續。

先做離線假人聲（不辨識字也能量聲）：

```sh
python3 prep_audio.py $(printf 'AI模擬C%02d ' $(seq 1 30)) --no-asr
node offline_combined.cjs --require-pass
```

say 印錯誤但退出0時會檢查音檔是否真的有聲音；空檔立即失敗，不產生成功 manifest。另外試過NSSpeechSynthesizer（空檔）與AVSpeechSynthesizer（frames=0），也都受同一沙盒限制。這次沙盒實際錯誤是 `sandbox_extension_issue_file failed for /usr/bin: 1 (Operation not permitted)`。

語音由 wav 經假麥克風的距離、音量、底噪與前後留白後，呼叫共用.js 的 prepareAudioForAI／extractProsodyFeatures；校準需至少5秒有效語音。瀏覽器 WebAudio／MediaRecorder 與這條離線麥克風近似是否吻合，仍待能啟動 Chrome 的環境實測。

只有打字可先獨立重算：

```sh
node offline_combined.cjs --typing-only --snapshot=final
node verify.cjs
```

每人兩輪各11回合；B校準若不合最多再打一次，原筆保留。③直接執行目前打字語氣測試.html 的 extractMetrics。離線和現場共用 makeTrial／planTurn 的逐鍵時間表；種子0–7固定，現場預設用種子0（可設 SIM_SEED=0–7）。校正有獨立固定亂數串，調打法不改校正結果。說成別的規則約3%，不是照機器答案改標籤。

目前驗收依交辦3：語音macro-F1≥0.780、recall≥0.8424／0.7727／0.6771／0.6731／0.7240（原始分數比較，0.790只是希望值）；打字8種子最低≥0.72及原逐類門檻不變，兩模型都通過原有發布門檻。`--require-pass` 未過會退出非零；只有 `--typing-only` 不會被算成整批通過。holdout依模型原本FNV規則固定排除，不用它選版。

前五版（包括100組打法倍率搜尋）未過；第六版在校正答案逐筆不變的前提下，讓約3%「演成別的」回合真的採用另一種打法，不再把不同標籤貼在原目標的節奏上，打字8種子全過。這是模擬演出計畫，不是實際測得人的內心感受。語音程式也套用相同原則，但因無法合成人聲而未驗。若繼續調，改 `typing_mood.cjs`／`acting.json` 或人物的演法，保留人物差異；再重跑8種子。`tune_typing.cjs 100` 可重新搜尋（最後版預設打法已過，第一組即可停止），只用共同驗證的最低分與recall缺口選版，不用holdout；它會重寫 acting.json，所以執行後必須再跑完整離線驗收，不能沿用舊 summary。

## 2. 產生真正辨識逐字稿

已有上一批的本機 `voice-text` 可直接設定 `VOICE_TEXT` 為它的絕對路徑。也提供 `voice_text.swift`，強制使用 Apple 離線辨識；不支援離線模型時直接失敗，不退回網路。編譯在 WORK 內：

```sh
mkdir -p "$WORK/module-cache"
swiftc -module-cache-path "$WORK/module-cache" voice_text.swift \
  -framework Speech -framework Foundation \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist \
  -Xlinker "$PWD/voice_text_Info.plist" -o "$WORK/voice-text"
export VOICE_TEXT="$WORK/voice-text"
python3 prep_audio.py $(printf 'AI模擬C%02d ' $(seq 1 30))
node offline_combined.cjs --require-pass
```

此Swift工具本次已編譯通過，但尚未執行辨識。本機ASR可能需要macOS的辨識權限與已下載的zh_TW離線模型；這次沒有成功執行ASR，也不假稱已驗證。ASR聽錯照留，僅轉繁體；不能填原台詞當辨識結果。正式操作前每段要有 transcript；沒有就停止。合成檔重新產生後再次做離線驗收，以最新音檔為準。

## 3. 先在本機完整試跑一位

```sh
node run_tester.mjs AI模擬C01 --dev --fast
TYPING_ROUND=2 node run_tester.mjs AI模擬C01 --dev --fast --only=typing
```

`--dev` 用 `https://codex-sim.invalid/...?...&cloud=off`，由CDP回覆本機檔案，所有外部請求都拒絕；Chrome另設黑洞proxy擋背景流量，不載正式網站。DEV與正式profile隔離。`--fast`只縮短讀題等候，校準10秒和擊鍵時間表不快轉。

早期沙盒執行曾在 Chrome 的 `CDP timeout Target.getTargets` 終止；交辦3操作者已於沙盒外走完C01三站及③第二輪。完成頁與已完成續跑修正的新版仍須實機回歸；波形暫存等未由該次回報確認的項目仍待驗。

①本身沒有貼切度、③使用校正／入戲度；②本次每句都按貼切度，方便逐筆驗收（上一批約六成）。

## 4. 操作者上線：第一輪、第二輪

**目前勿跑這段：兩模型須先通過完整離線驗收。** 程式要求明確 `--live`；少了模式旗標就停止，離線 `allPassed` 不是true也停止。人物／打法／網站模型檔有變更就必須重算，不能拿舊成績放行。

先只跑1位，人工查看該位 json 的 `verified`、每筆校正與②貼切度、上傳狀態，確認①5、②6、③11，再擴至其餘29位：

```sh
export REBUILD_AFTER=$(date -u +%Y-%m-%dT%H:%M:%SZ)
node run_tester.mjs AI模擬C01 --live
EXTRA="--live" node pool.mjs 4 $(seq 2 30)
```

第二輪③：

```sh
TYPING_ROUND=2 LOGDIR="$WORK/logs-r2" EXTRA="--live --only=typing" \
  node pool.mjs 4 $(seq 1 30)
```

TYPING_ROUND=2會先確認第一輪11回合已校正，再按「＋第2輪」並開始本輪；保留個人基準與匿名代碼，不會多算30人。停止後用同一profile接續，不要刪profiles或換代稱。

## 5. 共同模型重算後才跑④考試

送新紀錄只會標dirty。下一個 `?action=community_model` 讀取，在距上次重算超過30秒且拿到鎖時才重算；不是上傳後固定等30秒必定完成。④開頁讀一次、每5分鐘自動讀；也可按再讀現況（不是管理者強制重算，但後端dirty條件符合時會觸發）。公開讀取不用通行碼；管理者「立即重算」及切範圍需要通行碼。

公開彙總狀態：

https://script.google.com/macros/s/AKfycbxs9fwEiyIMKaG2TeUQMUxEGZcvSpjLJoCgqB1PJK2S7Dqp8MKdDsFi0MhuFb0a-yiX/exec?action=community_model

此網址是從本機雲端設定.js讀出的，本次沒有連它。看 `scope` 是否空字串（全部）、語音與typing的status／model.validation是否更新。

先試1位：

```sh
node station_bot.mjs AI模擬C01 --live --after-rebuild="$REBUILD_AFTER"
EXTRA="--live --only=bot --after-rebuild=$REBUILD_AFTER" node pool.mjs 4 $(seq 2 30)
```

`REBUILD_AFTER` 要保留第一輪開始前的ISO時間；若另開終端機，填回那個時間。④程式確認全部課程、兩模態通過且模型版本晚於此時間、語音至少63位／打字至少61位，才開始10則考試。這是防止在舊模型上先考；不是管理者重算指令。不要把時間設成重算完成後，否則它會認為模型太舊。

每人5種語氣各語音1、打字1；逐筆記錄機器判讀、目標、本人標註、回饋按鈕、模型版本與UID，寫 `WORK/logs/AI模擬Cxx-bot.jsonl`。寬螢幕依 turn.cardEl 找正確卡片，不靠最後一張。④在雲端另存考試頁籤，永遠不回灌訓練。本次沒有跑④。

## 6. 產生報告與耗時

```sh
python3 aggregate.py ..
```

產生 `報告.md` 與 `語音明細.csv`，讀第一輪、第二輪、④jsonl及離線彙總，沒有操作紀錄時CSV只留欄名。真人原始紀錄從不寫出資料資料夾。

預估：備音／ASR1–3小時；第一輪每人15–23分鐘、第二輪6–9分鐘、④4–8分鐘。建議先1位、其餘最多4位並行，30人全流程約4–6小時另加備音。若電腦送鍵有延遲，降為1–2位；落後時間表500ms或量到的耗時／停留／起手偏離預期太多，會停止並記錄實際數字。pool任一人失敗會退出非零，不能把DONE當成全部成功。

注意：本機測試、離線分數與真人表現是三件不同的事；模擬資料在共同驗證更高，也可能使固定真人考卷變差，報告必須照實列出。
