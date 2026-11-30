# 模擬測試者程式（claude模擬30位）

這一批 30 位模擬測試者用的程式。需要 Mac、Google Chrome、Node 24、Python 3（numpy）。
假人聲、操作紀錄、瀏覽器設定檔都放在環境變數 `WORK` 指的資料夾（不進倉庫）。

1. 先離線試算（不連網路、不送資料）
   - `WORK=… python3 prep_audio.py AI模擬01 … --no-asr`：照 `personas.json` 做假人聲。音高、句尾走向、嘲諷的關鍵字拉高用「後製變速變調」，音量起伏用後製音量包絡，每句「錄完聽自己覺得像不像」先決定好存在 manifest。
   - `WORK=… node offline_voice.cjs`：照網站同一條路把聲音量成數字，用網站的語音共同模型做留一人驗證，也算 ② 手寫判讀的成績。
   - `node typing_offline.cjs 8`：照 `typing_mood.cjs` 的打法排出每一鍵的時間，用網站同一條公式算節奏數字，再用打字共同模型做留一人驗證（重複 8 次看穩不穩）。
2. 做正式版假人聲：`WORK=… VOICE_TEXT=<Mac 本機語音辨識小工具> python3 prep_audio.py AI模擬01 …`（多了逐字稿）。
3. 上線：`WORK=… node pool.mjs 8 $(seq 1 30)`，每位依序做 ①②③（`run_tester.mjs`、`station_v2.mjs`、`station_typing.mjs`）。加 `--dev --fast` 給 `run_tester.mjs` 會擋掉雲端、快轉等待，只在本機試跑。
4. 第二輪打字：`TYPING_ROUND=2 LOGDIR=$WORK/logs-r2 EXTRA="--only=typing" WORK=… node pool.mjs 8 $(seq 1 30)`。
5. `repair_v2.mjs`：這一批 ② 每個情境的第二句當時沒記到自己校正（模擬程式的錯，已修），用這支把錄完當下決定好的校正補回同一筆紀錄。以後重跑不需要。
6. `WORK=… python3 aggregate.py ..`：產生報告和語音明細。

`personas.json`（人物表）和 `lines.json`（① 台詞）沿用上一批 Codex 設計的版本，去掉重複的 06 後重新編號為 01–30（`origId` 是上一批的代稱）。
