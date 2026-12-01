// 這一輪的純資料統計；不補寫舊紀錄，也不依代稱猜舊資料的匿名代碼。
(function (root) {
  const emotions = ['真心開心','平靜自然','冷淡嘲諷','激動生氣','放棄委屈'];
  // 依②情境卡的兩種演法；S4 是自由講，不列為必做。
  const voiceRequirements = [
    {sceneId:'S1', name:'分組報告情境', emotions:['冷淡嘲諷','真心開心']},
    {sceneId:'S2', name:'社團情境', emotions:['激動生氣','真心開心']},
    {sceneId:'S3', name:'校慶海報情境', emotions:['放棄委屈','平靜自然']}
  ];
  const typingTrials = ['B-1','B-2','E-1','E-2','E-3','E-4','E-5','E-6','E-7','E-8','C-1'];
  const typingNames = ['平常打字第 1 句','平常打字第 2 句','班級活動第 1 句','班級活動第 2 句','班級活動第 3 句','報告截稿第 1 句','報告截稿第 2 句','報告截稿第 3 句','開口求助第 1 句','開口求助第 2 句','一邊心算一邊打字'];
  const roundOf = record => record.roundNo == null ? 1 : record.roundNo;
  const corrected = record => ['fits','differs','unsure'].includes(record.emotionFeedback);
  const belongs = (record, participantId, roundNo) => Boolean(participantId && record && record.participantId === participantId && roundOf(record) === roundNo);
  const live = r => r.inputMode === 'microphone' && !r.isPreset && !r.isDemo;
  const target = value => ({喜悅興奮:'真心開心',平靜中性:'平靜自然',反諷嘲弄:'冷淡嘲諷',憤怒激動:'激動生氣',委屈難過:'放棄委屈'})[value] || value;
  function voiceRows(rows, participantId, roundNo) {
    return rows.filter(r => belongs(r, participantId, roundNo) && live(r) && voiceRequirements.some(s => s.sceneId === r.sceneId && s.emotions.includes(r.intendedEmo)));
  }
  function typingRows(rows, participantId, roundNo) {
    return rows.filter(r => belongs(r, participantId, roundNo) && r.g && !r.isDemo && !r.isPreset && typingTrials.includes(r.trialId));
  }
  function summarize({prosody = [], voice = [], typing = [], participantId, roundNo = 1, pendingUids = []} = {}) {
    const pending = new Set(pendingUids);
    const station = (rows, required, key) => {
      const completed = new Set(rows.filter(corrected).map(key));
      return {done:required.filter(x => completed.has(x.key)).length, total:required.length,
        missing:required.filter(x => !completed.has(x.key)).map(x => x.label),
        pending:rows.filter(r => pending.has(r.uid)).length};
    };
    const p = prosody.filter(r => belongs(r, participantId, roundNo) && live(r) && emotions.includes(target(r.selfIntent)));
    const result = {
      prosody:station(p, emotions.map(e => ({key:e,label:e})), r => target(r.selfIntent)),
      voice:station(voiceRows(voice, participantId, roundNo), voiceRequirements.flatMap(s => s.emotions.map(e => ({key:s.sceneId+':'+e,label:s.name+'的'+e}))), r => r.sceneId+':'+r.intendedEmo),
      typing:station(typingRows(typing, participantId, roundNo), typingTrials.map((id,i) => ({key:id,label:`${typingNames[i]}（${id}）`})), r => r.trialId)
    };
    result.complete = Object.values(result).every(s => s.done === s.total && s.pending === 0);
    return result;
  }
  function resumeTyping({typing = [], participantId, roundNo = 1, trialIds = typingTrials}) {
    const byId = new Map(typingRows(typing, participantId, roundNo).filter(corrected).map(r => [r.trialId,r]));
    const records = trialIds.map(id => byId.get(id) || null);
    const first = records.findIndex(r => !r);
    return {records, index:first < 0 ? trialIds.length : first};
  }
  // 遠端後台用：按課程、匿名代碼、輪次各自統計；輸出只保留代稱與末四碼。
  function classRounds(branches, holdoutOf) {
    const groups = new Map();
    for (const branch of ["prosody","voice","typing"]) for (const r of branches[branch] || []) {
      if (!r?.participantId) continue;
      const classCode=String(r.classCode || ""), roundNo=roundOf(r), key=JSON.stringify([classCode,r.participantId,roundNo]);
      if (!groups.has(key)) groups.set(key,{classCode,participantId:r.participantId,roundNo,prosody:[],voice:[],typing:[]});
      groups.get(key)[branch].push(r);
    }
    return [...groups.values()].map(g=>{
      const rows=[...g.prosody,...g.voice,...g.typing].sort((a,b)=>(Date.parse(a.timestamp)||0)-(Date.parse(b.timestamp)||0));
      const last=rows[rows.length-1], progress=summarize(g);
      return {classCode:g.classCode,who:String(last.who || "同學").replace(/#R\d+$/i,""),suffix:g.participantId.length>4?g.participantId.slice(-4):"—",
        roundNo:g.roundNo,prosody:progress.prosody.done,voice:progress.voice.done,typing:progress.typing.done,complete:progress.complete,
        holdout:rows.some(holdoutOf),lastAt:Date.parse(last.timestamp)?last.timestamp:""};
    }).sort((a,b)=>a.classCode.localeCompare(b.classCode)||a.who.localeCompare(b.who)||a.roundNo-b.roundNo);
  }
  const api = {classRounds,summarize, belongs, corrected, voiceRows, typingRows, resumeTyping, voiceRequirements, typingTrials};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RoundProgress = api;
})(typeof window !== 'undefined' ? window : globalThis);

// 新欄位選填；相容雲端的 current/previous 與本機 build 的單一成績。
function communityHoldoutText(holdout) {
  if (!holdout) return "";
  const current=holdout.current || holdout, previous=holdout.previous;
  if (!current.samples) return "還沒有考卷同學的資料";
  const score=Number.isFinite(current.macroF1)?current.macroF1.toFixed(2):"還沒考";
  const before=Number.isFinite(previous?.macroF1)?previous.macroF1.toFixed(2):"還沒考";
  return `考卷同學 ${current.users} 位・${current.samples} 筆：這一版 ${score}（上一版 ${before}）${current.users<10?"；人數還少，只能參考":""}`;
}

// 共用工具：線條圖示、DOM 輔助、常駐免重複授權麥克風引擎、錄音前處理、個人音準基準
const ICON_PATHS = {
  send:'<path d="m22 2-7 20-4-9-9-4 20-7Z M11 13 22 2"/>',
  play:'<polygon points="6 3 20 12 6 21 6 3" fill="currentColor"/>',
  hand:'<path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2"/><path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2"/><path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
  bot:'<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
  user:'<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  headset:'<path d="M3 11h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm0 0a9 9 0 1 1 18 0m0 0v5a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z"/><path d="M21 16v2a4 4 0 0 1-4 4h-5"/>',
  check:'<path d="M20 6 9 17l-5-5"/>',
  x:'<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  minus:'<path d="M5 12h14"/>',
  alert:'<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  ear:'<path d="M6 8.5a6.5 6.5 0 1 1 13 0c0 6-6 6-6 10a3.5 3.5 0 1 1-7 0"/><path d="M15 8.5a2.5 2.5 0 0 0-5 0v1a2 2 0 1 1 0 4"/>',
  mic:'<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
  kbd:'<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
  wave:'<path d="M2 12h3l3-8 4 16 3-11 2 3h5"/>',
  sliders:'<line x1="4" x2="4" y1="21" y2="14"/><line x1="4" x2="4" y1="10" y2="3"/><line x1="12" x2="12" y1="21" y2="12"/><line x1="12" x2="12" y1="8" y2="3"/><line x1="20" x2="20" y1="21" y2="16"/><line x1="20" x2="20" y1="12" y2="3"/><line x1="2" x2="6" y1="14" y2="14"/><line x1="10" x2="14" y1="8" y2="8"/><line x1="18" x2="22" y1="16" y2="16"/>',
  sparkles:'<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>',
  checkCircle:'<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
};
// Opt-in wording only; all existing callers retain their original address.
function voiceAddress(text, options = {}) {
  return options.address === "self" ? String(text).replace(/每位同學/g, "每個人").replace(/同班同學/g, "同一班的人").replace(/同學/g, "你") : text;
}
const icon = name => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[name] || ""}</svg>`;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
// 暫時只用本機的聲學分析：Gemini／OpenAI 金鑰的選項先藏起來，已存的金鑰不動也不使用。要恢復時改成 true。
const EXTERNAL_AI_ENABLED = false;
function localOnlyAiCfg(cfg) {
  return EXTERNAL_AI_ENABLED ? cfg : { ...cfg, provider: "local", gemKey: "", oaiKey: "" };
}
if (!EXTERNAL_AI_ENABLED && typeof document !== "undefined" && document.documentElement?.classList) document.documentElement.classList.add("local-ai-only");
// ===== 操作環境檢查：不符合建議的就在頁首提醒（v4.24） =====
// 這一頁需要什麼：③ 只打字；④ 說話和打字都有；其他頁只說話。
function envNeeds(pathname) {
  let name = String(pathname || "");
  try { name = decodeURIComponent(name); } catch (e) {}
  if (name.includes("打字語氣測試")) return { voice: false, typing: true };
  if (name.includes("情緒對話機器人")) return { voice: true, typing: true };
  return { voice: true, typing: false };
}
// 純函式：依環境快照列出要提醒的事。level "warn" 會影響結果，"tip" 是建議。
function envIssues(env, needs) {
  const out = [];
  if (needs.voice) {
    if (!env.hasMic) out.push({ id: "no-mic", level: "warn", text: "這個瀏覽器不能錄音。請改用電腦版 Chrome 打開這一頁。" });
    else if (env.micPermission === "denied") out.push({ id: "mic-denied", level: "warn", text: "麥克風被擋住了。請點網址列左邊的圖示，把麥克風改成「允許」，再重新整理。" });
    if (!env.hasSpeech) out.push({ id: "no-speech", level: "warn", text: "這個瀏覽器不會把你說的話轉成文字，機器只聽得到語氣、看不到字。建議改用電腦版 Chrome。" });
    if (env.hasMic && /built-?in|內建|internal|macbook/i.test(env.micLabel || "")) out.push({ id: "builtin-mic", level: "tip", text: `現在用的是內建麥克風（${env.micLabel}），容易收到鍵盤聲和旁邊的聲音。有耳機麥克風的話建議換上。` });
  }
  if (needs.typing && env.touchOnly) out.push({ id: "touch-typing", level: "warn", text: "看起來是手機或平板。螢幕鍵盤量不準打字節奏，建議改用有實體鍵盤的電腦。" });
  else if (needs.voice && env.touchOnly) out.push({ id: "touch-voice", level: "tip", text: "看起來是手機或平板。可以錄音，但建議用電腦加耳機麥克風，數據比較穩。" });
  if (!env.storageOk) out.push({ id: "no-storage", level: "warn", text: "這個視窗存不了資料（可能是無痕視窗）。校準和紀錄關掉就會不見，建議改用一般視窗。" });
  if (!env.online) out.push({ id: "offline", level: "tip", text: "目前沒有網路。資料會先存在這台裝置，連上網後自動補送。" });
  return out;
}
function envNoticeHtml(issues) {
  if (!issues.length) return "";
  const warn = issues.filter(x => x.level === "warn").length;
  return `<b>${warn ? `同學，這台裝置有 ${warn} 件事會影響結果` : "同學，有個小建議"}</b>
    <ul>${issues.map(x => `<li data-level="${x.level}">${x.level === "warn" ? "⚠️" : "💡"} ${esc(x.text)}</li>`).join("")}</ul>
    <button type="button" class="btn btn-sm" data-env-dismiss>知道了</button>`;
}
async function readEnv() {
  const env = { hasMic: Boolean(navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined" && window.isSecureContext !== false),
    hasSpeech: Boolean(window.SpeechRecognition || window.webkitSpeechRecognition), micPermission: "", micLabel: "",
    touchOnly: Boolean(navigator.userAgentData?.mobile) || (matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches),
    storageOk: true, online: navigator.onLine !== false };
  try { localStorage.setItem("env-check", "1"); localStorage.removeItem("env-check"); } catch (e) { env.storageOk = false; }
  try { env.micPermission = (await navigator.permissions.query({ name: "microphone" })).state; } catch (e) {}
  try {
    const mics = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "audioinput" && d.label);
    env.micLabel = (mics.find(d => d.deviceId === "default") || mics[0])?.label.replace(/^(Default|預設)\s*[-–—:：]\s*/i, "") || "";
  } catch (e) {}
  return env;
}
async function refreshEnvNotice() {
  const header = document.querySelector("header.top");
  if (!header) return;
  let box = document.getElementById("envNotice");
  if (!box) {
    box = document.createElement("div");
    box.id = "envNotice"; box.className = "env-notice"; box.setAttribute("role", "status");
    box.onclick = e => {
      if (!e.target.closest("[data-env-dismiss]")) return;
      try { sessionStorage.setItem("env-dismissed", box.dataset.sig); } catch (err) {}
      box.hidden = true;
    };
    header.appendChild(box);
  }
  const issues = envIssues(await readEnv(), envNeeds(location.pathname));
  const sig = issues.map(x => x.id).join(",");
  let dismissed = "";
  try { dismissed = sessionStorage.getItem("env-dismissed") || ""; } catch (e) {}
  box.dataset.sig = sig;
  box.innerHTML = envNoticeHtml(issues);
  box.hidden = !issues.length || dismissed === sig;
}
if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", () => {
  refreshEnvNotice();
  window.addEventListener("online", refreshEnvNotice);
  window.addEventListener("offline", refreshEnvNotice);
  navigator.mediaDevices?.addEventListener?.("devicechange", refreshEnvNotice);
  navigator.permissions?.query({ name: "microphone" }).then(p => { p.onchange = refreshEnvNotice; }).catch(() => {});
});
if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll("[data-ic]").forEach(el => el.outerHTML = icon(el.dataset.ic));
  document.querySelectorAll("[data-calibration-script]").forEach(el => {
    // 頁面自己已經填好（例如「已沿用上次的校準」）就不要蓋回預設說明。
    if (!el.innerHTML.trim()) el.innerHTML = VoiceCore.renderCalibrationScript(undefined, {address: el.dataset.address});
  });
  const header = document.querySelector("header.top");
  if (header && typeof ResizeObserver !== "undefined") {
    const progress = document.getElementById("roundProgress");
    const observer = new ResizeObserver(() => document.documentElement.style.setProperty("--workspace-header-height", `${header.offsetHeight + (progress?.offsetHeight || 0)}px`));
    observer.observe(header);
    if (progress) observer.observe(progress);
  }
});

// ===== 共用語音核心：常駐免重複授權麥克風 ＋ 專業音訊前處理 ＋ 個人音準基準 =====
(function () {
  const CAL_PROFILE_KEY = "voice-cal-profile-v1";
  const CAL_WAV_KEY = "voice-cal-wav-v1";
  const DUAL_WEIGHT_KEY = "voice-dual-weight-v1";
  const CAL_SCRIPT_LINES = Object.freeze([
    "報告是星期五早上八點上台。",
    "簡報總共十二頁，我負責最後兩頁。",
    "社團成發改到下週三晚上七點。"
  ]);
  const CAL_DURATION_SEC = 10;
  const CAL_MIN_SPEECH_SEC = 5;
  const CAL_MIN_TOTAL_SEC = 8;
  const CAL_INSTRUCTION = "像平常跟同學講事情一樣念，不用演。這是之後每一筆錄音的比較基準。";
  function renderCalibrationScript(status = "一次連續念完三句，約 10 秒。", options = {}) {
    return `<p class="cal-script-status">${esc(status)}</p><ol class="cal-script-lines">${CAL_SCRIPT_LINES.map(line => `<li>${esc(line)}</li>`).join("")}</ol><p class="cal-instruction">${options.address === "self" ? "像平常講事情一樣念，不用演。這是之後每一句錄音的比較基準。" : CAL_INSTRUCTION}</p>`;
  }

  let warmStream = null;
  let warmPromise = null;
  let permState = "unknown";

  function getDualWeight() {
    try {
      const raw = localStorage.getItem(DUAL_WEIGHT_KEY);
      if (raw !== null && raw !== "") {
        const n = Math.round(Number(raw));
        if (Number.isFinite(n)) return Math.max(0, Math.min(100, n));
      }
    } catch (e) {}
    return 65;
  }

  function saveDualWeight(w) {
    const val = Math.max(0, Math.min(100, Math.round(Number(w) || 0)));
    try { localStorage.setItem(DUAL_WEIGHT_KEY, String(val)); } catch (e) {}
    return val;
  }

  function rangeTrackStyle(w) {
    const val = Math.max(0, Math.min(100, Math.round(Number(w) || 0)));
    return `linear-gradient(90deg, #2563eb 0%, #2563eb ${val}%, #f59e0b ${val}%, #f59e0b 100%)`;
  }

  function normalizeProbMap(src, keys, fallbackKey) {
    const out = {};
    let sum = 0;
    for (const k of keys) {
      const v = Math.max(0, Math.round(Number(src?.[k]) || 0));
      out[k] = v;
      sum += v;
    }
    if (sum <= 0) {
      out[fallbackKey || keys[0]] = 100;
      sum = 100;
    }
    for (const k of keys) out[k] = Math.round((out[k] / sum) * 100);
    const sorted = keys.slice().sort((a, b) => out[b] - out[a]);
    out[sorted[0]] += 100 - Object.values(out).reduce((a, b) => a + b, 0);
    return out;
  }

  function analyzeChineseLexical(rawText, mode = "emo5") {
    let txt = String(rawText || "").trim();
    const refMatch = txt.match(/（參考句[:：]\s*([^）]+)）/);
    if (refMatch) txt = refMatch[1].trim();
    if (txt.includes("自由講任何一句話")) {
      const qm = txt.match(/「([^」]+)」/g);
      if (qm && qm.length) txt = qm[qm.length - 1].replace(/[「」]/g, "").trim();
    }

    const isPlaceholder = !txt || /^(（未辨識|（純物理|（語音訊息|\(無)/.test(txt);
    if (isPlaceholder) {
      if (mode === "emo10") {
        return {
          hasLexical: false,
          matchedKeyword: false,
          cleanText: "",
          lexSummary: "尚未取得逐字文字（可貼金鑰自動轉寫，或直接補填剛說的句子）",
          probs: {
            "喜悅興奮": 0, "真誠溫暖": 15, "平靜中性": 70, "冷淡敷衍": 15, "反諷嘲弄": 0,
            "憤怒激動": 0, "壓抑不滿": 0, "委屈難過": 0, "疲倦無奈": 0, "焦慮猶豫": 0
          }
        };
      }
      return {
        hasLexical: false,
        matchedKeyword: false,
        cleanText: "",
        lexSummary: "尚未取得明確字面語意（預設採中性基準）",
        probs: { "真心開心": 15, "平靜自然": 70, "冷淡嘲諷": 5, "激動生氣": 5, "放棄委屈": 5 }
      };
    }

    // 去除純語音記號，保留真正字面詞彙意義
    const words = txt
      .replace(/[（(][^）)]*嘆氣[^）)]*[）)]/g, "")
      .replace(/[…\.～~]+/g, "")
      .trim();
    const stripInterjection = text => text.replace(/^(喔|唉|呵)[，,\s]*/, "").trim();
    const clean = stripInterjection(words);
    const coldPhrases = /隨便你|隨便啦|你說了算|你高興就好|你開心就好|無所謂|沒差|好啦好啦|是喔|呵呵|喔好|都可以啦/g;
    const remaining = words.replace(coldPhrases, "｜");
    const hasColdPhrase = remaining !== words;
    const wordText = stripInterjection(remaining);

    const negPrefixRe = /(?:一點也不|一點都不|根本不|完全不|才不|並不|不太|不是很|沒那麼|沒很|不算|不怎麼|不夠|哪有|怎麼可能|才沒|不|沒|別)(?:太|很|夠|算|怎麼)?$/;
    const hasNegBefore = word => {
      const idx = wordText.indexOf(word);
      if (idx <= 0) return false;
      const prev = wordText.slice(Math.max(0, idx - 6), idx).replace(/[，,\s]/g, "");
      return negPrefixRe.test(prev);
    };

    const posWords = [
      "幫了超大的忙", "幫了大忙", "幫了我大忙", "還真是幫了", "超罩", "太罩", "太棒", "好棒", "真棒",
      "好厲害", "超強", "真輕鬆", "超有信心", "算通了", "太好了", "太好", "謝啦", "謝謝", "感謝",
      "好啊快去", "壓軸", "加演", "開心", "高興", "驚喜", "喜歡", "滿意", "舒服", "太讚", "好爽",
      "辛苦了", "終於", "順利", "順心", "很順", "超順", "搞定", "過關", "好開心", "超開心",
      "期待", "幸運", "很好", "超好", "不錯耶", "不錯", "讚", "哇", "耶", "哈哈"
    ];
    const greetWords = ["嗨", "哈囉", "你好", "您好", "早安", "午安", "晚安", "安安", "在嗎", "哈嘍"];
    const calmWords = [
      "沒關係", "沒事", "不用管我", "不用擔心", "還好", "還可以", "還行", "差不多", "收到", "知道了",
      "了解", "好喔", "先這樣", "我收尾", "我自己弄完", "我自己一個人弄完", "我自己熬夜改完",
      "我自己弄", "我自己做", "你先去", "你去買", "你去忙", "你忙你的", "慢慢逛", "確認一下",
      "看完而已", "都好", "都可以", "普通"
    ];
    const negFlippable = ["難", "麻煩", "問題", "擔心", "生氣", "氣死", "煩", "累"];
    const angWords = [
      "太扯", "太誇張", "離譜", "亂七八糟", "煩死", "氣死", "火大", "不爽", "生氣", "背不完",
      "整週消失", "整周消失", "怎麼又是", "為什麼每次", "還要去買", "三個小時了", "搞什麼",
      "開什麼玩笑", "有沒有搞錯", "在幹嘛", "憑什麼", "受夠了", "太過分", "白目", "超雷",
      "莫名其妙", "夠了沒", "爛死", "討厭", "靠北", "神經病", "傻眼", "無言", "過分", "氣炸", "受不了", "爛透"
    ];
    const sadWords = [
      "死定了", "完蛋", "沒救了", "看不懂", "做不完", "沒人在乎", "沒人理", "算了", "隨便",
      "不想講", "不想管", "放棄", "熬夜", "心累", "好累", "累死", "委屈", "難過", "想哭",
      "崩潰", "心酸", "一個人扛", "好煩", "無奈",
      "不順", "不太順", "卡關", "卡住", "不太好", "心情不好", "狀況不好", "低落", "沮喪", "鬱卒",
      "倒楣", "心煩", "挫折", "失望", "受傷", "孤單", "壓力大", "壓力好大", "好難", "太難",
      "撐不住", "累爆", "提不起勁", "沒力", "慘了", "完蛋了", "搞砸"
    ];
    const anxWords = ["怎麼辦", "來不及", "緊張", "擔心", "害怕", "不確定", "不知道", "萬一", "考不好", "糟糕", "怕", "焦慮", "不安", "慌", "沒把握", "沒頭緒", "壓力"];
    const ironyWords = ["好棒棒", "還真是謝謝", "真是謝謝你", "真會挑時間", "居然又", "從頭到尾都是我", "不過才"];

    let cPos = 0, cGreet = 0, cCalm = 0, cAng = 0, cSad = 0, cAnx = 0, cIrony = 0, cNegatedPos = 0;

    // 追蹤已經計算的區域避免重疊過度計分，同時偵測否定詞反轉
    for (const w of posWords) {
      if (!wordText.includes(w)) continue;
      if (hasNegBefore(w)) cNegatedPos++;
      else cPos++;
    }
    for (const w of greetWords) { if (wordText.includes(w)) cGreet++; }
    for (const w of negFlippable) {
      if (wordText.includes(w) && hasNegBefore(w)) {
        // 如「一點都不難」「沒問題」「不用擔心」「不生氣」
        cCalm++;
        if (w === "難" || w === "問題") cPos++;
      }
    }
    for (const w of calmWords) { if (wordText.includes(w)) cCalm++; }
    for (const w of angWords) { if (wordText.includes(w) && !hasNegBefore(w)) cAng++; }
    for (const w of sadWords) { if (wordText.includes(w) && !hasNegBefore(w)) cSad++; }
    for (const w of anxWords) { if (wordText.includes(w) && !hasNegBefore(w)) cAnx++; }
    for (const w of ironyWords) { if (wordText.includes(w)) cIrony++; }

    // 「隨便啦」也能呼應句中另外說出的挫折；「喔好，收到」則有明確的確認語。
    if (hasColdPhrase && cSad > 0) cSad++;
    const coldReading = hasColdPhrase && !cSad && !cAng && !cAnx && !cCalm;
    const hasNegativeKeyword = Boolean(hasColdPhrase || cSad || cAng || cAnx || cIrony || cNegatedPos);

    let probs;
    let lexSummary = "字面接近一般平靜日常陳述";
    if (mode === "emo10") {
      const p = {
        "喜悅興奮": 0, "真誠溫暖": 0, "平靜中性": 0, "冷淡敷衍": 0, "反諷嘲弄": 0,
        "憤怒激動": 0, "壓抑不滿": 0, "委屈難過": 0, "疲倦無奈": 0, "焦慮猶豫": 0
      };
      if (coldReading) {
        p["冷淡敷衍"] = 75;
        p["平靜中性"] = 25;
        lexSummary = "這句用了常見的冷淡或敷衍說法";
      } else if (cNegatedPos > 0 && cPos === 0) {
        p["壓抑不滿"] = 48;
        p["委屈難過"] = 24;
        p["冷淡敷衍"] = 18;
        p["平靜中性"] = 10;
        lexSummary = "字面使用否定句否定正向詞（如『一點都不開心』），實質表達不滿或低落";
      } else if (cAng > 0 && cAng >= cPos) {
        p["憤怒激動"] = 58 + Math.min(20, cAng * 6);
        p["壓抑不滿"] = 22;
        p["焦慮猶豫"] = 12;
        p["平靜中性"] = 8;
        lexSummary = "字面出現明顯抱怨與抗議詞彙，直接表達憤怒不滿";
      } else if ((cSad >= 2 || (cSad === 1 && cCalm === 0)) && cPos === 0) {
        p["委屈難過"] = 38;
        p["疲倦無奈"] = 34;
        p["焦慮猶豫"] = cAnx > 0 ? 22 : 18;
        p["平靜中性"] = 10;
        lexSummary = "字面出現無力、挫折或放棄詞彙，偏向委屈與無奈";
      } else if (cAnx > 0 && cPos === 0) {
        p["焦慮猶豫"] = 62;
        p["疲倦無奈"] = 20;
        p["平靜中性"] = 18;
        lexSummary = "字面出現擔心、不確定或著急詞彙，呈現焦慮猶豫";
      } else if (cPos > 0 && cIrony === 0) {
        p["喜悅興奮"] = 48 + Math.min(18, cPos * 5);
        p["真誠溫暖"] = 36;
        p["平靜中性"] = 16;
        lexSummary = "字面含正向稱讚或感謝詞彙，單看文字會以為很開心";
      } else if (cIrony > 0) {
        p["平靜中性"] = 30;
        p["壓抑不滿"] = 26;
        p["反諷嘲弄"] = 28;
        p["冷淡敷衍"] = 16;
        lexSummary = "字面夾帶轉折語氣副詞或誇張反話感，文字本身已略帶嘲諷";
      } else if (cSad === 1 && cCalm > 0) {
        p["平靜中性"] = 46;
        p["真誠溫暖"] = 22;
        p["疲倦無奈"] = 20;
        p["委屈難過"] = 12;
        lexSummary = "字面雖出現些微承擔字眼，但整體仍偏向客氣答應、沒事";
      } else if (cCalm > 0) {
        p["平靜中性"] = 48;
        p["真誠溫暖"] = 32;
        p["冷淡敷衍"] = 20;
        lexSummary = "字面屬於『沒關係／還可以』等客套收尾句，單看文字以為沒事";
      } else if (cGreet > 0) {
        p["真誠溫暖"] = 46;
        p["平靜中性"] = 40;
        p["喜悅興奮"] = 14;
        lexSummary = "字面為親切日常打招呼";
      } else {
        p["平靜中性"] = 68;
        p["真誠溫暖"] = 20;
        p["冷淡敷衍"] = 12;
      }
      probs = normalizeProbMap(p, Object.keys(p), "平靜中性");
    } else {
      const p = { "真心開心": 0, "平靜自然": 0, "冷淡嘲諷": 0, "激動生氣": 0, "放棄委屈": 0 };
      if (coldReading) {
        p["冷淡嘲諷"] = 75;
        p["平靜自然"] = 25;
        lexSummary = "這句用了常見的冷淡或敷衍說法";
      } else if (cNegatedPos > 0 && cPos === 0) {
        p["放棄委屈"] = 46;
        p["激動生氣"] = 30;
        p["冷淡嘲諷"] = 14;
        p["平靜自然"] = 10;
        lexSummary = "字面出現否定句否定正向詞（如『一點都不開心』），單看文字即為負向不滿";
      } else if (cAng > 0 && cAng >= cPos) {
        p["激動生氣"] = 66 + Math.min(16, cAng * 5);
        p["放棄委屈"] = 16;
        p["冷淡嘲諷"] = 10;
        p["平靜自然"] = 8;
        lexSummary = "字面含抱怨與指責字眼，單看文字也呈現生氣抗議";
      } else if ((cSad >= 2 || (cSad === 1 && cCalm === 0) || cAnx >= 2) && cPos === 0) {
        p["放棄委屈"] = 58 + Math.min(16, cSad * 5);
        p["平靜自然"] = 22;
        p["激動生氣"] = 12;
        p["冷淡嘲諷"] = 8;
        lexSummary = "字面含崩潰、算了或沒關係等疲累詞彙，明顯呈現無力委屈";
      } else if (cAnx > 0 && cPos === 0) {
        p["放棄委屈"] = 52;
        p["平靜自然"] = 32;
        p["激動生氣"] = 16;
        lexSummary = "字面含擔心、來不及或怎麼辦等焦慮字眼";
      } else if (cPos > 0 && cIrony === 0) {
        p["真心開心"] = 72 + Math.min(14, cPos * 4);
        p["平靜自然"] = 22;
        p["冷淡嘲諷"] = 6;
        lexSummary = "字面全是正向稱讚與感謝詞，若只看文字一定會以為對方很開心";
      } else if (cIrony > 0) {
        p["冷淡嘲諷"] = 42;
        p["平靜自然"] = 28;
        p["真心開心"] = 16;
        p["放棄委屈"] = 14;
        lexSummary = "字面句構含轉折對比或誇張稱讚感，純文字已隱約透出酸意";
      } else if (cCalm > 0) {
        p["平靜自然"] = 58;
        p["真心開心"] = 18;
        p["放棄委屈"] = cSad > 0 ? 16 : 12;
        p["冷淡嘲諷"] = 12;
        lexSummary = "字面寫『沒關係／還可以／先去』，純文字很容易解讀成平靜沒事";
      } else if (cGreet > 0) {
        p["平靜自然"] = 54;
        p["真心開心"] = 38;
        p["冷淡嘲諷"] = 4;
        p["放棄委屈"] = 4;
        lexSummary = "字面為親切日常打招呼";
      } else {
        p["平靜自然"] = 68;
        p["真心開心"] = 16;
        p["冷淡嘲諷"] = 8;
        p["放棄委屈"] = 8;
      }
      probs = normalizeProbMap(p, Object.keys(p), "平靜自然");
    }

    const matchedKeyword = hasColdPhrase || (cPos + cGreet + cCalm + cAng + cSad + cAnx + cIrony + cNegatedPos) > 0;
    return { hasLexical: true, matchedKeyword, hasNegativeKeyword, cleanText: clean, lexSummary, probs };
  }

  const conservativeTypingProbs = Object.freeze({
    "真心開心": 15, "平靜自然": 60, "冷淡嘲諷": 10, "激動生氣": 5, "放棄委屈": 10
  });

  function typingEvidencePolicy({ pasted, keyCount, charCount, hasSyncedBaseline, priorSampleCount,
                                  usedCommunityModel, matchedKeyword }) {
    if (pasted || keyCount < 2) return { strength: "none", rhythmWeight: 0, rhythmShare: 0 };
    const isShort = keyCount < 8 || charCount <= 3;
    let strength = "weak", rhythmWeight = matchedKeyword ? 35 : 60, rhythmShare = 0.5;
    if (usedCommunityModel) {
      strength = "strong";
      rhythmWeight = matchedKeyword ? 78 : 100;
      rhythmShare = 1;
    } else if (hasSyncedBaseline || priorSampleCount >= 3) {
      strength = "medium";
      rhythmWeight = matchedKeyword ? 55 : 80;
      rhythmShare = 0.75;
    }
    if (isShort) rhythmWeight = Math.min(rhythmWeight, strength === "weak" ? 30 : 50);
    return { strength, rhythmWeight, rhythmShare };
  }

  function blendChatTyping(metrics, lex, rawRhythm, reference) {
    const { strength, rhythmWeight, rhythmShare } = typingEvidencePolicy({
      ...metrics, ...reference, matchedKeyword: lex.matchedKeyword
    });
    const keys = Object.keys(conservativeTypingProbs);
    const adjusted = Object.fromEntries(keys.map(k =>
      [k, rhythmShare * (rawRhythm?.[k] || 0) + (1 - rhythmShare) * conservativeTypingProbs[k]]
    ));
    const detectMismatch = lex.matchedKeyword && (strength === "medium" || strength === "strong");
    const blended = blendTypingTracks({
      keys, lexicalProbs: lex.matchedKeyword ? lex.probs : conservativeTypingProbs,
      vocalProbs: rawRhythm, adjustedRhythm: adjusted, vocalWeightPct: rhythmWeight, detectMismatch
    });
    if (detectMismatch && metrics.keyCount >= 6 &&
        ["真心開心", "平靜自然"].includes(blended.lexTopEmo) &&
        ["放棄委屈", "冷淡嘲諷", "激動生氣"].includes(blended.vocTopEmo) &&
        rawRhythm[blended.vocTopEmo] >= 38) blended.mismatch = true;
    const missingClues = strength === "weak" && !lex.matchedKeyword;
    const uncertain = missingClues || blended.probs[blended.topEmo] < 40;
    const reason = missingClues ? "這句沒有明顯的情緒字，也還沒有你平常的打字節奏可以比。"
      : uncertain ? "這句的線索分散在幾種心情，還看不出哪一種比較明顯。" : "";
    return { ...blended, strength, uncertain, reason };
  }

  function blendTypingTracks(opts) {
    const keys = opts.keys;
    const mode = opts.mode || "emo5";
    const fallbackKey = mode === "emo10" ? "平靜中性" : "平靜自然";
    const lex = normalizeProbMap(opts.lexicalProbs, keys, fallbackKey);
    const voc = normalizeProbMap(opts.vocalProbs, keys, fallbackKey);
    const w = Math.max(0, Math.min(100, Math.round(Number(opts.vocalWeightPct ?? 65))));
    const alpha = w / 100;
    const beta = 1 - alpha;
    const hasLexical = opts.hasLexical !== false;
    const hintMismatch = Boolean(opts.hintMismatch);

    const rhythmForMix = opts.adjustedRhythm || voc;
    const detectMismatch = hasLexical && opts.detectMismatch !== false;
    const lexTopEmo = keys.slice().sort((a, b) => lex[b] - lex[a])[0];
    const vocTopEmo = keys.slice().sort((a, b) => voc[b] - voc[a])[0];

    // 偵測「文字正向/客套 × 聲音負向/冷淡/無力」反差衝突
    let conflictType = "none";
    let lexPraise = 0;
    if (mode === "emo5") {
      const lexPosCalm = lex["真心開心"] + lex["平靜自然"];
      const vocNeg = voc["冷淡嘲諷"] + voc["激動生氣"] + voc["放棄委屈"];
      if (detectMismatch && lexPosCalm >= 52 && ((vocTopEmo !== "真心開心" && vocTopEmo !== "平靜自然" && vocNeg >= 48) || hintMismatch)) {
        if (voc["放棄委屈"] > voc["冷淡嘲諷"] && voc["放棄委屈"] >= 28) conflictType = "polite_hurt";
        else if (voc["激動生氣"] >= 45 && lex["真心開心"] < 40) conflictType = "suppressed_anger";
        else conflictType = "sarcasm";
      }
    } else {
      const lexPosCalm = lex["喜悅興奮"] + lex["真誠溫暖"] + lex["平靜中性"];
      lexPraise = lex["喜悅興奮"] + lex["真誠溫暖"];
      const vocCold = voc["反諷嘲弄"] + voc["冷淡敷衍"] + voc["壓抑不滿"];
      const vocHurt = voc["委屈難過"] + voc["疲倦無奈"] + voc["焦慮猶豫"];
      const vocNeg = vocCold + vocHurt + voc["憤怒激動"];
      if (detectMismatch && lexPosCalm >= 52 && ((vocTopEmo !== "喜悅興奮" && vocTopEmo !== "真誠溫暖" && vocTopEmo !== "平靜中性" && vocNeg >= 48) || hintMismatch)) {
        conflictType = vocHurt > vocCold ? "polite_hurt" : "sarcasm";
      }
    }

    const raw = {};
    if (!hasLexical) {
      // 未取得逐字文字前（例如免金鑰實錄／上傳），不混入「平靜中性 70%」假文字先驗，100% 呈現聲波真實情緒分布
      for (const k of keys) raw[k] = voc[k];
    } else {
      for (const k of keys) raw[k] = beta * lex[k] + alpha * rhythmForMix[k];

      // 只有當 0 < w < 100 且存在雙軌反差時才產生交叉加成；w=0 精確回傳 lex，w=100 精確回傳 voc
      if (w > 0 && w < 100 && conflictType !== "none") {
        const gate = Math.min(0.92, Math.pow(alpha, 1.35) * 1.38);
        const posPool = mode === "emo5" ? ["真心開心", "平靜自然"] : ["喜悅興奮", "真誠溫暖", "平靜中性"];
        let poolMass = 0;
        for (const pk of posPool) {
          const take = Math.min(raw[pk], beta * lex[pk] * gate);
          raw[pk] -= take;
          poolMass += take;
        }
        if (mode === "emo5") {
          const tgt = conflictType === "polite_hurt" ? "放棄委屈"
            : conflictType === "suppressed_anger" ? "激動生氣" : "冷淡嘲諷";
          raw[tgt] += poolMass;
        } else {
          if (conflictType === "polite_hurt") {
            raw["委屈難過"] += poolMass * 0.55;
            raw["疲倦無奈"] += poolMass * 0.45;
          } else {
            raw["反諷嘲弄"] += poolMass;
            // 雙軌對焦效應：單聽語音可能是模糊冷淡，一旦搭配字面稱讚詞在中間權重轉化為明確「反諷嘲弄」
            if (lexPraise >= 40 && raw["冷淡敷衍"] > 0) {
              const coldShift = raw["冷淡敷衍"] * Math.min(0.75, 4 * alpha * beta * 0.62);
              raw["冷淡敷衍"] -= coldShift;
              raw["反諷嘲弄"] += coldShift;
            }
          }
        }
      }
    }

    const probs = normalizeProbMap(raw, keys, fallbackKey);
    const sorted = keys.slice().sort((a, b) => probs[b] - probs[a]);
    const topEmo = sorted[0];
    const secondEmo = probs[sorted[1]] >= 12 ? sorted[1] : null;
    const mismatch = hasLexical && conflictType !== "none";
    const aware = mode === "emo5"
      ? (probs["冷淡嘲諷"] + probs["激動生氣"] + probs["放棄委屈"]) >= 45 || (topEmo !== "真心開心" && topEmo !== "平靜自然")
      : (probs["反諷嘲弄"] + probs["冷淡敷衍"] + probs["憤怒激動"] + probs["壓抑不滿"] + probs["委屈難過"] + probs["疲倦無奈"]) >= 45;

    let explain = "";
    let explainTone = "normal";
    if (!hasLexical) {
      explain = `目前為免金鑰純聲波模式（尚未取得逐字文字），故 100% 依真實語調聲波判為「${topEmo}」；在上方或對話中補填你說的句子（或貼上免費 Gemini Key）即可開啟文字×語調拉桿反差！`;
      explainTone = "normal";
    } else if (w <= 15) {
      if (mismatch) {
        explain = `目前偏看文字（語調僅 ${w}%）：模型主要依據字面內容判為「${topEmo}」，可能錯過聲音裡的真實弦外之音。`;
        explainTone = "fooled";
      } else {
        explain = `目前幾乎只看文字內容（${100 - w}% 文字 / ${w}% 語調）：主判反映說話字面意義「${topEmo}」。`;
      }
    } else if (w >= 88) {
      if (mismatch && mode === "emo10" && topEmo === "冷淡敷衍" && lexPraise >= 40) {
        explain = `目前幾乎只聽純聲音（語調 ${w}%）：拿掉文字線索後呈現「${topEmo}」，建議搭配 35% 文字內容更能確認是不是正話反說的「反諷嘲弄」。`;
        explainTone = "synergy";
      } else {
        explain = `目前幾乎只聽聲音聲波（${w}% 語調 / ${100 - w}% 文字）：直接反應發聲高低、停頓與氣息的「${topEmo}」。`;
      }
    } else if (mismatch) {
      if (topEmo === lexTopEmo) {
        explain = `文字與語氣正拉鋸中（語調 ${w}%）：字面「${lexTopEmo}」權重仍較高，試著把拉桿往右推高語調權重看翻轉效果！`;
        explainTone = "fooled";
      } else {
        explain = `雙軌反差融合（文字 ${100 - w}% × 語調 ${w}%）：字面「${lexTopEmo}」與聲音「${vocTopEmo}」衝突，成功解讀為「${topEmo}」！`;
        explainTone = "synergy";
      }
    } else {
      explain = `字面傾向「${lexTopEmo}」、語調傾向「${vocTopEmo}」，雙軌彼此印證鎖定為「${topEmo} (${probs[topEmo]}%)」。`;
    }

    return {
      probs,
      topEmo,
      secondEmo,
      lexTopEmo,
      vocTopEmo,
      vocalWeight: w,
      lexicalWeight: 100 - w,
      conflictType,
      mismatch,
      aware,
      explain,
      explainTone
    };
  }

  async function autoUpgradeFileOrigin() {
    if (location.protocol !== "file:") return false;
    try {
      if (sessionStorage.getItem("keep_file_mode")) return false;
    } catch (e) {}
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 550);
    try {
      const r = await fetch("http://127.0.0.1:8770/共用.js", { method: "HEAD", cache: "no-store", signal: ctrl.signal });
      clearTimeout(tid);
      if (r.ok) {
        const file = decodeURIComponent(location.pathname.split("/").pop() || "index.html");
        location.replace("http://localhost:8770/" + encodeURIComponent(file) + location.search);
        return true;
      }
    } catch (e) {
      clearTimeout(tid);
    }
    return false;
  }

  function hasLiveWarmStream() {
    return !!(warmStream && warmStream.active && warmStream.getAudioTracks().some(t => t.readyState === "live"));
  }

  async function getWarmMicStream() {
    if (hasLiveWarmStream()) {
      warmStream.getAudioTracks().forEach(t => { t.enabled = true; });
      return warmStream;
    }
    if (warmPromise) return await warmPromise;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("這個瀏覽器不能錄音。請改用電腦版 Chrome 打開這一頁。");
    }
    warmPromise = (async () => {
      try {
        warmStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }
        });
      } catch (constraintErr) {
        warmStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      permState = "granted";
      warmStream.getAudioTracks().forEach(t => { t.enabled = true; });
      return warmStream;
    })();
    try {
      return await warmPromise;
    } finally {
      warmPromise = null;
    }
  }

  // 把瀏覽器丟出的麥克風錯誤換成同學看得懂的話；程式自己寫的中文錯誤原樣保留。
  function micErrorText(err) {
    const name = String(err?.name || ""), msg = String(err?.message || "");
    if (name === "NotAllowedError" || name === "SecurityError" || /permission|denied|not allowed/i.test(msg)) {
      return "麥克風被擋住了。請點網址列左邊的圖示，把麥克風改成「允許」，再重新整理這一頁。";
    }
    if (name === "NotFoundError" || name === "OverconstrainedError" || /not found|no device/i.test(msg)) {
      return "找不到麥克風。請接上耳機麥克風，再按一次。";
    }
    if (name === "NotReadableError" || name === "AbortError" || /could not start|in use/i.test(msg)) {
      return "麥克風打不開，可能正被別的程式（例如視訊會議）占用。請關掉它，再按一次。";
    }
    if (/[\u4e00-\u9fff]/.test(msg)) return msg;
    return "麥克風沒有打開。請重新整理這一頁，再試一次。";
  }

  function pauseWarmMic() {
    if (!warmStream) return;
    warmStream.getAudioTracks().forEach(t => {
      try { t.enabled = false; } catch (e) {}
    });
  }

  function releaseWarmMic() {
    if (!warmStream) return;
    warmStream.getTracks().forEach(t => {
      try { t.stop(); } catch (e) {}
    });
    warmStream = null;
  }

  async function initMicPermissionWatcher(onStatus) {
    if (!navigator.permissions?.query) return;
    try {
      const status = await navigator.permissions.query({ name: "microphone" });
      permState = status.state;
      const syncPerm = async st => {
        permState = st;
        // Permission observation must not disable a stream while recording starts.
        if (typeof onStatus === "function") onStatus({ state: permState, warm: hasLiveWarmStream() });
      };
      await syncPerm(status.state);
      status.onchange = () => syncPerm(status.state);
    } catch (e) {}
  }

  function encodeWavBase64FromFloat(samples, srcSr, targetSr = 24000) {
    const ratio = srcSr / targetSr;
    const outLen = Math.max(1, Math.floor(samples.length / ratio));
    const buffer = new ArrayBuffer(44 + outLen * 2);
    const view = new DataView(buffer);
    const ws = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    ws(0, "RIFF"); view.setUint32(4, 36 + outLen * 2, true); ws(8, "WAVE");
    ws(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, targetSr, true); view.setUint32(28, targetSr * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    ws(36, "data"); view.setUint32(40, outLen * 2, true);
    let pos = 44;
    for (let i = 0; i < outLen; i++) {
      const idx = i * ratio, i0 = Math.floor(idx), i1 = Math.min(samples.length - 1, i0 + 1), frac = idx - i0;
      const sample = Math.max(-1, Math.min(1, samples[i0] * (1 - frac) + samples[i1] * frac));
      view.setInt16(pos, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      pos += 2;
    }
    const bytes = new Uint8Array(buffer);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  // 音訊前處理：量測原始動態 → 75Hz 高通濾波 → 僅裁前後靜音（保留句中停頓） → 適度峰值正規化
  function prepareAudioForAI(audioBuf, targetSr = 24000) {
    const sr = audioBuf.sampleRate;
    const raw = audioBuf.getChannelData(0);
    const n = raw.length;

    // 1. 保留未處理前的原始音量動態（判斷輕聲委屈或大聲爆氣的重要依據）
    let sumSq = 0, rawPeak = 0, clippedSamples = 0;
    const hop = Math.max(1, Math.floor(sr * 0.02));
    const win = Math.max(2, Math.floor(sr * 0.04));
    const rmsArr = [];
    for (let i = 0; i < n; i++) {
      const a = Math.abs(raw[i]);
      if (a > rawPeak) rawPeak = a;
      if (a >= 0.999) clippedSamples++;
      sumSq += raw[i] * raw[i];
    }
    let rawMaxRms = 0;
    for (let i = 0; i + win <= n; i += hop) {
      let s = 0;
      for (let j = 0; j < win; j++) s += raw[i + j] * raw[i + j];
      const r = Math.sqrt(s / win);
      if (r > rawMaxRms) rawMaxRms = r;
      rmsArr.push(r);
    }
    const rth = Math.max(0.01, rawMaxRms * 0.12);
    const activeRms = rmsArr.filter(r => r >= rth);
    const rawMeanRms = activeRms.length ? activeRms.reduce((a, b) => a + b, 0) / activeRms.length : Math.sqrt(sumSq / Math.max(1, n));
    const rawMeanDb = +(20 * Math.log10(rawMeanRms + 1e-6)).toFixed(1);
    const rawPeakDb = +(20 * Math.log10(rawPeak + 1e-6)).toFixed(1);
    const crestDb = +(rawPeakDb - rawMeanDb).toFixed(1);

    // 2. 75Hz 單極點高通濾波器：移除 DC 偏移與桌震／空調低頻嗡鳴
    const hp = new Float32Array(n);
    const alpha = 1 / (1 + 2 * Math.PI * 75 / sr);
    if (n > 0) hp[0] = raw[0];
    for (let i = 1; i < n; i++) {
      hp[i] = alpha * (hp[i - 1] + raw[i] - raw[i - 1]);
    }

    // 3. 僅裁前後按滑鼠產生的死白靜音（句中停頓 100% 原封不動保留）
    let hpPeak = 0;
    for (let i = 0; i < n; i++) { const a = Math.abs(hp[i]); if (a > hpPeak) hpPeak = a; }
    const trimTh = Math.max(0.008, hpPeak * 0.075);
    let s0 = 0, s1 = n - 1;
    while (s0 < n && Math.abs(hp[s0]) < trimTh) s0++;
    while (s1 > s0 && Math.abs(hp[s1]) < trimTh) s1--;
    const padStart = Math.floor(sr * 0.14), padEnd = Math.floor(sr * 0.16);
    const cut0 = Math.max(0, s0 - padStart);
    const cut1 = Math.min(n - 1, s1 + padEnd);
    const trimmed = hp.slice(cut0, cut1 + 1);

    // 4. 適度峰值提升：小聲筆電麥克風 (-25dB) 拉升至清晰聽辨音量 (-3.3 dBFS)，不剪輯爆音也不放大純底噪
    let trimPeak = 0;
    for (let i = 0; i < trimmed.length; i++) { const a = Math.abs(trimmed[i]); if (a > trimPeak) trimPeak = a; }
    let gainApplied = 1;
    if (trimPeak > 0.015 && trimPeak < 0.58) {
      gainApplied = Math.min(5.5, 0.68 / trimPeak);
      for (let i = 0; i < trimmed.length; i++) trimmed[i] = Math.max(-0.98, Math.min(0.98, trimmed[i] * gainApplied));
    }

    const wavB64 = encodeWavBase64FromFloat(trimmed, sr, targetSr);
    return {
      wavB64,
      trimmedSamples: trimmed,
      sr,
      gainApplied: +gainApplied.toFixed(2),
      rawMetrics: { rawMeanDb, rawPeakDb, rawMaxRms: +rawMaxRms.toFixed(3), crestDb, clippedFraction: clippedSamples / Math.max(1, n) }
    };
  }

  function baseWhoKey(who) {
    const clean = String(who || "default").trim().replace(/#R\d+$/i, "").trim();
    return clean || "default";
  }

  function getVoiceBaseline(who) {
    const key = baseWhoKey(who);
    let profile = null;
    try {
      const map = JSON.parse(localStorage.getItem(CAL_PROFILE_KEY) || "{}");
      profile = map[key] || null;
    } catch (e) {}
    if (!profile) return null;
    const deviceId = warmStream?.getAudioTracks?.()[0]?.getSettings?.().deviceId;
    if (deviceId && profile.deviceId && deviceId !== profile.deviceId) return null;
    let refWav16kB64 = null;
    try {
      const wmap = JSON.parse(sessionStorage.getItem(CAL_WAV_KEY) || "{}");
      refWav16kB64 = wmap[key] || null;
    } catch (e) {}
    return { ...profile, refWav16kB64 };
  }

  // 校準綁麥克風：有存過基準，但現在開著的是另一支麥克風。麥克風還沒開時無從比較，回 false。
  function voiceBaselineMicChanged(who) {
    let profile = null;
    try { profile = (JSON.parse(localStorage.getItem(CAL_PROFILE_KEY) || "{}"))[baseWhoKey(who)] || null; } catch (e) {}
    const deviceId = warmStream?.getAudioTracks?.()[0]?.getSettings?.().deviceId;
    return Boolean(profile?.deviceId && deviceId && deviceId !== profile.deviceId);
  }

  function saveVoiceBaseline(who, acMetrics, refWav16kB64) {
    // 僅檢查新錄的基準；讀取與使用既存基準仍沿用原判定及原資料格式。
    if (!scoreContinuousProsody(acMetrics).evidence.valid ||
        (acMetrics.speechSpanSec ?? acMetrics.dur ?? 0) < CAL_MIN_SPEECH_SEC ||
        (acMetrics.totalDur ?? acMetrics.dur ?? 0) < CAL_MIN_TOTAL_SEC) {
      throw new Error("這段基準錄音的語音不足或品質不佳，請用平常聲音連續念完三句，約 10 秒再試一次。");
    }
    const key = baseWhoKey(who);
    const profile = {
      who: key,
      featureVersion: acMetrics.featureVersion,
      deviceId: warmStream?.getAudioTracks?.()[0]?.getSettings?.().deviceId || null,
      hfTiltDb: acMetrics.hfTiltDb,
      meanF0: acMetrics.meanF0 || 0,
      medianF0: acMetrics.medianF0 || 0,
      semitones: acMetrics.semitones || 0,
      pauseRatioPct: acMetrics.pauseRatioPct ?? 0,
      rawMeanDb: acMetrics.rawMeanDb ?? acMetrics.meanDb ?? -20,
      sylPerSec: acMetrics.sylPerSec || 3.5,
      updatedAt: new Date().toISOString()
    };
    try {
      const map = JSON.parse(localStorage.getItem(CAL_PROFILE_KEY) || "{}");
      map[key] = profile;
      localStorage.setItem(CAL_PROFILE_KEY, JSON.stringify(map));
    } catch (e) {}
    // 十秒 16kHz 參考音檔約 427KB（Base64）；欄位與儲存鍵沿用。
    if (refWav16kB64 && refWav16kB64.length < 480000) {
      try {
        const wmap = JSON.parse(sessionStorage.getItem(CAL_WAV_KEY) || "{}");
        wmap[key] = refWav16kB64;
        sessionStorage.setItem(CAL_WAV_KEY, JSON.stringify(wmap));
      } catch (e) {}
    }
    return { ...profile, refWav16kB64 };
  }

  function clearVoiceBaseline(who) {
    const key = baseWhoKey(who);
    try {
      const map = JSON.parse(localStorage.getItem(CAL_PROFILE_KEY) || "{}");
      delete map[key];
      localStorage.setItem(CAL_PROFILE_KEY, JSON.stringify(map));
    } catch (e) {}
    try {
      const wmap = JSON.parse(sessionStorage.getItem(CAL_WAV_KEY) || "{}");
      delete wmap[key];
      sessionStorage.setItem(CAL_WAV_KEY, JSON.stringify(wmap));
    } catch (e) {}
  }

  function formatBaselineDelta(ac, base) {
    if (!base || !base.meanF0 || !ac.meanF0) return null;
    const f0Diff = Math.round(ac.meanF0 - base.meanF0);
    const f0Pct = Math.round((f0Diff / base.meanF0) * 100);
    const dbCur = ac.rawMeanDb ?? ac.meanDb ?? -20;
    const dbDiff = +(dbCur - (base.rawMeanDb ?? -20)).toFixed(1);
    const rateRatio = base.sylPerSec > 0 && ac.sylPerSec > 0 ? +(ac.sylPerSec / base.sylPerSec).toFixed(2) : null;
    const parts = [
      `音高相對平靜基準 ${f0Pct >= 0 ? "+" : ""}${f0Pct}% (${f0Diff >= 0 ? "+" : ""}${f0Diff}Hz)`,
      `原始音量 ${dbDiff >= 0 ? "+" : ""}${dbDiff}dB`
    ];
    if (rateRatio) parts.push(`語速約 ${rateRatio}×`);
    return {
      f0Diff, f0Pct, dbDiff, rateRatio,
      summary: parts.join("、")
    };
  }

  // ===== 連續多特徵聲學擷取 & 自適應情緒評分（支援男女聲域與筆電無 AGC 實錄） =====
  const ROLLING_SELF_KEY = "voice-rolling-self-v1";

  function estimatePitchAutocorr(frame, sr) {
    let sq = 0;
    for (let i = 0; i < frame.length; i++) sq += frame[i] * frame[i];
    if (Math.sqrt(sq / frame.length) < 0.015) return null;
    const minLag = Math.floor(sr / 430), maxLag = Math.floor(sr / 75);
    let bestLag = -1, bestCorr = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0, e1 = 0, e2 = 0;
      for (let i = 0; i + lag < frame.length; i++) {
        const a = frame[i], b = frame[i + lag];
        sum += a * b; e1 += a * a; e2 += b * b;
      }
      const corr = sum / (Math.sqrt(e1 * e2) + 1e-8);
      if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
    }
    return bestCorr > 0.60 && bestLag > 0 ? sr / bestLag : null;
  }

  function extractProsodyFeatures(samples, sr, rawMetrics) {
    const totalDur = samples.length / sr;
    const hopSec = 0.02;
    const hop = Math.max(1, Math.floor(sr * hopSec));
    const win = Math.max(2, Math.floor(sr * 0.04));

    const rmsArr = [], f0Arr = [];
    let maxRms = 0;
    for (let i = 0; i + win <= samples.length; i += hop) {
      let s = 0;
      for (let j = 0; j < win; j++) s += samples[i + j] * samples[i + j];
      const r = Math.sqrt(s / win);
      if (r > maxRms) maxRms = r;
      rmsArr.push(r);
      f0Arr.push(estimatePitchAutocorr(samples.subarray(i, i + win), sr));
    }

    const waveBins = 420;
    const wavePeaks = [];
    const stepW = Math.max(1, Math.floor(samples.length / waveBins));
    for (let b = 0; b < waveBins; b++) {
      const st = b * stepW, ed = Math.min(samples.length, st + stepW);
      let pk = 0;
      for (let k = st; k < ed; k++) { const v = Math.abs(samples[k]); if (v > pk) pk = v; }
      wavePeaks.push(pk);
    }

    const th = Math.max(0.012, maxRms * 0.12);
    let i0 = 0, i1 = rmsArr.length - 1;
    while (i0 < rmsArr.length && rmsArr[i0] < th) i0++;
    while (i1 > i0 && rmsArr[i1] < th) i1--;
    const activeLen = Math.max(1, i1 - i0 + 1);
    const speechSpanSec = activeLen * hopSec;

    // 顯性停頓（≥ 0.20s，繪製紅色停頓帶）
    const pauseSpans = [];
    let pStart = -1;
    for (let i = i0; i <= i1; i++) {
      if (rmsArr[i] < th) {
        if (pStart < 0) pStart = i;
      } else if (pStart >= 0) {
        const pDur = (i - pStart) * hopSec;
        if (pDur >= 0.20) pauseSpans.push({ start: pStart * hopSec, end: i * hopSec, dur: pDur });
        pStart = -1;
      }
    }
    const totalPauseSec = pauseSpans.reduce((s, p) => s + p.dur, 0);
    const longestPauseMs = pauseSpans.length ? Math.round(Math.max(...pauseSpans.map(p => p.dur)) * 1000) : 0;
    const pauseRatioPct = Math.round((totalPauseSec / Math.max(0.25, speechSpanSec)) * 100);

    // 適應環境底噪的句中頓挫微停頓（≥ 0.14s 跌破 p80 有聲振幅 26% 且未歸計於主停頓）
    const activeSlice = rmsArr.slice(i0, i1 + 1);
    const voicedSorted = activeSlice.filter(r => r >= th).sort((a, b) => a - b);
    const p80Rms = voicedSorted.length ? voicedSorted[Math.floor(voicedSorted.length * 0.8)] : maxRms;
    const microTh = Math.max(th * 1.15, p80Rms * 0.26);
    let microPauseCount = 0, mpFrames = 0;
    for (let i = i0; i <= i1; i++) {
      if (rmsArr[i] < microTh && rmsArr[i] >= th * 0.75) {
        mpFrames++;
      } else {
        if (mpFrames * hopSec >= 0.14) microPauseCount++;
        mpFrames = 0;
      }
    }
    if (mpFrames * hopSec >= 0.14) microPauseCount++;

    const voicedRms = activeSlice.filter(r => r >= th);
    const meanRms = voicedRms.length ? voicedRms.reduce((a, b) => a + b, 0) / voicedRms.length : 0.001;
    const rmsStd = voicedRms.length > 1
      ? Math.sqrt(voicedRms.reduce((s, v) => s + (v - meanRms) ** 2, 0) / voicedRms.length)
      : 0;
    const envCv = +(rmsStd / Math.max(1e-4, meanRms)).toFixed(2);
    const normMeanDb = +(20 * Math.log10(meanRms + 1e-6)).toFixed(1);
    const normPeakDb = +(20 * Math.log10(maxRms + 1e-6)).toFixed(1);

    // 1kHz 雙頻帶聲門緊繃／頻譜傾斜度 (hfTiltDb)
    let lpState = samples.length ? samples[0] : 0;
    const alpha1k = 1 - Math.exp(-2 * Math.PI * 1000 / sr);
    let eLow = 0, eHigh = 0;
    const sStart = Math.max(0, i0 * hop);
    const sEnd = Math.min(samples.length, (i1 + 1) * hop);
    for (let k = sStart; k < sEnd; k++) {
      const x = samples[k];
      lpState = lpState + alpha1k * (x - lpState);
      const hi = x - lpState;
      eLow += lpState * lpState;
      eHigh += hi * hi;
    }
    const hfTiltDb = +(10 * Math.log10((eHigh + 1e-10) / (eLow + 1e-10))).toFixed(1);

    // 語速音節峰偵測
    let nuclei = 0, prevUp = false;
    const nucTh = Math.max(th * 1.35, meanRms * 0.55);
    for (let i = i0 + 1; i <= i1; i++) {
      const up = rmsArr[i] > rmsArr[i - 1];
      if (prevUp && !up && rmsArr[i - 1] >= nucTh) nuclei++;
      prevUp = up;
    }
    const sylPerSec = +(nuclei / Math.max(0.3, speechSpanSec - totalPauseSec)).toFixed(1);

    // 基頻軌跡、半音標準差與前中後形狀
    const validF0 = f0Arr.slice(i0, i1 + 1).filter(v => v != null);
    const sortedF0 = validF0.slice().sort((a, b) => a - b);
    const meanF0 = validF0.length ? Math.round(validF0.reduce((a, b) => a + b, 0) / validF0.length) : 0;
    const medianF0 = sortedF0.length ? Math.round(sortedF0[Math.floor(sortedF0.length * 0.5)]) : meanF0;
    const p10F0 = sortedF0.length >= 4 ? sortedF0[Math.floor(sortedF0.length * 0.1)] : meanF0;
    const p90F0 = sortedF0.length >= 4 ? sortedF0[Math.floor(sortedF0.length * 0.9)] : meanF0;
    const f0SpanHz = Math.round(p90F0 - p10F0);
    const semitones = (p10F0 > 40 && p90F0 > p10F0) ? +(12 * Math.log2(p90F0 / p10F0)).toFixed(1) : 0;

    let f0StdSt = 0;
    if (validF0.length >= 4 && medianF0 > 40) {
      const stArr = validF0.map(f => 12 * Math.log2(f / medianF0));
      f0StdSt = +Math.sqrt(stArr.reduce((s, v) => s + v * v, 0) / stArr.length).toFixed(2);
    }

    let tailDeltaHz = 0, tailSt = 0, archSt = 0, tailLabel = "平穩 →";
    if (validF0.length >= 6) {
      const cut = Math.floor(validF0.length * 0.68);
      const headSlice = validF0.slice(0, cut);
      const tailSlice = validF0.slice(cut);
      const headAvg = headSlice.reduce((a, b) => a + b, 0) / headSlice.length;
      const tailAvg = tailSlice.reduce((a, b) => a + b, 0) / tailSlice.length;
      const headPeak = Math.max(...headSlice);
      tailDeltaHz = Math.round(tailAvg - headAvg);
      tailSt = +(12 * Math.log2(Math.max(40, tailAvg) / Math.max(40, headAvg))).toFixed(2);
      archSt = +(12 * Math.log2(Math.max(40, headPeak) / Math.max(40, tailAvg))).toFixed(2);
      if (tailSt >= 1.15 || tailDeltaHz >= 14) tailLabel = `上揚 ↗ (+${tailDeltaHz}Hz)`;
      else if (tailSt <= -1.15 || tailDeltaHz <= -14) tailLabel = `下沉 ↘ (${tailDeltaHz}Hz)`;
      else tailLabel = `平穩 → (${tailDeltaHz >= 0 ? "+" : ""}${tailDeltaHz}Hz)`;
    }

    const rawMeanDb = rawMetrics?.rawMeanDb ?? normMeanDb;
    const peakDb = rawMetrics?.rawPeakDb ?? normPeakDb;
    const crestDb = rawMetrics?.crestDb ?? +(peakDb - rawMeanDb).toFixed(1);

    return {
      metrics: {
        featureVersion: "prosody-v2",
        voicedFraction: +(validF0.length / Math.max(1, activeLen)).toFixed(3),
        clippedFraction: rawMetrics?.clippedFraction ?? 0,
        totalDur: +totalDur.toFixed(2),
        dur: +speechSpanSec.toFixed(2),
        speechSpanSec: +speechSpanSec.toFixed(2),
        meanF0, medianF0, f0SpanHz, semitones, f0StdSt,
        tailDeltaHz, tailSt, archSt, tailLabel,
        pauseCount: pauseSpans.length,
        pauses: pauseSpans.length,
        microPauseCount,
        longestPauseMs,
        pauseRatioPct,
        sylPerSec,
        meanDb: rawMeanDb,
        rawMeanDb,
        peakDb,
        crestDb,
        hfTiltDb,
        envCv,
        maxRms: +maxRms.toFixed(3),
        rawMaxRms: rawMetrics?.rawMaxRms ?? +maxRms.toFixed(3)
      },
      contour: { dur: totalDur, hopSec, rmsArr, f0Arr, pauseSpans, wavePeaks, maxRms }
    };
  }

  function recordRollingSample(who, ac) {
    if (!ac || !ac.meanF0 || ac.rawMeanDb == null) return [];
    const key = baseWhoKey(who);
    try {
      const store = JSON.parse(sessionStorage.getItem(ROLLING_SELF_KEY) || "{}");
      const list = Array.isArray(store[key]) ? store[key] : [];
      list.push({ f0: ac.meanF0, db: ac.rawMeanDb, ts: Date.now() });
      store[key] = list.slice(-12);
      sessionStorage.setItem(ROLLING_SELF_KEY, JSON.stringify(store));
      return store[key];
    } catch (e) { return []; }
  }

  function getRollingSamples(who) {
    const key = baseWhoKey(who);
    try {
      const store = JSON.parse(sessionStorage.getItem(ROLLING_SELF_KEY) || "{}");
      return Array.isArray(store[key]) ? store[key] : [];
    } catch (e) { return []; }
  }

  // v4.9：所有聲音來源使用相同規則。這是可檢視的線索估計，不是已校準的情緒機率。
  // 五種語氣「和自己平常比」的典型樣子（手訂級距，用 考卷/評分.cjs 驗證）：
  // 音高＝比校準高或低幾個半音（兩邊都有中位數就比中位數）；音量＝比校準大聲或小聲幾 dB；
  // 語速＝比校準快或慢（2 的幾次方）；起伏＝比校準多或少幾個半音；尖亮＝高頻比低頻多幾 dB（緊繃變尖、氣音變悶）；
  // 停頓＝句中停頓佔的比例，短句一口氣念完沒有停頓時不看這一項（沒停頓不代表不是嘲諷或委屈）。
  // 校準綁同一支麥克風，所以可以比音量；校準沒有存某一項（舊資料）時不看那一項。
  // 2026-11-30 晚上用老師 22 句真人錄音對過一次：真人演嘲諷時音高常常是變高、聲音變悶、停頓變多，
  // 和假人聲（壓低放慢）相反；委屈也不一定壓低。所以嘲諷、委屈的音高放在中間，主要靠變悶和停頓；
  // 短句的語速量得不穩，比重放得很輕。只有一個人的資料，課後要用全班真人資料再對一次。
  const VOICE_PROTOTYPES = {
    "真心開心": { pitch: 2.5, loud: 2.2, rate: 0.12, span: 1.2, tilt: 0, pause: 0.05 },
    "平靜自然": { pitch: 0, loud: 0, rate: 0, span: -0.3, tilt: -0.2, pause: 0.06 },
    "冷淡嘲諷": { pitch: 0.6, loud: 0.2, rate: -0.08, span: 0.5, tilt: -1.2, pause: 0.22 },
    "激動生氣": { pitch: 2.0, loud: 3.8, rate: 0.1, span: 1, tilt: 0.8, pause: 0.06 },
    "放棄委屈": { pitch: -0.5, loud: -1.5, rate: -0.05, span: -1, tilt: -0.9, pause: 0.22 }
  };
  const VOICE_PROTOTYPE_SCALE = { pitch: 1.7, loud: 3.0, rate: 0.6, span: 4, tilt: 2.2, pause: 0.14 };
  const VOICE_SHARPNESS = 0.5;
  // 停頓比例低於這個值，就當作「一口氣念完」，不拿停頓來比。
  const VOICE_PAUSE_FLOOR = 0.08;
  // 自己校正過的句子：先學「這個人的短句整體比校準偏多少」，五種典型樣子一起平移（份量 VOICE_SHIFT_PRIOR）；
  // 再讓被校正的那一種語氣往本人的聲音靠一點（份量 VOICE_CLASS_PRIOR）。真人資料上主要是前者有用。每種語氣最多看最近幾句。
  const VOICE_SHIFT_PRIOR = 1.5, VOICE_CLASS_PRIOR = 2, VOICE_PERSONAL_MAX = 5;
  const VOICE_CUE_LIMIT = { pitch: 6, loud: 10, rate: 1, span: 8, tilt: 8 };
  function voiceCues(ac, baseline) {
    const lim = (k, v) => Math.max(-VOICE_CUE_LIMIT[k], Math.min(VOICE_CUE_LIMIT[k], v));
    const useMedian = baseline.medianF0 > 50 && ac.medianF0 > 50;
    const cues = { pitch: lim("pitch", 12 * Math.log2(Math.max(50, useMedian ? ac.medianF0 : ac.meanF0) / (useMedian ? baseline.medianF0 : baseline.meanF0))) };
    if (Number.isFinite(baseline.rawMeanDb) && Number.isFinite(ac.rawMeanDb)) cues.loud = lim("loud", ac.rawMeanDb - baseline.rawMeanDb);
    if (baseline.sylPerSec > 0 && ac.sylPerSec > 0) cues.rate = lim("rate", Math.log2(ac.sylPerSec / baseline.sylPerSec));
    if (Number.isFinite(baseline.semitones) && Number.isFinite(ac.semitones)) cues.span = lim("span", ac.semitones - baseline.semitones);
    if (Number.isFinite(baseline.hfTiltDb) && Number.isFinite(ac.hfTiltDb)) cues.tilt = lim("tilt", ac.hfTiltDb - baseline.hfTiltDb);
    // 校準有存停頓比例時，比的是「比自己平常多停多少」（平常就常停頓的人不會因此被當成嘲諷）；
    // 舊校準沒有這一項，就直接看這一句的停頓。
    const basePause = Number.isFinite(baseline.pauseRatioPct) ? baseline.pauseRatioPct / 100 - VOICE_PROTOTYPES["平靜自然"].pause : 0;
    const pause = (ac.pauseRatioPct ?? 0) / 100 - basePause;
    if (pause >= VOICE_PAUSE_FLOOR) cues.pause = pause;
    return cues;
  }
  // personal：同一個人、同一次校準之後，本人校正過的句子 [{ emotion, acoustics }]。
  function personalPrototypes(baseline, personal) {
    const mine = {}; let used = 0;
    for (const emo of Object.keys(VOICE_PROTOTYPES)) {
      mine[emo] = (personal || []).filter(s => s && s.emotion === emo && s.acoustics?.meanF0 > 50)
        .slice(-VOICE_PERSONAL_MAX).map(s => voiceCues(s.acoustics, baseline));
      used += mine[emo].length;
    }
    // 共同偏移：十秒連念的校準和兩秒短句本來就不一樣高、不一樣快；平靜句最能說明這件事，算兩份。停頓不平移。
    const shift = {};
    for (const k of Object.keys(VOICE_PROTOTYPE_SCALE)) {
      if (k === "pause") { shift[k] = 0; continue; }
      let sum = 0, weight = 0;
      for (const [emo, list] of Object.entries(mine)) for (const c of list) if (Number.isFinite(c[k])) {
        const w = emo === "平靜自然" ? 2 : 1;
        sum += w * Math.max(-2 * VOICE_PROTOTYPE_SCALE[k], Math.min(2 * VOICE_PROTOTYPE_SCALE[k], c[k] - VOICE_PROTOTYPES[emo][k])); weight += w;
      }
      shift[k] = sum / (VOICE_SHIFT_PRIOR + weight);
    }
    const protos = Object.fromEntries(Object.entries(VOICE_PROTOTYPES).map(([emo, proto]) =>
      [emo, Object.fromEntries(Object.keys(proto).map(k => {
        const vals = mine[emo].map(c => c[k]).filter(Number.isFinite), shifted = proto[k] + shift[k];
        return [k, (VOICE_CLASS_PRIOR * shifted + vals.reduce((x, y) => x + y, 0)) / (VOICE_CLASS_PRIOR + vals.length)];
      }))]));
    return { protos, used };
  }
  // 從這台裝置的紀錄挑出可以拿來微調的句子：同一個人、同一次校準之後的現場錄音，而且本人明確校正過。
  function personalVoiceSamples(records, participantId, baseline) {
    if (!participantId || !baseline?.updatedAt) return [];
    return (records || []).filter(r => r && r.participantId === participantId && !r.isPreset && r.inputMode === "microphone" &&
      r.personalBaseline?.updatedAt === baseline.updatedAt && r.emotionFeedback && r.emotionFeedback !== "unsure" &&
      VOICE_PROTOTYPES[r.confirmedEmotion] && r.acoustics?.meanF0 > 50)
      .map(r => ({ emotion: r.confirmedEmotion, acoustics: r.acoustics }));
  }
  function prototypeEmo5(ac, baseline, personal) {
    const cues = voiceCues(ac, baseline);
    const { protos } = personalPrototypes(baseline, personal);
    // 離每一種典型樣子有多遠；和最近的那一種比，避免「離誰都很遠」時五種變成一樣。
    const dist = Object.fromEntries(Object.entries(protos).map(([emo, proto]) =>
      [emo, Object.keys(cues).reduce((n, k) => n + ((cues[k] - proto[k]) / VOICE_PROTOTYPE_SCALE[k]) ** 2, 0)]));
    const nearest = Math.min(...Object.values(dist));
    return Object.fromEntries(Object.entries(dist).map(([emo, d]) => [emo, Math.exp(-VOICE_SHARPNESS * (d - nearest)) + 0.01]));
  }

  function scoreContinuousProsody(ac, opts = {}) {
    const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, Number.isFinite(x) ? x : lo));
    const baseline = opts.baseline?.meanF0 > 50 ? opts.baseline : null;
    const duration = Math.max(0, ac.speechSpanSec ?? ac.dur ?? 0);
    const voicedFraction = clamp(ac.voicedFraction ?? (ac.meanF0 > 50 ? 0.5 : 0));
    const clippedFraction = clamp(ac.clippedFraction ?? 0);
    const valid = duration >= 0.8 && ac.meanF0 > 50 && voicedFraction >= 0.12 && (ac.rawMeanDb ?? -100) > -55 && clippedFraction < 0.1;
    const span = clamp(ac.semitones, 0, 24);
    const rate = clamp(ac.sylPerSec, 0, 12);
    const pitchDelta = baseline ? 12 * Math.log2(Math.max(50, ac.meanF0) / baseline.meanF0) : 0;
    const rateRatio = baseline?.sylPerSec > 0 ? rate / baseline.sylPerSec : 1;
    // 十類不看絕對 dB；五類只在有校準音量時，比較「比自己平常大聲多少」。
    // 停頓按時間正規化，句長及句尾下降本身不作為反諷證據。
    const pauseDensity = (ac.pauseCount ?? ac.pauses ?? 0) / Math.max(1, duration);
    // 音高差 1 半音、語速差 5% 內視為近似基準；超過後連續增加線索。
    // 高昂需音高上升且加快／起伏增加；低落需音高下降且放慢。
    // 起伏只和同一人的基準比較，沒有基準時不以絕對音高、語速或 dB 猜情緒。
    const lift = clamp((pitchDelta - 1) / 3);
    const drop = clamp((-pitchDelta - 1) / 3);
    const faster = clamp((rateRatio - 1.05) / 0.2);
    const slower = clamp((0.95 - rateRatio) / 0.2);
    const moreMovement = baseline && Number.isFinite(baseline.semitones)
      ? clamp((span - baseline.semitones - 1) / 3) : 0;
    const raised = lift * Math.max(faster, moreMovement);
    const lowered = drop * slower;
    const activation = clamp(0.5 + 0.5 * (raised - lowered));
    const tense = raised;
    // 先分配五組的線索預算，再拆成十類，避免子類多的一組天生占優。
    // 中性優先是缺乏方向證據的保守預設，不代表已確認此人平靜。
    // 高昂／低落各組內等量增加；聲音無法獨自區分開心或生氣、委屈或冷淡。
    const raw5 = {
      "真心開心": 1 + 4 * raised,
      "平靜自然": 1.5, // 只略高於其他組：沒有方向證據不等於聽到平靜，融合時不應蓋過文字線索。
      "冷淡嘲諷": 1 + 4 * lowered,
      "激動生氣": 1 + 4 * raised,
      "放棄委屈": 1 + 4 * lowered
    };
    const raw10 = {
      "喜悅興奮": raw5["真心開心"] * 0.5,
      "真誠溫暖": raw5["真心開心"] * 0.5,
      "平靜中性": raw5["平靜自然"],
      "冷淡敷衍": raw5["冷淡嘲諷"] * 0.9,
      "反諷嘲弄": raw5["冷淡嘲諷"] * 0.1, // 保留低權重；反諷仍需文字與語境確認。
      "憤怒激動": raw5["激動生氣"] * 0.5,
      "壓抑不滿": raw5["激動生氣"] * 0.5,
      "委屈難過": raw5["放棄委屈"] * 0.4,
      "疲倦無奈": raw5["放棄委屈"] * 0.4,
      "焦慮猶豫": raw5["放棄委屈"] * 0.2
    };
    // normalizeProbMap 先取整，放大原始權重以保留相對量的小數精度。
    const normalizeWeights = (raw, fallback) => normalizeProbMap(
      Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v * 1000])), Object.keys(raw), fallback);
    // 有個人校準時，五類（② ④）和十類（① 聲音校準室）都改成「和自己平常比，最像哪一種典型樣子」；
    // 沒有校準才用上面保守的高昂／低落規則。
    const personalUsed = baseline ? personalPrototypes(baseline, opts.personal).used : 0;
    const emo5 = valid ? normalizeWeights(baseline ? prototypeEmo5(ac, baseline, opts.personal) : raw5, "平靜自然")
      : Object.fromEntries(Object.keys(raw5).map(k => [k, 20]));
    // 十類：每一組把八成給最典型的那一種，其餘分給同組的另外幾種。
    // 以前是組內平分，平靜只有一種不用分，結果別組明明比較像，拆開後卻輸給平靜。
    let calibrated10 = null;
    if (valid && baseline) {
      const p = prototypeEmo5(ac, baseline, opts.personal);
      calibrated10 = {
        "喜悅興奮": p["真心開心"] * 0.8, "真誠溫暖": p["真心開心"] * 0.2,
        "平靜中性": p["平靜自然"] * 0.8,
        "冷淡敷衍": p["冷淡嘲諷"] * 0.8, "反諷嘲弄": p["冷淡嘲諷"] * 0.2, // 反諷仍需文字與語境確認，聲音只說到「冷淡」。
        "憤怒激動": p["激動生氣"] * 0.8, "壓抑不滿": p["激動生氣"] * 0.2,
        "委屈難過": p["放棄委屈"] * 0.8, "疲倦無奈": p["放棄委屈"] * 0.13, "焦慮猶豫": p["放棄委屈"] * 0.07
      };
    }
    const emo10 = valid ? normalizeWeights(calibrated10 || raw10, "平靜中性")
      : Object.fromEntries(Object.keys(raw10).map(k => [k, 10]));
    const top10 = Object.keys(emo10).sort((a,b) => emo10[b] - emo10[a])[0];
    const reasons = [];
    if (duration < 0.8) reasons.push("有效片段太短");
    if (!(ac.meanF0 > 50) || voicedFraction < 0.12) reasons.push("可追蹤的語音音高不足");
    if ((ac.rawMeanDb ?? -100) <= -55) reasons.push("收音過弱");
    if (clippedFraction >= 0.1) reasons.push("錄音嚴重削波");
    if (!baseline) reasons.push("尚無個人平靜基準");
    const evidence = {
      version: "voice-evidence-v2", valid, calibrated: Boolean(baseline),
      // 這次判讀參考了幾句本人校正過的句子（0＝只用手訂的典型樣子）。
      personalSamples: personalUsed,
      // 用於融合的工程權重，並非辨識準確率或統計信心水準。
      reliability: valid ? (baseline ? 0.55 : 0.35) * Math.min(1, duration / 2) * Math.min(1, voicedFraction / 0.4) : 0,
      reasons,
      summary: valid ? (baseline ? "已用個人基準比較；聲音只能提供候選線索" : "未校準：聲音僅提供弱線索，不能確認反諷或真實心情") : "聲音資料不足，暫不判定情緒"
    };
    const cues = [
      `音高 ${ac.meanF0 || 0}Hz · 起伏 ${span} 半音${baseline ? ` · 相對基準 ${pitchDelta.toFixed(1)} 半音` : "（未校準）"}`,
      `節奏峰值 ${rate}/秒 · 停頓密度 ${pauseDensity.toFixed(2)}/秒`,
      `句尾 ${ac.tailLabel || "未取得"}；句尾下降不等於反諷`
    ];
    return {
      emo10, emo5, top10, evidence,
      dimensions: { arousal: Math.round(activation * 100), valence: 50, tension: Math.round(tense * 100), spontaneity: 50 },
      cues, vocalTone: valid ? `發聲${activation > 0.6 ? "起伏較活躍" : "較平穩"}；情緒意義仍需文字及語境確認` : evidence.summary,
      mismatch: false, mismatchReason: "純聲學不直接判定言不由衷。",
      reasoning: `${evidence.summary}。比例是規則產生的相對線索，不是情緒真值或正確率。`,
      tip: valid ? "可補充實際說出的文字及前後情境；平靜基準請使用同一人、同一裝置錄製。" : "請靠近麥克風重新錄製一段完整句子。",
      deltaSummary: formatBaselineDelta(ac, baseline)?.summary || "尚無個人平靜基準"
    };
  }

  // 純函式：呼叫端僅在直接麥克風來源套用，不攔截上傳檔或示範音檔。
  function getMicRerecordAdvice(evidence, options = {}) {
    const shouldRerecord = evidence?.valid === false;
    const reasons = shouldRerecord
      ? (evidence.reasons || []).filter(reason => reason !== "尚無個人平靜基準") : [];
    const reason = shouldRerecord ? (reasons.join("、") || "聲音資料不足") : "";
    return {
      shouldRerecord, reason,
      message: shouldRerecord ? `${options.address === "self" ? "你" : "同學"}，這段錄音無法分析（${reason}）。請靠近麥克風，以平常音量重新錄製一句完整的話。這次不會新增紀錄或上傳。` : ""
    };
  }

  function blendDualTrack(opts) {
    if (opts.channel === "typing") return blendTypingTracks(opts);
    const keys = opts.keys, mode = opts.mode || "emo5";
    const fallback = mode === "emo10" ? "平靜中性" : "平靜自然";
    const lex = normalizeProbMap(opts.lexicalProbs, keys, fallback);
    const voc = normalizeProbMap(opts.vocalProbs, keys, fallback);
    const hasLexical = opts.hasLexical !== false;
    const evidence = opts.vocalEvidence;
    const w = Math.max(0, Math.min(100, Math.round(Number(opts.vocalWeightPct ?? 65))));
    const reliability = evidence ? Math.max(0, Math.min(1, evidence.reliability || 0)) : 1;
    let alpha = hasLexical ? w / 100 : 1;
    if (hasLexical && w > 0 && w < 100 && evidence) {
      alpha = (alpha * reliability) / ((1 - alpha) + alpha * reliability);
    }
    const available = (!evidence || evidence.valid) || (hasLexical && w < 100);
    let raw;
    if (mode === "emo5") {
      // 五類不取平均，改成「兩邊都說得通才勝出」：
      // 1. 稱讚的字可能其實是嘲諷、「沒關係」這類字可能其實是委屈，先把這個可能留給字面。
      // 2. 句子裡沒有任何情緒字眼時，字面沒有線索，只讓平靜略占優勢。
      // 3. 字面與聲音依拉桿比重相乘；聲音五種差不多時，結果仍是字面的第一名。
      alpha = !hasLexical ? 1 : (evidence && !evidence.valid) ? 0 : w / 100;
      const lexAdj = opts.matchedKeyword === false
        ? { "真心開心": 17, "平靜自然": 32, "冷淡嘲諷": 17, "激動生氣": 17, "放棄委屈": 17 } : { ...lex };
      if (opts.matchedKeyword !== false) {
        lexAdj["冷淡嘲諷"] = Math.max(lexAdj["冷淡嘲諷"], 0.6 * lexAdj["真心開心"]);
        lexAdj["放棄委屈"] = Math.max(lexAdj["放棄委屈"], 0.6 * lexAdj["平靜自然"]);
      }
      const mixed = keys.map(k => !available ? 1 : alpha <= 0 ? lex[k] : alpha >= 1 ? voc[k]
        : Math.pow(lexAdj[k] + 3, 1 - alpha) * Math.pow(voc[k] + 1, alpha));
      const total = mixed.reduce((a, b) => a + b, 0) || 1;
      raw = Object.fromEntries(keys.map((k, i) => [k, mixed[i] / total * 1000]));
    } else {
      raw = Object.fromEntries(keys.map(k => [k, available ? (hasLexical ? (1-alpha)*lex[k]+alpha*voc[k] : voc[k]) : 1]));
    }
    const probs = normalizeProbMap(raw, keys, fallback);
    const sorted = keys.slice().sort((a,b) => probs[b] - probs[a]);
    const topEmo = sorted[0], secondEmo = probs[sorted[1]] >= 12 ? sorted[1] : null;
    const lexTopEmo = keys.slice().sort((a,b) => lex[b] - lex[a])[0];
    const vocTopEmo = keys.slice().sort((a,b) => voc[b] - voc[a])[0];
    const pos = mode === "emo10" ? ["喜悅興奮", "真誠溫暖"] : ["真心開心"];
    const neg = mode === "emo10" ? ["冷淡敷衍", "反諷嘲弄", "憤怒激動", "壓抑不滿", "委屈難過", "疲倦無奈"] : ["冷淡嘲諷", "激動生氣", "放棄委屈"];
    const sum = (map, list) => list.reduce((n,k) => n + (map[k] || 0), 0);
    // 線索衝突只做提示，不把正向權重搬到「反諷」。hintMismatch 也不能改寫分數。
    const mismatch = available && hasLexical && w > 0 && reliability >= 0.5 &&
      ((sum(lex,pos) >= 55 && sum(voc,neg) >= 65) || (sum(lex,neg) >= 65 && sum(voc,pos) >= 55));
    const uncertain = !available || (evidence && w > 0 && (!evidence.calibrated || !hasLexical || w === 100)) || probs[topEmo] - probs[sorted[1]] < 8;
    const label = !available ? "資料不足" : evidence && hasLexical && w > 0 && !evidence.calibrated ? `字面傾向${lexTopEmo}，語氣待確認` : uncertain ? "暫無明確主導情緒" : `傾向${topEmo}`;
    const actualW = Math.round(alpha * 100);
    let explain = !available ? "聲音資料不足，請重新錄音或補充實際文字。"
      : !hasLexical ? "尚無實際逐字稿，目前只有聲音線索；不能單憑停頓與音高確認心情或反諷。"
      : w === 0 ? `僅依文字內容，候選傾向「${lexTopEmo}」。`
      : w === 100 ? "目前僅看聲音線索，未使用文字；細緻情緒及反諷仍需語境確認。"
      : `文字傾向「${lexTopEmo}」，聲音候選為「${vocTopEmo}」；實際融合為文字 ${100-actualW}%、語調 ${actualW}%。${evidence && actualW !== w ? "已依聲音證據強弱調整權重。" : ""}`;
    explain += " 比例是線索占比，並非正確率。";
    return {probs,topEmo,secondEmo,lexTopEmo,vocTopEmo,vocalWeight:actualW,lexicalWeight:100-actualW,
      requestedVocalWeight:w,hasLexical,conflictType:mismatch ? "unresolved" : "none",mismatch,
      aware:available && !uncertain && neg.includes(topEmo),available,uncertain,label,evidence,
      explain,explainTone:mismatch ? "synergy" : "normal"};
  }


  let localSttAvailable = false;
  let localSttModel = "";

  async function probeLocalStt() {
    const urls = location.protocol.startsWith("http")
      ? ["/api/capabilities"]
      : ["http://127.0.0.1:8770/api/capabilities"];
    for (const u of urls) {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 2500);
      try {
        const r = await fetch(u, { cache: "no-store", signal: ctrl.signal });
        clearTimeout(tid);
        if (r.ok) {
          const j = await r.json();
          localSttAvailable = Boolean(j?.local_stt);
          localSttModel = j?.model || "";
          return localSttAvailable;
        }
      } catch (e) {
        clearTimeout(tid);
      }
    }
    return false;
  }

  async function transcribeLocalWav(wav16kB64) {
    if (!wav16kB64) return "";
    const url = location.protocol.startsWith("http")
      ? "/api/local-stt"
      : "http://127.0.0.1:8770/api/local-stt";
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 9500);
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wav16k_b64: wav16kB64 }),
        signal: ctrl.signal
      });
      clearTimeout(tid);
      if (!r.ok) return "";
      const j = await r.json();
      if (j && j.ok) localSttAvailable = true;
      return (j && j.ok && typeof j.text === "string") ? j.text.trim() : "";
    } catch (e) {
      clearTimeout(tid);
      return "";
    }
  }

  // ===== 雲端環境免金鑰備援：瀏覽器即時語音辨識（不阻斷、不重啟麥克風） =====
  function createBrowserSpeechSession() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR || localSttAvailable) {
      return { start() {}, async finish() { return ""; }, abort() {} };
    }
    let rec = null;
    let finalBuf = "";
    let interimBuf = "";
    let started = false;
    let resolveStop = null;
    const stopWait = new Promise(r => { resolveStop = r; });
    try {
      rec = new SR();
      rec.lang = "zh-TW";
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = ev => {
        let fin = "", intr = "";
        for (let i = 0; i < ev.results.length; i++) {
          const seg = ev.results[i][0]?.transcript || "";
          if (ev.results[i].isFinal) fin += seg;
          else intr += seg;
        }
        if (fin) finalBuf = fin;
        interimBuf = intr;
      };
      rec.onerror = () => { if (resolveStop) resolveStop(); };
      rec.onend = () => { if (resolveStop) resolveStop(); };
    } catch (e) {
      rec = null;
    }
    return {
      start() {
        if (!rec) return;
        try { rec.start(); started = true; } catch (e) {}
      },
      async finish() {
        if (!rec || !started) return (finalBuf || interimBuf).trim();
        try { rec.stop(); } catch (e) {}
        await Promise.race([stopWait, new Promise(r => setTimeout(r, 950))]);
        return (finalBuf || interimBuf).trim();
      },
      abort() {
        if (!rec) return;
        try { rec.abort(); } catch (e) {}
      }
    };
  }

  const identityMemory = {};
  function sampleIdentity(who, baseline = null) {
    const key = "emotion-user-v1:" + baseWhoKey(who);
    const uuid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
    let participantId = identityMemory[key], sessionId;
    try { participantId ||= localStorage.getItem(key); if (!participantId) { participantId = "u-" + uuid(); localStorage.setItem(key, participantId); } } catch (e) { participantId ||= "u-" + uuid(); }
    identityMemory[key] = participantId;
    try { sessionId = sessionStorage.getItem("emotion-session-v1"); if (!sessionId) { sessionId = "s-" + uuid(); sessionStorage.setItem("emotion-session-v1", sessionId); } } catch(e) { sessionId = "temporary"; }
    // rawMeanDb：校準時的平常音量。目前判讀沒有使用，只是一起存下來，之後才能驗證「比平常大聲」這條線索。
    const fields = ["featureVersion", "meanF0", "medianF0", "semitones", "pauseRatioPct", "sylPerSec", "hfTiltDb", "rawMeanDb", "updatedAt"];
    const personalBaseline = baseline ? Object.fromEntries(fields.map(k=>[k,baseline[k]])) : null;
    const roundNo = Number(String(who || "").trim().match(/#R(\d+)$/i)?.[1] || 1);
    return { participantId, sessionId, roundNo, personalBaseline, analysisVersion: "voice-evidence-v2" };
  }

  function hasPersonalVoiceBaseline(base) {
    return Boolean(base && base.featureVersion === "prosody-v2" && base.meanF0 > 50 && base.sylPerSec > 0);
  }

  // 僅判斷單筆是否符合條件；去重、每人上限與實際發布仍由雲端 build 決定。
  function communityEligibility(record) {
    const r = record || {};
    const reject = reason => ({ eligible: false, reason });
    if (r.isPreset || r.inputMode !== "microphone") return reject("不是現場錄音（示範／上傳）");
    const base = r.personalBaseline;
    if (!hasPersonalVoiceBaseline(base)) return reject("還沒做個人校準");
    if (!CommunityModel.features(r.acoustics, base)) return reject("錄音品質不足");
    if (!CommunityModel.labels.includes(r.confirmedEmotion)) return reject("還沒標註自己的感受");
    if (r.emotionFeedback === "unsure") return reject("標了「說不準」");
    // build 也要求 UID 與匿名代碼；不把尚未保存的資料說成合格。
    if (!r.uid || !r.participantId) return reject("缺少這筆資料的匿名代碼，請重新送出");
    return { eligible: true, reason: "" };
  }

  // 公開端點沒有每類同學人數，不能從筆數推算覆蓋率。
  function communityProgress(status, activeModel = null, online = true) {
    const count = n => Number.isFinite(n) && n >= 0;
    if (!online || !status || !count(status.users) || !count(status.usableSamples) ||
        !CommunityModel.labels.every(e => count(status.counts?.[e]))) {
      const text = "目前沒有連線，看不到共同數據庫進度";
      return { online: false, summary: `共同數據庫 → 判斷準則｜${text}`, text, usersRatio: null, samplesRatio: null, counts: null };
    }
    const active = CommunityModel.accepts(activeModel);
    let text = "累積中：資料不夠時，小聆先保守判斷。";
    if (!status.passed && (Number.isFinite(status.macroF1) || /驗證.*(?:未過|未達)/.test(status.reason || ""))) {
      text = `驗證未過（${active ? "保留舊版" : "尚無可啟用版本"}），小聆先保守判斷。`;
    } else if (active) text = "已啟用共同準則。";
    if (active) {
      const v = activeModel.validation;
      text += ` ${v.users} 位同學、${v.samples} 筆；輪流留一位同學當考生，考出 ${v.macroF1.toFixed(2)} 分（及格 0.55）。工程門檻不是準確率保證。`;
    }
    return { online: true, summary: `共同數據庫 → 判斷準則｜語音 ${status.users}／10 位・${status.usableSamples}／50 筆`, text,
      usersRatio: Math.min(1, status.users / 10), samplesRatio: Math.min(1, status.usableSamples / 50),
      users: status.users, usableSamples: status.usableSamples,
      counts: Object.fromEntries(CommunityModel.labels.map(e => [e, status.counts[e]])) };
  }

  // 位置圖卡片用的純資料：考試成績、每種語氣認得出幾成，以及足跡（只含人數與成績）。
  function communityCard(status, model, accepts, readable = true) {
    if (!readable || !status) return null;
    const active = accepts(model);
    const evaluated = Number.isFinite(status.macroF1);
    const score = evaluated ? status.macroF1 : active ? model.validation.macroF1 : null;
    const recall = evaluated ? (Array.isArray(status.recall) ? status.recall : null) : active ? model.validation.recall : null;
    // 和現在同樣人數的那一步就是現在的位置，不重複算成足跡。
    const trail = (Array.isArray(status.history) ? status.history : [])
      .filter(s => s && Number.isFinite(s.users) && Number.isFinite(s.macroF1) && s.users !== status.users)
      .map(s => ({ x: s.users, y: s.macroF1 }));
    const last = trail[trail.length - 1];
    const delta = score !== null && last ? score - last.y : null;
    return { active, score, recall, trail, delta, holdoutText:communityHoldoutText(status.holdout), hasHistory: Array.isArray(status.history),
      trend: delta === null ? "" : delta >= 0.01 ? "up" : delta <= -0.01 ? "down" : "flat" };
  }

  // 純資料投影：沿用公開統計的可讀性檢查，不把未驗證當作零分。
  function communityMap(voiceStatus, voiceModel, typing, typingModel, online = true) {
    const voiceProgress = communityProgress(voiceStatus, voiceModel, online);
    const typingProgress = TypingCommunityUI.progress(typing, typingModel, online);
    const track = (status, model, readable, accepts) => {
      if (!readable) return { x: null, y: null, state: "offline" };
      const active = accepts(model);
      const y = Number.isFinite(status.macroF1) ? status.macroF1
        : active ? model.validation.macroF1 : null;
      const card = communityCard(status, model, accepts);
      const point = { x: status.users, y, state: active ? "active" : y === null ? "unknown" : "scored" };
      // 有足跡才帶出，沒有時維持原本的資料形狀。
      return card.trail.length && y !== null ? { ...point, trail: card.trail, trend: card.trend } : point;
    };
    const voice = track(voiceStatus, voiceModel, voiceProgress.online, CommunityModel.accepts);
    const typed = track(typing?.status, typingModel, voiceProgress.online && typingProgress.online, TypingCommunityModel.accepts);
    const describe = (name, point, reason) => point.state === "offline" ? `${name}：${reason}。`
      : `${name}：${point.x} 位同學，${point.y === null ? "還沒辦法驗證" : `驗證成績 ${point.y}`}${point.state === "active" ? "，已啟用" : ""}${point.trend ? `，比上一步${{ up: "進步", down: "退步", flat: "持平" }[point.trend]}` : ""}。`;
    return { voice, typing: typed, xMax: Math.max(12, voice.x || 0, typed.x || 0),
      ariaLabel: voiceProgress.online
        ? describe("語音小聆", voice) + describe("打字小聆", typed, typingProgress.text)
        : "目前沒有連線，看不到共同數據庫進度。語音小聆與打字小聆的位置暫時無法讀取。" };
  }

  function communityComparison(ac, baseline, model) {
    const handwritten = scoreContinuousProsody(ac || {}, { baseline });
    const left = handwritten.evidence.valid ? handwritten.emo5 : null;
    if (!baseline || baseline.featureVersion !== "prosody-v2" || !(baseline.meanF0 > 50) || !(baseline.sylPerSec > 0)) {
      return { left, right: null, reason: "需要先做個人校準" };
    }
    if (!CommunityModel.accepts(model)) return { left, right: null, reason: "共同數據庫的資料還不夠" };
    const prediction = CommunityModel.predict(model, ac, baseline);
    return { left, right: prediction?.probs || null, reason: prediction ? "" : "錄音品質不足，無法比較" };
  }

  if (typeof window !== "undefined") window.VoiceCore = {
    hasPersonalVoiceBaseline,
    personalVoiceSamples,
    communityEligibility,
    communityProgress,
    communityMap,
    communityCard,
    holdoutText:communityHoldoutText,
    communityComparison,
    sampleIdentity,
    CAL_SCRIPT_LINE: CAL_SCRIPT_LINES.join(""),
    CAL_SCRIPT_LINES,
    CAL_DURATION_SEC,
    CAL_MIN_SPEECH_SEC,
    CAL_MIN_TOTAL_SEC,
    CAL_INSTRUCTION,
    renderCalibrationScript,
    autoUpgradeFileOrigin,
    getWarmMicStream,
    micErrorText,
    voiceBaselineMicChanged,
    pauseWarmMic,
    releaseWarmMic,
    hasLiveWarmStream,
    getPermState: () => permState,
    initMicPermissionWatcher,
    encodeWavBase64FromFloat,
    prepareAudioForAI,
    getVoiceBaseline,
    saveVoiceBaseline,
    clearVoiceBaseline,
    formatBaselineDelta,
    getDualWeight,
    saveDualWeight,
    rangeTrackStyle,
    normalizeProbMap,
    analyzeChineseLexical,
    typingEvidencePolicy,
    blendChatTyping,
    blendDualTrack,
    extractProsodyFeatures,
    scoreContinuousProsody,
    getMicRerecordAdvice,
    probeLocalStt,
    hasLocalStt: () => localSttAvailable,
    getLocalSttModel: () => localSttModel,
    transcribeLocalWav,
    createBrowserSpeechSession
  };
})();

// 共用的判讀依據卡：文字與圖示一起呈現，不以顏色或百分比暗示準確率。
function renderVoiceAssessment(b, feedback = "", compact = false, options = {}) {
  const feedbackRecord = typeof feedback === "object" && feedback ? feedback : {emotionFeedback: feedback};
  const confirmedEmotion = feedbackRecord.confirmedEmotion || "";
  feedback = feedbackRecord.emotionFeedback || "";
  if (options.correction) return renderVoiceCorrection(b, feedbackRecord, options.targetEmotion, options);
  const e = b.evidence;
  const sound = !e ? "未提供品質量測" : e.valid ? "可用語音" : "需要重錄";
  const base = b.isExample ? "AI 示範，非個人錄音" : !e ? "未提供基準資訊" : e.calibrated ? "已比對個人基準" : "尚未校準";
  const text = b.hasLexical ? (b.requestedVocalWeight === 100 ? "純聲音模式" : b.requestedVocalWeight === 0 ? "純文字模式" : "文字＋聲音") : "只有聲音";
  const next = b.isExample ? "示範的語氣是製作設定；實際聽感與分析結果可能不同。" : !b.available ? "下一步：重錄完整句子，或補上實際說出的文字。"
    : !b.hasLexical ? "下一步：補上剛說的話，讓文字和聲音一起比較。"
    : e && !e.calibrated ? "下一步：用同一裝置錄下平常說話的聲音，建立個人基準。"
    : b.uncertain || b.mismatch ? "下一步：補充前後情境，或告訴我們哪裡不符合。"
    : "請對照自己的感受；系統的候選結果仍可能判錯。";
  if (compact) return `<section class="voice-assessment compact" aria-label="語音判讀摘要">
    <div class="va-title"><b>${icon("ear")} ${esc(b.label)}</b></div>
    <p class="va-compact-meta">${icon("mic")} ${sound} · ${base} · ${text}</p>
    <p class="va-next">${next}</p>
    <small class="va-compact-meta">比例是線索占比，不是準確率。</small>
    <details class="va-detail"><summary>查看判讀依據與回饋</summary>${renderVoiceAssessment(b, feedbackRecord, false)}</details>
  </section>`;
  return `<section class="voice-assessment ${compact ? "compact" : ""}" aria-label="這次判讀的依據">
    <div class="va-title"><b>${icon("ear")} 這次判讀的依據</b><span>${!b.available ? "資料不足" : b.uncertain ? "仍需確認" : "供你參考"}</span></div>
    <div class="va-checks">
      <div>${icon("mic")}<span>收音<strong>${sound}</strong></span></div>
      <div>${icon("user")}<span>個人比較<strong>${base}</strong></span></div>
      <div>${icon("sliders")}<span>判讀來源<strong>${text}</strong></span></div>
    </div>
    <p class="va-result">${esc(b.label)}<small>情緒比例是候選線索的占比，不是準確率，也不是心情的定論。</small></p>
    <p class="va-next">${next}${e && !e.calibrated && b.available && !b.isExample ? ' <a href="語調情緒解析室.html#calBar">前往聲音校準室</a>' : ""}</p>
    <details class="va-method"><summary>查看這次如何判斷</summary><p>${esc(b.explain)}</p>${e?.reasons?.length ? `<p>${e.reasons.map(esc).join("；")}。</p>` : ""}</details>
    <div class="va-feedback"><span>${b.isExample ? "判讀符合你聽到的語氣嗎？" : "情緒判讀符合你的感受嗎？"}</span><div role="group" aria-label="情緒判讀回饋">${[["fits","符合"],["differs","不太符合"],["unsure","說不準"]].map(([v,label]) => `<button type="button" data-emotion-feedback="${v}" aria-pressed="${feedback===v}">${label}</button>`).join("")}</div><label class="va-self-report">${b.isExample ? "你聽到的語氣（選填）" : "你當時的感受（選填）"}<select data-confirmed-emotion><option value="">尚未標註／說不準</option>${["真心開心","平靜自然","冷淡嘲諷","激動生氣","放棄委屈"].map(label=>`<option value="${label}" ${confirmedEmotion===label?"selected":""}>${label}</option>`).join("")}</select></label><small data-feedback-status role="status">${feedback ? "已記錄你的回饋" : "這是你的感受回饋，不會直接改寫判讀結果。"}</small></div>
  </section>`;
}

function bindVoiceAssessment(root, onFeedback, options = {}) {
  const correction = root.matches?.("[data-voice-correction]") ? root : root.querySelector("[data-voice-correction]");
  if (correction) return VoiceCorrection.bind(correction, onFeedback);
  const selfReport = root.querySelector("[data-confirmed-emotion]");
  if (selfReport) selfReport.onchange = () => {
    const selected = root.querySelector('[data-emotion-feedback][aria-pressed="true"]');
    onFeedback(selected?.dataset.emotionFeedback || "", selfReport.value);
    const status = root.querySelector("[data-feedback-status]");
    if (status) status.textContent = selfReport.value ? "已記錄本人標註；通過資料檢查與驗證後才供模型更新。" : "已移除情緒標註；仍保留實測紀錄。";
  };

  root.querySelectorAll("[data-emotion-feedback]").forEach(button => {
    button.onclick = () => {
      const value = button.dataset.emotionFeedback;
      onFeedback(value, root.querySelector("[data-confirmed-emotion]")?.value || "");
      root.querySelectorAll("[data-emotion-feedback]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.emotionFeedback === value)));
      const status = root.querySelector("[data-feedback-status]");
      if (status) status.textContent = "已記錄你的回饋";
    };
  });
}


// v4.12：只整理收音與本人校正流程；既有聲音規則和紀錄欄位不變。
const VOICE_EMOTIONS = ["真心開心", "平靜自然", "冷淡嘲諷", "激動生氣", "放棄委屈"];
function voiceTargetEmotion(target) {
  if (VOICE_EMOTIONS.includes(target)) return target;
  return ({喜悅興奮:"真心開心", 真誠溫暖:"真心開心", 平靜中性:"平靜自然", 冷淡敷衍:"冷淡嘲諷", 反諷嘲弄:"冷淡嘲諷", 憤怒激動:"激動生氣", 壓抑不滿:"激動生氣", 委屈難過:"放棄委屈", 疲倦無奈:"放棄委屈"})[target] || "";
}
// v4.22：紀錄清單共用——這筆是誰的、什麼時候建的。純函式，不碰畫面。
function recordOrigin(rec, currentWho) {
  if (!rec) return "other";
  if (rec.isPreset || rec.inputMode === "preset" || rec.isDemo) return "demo";
  if (rec.pulledFromCloud === true) return "class";
  if (rec.importedFromFile === true) return "file";
  return rec.who === currentWho ? "mine" : "other";
}
function recordOriginLabel(rec, currentWho, mineText = "我錄的") {
  const origin = recordOrigin(rec, currentWho);
  if (origin === "other") return `這台裝置・${String(rec?.who || "沒寫代稱")}`;
  return ({demo:"示範", class:"遠端拉回", file:"匯入檔", mine:mineText})[origin];
}
function recordOriginChip(rec, currentWho, mineText) {
  return `<span class="origin-chip" data-origin="${recordOrigin(rec, currentWho)}">${esc(recordOriginLabel(rec, currentWho, mineText))}</span>`;
}
function recordTimeText(iso, now = new Date()) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "時間不明";
  const p = n => String(n).padStart(2, "0");
  const clock = `${p(d.getHours())}:${p(d.getMinutes())}`;
  const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return `今天 ${clock}`;
  if (diff === 1) return `昨天 ${clock}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${clock}`;
}
function recordOriginCounts(list, currentWho, mineText = "我錄的") {
  const n = {mine:0, other:0, class:0, file:0, demo:0};
  for (const r of list || []) n[recordOrigin(r, currentWho)]++;
  const names = {mine:mineText, other:"這台裝置其他人", class:"遠端拉回", file:"匯入檔", demo:"示範"};
  return {counts:n, mixed:n.other + n.class + n.file > 0,
    text:Object.keys(n).filter(k => n[k]).map(k => `${names[k]} ${n[k]}`).join("・")};
}
function renderVoiceJourney(bar, stage, calibrated) {
  if (!bar) return;
  const current = calibrated ? Math.max(2, stage) : 1;
  bar.innerHTML = ["校準", "錄音", "校正"].map((label, i) => {
    const tag = i === 0 ? "button" : "span";
    return `${i ? '<span class="vf-arr">→</span>' : ''}<${tag} ${i === 0 ? 'type="button" data-journey-cal' : ''} class="vf-step ${current === i + 1 ? 'active' : current > i + 1 ? 'done' : ''}" ${current === i + 1 ? 'aria-current="step"' : ''}><span class="vf-n">${i + 1}</span>${label}</${tag}>`;
  }).join("");
  const entry = bar.querySelector("[data-journey-cal]");
  if (entry) entry.onclick = () => {
    document.getElementById("calBar")?.scrollIntoView({behavior:"smooth", block:"center"});
    document.getElementById("calRecBtn")?.focus({preventScroll:true});
  };
}

function requireVoiceCalibration(inputMode, who, errorEl, options = {}) {
  if (inputMode !== "microphone" || VoiceCore.hasPersonalVoiceBaseline(VoiceCore.getVoiceBaseline(who))) return true;
  const micChanged = VoiceCore.voiceBaselineMicChanged?.(who);
  // ② 沒有自己的校準入口：一律請同學到 ① 聲音校準室校準（①② 共用同一份）。
  errorEl.textContent = options.calibrateAt
    ? (micChanged ? `你換了麥克風，原本的校準是用另一支錄的。請到「${options.calibrateAt}」用現在這支重新校準，再回來錄音。`
      : `還沒校準：請先到「${options.calibrateAt}」做 10 秒校準，再回來錄音。`)
    : micChanged
    ? `${options.address === "self" ? "你" : "同學，你"}換了麥克風，原本的校準是用另一支錄的。請用現在這支重新校準 10 秒，再錄音。`
    : options.address === "self" ? "請先完成第 1 步：校準自己的聲音，再開始錄音。" : "同學，這個代稱還沒有合格的個人平靜基準。請先在校準列按「10秒校準」，再開始錄音。";
  errorEl.style.display = "block";
  const cal = document.getElementById("calBar");
  const behavior = options.address === "self" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  cal?.scrollIntoView({behavior, block:"center"});
  document.getElementById("calRecBtn")?.focus({preventScroll:true});
  return false;
}
function renderVoiceCorrection(b, record, targetEmotion, wording = {}) {
  return VoiceCorrection.render(b, record, targetEmotion);
}

async function updateVoiceContribution(root, record) {
  const eligibility = root.querySelector("[data-community-eligibility]");
  if (!eligibility) return;
  const result = VoiceCore.communityEligibility(record);
  eligibility.textContent = result.eligible ? "✓ 符合採用條件（資料夠多、通過檢查後才會用上）" : `✗ ${result.reason}`;
  const line = root.querySelector("[data-voice-community-progress]");
  if (!line) return;
  line.textContent = VoiceCore.communityProgress(null, null, false).summary;
  try {
    const data = await ClassroomCloud.fetchCommunityModel();
    const progress = VoiceCore.communityProgress(data.status, data.model, Boolean(data.ok) && navigator.onLine !== false);
    line.textContent = progress.summary;
  } catch (e) { line.textContent = VoiceCore.communityProgress(null, null, false).summary; }
}

// 打字頁共用的畫面資料；採用條件與基準一律交給純資料模組。
if (typeof window !== "undefined") window.TypingCommunityUI = (() => {
  function localRecords() {
    try {
      const rows = JSON.parse(localStorage.getItem("keystroke-emotion-lab-v2") || "[]");
      return Array.isArray(rows) ? rows : [];
    } catch(e) { return []; }
  }
  function baseline(participantId) {
    return TypingCommunityModel.baselineFor([...(window.syncedTypingBaselineRecords || []), ...localRecords()], participantId);
  }
  function progress(typing, model = null, online = true) {
    const missing = "雲端服務尚未更新，共同數據庫的打字進度暫時看不到";
    const offline = "目前沒有連線，看不到共同數據庫的打字進度";
    const status = typing?.status, count = n => Number.isFinite(n) && n >= 0;
    if (!online || !typing || !status || !count(status.users) || !count(status.usableSamples) ||
        !TypingCommunityModel.labels.every(e => count(status.counts?.[e]))) {
      const text = !online ? offline : !typing ? missing : "共同數據庫的打字進度暫時無法讀取";
      return {online:false, summary:text, text, counts:null};
    }
    const active = TypingCommunityModel.accepts(model);
    let text = "累積中：共同數據庫的資料還不夠，小聆先用手寫規則。";
    if (!status.passed && (Number.isFinite(status.macroF1) || /驗證.*(?:未過|未達)/.test(status.reason || ""))) {
      text = `驗證未過（${active ? "保留舊版" : "尚無可啟用版本"}）。`;
    } else if (active) text = "已啟用共同打字準則。";
    if (active) {
      const v = model.validation;
      text += ` ${v.users} 位同學、${v.samples} 筆；輪流留一位同學當考生，考出 ${v.macroF1.toFixed(2)} 分（及格 0.55）。工程門檻不是準確率保證。`;
    }
    return {online:true, summary:`打字 ${status.users}／10 位・${status.usableSamples}／50 筆`, text,
      users:status.users, usableSamples:status.usableSamples, counts:status.counts,
      usersRatio:Math.min(1,status.users/10), samplesRatio:Math.min(1,status.usableSamples/50)};
  }
  return {localRecords, baseline, progress};
})();

// ===== 課堂雲端收集器（Google 試算表 ＋ Google 雲端硬碟資料夾 + 老師後台通行碼） =====
if (typeof window !== "undefined") (function () {
  const GAS_URL_KEY = "classroom-gas-url-v1";
  const CLASS_CODE_KEY = "classroom-code-v1";
  const WHO_KEY = "classroom-who-v1";
  const DEVICE_WHO_KEY = "classroom-device-who-v1";
  const ADMIN_UNLOCK_KEY = "classroom-admin-unlocked-v1";

  const cfgDefaults = () => window.CLASSROOM_CLOUD_CFG || {};
  const audioCache = new Map();
  let statusMode = "idle"; // idle | ok | syncing | warn
  let statusText = "";
  let cloudForcedOff = false;
  const uploadDebounceTimers = new Map();
  const uploadedAudioUids = new Set();
  const uploadStates = new Map();
  const uploadStateText = {
    sending: "已存在這台裝置，正在送到雲端…",
    sent: "✓ 已存檔，並送到雲端",
    pending: "已存在這台裝置，還沒送到雲端；網路恢復或下次開這一頁時會自動補送",
    local: "已存在這台裝置（目前沒有連到雲端）"
  };
  // 純函式：只有雲端明確回 ok 且同 uid 已不在佇列，才能宣告送達。
  function uploadState(result = {}, queued = false) {
    const state = result.skipped ? "local" : result.sending ? "sending"
      : result.ok === true && !queued && !result.queued ? "sent" : "pending";
    return {state, text:uploadStateText[state]};
  }
  function setUploadState(uid, result, queued = pendingSamples.has(uid)) {
    const next = uploadState(result, queued);
    if (uploadStates.get(uid)?.state === next.state) return;
    uploadStates.set(uid, next);
    window.dispatchEvent(new CustomEvent("classroom-upload-state", {detail:{uid, state:next.state}}));
  }
  window.addEventListener("classroom-upload-state", ({detail}) => {
    const status = uploadStates.get(detail.uid);
    if (!status) return;
    document.querySelectorAll("[data-save-status]").forEach(el => {
      if (el.dataset.saveStatus !== detail.uid) return;
      el.textContent = status.text;
      el.dataset.uploadState = status.state;
      el.hidden = false;
    });
  });

  // 解析網址參數 ?gas=...&room=...&cloud=off 自動綁定全班同學瀏覽器
  try {
    const sp = new URLSearchParams(location.search);
    if (sp.get("cloud") === "off") cloudForcedOff = true;
    const qGas = (sp.get("gas") || "").trim();
    const qRoom = (sp.get("room") || "").trim();
    if (qGas && /^https:\/\/script\.google\.com\//i.test(qGas)) {
      localStorage.setItem(GAS_URL_KEY, qGas);
    }
    if (qRoom) {
      localStorage.setItem(CLASS_CODE_KEY, qRoom.slice(0, 24));
    }
  } catch (e) {}

  function getGasUrl() {
    try {
      const saved = (localStorage.getItem(GAS_URL_KEY) || "").trim();
      if (saved) return saved;
    } catch (e) {}
    return (cfgDefaults().DEFAULT_GAS_URL || "").trim();
  }

  function setGasUrl(u) {
    const clean = String(u || "").trim();
    try {
      if (clean) localStorage.setItem(GAS_URL_KEY, clean);
      else localStorage.removeItem(GAS_URL_KEY);
    } catch (e) {}
    syncStatusPill();
  }

  function getClassCode() {
    try {
      const v = (localStorage.getItem(CLASS_CODE_KEY) || "").trim();
      if (v) return v;
    } catch (e) {}
    return cfgDefaults().DEFAULT_CLASS_CODE || "課堂實測";
  }

  function setClassCode(code) {
    const clean = String(code || "").trim() || "課堂實測";
    try { localStorage.setItem(CLASS_CODE_KEY, clean); } catch (e) {}
    document.querySelectorAll("[data-cloud-room-label]").forEach(el => { el.textContent = clean; });
    syncStatusPill();
    carryRoomEverywhere();
    return clean;
  }

  // 換頁時把課堂代碼帶著走：站內分頁連結補上 ?room=…（cloud=off 也一起帶），網址列也補上，
  // 這樣老師和同學在每一頁都看得到自己在哪一堂課；預設代碼不寫進網址。
  function carryQuery(existing) {
    const p = new URLSearchParams(existing || "");
    const room = getClassCode();
    const defRoom = (cfgDefaults().DEFAULT_CLASS_CODE || "課堂實測").trim();
    if (room && room !== defRoom) p.set("room", room); else p.delete("room");
    if (cloudForcedOff) p.set("cloud", "off");
    return p.toString();
  }
  function decorateLink(a) {
    const raw = a && a.getAttribute && a.getAttribute("href");
    if (!raw) return;
    const m = raw.match(/^([^:#?\/]+\.html)(?:\?([^#]*))?(#.*)?$/);
    if (!m) return;
    const qs = carryQuery(m[2]);
    const next = m[1] + (qs ? "?" + qs : "") + (m[3] || "");
    if (next !== raw) a.setAttribute("href", next);
  }
  function carryRoomEverywhere() {
    document.querySelectorAll("a[href]").forEach(decorateLink);
    try {
      const qs = carryQuery(location.search);
      const next = location.pathname + (qs ? "?" + qs : "") + location.hash;
      if (next !== location.pathname + location.search + location.hash) history.replaceState(history.state, "", next);
    } catch (e) {}
  }
  const canListen = typeof document !== "undefined" && typeof document.addEventListener === "function";
  if (canListen) document.addEventListener("DOMContentLoaded", carryRoomEverywhere);
  // 之後才畫出來的連結（例如「接著到 ④ 小聆」）在滑過、聚焦或點下去時補上
  if (canListen) ["mouseover", "focusin", "touchstart", "click"].forEach(type => {
    document.addEventListener(type, e => {
      const a = e.target && e.target.closest && e.target.closest("a[href]");
      if (a) decorateLink(a);
    }, {capture: true, passive: true});
  });

  function genStudentCode() {
    const d1 = 2 + Math.floor(Math.random() * 8);
    const d2 = 2 + Math.floor(Math.random() * 8);
    const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const ch = letters[Math.floor(Math.random() * letters.length)];
    return `同學-${d1}${d2}${ch}`;
  }

  function getSharedWho() {
    try {
      const saved = (localStorage.getItem(WHO_KEY) || "").trim();
      const dev = (localStorage.getItem(DEVICE_WHO_KEY) || "").trim();
      if (saved && (dev || saved !== "同學甲")) return saved;
      const code = dev || genStudentCode();
      localStorage.setItem(DEVICE_WHO_KEY, code);
      localStorage.setItem(WHO_KEY, code);
      return code;
    } catch (e) {}
    return genStudentCode();
  }

  // 換了一個人（代號去掉輪次後不同）就開一個新的工作階段代碼，前一位同學的不沿用。
  // 校準、進度、參考的校正句數本來就跟著代號走，換代號後自然從頭開始。
  function startFreshSessionIfPersonChanged(prev, next) {
    const base = w => String(w || "").trim().replace(/#R\d+$/i, "").trim();
    if (base(prev) && base(next) && base(prev) !== base(next)) {
      try { sessionStorage.removeItem("emotion-session-v1"); } catch (e) {}
    }
  }
  function setSharedWho(w) {
    const clean = String(w || "").trim();
    if (!clean) return;
    let prev = "";
    try { prev = localStorage.getItem(WHO_KEY) || ""; localStorage.setItem(WHO_KEY, clean); } catch (e) {}
    startFreshSessionIfPersonChanged(prev, clean);
  }

  function parseRoundWho(cur) {
    const m = String(cur || "").trim().match(/^(.*?)(?:#R(\d+))?$/i);
    const base = (m && m[1] ? m[1].trim() : "") || getSharedWho();
    const curRound = m && m[2] ? Number(m[2]) : 1;
    return { base, curRound, nextRound: curRound + 1 };
  }

  function bumpWhoRound(cur) {
    const { base, nextRound } = parseRoundWho(cur);
    const nextWho = `${base.slice(0, 18)}#R${nextRound}`;
    setSharedWho(nextWho);
    return nextWho;
  }

  function nextRoundLabel(cur) {
    const { nextRound } = parseRoundWho(cur);
    return `＋第${nextRound}輪`;
  }

  function assignNewPersonWho(cur) {
    let next = genStudentCode();
    let guard = 0;
    while (next === String(cur || "").replace(/#R\d+$/i, "") && guard < 8) {
      next = genStudentCode();
      guard++;
    }
    try {
      localStorage.setItem(DEVICE_WHO_KEY, next);
      localStorage.setItem(WHO_KEY, next);
    } catch (e) {}
    startFreshSessionIfPersonChanged(cur, next);
    return next;
  }

  function isCloudEnabled() {
    return !cloudForcedOff && Boolean(getGasUrl());
  }

  function syncStatusPill() {
    window.RoundProgressUI?.refresh();
    const pill = document.getElementById("cloudPill");
    if (!pill) return;
    const enabled = isCloudEnabled();
    const room = getClassCode();
    if (!enabled) {
      pill.className = "cloud-pill";
      pill.innerHTML = `<span class="cloud-dot"></span>☁️ 本機模式（設定雲端收集）`;
      return;
    }
    if (statusMode === "syncing") {
      pill.className = "cloud-pill syncing";
      pill.innerHTML = `<span class="cloud-dot"></span>${esc(statusText || `正在上傳至「${room}」…`)}`;
    } else if (statusMode === "warn") {
      pill.className = "cloud-pill warn";
      pill.innerHTML = `<span class="cloud-dot"></span>${esc(statusText || `雲端暫存失敗（點此檢視）`)}`;
    } else {
      pill.className = "cloud-pill ok";
      pill.innerHTML = `<span class="cloud-dot"></span>✓ 雲端收集：${esc(room)}`;
    }
  }

  async function sendPostToGas(payload) {
    const url = getGasUrl();
    if (!url) return { skipped: true };
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    });
    const txt = await r.text();
    let j = null;
    try { j = JSON.parse(txt); } catch (e) {}
    if (!r.ok || !j || !j.ok) {
      throw new Error((j && j.error) || `HTTP ${r.status}`);
    }
    return j;
  }

  async function sendRecordNow(branch, rec, opts = {}) {
    if (!isCloudEnabled() || !rec || !rec.uid) return { skipped: true };
    const actionMap = { voice: "submit_voice", typing: "submit_typing", prosody: "submit_prosody" };
    const action = actionMap[branch];
    if (!action) return { skipped: true };

    const doSend = async () => {
      const hasNewAudio = Boolean(opts.wav16kB64 && !uploadedAudioUids.has(rec.uid));
      statusMode = "syncing";
      statusText = hasNewAudio ? `上傳聲音檔與數據 (${rec.classCode || getClassCode()})…` : `同步數據 (${rec.classCode || getClassCode()})…`;
      syncStatusPill();
      try {
        const res = await sendPostToGas({
          action,
          classCode: rec.classCode || getClassCode(),
          fileTag: opts.fileTag || "",
          record: { ...rec, classCode: rec.classCode || getClassCode() },
          wav16kB64: hasNewAudio ? opts.wav16kB64 : ""
        });
        if (hasNewAudio) uploadedAudioUids.add(rec.uid);
        if (res.driveFileId) rec.driveFileId = res.driveFileId;
        if (res.driveViewUrl) rec.driveViewUrl = res.driveViewUrl;
        statusMode = "ok";
        statusText = "";
        syncStatusPill();
        if (typeof opts.onUploaded === "function") opts.onUploaded(res, rec);
        return res;
      } catch (err) {
        statusMode = "warn";
        statusText = `雲端同步失敗`;
        syncStatusPill();
        return { ok: false, error: err.message };
      }
    };

    if (opts.debounceMs > 0) {
      const prev = uploadDebounceTimers.get(rec.uid);
      if (prev) clearTimeout(prev);
      uploadDebounceTimers.set(rec.uid, setTimeout(() => {
        uploadDebounceTimers.delete(rec.uid);
        doSend();
      }, opts.debounceMs));
      return { queued: true };
    }
    return await doSend();
  }

  // IndexedDB 保留尚未送達的實測（含音檔）；以 uid 更新同一筆，失敗不假裝成功。
  const pendingSamples = new Map();
  const sampleCallbacks = new Map();
  let queueDbPromise, queueReady, queueRunning = false, queueTimer;
  function openSampleQueue() {
    if (!queueDbPromise) queueDbPromise = new Promise((resolve,reject) => {
      const req = indexedDB.open("emotion-upload-queue-v1",1);
      req.onupgradeneeded=()=>req.result.createObjectStore("samples",{keyPath:"uid"});
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
    return queueDbPromise;
  }
  async function queueStorage(method, value) {
    const db=await openSampleQueue();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction("samples",method==="getAll"?"readonly":"readwrite");
      const req=tx.objectStore("samples")[method](value);
      tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
  }
  function restoreSampleQueue() {
    if (!queueReady) queueReady = queueStorage("getAll").then(items=>items.forEach(x=>{
      pendingSamples.set(x.uid,x);
      setUploadState(x.uid,{queued:true});
    })).catch(()=>{});
    return queueReady;
  }
  async function getPendingUids() {
    await restoreSampleQueue();
    return [...pendingSamples.keys()];
  }
  async function flushSampleQueue() {
    await restoreSampleQueue();
    if (queueRunning || !isCloudEnabled()) return;
    queueRunning=true;
    try {
      while (isCloudEnabled()) {
        const item=[...pendingSamples.values()].find(x=>x.endpoint===getGasUrl());
        if (!item) break;
        setUploadState(item.uid,{sending:true});
        const res=await sendRecordNow(item.branch,item.record,{...item.options,debounceMs:0});
        if (!res?.ok) break;
        const cb=sampleCallbacks.get(item.uid);
        if (cb) {
          if(res.driveFileId)cb.record.driveFileId=res.driveFileId;
          if(res.driveViewUrl)cb.record.driveViewUrl=res.driveViewUrl;
          cb.onUploaded?.(res,cb.record);
        }
        if(pendingSamples.get(item.uid)?.revision===item.revision){
          try { await queueStorage("delete",item.uid); }
          catch(e) { break; } // 持久佇列尚未清掉，保留 pending，下次再試。
          if(pendingSamples.get(item.uid)?.revision===item.revision){
            pendingSamples.delete(item.uid);sampleCallbacks.delete(item.uid);
          }
        }
        setUploadState(item.uid,pendingSamples.has(item.uid)?{sending:true}:res);
      }
    } finally {
      queueRunning=false;
      for (const uid of pendingSamples.keys()) setUploadState(uid,{queued:true});
      if(pendingSamples.size){clearTimeout(queueTimer);queueTimer=setTimeout(flushSampleQueue,60000);}
    }
  }
  // 示範音檔／示範資料只留在自己的瀏覽器，不送到雲端。
  const isDemoRecord = rec => Boolean(rec && (rec.isPreset || rec.inputMode === "preset" || rec.isDemo));
  const demoNote = rec => isDemoRecord(rec) ? " 示範音檔只留在這台裝置，不送到雲端。" : "";
  async function uploadRecord(branch,rec,opts={}) {
    if(isDemoRecord(rec))return {skipped:true,demo:true};
    if(!isCloudEnabled()||!rec?.uid){
      if(rec?.uid)setUploadState(rec.uid,{skipped:true});
      return {skipped:true};
    }
    setUploadState(rec.uid,{sending:true});
    await restoreSampleQueue();
    const previous=pendingSamples.get(rec.uid);
    const cleanRecord=JSON.parse(JSON.stringify(rec));
    // 「遠端拉回／匯入檔」只是這台裝置的顯示標記，不寫回雲端。
    delete cleanRecord.pulledFromCloud;delete cleanRecord.importedFromFile;
    const item={uid:rec.uid,branch,record:cleanRecord,endpoint:getGasUrl(),revision:Date.now()+Math.random(),
      options:{fileTag:opts.fileTag||previous?.options.fileTag||"",wav16kB64:opts.wav16kB64||previous?.options.wav16kB64||""}};
    pendingSamples.set(rec.uid,item);
    setUploadState(rec.uid,{sending:true});
    window.RoundProgressUI?.refresh();
    sampleCallbacks.set(rec.uid,{record:rec,onUploaded:opts.onUploaded});
    try { await queueStorage("put",item); }
    catch(e) { statusMode="warn";statusText="暫存空間不足，請保持此頁開啟直到同步完成";syncStatusPill(); }
    clearTimeout(queueTimer);
    if(opts.debounceMs)queueTimer=setTimeout(flushSampleQueue,opts.debounceMs);
    else await flushSampleQueue();
    return {queued:pendingSamples.has(rec.uid),ok:!pendingSamples.has(rec.uid)};
  }
  window.addEventListener("online",flushSampleQueue);
  setTimeout(flushSampleQueue,1000);


  function getSavedPin() {
    try { return sessionStorage.getItem(ADMIN_UNLOCK_KEY) || ""; } catch (e) { return ""; }
  }

  function savePin(pin) {
    try { sessionStorage.setItem(ADMIN_UNLOCK_KEY, String(pin || "")); } catch (e) {}
  }

  // 通行碼用密碼框輸入：打字時只看到圓點，投影時全班看不到。沒有對話框可用時（舊瀏覽器、測試）才退回 prompt。
  function askPinDialog() {
    const hasDialog = typeof document !== "undefined" && typeof document.createElement === "function"
      && typeof HTMLDialogElement !== "undefined" && document.body;
    if (!hasDialog) return Promise.resolve(typeof prompt === "function" ? prompt("請輸入老師設定的管理者通行碼", "") : null);
    return new Promise(resolve => {
      const dlg = document.createElement("dialog");
      dlg.className = "pin-dialog";
      dlg.setAttribute("aria-labelledby", "pinDialogTitle");
      dlg.style.cssText = "border:none;border-radius:12px;padding:20px 22px;width:min(340px,88vw);box-shadow:0 12px 40px rgba(0,0,0,.28);font-size:15px;color:#1f2937;";
      dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:12px;margin:0">
        <h2 id="pinDialogTitle" style="margin:0;font-size:18px">老師通行碼</h2>
        <p style="margin:0;line-height:1.6;color:#4b5563">這個動作會讀取或改到全班的資料，請輸入老師設定的管理者通行碼。</p>
        <label style="display:flex;flex-direction:column;gap:6px;font-weight:600">通行碼
          <input type="password" name="pin" autocomplete="off" autocapitalize="off" spellcheck="false" required
            style="font-size:16px;padding:9px 10px;border:1px solid #9ca3af;border-radius:8px;font-weight:400"></label>
        <label style="display:flex;align-items:center;gap:6px;color:#4b5563;font-size:14px"><input type="checkbox" name="show"> 顯示通行碼</label>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button type="button" data-pin-cancel style="padding:8px 14px;border-radius:8px;border:1px solid #9ca3af;background:#fff;font-size:15px;cursor:pointer">取消</button>
          <button type="submit" style="padding:8px 16px;border-radius:8px;border:none;background:#2563eb;color:#fff;font-size:15px;font-weight:600;cursor:pointer">確定</button>
        </div></form>`;
      const form = dlg.querySelector("form"), input = dlg.querySelector('input[name="pin"]');
      let answer = null;
      dlg.querySelector('input[name="show"]').onchange = e => { input.type = e.target.checked ? "text" : "password"; input.focus(); };
      dlg.querySelector("[data-pin-cancel]").onclick = () => dlg.close();
      form.onsubmit = e => {
        const value = input.value.trim();
        if (!value) { e.preventDefault(); input.focus(); return; }
        answer = value;
      };
      dlg.addEventListener("close", () => { input.value = ""; dlg.remove(); resolve(answer); }, { once: true });
      document.body.appendChild(dlg);
      dlg.showModal();
      input.focus();
    });
  }

  async function ensureAdminPin(forcePrompt = false) {
    const isLocal = /^(localhost|127\.0\.0\.1)$/i.test(location.hostname) || location.protocol === "file:";
    if (!forcePrompt && isLocal && !isCloudEnabled()) return "8888";
    let pin = getSavedPin();
    if (!pin || forcePrompt) {
      const entered = await askPinDialog();
      if (entered == null) return null;
      pin = entered.trim();
      if (!pin) return null;
      savePin(pin);
    }
    return pin;
  }

  async function pullClassRecords(branch, classCode = "", pin = "") {
    const url = getGasUrl();
    if (!url) throw new Error("尚未設定課堂雲端收集網址（Apps Script URL）。");
    const usePin = pin || await ensureAdminPin(false);
    if (!usePin) throw new Error("已取消輸入通行碼。");
    const sep = url.includes("?") ? "&" : "?";
    const reqUrl = `${url}${sep}action=pull&branch=${encodeURIComponent(branch)}&classCode=${encodeURIComponent(classCode || "")}&pin=${encodeURIComponent(usePin)}`;
    const r = await fetch(reqUrl, { cache: "no-store" });
    const j = await r.json();
    if (!j || !j.ok) {
      if (String(j?.error || "").includes("通行碼")) savePin("");
      throw new Error(j?.error || "讀取雲端資料失敗");
    }
    return j.records || [];
  }

  async function fetchCommunityModel() {
    if (!isCloudEnabled()) return {ok:false,reason:"目前為本機模式"};
    const url = getGasUrl();
    const r = await fetch(`${url}${url.includes("?") ? "&" : "?"}action=community_model`, {cache:"no-store"});
    const data = await r.json();
    // 原樣帶出 typing；舊服務缺欄位時保留 undefined，由畫面顯示尚未更新。
    return data?.ok ? data : {ok:false,reason:"雲端共同模型服務尚未啟用"};
  }

  // 請雲端的 AI 只看字面讀一句話（沿用「直接問 AI」那條路，不帶打字節奏）。
  // 不丟錯：回傳 {ok:true, top, probs, cues} 或 {ok:false, reason}；逾時也算失敗。
  async function readTextEmotion(text, timeoutMs = 12000) {
    const labels = ["真心開心", "平靜自然", "冷淡嘲諷", "激動生氣", "放棄委屈"];
    if (!isCloudEnabled()) return {ok:false, reason:"目前沒有連到雲端"};
    try {
      const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs);
      let j;
      try {
        const r = await fetch(getGasUrl(), {method:"POST", headers:{"Content-Type":"text/plain;charset=utf-8"}, signal:ctrl.signal,
          body:JSON.stringify({action:"direct_ai", kind:"typing", text:String(text || "").slice(0, 300)})});
        j = await r.json();
      } finally { clearTimeout(timer); }
      if (!j?.ok || !j.result?.emotions) return {ok:false, reason:j?.code === "off" ? "老師目前沒有開雲端 AI" : j?.error || "雲端 AI 沒有回應"};
      const probs = Object.fromEntries(labels.map(k => [k, Math.max(0, Math.round(Number(j.result.emotions[k]) || 0))]));
      const guess = labels.includes(j.result.literal_guess) ? j.result.literal_guess : labels.slice().sort((x, y) => probs[y] - probs[x])[0];
      const cues = (Array.isArray(j.result.cues) ? j.result.cues : []).map(c => String(c).slice(0, 80)).slice(0, 3);
      return {ok:true, top:guess, probs, cues};
    } catch (e) {
      return {ok:false, reason:e?.name === "AbortError" ? "雲端 AI 等太久沒有回應" : "連不到雲端 AI"};
    }
  }

  // 管理者動作：通行碼錯誤時清掉已存的通行碼，下次會再問一次。
  async function adminCommunityCall(query, pin = "") {
    const url = getGasUrl();
    if (!url) throw new Error("尚未設定課堂雲端收集網址（Apps Script URL）。");
    const usePin = pin || await ensureAdminPin(false);
    if (!usePin) throw new Error("已取消輸入通行碼。");
    const r = await fetch(`${url}${url.includes("?") ? "&" : "?"}${query}&pin=${encodeURIComponent(usePin)}`, { cache: "no-store" });
    const j = await r.json();
    if (!j || !j.ok) {
      if (String(j?.error || "").includes("通行碼")) savePin("");
      throw new Error(/Unknown action/.test(j?.error || "") ? "雲端服務還沒更新，暫時不能選範圍或立即重算" : j?.error || "雲端沒有回應");
    }
    return j;
  }
  // 列出有哪些課程代碼（只有人數與筆數）。
  const fetchCommunityScopes = pin => adminCommunityCall("action=community_scopes", pin);
  // 把共同模型範圍改成全部（空字串）或某個課程代碼；對所有人生效，回傳重算後的共同模型。
  const setCommunityScope = (classCode, pin) => adminCommunityCall(`action=set_community_scope&classCode=${encodeURIComponent(classCode || "")}`, pin);
  // 不改範圍，照現在試算表的資料立即重算。
  const rebuildCommunity = pin => adminCommunityCall("action=rebuild_community", pin);

  async function fetchDriveAudioUrl(fileId, pin = "") {
    if (!fileId) return null;
    if (audioCache.has(fileId)) return audioCache.get(fileId);
    const url = getGasUrl();
    if (!url) return null;
    const usePin = pin || await ensureAdminPin(false);
    if (!usePin) return null;
    const sep = url.includes("?") ? "&" : "?";
    const reqUrl = `${url}${sep}action=audio&fileId=${encodeURIComponent(fileId)}&pin=${encodeURIComponent(usePin)}`;
    const r = await fetch(reqUrl, { cache: "no-store" });
    const j = await r.json();
    if (!j || !j.ok || !j.b64) return null;
    const bin = atob(j.b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: j.mime || "audio/wav" }));
    audioCache.set(fileId, blobUrl);
    return blobUrl;
  }

  function buildStudentShareUrl() {
    const base = location.origin + location.pathname;
    const params = new URLSearchParams();
    const gas = getGasUrl();
    const defGas = (cfgDefaults().DEFAULT_GAS_URL || "").trim();
    const room = getClassCode();
    const defRoom = (cfgDefaults().DEFAULT_CLASS_CODE || "課堂實測").trim();
    if (gas && gas !== defGas) params.set("gas", gas);
    if (room && room !== defRoom) params.set("room", room);
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  }

  function mountHeaderCloudUI(opts = {}) {
    // 頁面上寫死的課堂標籤（預設「課堂實測」）換成現在真正在用的課堂代碼。
    document.querySelectorAll("[data-cloud-room-label]").forEach(el => { el.textContent = getClassCode(); });
    const header = document.querySelector("header.top");
    if (!header || document.getElementById("cloudPill")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "cloudPill";
    btn.className = "cloud-pill";
    btn.title = "設定課堂代碼、Google 試算表／雲端硬碟收集與複製測試者連結";

    const roleBar = header.querySelector(".role-bar");
    const branchPill = header.querySelector(".branch-pill");
    if (roleBar) header.insertBefore(btn, roleBar);
    else if (branchPill) header.insertBefore(btn, branchPill);
    else header.appendChild(btn);

    const sheetUrl = cfgDefaults().SPREADSHEET_URL || "";
    const backdrop = document.createElement("div");
    backdrop.id = "cloudModalBackdrop";
    backdrop.className = "cloud-modal-backdrop";
    backdrop.hidden = true;
    backdrop.innerHTML = `
      <div class="cloud-modal" role="dialog" aria-modal="true" aria-labelledby="cloudModalTitle">
        <h3>
          <span>☁️ 課堂雲端收集（試算表 ＋ 雲端硬碟）</span>
          <button type="button" class="btn btn-sm" id="closeCloudModalBtn">關閉</button>
        </h3>
        <div class="voice-req-banner">
          🎙️ 實測需要收集每位測試者的聲音檔（.wav）、打字毫秒節奏與拉桿調整數據；送出後會自動存入遠端的共同數據庫（Google 雲端硬碟資料夾與試算表）。
        </div>
        <div class="cloud-field">
          <label for="cloudRoomInp">課堂代碼（同一場次的測試者填相同代碼，方便區分場次）</label>
          <input type="text" id="cloudRoomInp" maxlength="24" value="${esc(getClassCode())}" placeholder="例如：1127-A班">
        </div>
        <div class="cloud-field">
          <label for="cloudGasInp">Apps Script 收集網址（部署一次後貼上，可產生所有測試者自動連線的網址）</label>
          <input type="url" id="cloudGasInp" value="${esc(getGasUrl())}" placeholder="https://script.google.com/macros/s/.../exec">
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn btn-primary btn-sm" id="saveTestCloudBtn">儲存並測試連線</button>
          <button type="button" class="btn btn-sm" id="copyStudentLinkBtn">📋 複製測試者專屬連結</button>
          ${sheetUrl ? `<a class="btn btn-sm" href="${esc(sheetUrl)}" target="_blank" rel="noopener">打開課堂試算表 ↗</a>` : ""}
        </div>
        <div id="cloudModalMsg" class="note" style="font-size:12.5px"></div>
        <details class="more-fold">
          <summary>尚未部署 Apps Script？點看 3 步快速設定</summary>
          <div class="fold-body" style="font-size:12.5px;line-height:1.55">
            1. 打開專案試算表 → 上方選單點「擴充功能」→「Apps Script」。<br>
            2. 清空原有程式，貼入資料夾內的 <code>雲端收集器_AppsScript.gs</code> 全文並儲存。<br>
            3. 點右上「部署」→「新增部署作業」→ 選「網頁應用程式」（執行身分：<b>我</b>、存取權：<b>所有人</b>），複製 <code>.../exec</code> 網址貼回上方即可！
          </div>
        </details>
      </div>`;
    backdrop.innerHTML = voiceAddress(backdrop.innerHTML, opts);
    document.body.appendChild(backdrop);

    const openModal = () => {
      document.getElementById("cloudRoomInp").value = getClassCode();
      document.getElementById("cloudGasInp").value = getGasUrl();
      document.getElementById("cloudModalMsg").textContent = "";
      backdrop.hidden = false;
    };
    const closeModal = () => { backdrop.hidden = true; };

    btn.onclick = openModal;
    document.getElementById("closeCloudModalBtn").onclick = closeModal;
    backdrop.onclick = e => { if (e.target === backdrop) closeModal(); };

    document.getElementById("saveTestCloudBtn").onclick = async () => {
      const room = setClassCode(document.getElementById("cloudRoomInp").value);
      const rawGas = document.getElementById("cloudGasInp").value.trim();
      setGasUrl(rawGas);
      const gas = getGasUrl();
      document.getElementById("cloudGasInp").value = gas;
      if (typeof opts.onConfigChanged === "function") opts.onConfigChanged({ room, gas });
      const msgEl = document.getElementById("cloudModalMsg");
      if (!gas) {
        statusMode = "idle";
        syncStatusPill();
        msgEl.style.color = "var(--mute)";
        msgEl.textContent = "已切換為本機模式（不傳送至雲端）。";
        return;
      }
      msgEl.style.color = "var(--accent)";
      msgEl.textContent = "正在測試與 Google Apps Script 連線…";
      try {
        const res = await sendPostToGas({ action: "ping" });
        statusMode = "ok";
        syncStatusPill();
        msgEl.style.color = "var(--ok)";
        msgEl.textContent = `✓ 連線成功！（課堂「${room}」，試算表已就緒）現在可複製測試者專屬連結發給所有測試者！`;
      } catch (err) {
        statusMode = "warn";
        syncStatusPill();
        msgEl.style.color = "var(--bad)";
        msgEl.textContent = `連線失敗：${err.message}（請確認 Apps Script 已部署為「誰可以存取：所有人」）`;
      }
    };

    document.getElementById("copyStudentLinkBtn").onclick = async () => {
      setClassCode(document.getElementById("cloudRoomInp").value);
      const g = document.getElementById("cloudGasInp").value.trim();
      if (g) setGasUrl(g);
      const link = buildStudentShareUrl();
      const msgEl = document.getElementById("cloudModalMsg");
      try {
        await navigator.clipboard.writeText(link);
        msgEl.style.color = "var(--ok)";
        msgEl.textContent = `✓ 已複製測試者專屬連結！所有測試者點開即自動連到「${getClassCode()}」`;
      } catch (e) {
        prompt(voiceAddress("請複製以下課堂連結發給同學：", opts), link);
      }
    };

    syncStatusPill();
  }

  window.ClassroomCloud = {
    getGasUrl,
    setGasUrl,
    getClassCode,
    setClassCode,
    getSharedWho,
    setSharedWho,
    bumpWhoRound,
    nextRoundLabel,
    assignNewPersonWho,
    isCloudEnabled,
    uploadRecord,
    getPendingUids,
    isDemoRecord,
    demoNote,
    uploadState,
    getUploadState: uid => uploadStates.get(uid),
    ensureAdminPin,
    // 只回答這個分頁是不是已經輸入過通行碼，不回傳通行碼本身、也不會跳出輸入框。
    hasAdminPin: () => Boolean(getSavedPin()),
    pullClassRecords,
    fetchCommunityModel,
    readTextEmotion,
    fetchCommunityScopes,
    setCommunityScope,
    rebuildCommunity,
    fetchDriveAudioUrl,
    buildStudentShareUrl,
    mountHeaderCloudUI,
    syncStatusPill
  };
})();

// 狀態列只讀三站的既有本機資料；換人入口仍呼叫各頁既有按鈕。
if (typeof window !== "undefined") window.RoundProgressUI = (() => {
  const stations = [
    {key:'prosody', number:'①', name:'聲音校準室', href:'語調情緒解析室.html', storage:'voice-prosody-lab-v1'},
    {key:'voice', number:'②', name:'話中有話', href:'index.html', storage:'voice-chat-student-v31'},
    {key:'typing', number:'③', name:'打字節奏站', href:'打字語氣測試.html', storage:'keystroke-emotion-lab-v2'}
  ];
  let options, revision = 0;
  function read(key) {
    try { const rows = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(rows) ? rows : []; }
    catch(e) { return []; }
  }
  async function refresh() {
    if (!options) return;
    const current = ++revision;
    const who = options.who();
    const identity = VoiceCore.sampleIdentity(who);
    const data = Object.fromEntries(stations.map(s => [s.key,read(s.storage)]));
    const pendingUids = await ClassroomCloud.getPendingUids();
    if (current !== revision) return;
    const progress = RoundProgress.summarize({...data, ...identity, pendingUids});
    const count = stations.reduce((n,s) => n + progress[s.key].pending, 0);
    const delivery = !ClassroomCloud.isCloudEnabled() ? '只存在這台裝置' : count ? `${count} 筆還沒送到雲端` : '都已送到雲端';
    // 頁面自己的標示出錯時，不能連進度列都停在舊數字。
    try { options.onProgress?.(progress); } catch (e) { console.error(e); }
    const host = document.getElementById('roundProgress');
    if (!host) return;
    // 保留 details 的展開狀態與焦點，不因每次送達事件重建容器。
    host.querySelector('summary').textContent = `這一輪做到哪｜${who.replace(/#R\d+$/i,'')}・第 ${identity.roundNo} 輪｜${stations.map(s => `${s.number} ${progress[s.key].done}/${progress[s.key].total}`).join(' ')}｜${delivery}`;
    host.querySelector('[data-round-stations]').innerHTML = stations.map(s => {
      const p = progress[s.key];
      const title = `${s.number} ${s.name}`;
      return `<p>${s.key === options.station ? `<strong>${title}</strong>` : `<a href="${s.href}">${title}</a>`} ${p.done}/${p.total}｜${p.missing.length ? `還缺：${p.missing.map(esc).join('、')}` : '已做完'}${p.pending ? `｜${p.pending} 筆還沒送到雲端` : ''}</p>`;
    }).join('');
  }
  function mount(config) {
    options = config;
    const host = document.getElementById('roundProgress');
    if (!host) return;
    host.innerHTML = '<summary>這一輪做到哪</summary><div data-round-stations></div><p>不是你？請按「換人」，換人後會重新開始一輪。<button type="button" class="btn btn-sm" data-round-change>換人</button></p>';
    host.querySelector('[data-round-change]').onclick = () => { config.changePerson(); refresh(); };
    window.addEventListener('classroom-upload-state', refresh);
    window.addEventListener('storage', refresh);
    refresh();
  }
  return {mount, refresh};
})();
