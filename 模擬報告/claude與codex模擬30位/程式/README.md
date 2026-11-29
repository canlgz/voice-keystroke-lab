# 模擬測試者程式（claude與codex模擬30位）

這次跑 30 位模擬測試者用的程式。不需要安裝套件，需要 Mac、Google Chrome、Node 24。

1. `python3 -I prep_audio.py AI模擬01 …`：照 `personas.json` 用 Mac `say` 做假人聲，`voice-text`（環境變數 VOICE_TEXT 指到 Mac 本機語音辨識小工具）產生繁體逐字稿，存到 `clips/<代稱>/`。
2. `node run_tester.mjs AI模擬01`：開無頭 Chrome，用假麥克風播放音檔、把逐字稿交給頁面的語音辨識，依序做 ①②③，結果存 `logs/`。加 `--dev --fast` 會擋掉雲端、快轉等待，只在本機試跑。
3. `node pool.mjs 6 2 3 5 …`：同時跑幾位。
4. `python3 -I aggregate.py <輸出資料夾>`：產生報告和語音明細。

`personas.json`（人物表）和 `lines.json`（① 台詞）由 Codex 設計。
