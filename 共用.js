// 共用工具：線條圖示、DOM 輔助、常駐免重複授權麥克風引擎、錄音前處理、個人音準基準
const ICON_PATHS = {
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
const icon = name => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[name] || ""}</svg>`;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
document.addEventListener("DOMContentLoaded", () =>
  document.querySelectorAll("[data-ic]").forEach(el => el.outerHTML = icon(el.dataset.ic)));

// ===== 共用語音核心：常駐免重複授權麥克風 ＋ 專業音訊前處理 ＋ 個人音準基準 =====
(function () {
  const CAL_PROFILE_KEY = "voice-cal-profile-v1";
  const CAL_WAV_KEY = "voice-cal-wav-v1";

  let warmStream = null;
  let warmPromise = null;
  let permState = "unknown";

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
      throw new Error("目前瀏覽器未開放麥克風，請用 http://localhost:8770 開啟或直接上傳音訊檔。");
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
        if (st === "granted" && !hasLiveWarmStream()) {
          try {
            await getWarmMicStream();
            pauseWarmMic();
          } catch (e) {}
        }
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
    let sumSq = 0, rawPeak = 0;
    const hop = Math.max(1, Math.floor(sr * 0.02));
    const win = Math.max(2, Math.floor(sr * 0.04));
    const rmsArr = [];
    for (let i = 0; i < n; i++) {
      const a = Math.abs(raw[i]);
      if (a > rawPeak) rawPeak = a;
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
      rawMetrics: { rawMeanDb, rawPeakDb, rawMaxRms: +rawMaxRms.toFixed(3), crestDb }
    };
  }

  function getVoiceBaseline(who) {
    const key = (who || "default").trim() || "default";
    let profile = null;
    try {
      const map = JSON.parse(localStorage.getItem(CAL_PROFILE_KEY) || "{}");
      profile = map[key] || null;
    } catch (e) {}
    if (!profile) return null;
    let refWav16kB64 = null;
    try {
      const wmap = JSON.parse(sessionStorage.getItem(CAL_WAV_KEY) || "{}");
      refWav16kB64 = wmap[key] || null;
    } catch (e) {}
    return { ...profile, refWav16kB64 };
  }

  function saveVoiceBaseline(who, acMetrics, refWav16kB64) {
    const key = (who || "default").trim() || "default";
    const profile = {
      who: key,
      meanF0: acMetrics.meanF0 || 0,
      semitones: acMetrics.semitones || 0,
      rawMeanDb: acMetrics.rawMeanDb ?? acMetrics.meanDb ?? -20,
      sylPerSec: acMetrics.sylPerSec || 3.5,
      updatedAt: new Date().toISOString()
    };
    try {
      const map = JSON.parse(localStorage.getItem(CAL_PROFILE_KEY) || "{}");
      map[key] = profile;
      localStorage.setItem(CAL_PROFILE_KEY, JSON.stringify(map));
    } catch (e) {}
    if (refWav16kB64 && refWav16kB64.length < 280000) {
      try {
        const wmap = JSON.parse(sessionStorage.getItem(CAL_WAV_KEY) || "{}");
        wmap[key] = refWav16kB64;
        sessionStorage.setItem(CAL_WAV_KEY, JSON.stringify(wmap));
      } catch (e) {}
    }
    return { ...profile, refWav16kB64 };
  }

  function clearVoiceBaseline(who) {
    const key = (who || "default").trim() || "default";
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

  window.VoiceCore = {
    autoUpgradeFileOrigin,
    getWarmMicStream,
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
    formatBaselineDelta
  };
})();
