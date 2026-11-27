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
  const DUAL_WEIGHT_KEY = "voice-dual-weight-v1";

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
        cleanText: "",
        lexSummary: "尚未取得明確字面語意（預設採中性基準）",
        probs: { "真心開心": 15, "平靜自然": 70, "冷淡嘲諷": 5, "激動生氣": 5, "放棄委屈": 5 }
      };
    }

    // 去除純語音記號，保留真正字面詞彙意義
    const clean = txt
      .replace(/[（(][^）)]*嘆氣[^）)]*[）)]/g, "")
      .replace(/[…\.～~]+/g, "")
      .replace(/^(喔|唉|呵)[，,\s]*/g, "")
      .trim();

    const posWords = ["幫了超大的忙", "幫了大忙", "超罩", "太罩", "太棒", "好棒", "超棒", "真輕鬆", "一點都不難", "超有信心", "算通了", "太好", "謝啦", "謝謝", "好啊快去", "壓軸", "加演", "開心", "驚喜", "讚", "哇", "耶", "哈哈"];
    const calmWords = ["沒關係", "還好", "還可以", "收到", "知道了", "先這樣", "我收尾", "我自己弄完", "我自己一個人弄完", "我自己熬夜改完", "你先去", "你去買", "慢慢逛", "確認一下", "看完而已"];
    const angWords = ["太扯", "太誇張", "亂七八糟", "煩死", "背不完", "整週消失", "怎麼又是", "為什麼每次", "還要去買", "三個小時了", "氣死", "火大", "離譜", "搞什麼"];
    const sadWords = ["死定了", "看不懂", "沒人在乎", "算了", "隨便", "熬夜", "心累", "委屈", "崩潰", "完蛋"];
    const ironyWords = ["居然又", "從頭到尾都是我", "不過才"];

    const countHits = arr => arr.reduce((acc, w) => acc + (clean.includes(w) ? 1 : 0), 0);
    const cPos = countHits(posWords);
    const cCalm = countHits(calmWords);
    const cAng = countHits(angWords);
    const cSad = countHits(sadWords);
    const cIrony = countHits(ironyWords);

    let probs;
    let lexSummary = "字面接近一般平靜日常陳述";
    if (mode === "emo10") {
      const p = {
        "喜悅興奮": 0, "真誠溫暖": 0, "平靜中性": 0, "冷淡敷衍": 0, "反諷嘲弄": 0,
        "憤怒激動": 0, "壓抑不滿": 0, "委屈難過": 0, "疲倦無奈": 0, "焦慮猶豫": 0
      };
      if (cAng > 0 && cAng >= cPos) {
        p["憤怒激動"] = 58 + Math.min(20, cAng * 6);
        p["壓抑不滿"] = 22;
        p["焦慮猶豫"] = 12;
        p["平靜中性"] = 8;
        lexSummary = "字面出現明顯抱怨與抗議詞彙，直接表達憤怒不滿";
      } else if (cSad >= 2 && cPos === 0) {
        p["焦慮猶豫"] = 36;
        p["委屈難過"] = 32;
        p["疲倦無奈"] = 24;
        p["平靜中性"] = 8;
        lexSummary = "字面出現無力、挫折或放棄詞彙，偏向委屈與焦慮";
      } else if (cPos > 0 && cIrony === 0) {
        p["喜悅興奮"] = 48 + Math.min(18, cPos * 5);
        p["真誠溫暖"] = 36;
        p["平靜中性"] = 16;
        lexSummary = "字面含正向稱讚或感謝詞彙，單看文字會以為很開心";
      } else if (cIrony > 0) {
        p["平靜中性"] = 34;
        p["壓抑不滿"] = 28;
        p["反諷嘲弄"] = 22;
        p["冷淡敷衍"] = 16;
        lexSummary = "字面夾帶轉折語氣副詞與現實反差，文字本身已略帶抱怨感";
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
      } else {
        p["平靜中性"] = 68;
        p["真誠溫暖"] = 20;
        p["冷淡敷衍"] = 12;
      }
      probs = normalizeProbMap(p, Object.keys(p), "平靜中性");
    } else {
      const p = { "真心開心": 0, "平靜自然": 0, "冷淡嘲諷": 0, "激動生氣": 0, "放棄委屈": 0 };
      if (cAng > 0 && cAng >= cPos) {
        p["激動生氣"] = 66 + Math.min(16, cAng * 5);
        p["放棄委屈"] = 16;
        p["冷淡嘲諷"] = 10;
        p["平靜自然"] = 8;
        lexSummary = "字面含抱怨與指責字眼，單看文字也呈現生氣抗議";
      } else if (cSad >= 2 && cPos === 0) {
        p["放棄委屈"] = 58 + Math.min(16, cSad * 5);
        p["平靜自然"] = 22;
        p["激動生氣"] = 12;
        p["冷淡嘲諷"] = 8;
        lexSummary = "字面含崩潰、算了或死定了等詞彙，明顯呈現無力委屈";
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
        lexSummary = "字面句構含轉折對比感，純文字已隱約透出不以為然";
      } else if (cCalm > 0) {
        p["平靜自然"] = 58;
        p["真心開心"] = 18;
        p["放棄委屈"] = cSad > 0 ? 16 : 12;
        p["冷淡嘲諷"] = 12;
        lexSummary = "字面寫『沒關係／還可以／先去』，純文字很容易解讀成平靜沒事";
      } else {
        p["平靜自然"] = 68;
        p["真心開心"] = 16;
        p["冷淡嘲諷"] = 8;
        p["放棄委屈"] = 8;
      }
      probs = normalizeProbMap(p, Object.keys(p), "平靜自然");
    }

    return { hasLexical: true, cleanText: clean, lexSummary, probs };
  }

  function blendDualTrack(opts) {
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

    const lexTopEmo = keys.slice().sort((a, b) => lex[b] - lex[a])[0];
    const vocTopEmo = keys.slice().sort((a, b) => voc[b] - voc[a])[0];

    // 偵測「文字正向/客套 × 聲音負向/冷淡/無力」反差衝突
    let conflictType = "none";
    let lexPraise = 0;
    if (mode === "emo5") {
      const lexPosCalm = lex["真心開心"] + lex["平靜自然"];
      const vocNeg = voc["冷淡嘲諷"] + voc["激動生氣"] + voc["放棄委屈"];
      if (hasLexical && lexPosCalm >= 52 && (vocNeg >= 44 || hintMismatch)) {
        if (voc["放棄委屈"] > voc["冷淡嘲諷"] && voc["放棄委屈"] >= 26) conflictType = "polite_hurt";
        else if (voc["激動生氣"] >= 38 && lex["真心開心"] < 35) conflictType = "suppressed_anger";
        else conflictType = "sarcasm";
      }
    } else {
      const lexPosCalm = lex["喜悅興奮"] + lex["真誠溫暖"] + lex["平靜中性"];
      lexPraise = lex["喜悅興奮"] + lex["真誠溫暖"];
      const vocCold = voc["反諷嘲弄"] + voc["冷淡敷衍"] + voc["壓抑不滿"];
      const vocHurt = voc["委屈難過"] + voc["疲倦無奈"] + voc["焦慮猶豫"];
      const vocNeg = vocCold + vocHurt + voc["憤怒激動"];
      if (hasLexical && lexPosCalm >= 52 && (vocNeg >= 44 || hintMismatch)) {
        conflictType = vocHurt > vocCold ? "polite_hurt" : "sarcasm";
      }
    }

    const raw = {};
    for (const k of keys) raw[k] = beta * lex[k] + alpha * voc[k];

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

    const probs = normalizeProbMap(raw, keys, fallbackKey);
    const sorted = keys.slice().sort((a, b) => probs[b] - probs[a]);
    const topEmo = sorted[0];
    const secondEmo = probs[sorted[1]] >= 12 ? sorted[1] : null;
    const mismatch = conflictType !== "none";
    const aware = mode === "emo5"
      ? (probs["冷淡嘲諷"] + probs["激動生氣"] + probs["放棄委屈"]) >= 45 || (topEmo !== "真心開心" && topEmo !== "平靜自然")
      : (probs["反諷嘲弄"] + probs["冷淡敷衍"] + probs["憤怒激動"] + probs["壓抑不滿"] + probs["委屈難過"] + probs["疲倦無奈"]) >= 45;

    let explain = "";
    let explainTone = "normal";
    if (w <= 15) {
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
    formatBaselineDelta,
    getDualWeight,
    saveDualWeight,
    rangeTrackStyle,
    normalizeProbMap,
    analyzeChineseLexical,
    blendDualTrack
  };
})();
