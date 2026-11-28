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
    const clean = txt
      .replace(/[（(][^）)]*嘆氣[^）)]*[）)]/g, "")
      .replace(/[…\.～~]+/g, "")
      .replace(/^(喔|唉|呵)[，,\s]*/g, "")
      .trim();

    const negPrefixRe = /(?:一點也不|一點都不|根本不|完全不|才不|並不|不太|不是很|沒那麼|沒很|不算|不怎麼|不夠|哪有|怎麼可能|才沒|不|沒|別)(?:太|很|夠|算|怎麼)?$/;
    const hasNegBefore = word => {
      const idx = clean.indexOf(word);
      if (idx <= 0) return false;
      const prev = clean.slice(Math.max(0, idx - 6), idx).replace(/[，,\s]/g, "");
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
      if (!clean.includes(w)) continue;
      if (hasNegBefore(w)) cNegatedPos++;
      else cPos++;
    }
    for (const w of greetWords) { if (clean.includes(w)) cGreet++; }
    for (const w of negFlippable) {
      if (clean.includes(w) && hasNegBefore(w)) {
        // 如「一點都不難」「沒問題」「不用擔心」「不生氣」
        cCalm++;
        if (w === "難" || w === "問題") cPos++;
      }
    }
    for (const w of calmWords) { if (clean.includes(w)) cCalm++; }
    for (const w of angWords) { if (clean.includes(w) && !hasNegBefore(w)) cAng++; }
    for (const w of sadWords) { if (clean.includes(w) && !hasNegBefore(w)) cSad++; }
    for (const w of anxWords) { if (clean.includes(w) && !hasNegBefore(w)) cAnx++; }
    for (const w of ironyWords) { if (clean.includes(w)) cIrony++; }

    let probs;
    let lexSummary = "字面接近一般平靜日常陳述";
    if (mode === "emo10") {
      const p = {
        "喜悅興奮": 0, "真誠溫暖": 0, "平靜中性": 0, "冷淡敷衍": 0, "反諷嘲弄": 0,
        "憤怒激動": 0, "壓抑不滿": 0, "委屈難過": 0, "疲倦無奈": 0, "焦慮猶豫": 0
      };
      if (cNegatedPos > 0 && cPos === 0) {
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
      if (cNegatedPos > 0 && cPos === 0) {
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

    const matchedKeyword = (cPos + cGreet + cCalm + cAng + cSad + cAnx + cIrony + cNegatedPos) > 0;
    return { hasLexical: true, matchedKeyword, cleanText: clean, lexSummary, probs };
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
      if (hasLexical && lexPosCalm >= 52 && ((vocTopEmo !== "真心開心" && vocTopEmo !== "平靜自然" && vocNeg >= 48) || hintMismatch)) {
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
      if (hasLexical && lexPosCalm >= 52 && ((vocTopEmo !== "喜悅興奮" && vocTopEmo !== "真誠溫暖" && vocTopEmo !== "平靜中性" && vocNeg >= 48) || hintMismatch)) {
        conflictType = vocHurt > vocCold ? "polite_hurt" : "sarcasm";
      }
    }

    const raw = {};
    if (!hasLexical) {
      // 未取得逐字文字前（例如免金鑰實錄／上傳），不混入「平靜中性 70%」假文字先驗，100% 呈現聲波真實情緒分布
      for (const k of keys) raw[k] = voc[k];
    } else {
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
    let refWav16kB64 = null;
    try {
      const wmap = JSON.parse(sessionStorage.getItem(CAL_WAV_KEY) || "{}");
      refWav16kB64 = wmap[key] || null;
    } catch (e) {}
    return { ...profile, refWav16kB64 };
  }

  function saveVoiceBaseline(who, acMetrics, refWav16kB64) {
    const key = baseWhoKey(who);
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
    const alpha1k = 1 / (1 + (2 * Math.PI * 1000) / sr);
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

  function scoreContinuousProsody(ac, opts = {}) {
    const baseline = opts.baseline || null;
    const isPreset = Boolean(opts.isPreset);
    const who = opts.who || "default";
    const delta = baseline ? formatBaselineDelta(ac, baseline) : null;

    if (!isPreset && opts.recordSample !== false) recordRollingSample(who, ac);
    const hist = isPreset ? [] : getRollingSamples(who);

    const curF0 = ac.meanF0 || 165;
    const curDb = ac.rawMeanDb ?? ac.meanDb ?? (isPreset ? -22 : -24);

    // 1. 決定音高參考中心（校準優先 → 同音域預設＋低分位自我適應，防止連續激動／開心樣本把平靜基準拉偏）
    const f0Vals = hist.map(x => x.f0).filter(v => v > 50).sort((a, b) => a - b);
    const f0LowAnchor = f0Vals.length ? f0Vals[Math.floor((f0Vals.length - 1) * 0.2)] : curF0;
    let bandPriorF0 = (f0LowAnchor < 152 && curF0 < 168) ? 110 : (f0LowAnchor <= 185 && curF0 <= 195) ? 165 : 205;
    if (isPreset) bandPriorF0 = curF0 >= 218 || (ac.rawMeanDb >= -19.0 && curF0 >= 200) ? 215 : 196;
    let refF0 = bandPriorF0;
    if (baseline?.meanF0 > 50) {
      refF0 = baseline.meanF0;
    } else if (!isPreset && f0Vals.length >= 2) {
      const cappedLow = bandPriorF0 === 110 ? Math.min(115, Math.max(98, f0LowAnchor)) : f0LowAnchor;
      refF0 = Math.round(bandPriorF0 * 0.6 + cappedLow * 0.4);
    }

    // 2. 決定音量參考中心（區分 24kHz 示範音檔雙聲線 vs. 免 AGC 筆電真人麥克風）
    const dbVals = hist.map(x => x.db).filter(v => Number.isFinite(v)).sort((a, b) => a - b);
    let refDb = isPreset ? (curF0 < 205 && curDb < -20.5 ? -21.8 : -18.5) : -25.4;
    if (baseline?.rawMeanDb != null) {
      refDb = baseline.rawMeanDb;
    } else if (!isPreset && dbVals.length >= 2) {
      const dbP30 = dbVals[Math.floor((dbVals.length - 1) * 0.3)];
      const clamped = Math.max(-27.2, Math.min(-23.8, dbP30));
      refDb = +(-25.4 * 0.65 + clamped * 0.35).toFixed(1);
    }

    const spanSt = ac.semitones || 0;
    const f0RelSt = +(12 * Math.log2(Math.max(60, curF0) / Math.max(60, refF0))).toFixed(2);
    const tailSt = (ac.tailSt != null)
      ? ac.tailSt
      : (curF0 > 50 && ac.tailDeltaHz != null
        ? +(12 * Math.log2(Math.max(45, curF0 + ac.tailDeltaHz * 0.68) / Math.max(45, curF0 - ac.tailDeltaHz * 0.32))).toFixed(2)
        : 0);
    const dbRel = +(curDb - refDb).toFixed(1);
    const crest = ac.crestDb ?? ((ac.peakDb != null && curDb != null) ? +(ac.peakDb - curDb).toFixed(1) : (isPreset ? 14.5 : 16.5));
    const hfRef = isPreset ? -35.8 : -39.4;
    const hfShift = ac.hfTiltDb != null ? +(ac.hfTiltDb - hfRef).toFixed(1) : 0;
    const pauseCount = ac.pauseCount ?? ac.pauses ?? 0;
    const microPauses = ac.microPauseCount || 0;
    const effPauses = +(pauseCount + 0.65 * microPauses).toFixed(2);
    const longestPauseMs = ac.longestPauseMs || 0;
    const pauseRatioPct = ac.pauseRatioPct || 0;
    const archSt = ac.archSt || 0;
    const speechSec = ac.speechSpanSec ?? ac.dur ?? 2.5;
    const sylRate = ac.sylPerSec || (isPreset ? 4.0 : 4.5);
    const isLowBand = refF0 < 152;
    const tailLabel = ac.tailLabel || (tailSt >= 1.15 ? "上揚 ↗" : tailSt <= -1.15 ? "下沉 ↘" : "平穩 →");

    const pos = x => Math.max(0, x);
    const sig = (x, mid, k) => 1 / (1 + Math.exp(-k * (x - mid)));

    let calmScore, sarcasmRaw, coldRaw, suppressedRaw, angryRaw, wearyRaw, sadRaw, happyRaw, warmRaw, anxiousRaw;

    if (isPreset) {
      // 保留示範音檔（24kHz 雙聲線）已驗證達標之評分曲線
      const hfShiftPreset = ac.hfTiltDb != null ? +(ac.hfTiltDb + 23.0).toFixed(1) : 0;
      const excessPause = pos(effPauses - 2.0);
      const devSq = (f0RelSt / 1.55) ** 2 + ((spanSt - 8.8) / 2.4) ** 2
        + ((tailSt + 0.5) / 2.2) ** 2 + (dbRel / 1.8) ** 2 + (excessPause / 1.0) ** 2;
      calmScore = 54 * Math.exp(-0.58 * devSq);

      const dramaticArc = (spanSt >= 9.5 && tailSt <= -2.7)
        ? (pos(spanSt - 8.2) * 1.15 + pos(-tailSt - 2.2) * 1.45 + pos(archSt - 4.2) * 0.45)
        : 0;
      const pauseSarcasm = (pauseCount >= 3 ? 2.6 + (pauseCount - 3) * 0.9 : 0)
        + (pauseCount >= 2 && speechSec >= 6.5 ? 2.1 : 0)
        + pos(speechSec - 5.2) * 0.55;
      const notQuietOrHappy = (curDb > -23.4 ? 1 : 0.28) * (tailSt < 0.8 ? 1 : 0.45);
      sarcasmRaw = Math.max(14 * dramaticArc, 15 * pauseSarcasm * notQuietOrHappy);

      const flatPitch = pos(6.8 - spanSt) * 1.45;
      const coldDetached = (effPauses >= 0.8 ? 1.45 : 0.35) + pos(0.3 - tailSt) * 0.55 + pos(-hfShiftPreset) * 0.35;
      coldRaw = (8.5 * flatPitch + 10 * coldDetached * sig(7.0 - spanSt, 0, 1.4)) * (curDb > -23.4 ? 1 : 0.45);

      suppressedRaw = (curDb > refDb + 1.0 && tailSt <= -2.0 && curDb < -17.5 ? 18 : 0);

      const angryDbGate = pos(dbRel - 2.2);
      const loudDrive = angryDbGate * 2.4 + pos(hfShiftPreset - 1.4) * 1.3 + pos((ac.rawMaxRms || 0) - 0.30) * 55;
      const fastTense = pos(sylRate - 4.8) * 0.6 + pos(crest - 16.0) * 0.8;
      angryRaw = (11 * loudDrive + 5 * fastTense * sig(dbRel, 2.0, 1.6)) * (pauseCount <= 1 ? 1 : 0.35);

      const lowEnergy = pos(-dbRel - 2.0) * 1.6 + pos(-23.3 - curDb) * 1.7;
      const hurtSignal = lowEnergy * (1.0 + 0.4 * pauseCount + 0.35 * pos(-tailSt - 0.5) + 0.3 * pos(6.2 - spanSt));
      wearyRaw = (lowEnergy > 0.5 || (curDb <= -23.3 && pauseCount >= 2)) ? 14 * hurtSignal : 0;
      sadRaw = (lowEnergy > 0.7 || (curDb <= -23.3 && pauseCount >= 2 && tailSt < -1.0)) ? 11 * hurtSignal * (0.65 + 0.35 * pos(-tailSt)) : 0;

      const pitchLift = pos(f0RelSt - (isLowBand ? 1.0 : 0.7)) * 1.65;
      const brightFlow = (tailSt >= -2.1 ? 1 : 0.25) * (pauseCount <= 1 ? 1 : 0.55);
      happyRaw = 15 * (pitchLift + pos(spanSt - 6.8) * 0.5 + pos(hfShiftPreset - 0.3) * 0.5 + pos(sylRate - 4.5) * 0.35)
        * brightFlow * (dbRel >= -1.8 ? 1 : 0.3) * sig(f0RelSt + pos(dbRel) * 0.4, isLowBand ? 1.4 : 1.0, 1.5);
      warmRaw = 16 * Math.exp(-0.4 * ((f0RelSt - 0.7) ** 2 + (spanSt - 8.2) ** 2))
        * (tailSt >= -1.4 ? 1 : 0.35) * (pauseCount <= 1 ? 1 : 0.35) * (dbRel >= -1.5 ? 1 : 0.35);

      const jitterPause = pos(effPauses - 2.5) * 1.8 + pos((ac.f0StdSt || 0) - 2.6) * 1.4;
      anxiousRaw = jitterPause > 0.8 ? 9 * jitterPause : 0;
    } else {
      // 3. 真人筆電無 AGC 麥克風（針對 48kHz hfTilt -39.4dB 與國語句尾微降校正）
      const excessPause = pos(effPauses - 1.6) + (longestPauseMs >= 580 ? 0.8 : 0);
      const devSq = (f0RelSt / 1.45) ** 2 + ((spanSt - 5.8) / 2.2) ** 2
        + (pos(-tailSt - 2.3) / 1.4) ** 2 + (pos(tailSt - 1.5) / 1.6) ** 2
        + (pos(Math.abs(dbRel) - 1.8) / 1.6) ** 2 + (excessPause / 1.1) ** 2;
      calmScore = 56 * Math.exp(-0.55 * devSq);

      const hasDraggedPause = (pauseCount >= 2 && (longestPauseMs >= 560 || pauseRatioPct >= 23));
      const isCoolOrDropping = (hfShift <= 0.25 || curDb <= refDb + 1.2 || tailSt <= -2.2);
      const dramaticArc = (spanSt >= 9.5 && tailSt <= -2.7)
        ? (pos(spanSt - 8.2) * 1.2 + pos(-tailSt - 2.2) * 1.45 + pos(archSt - 4.2) * 0.45)
        : (hasDraggedPause && archSt >= 7.2 && tailSt <= -1.4 && isCoolOrDropping)
          ? (1.6 + pos(archSt - 6.8) * 0.55 + pos(-tailSt - 1.0) * 0.65 + (longestPauseMs >= 600 ? 0.8 : 0))
          : 0;
      const pauseSarcasm = (hasDraggedPause && isCoolOrDropping && !(hfShift >= 0.65 && dbRel >= 1.8 && tailSt > -1.3))
        ? (2.1 + pos(pauseCount - 2) * 0.6 + (longestPauseMs >= 620 ? 0.6 : 0) + pos(-tailSt - 1.2) * 0.5)
        : (effPauses >= 1.2 && spanSt <= 5.4 && dbRel > -2.0 ? 1.4 : 0);
      const notWhisper = curDb > -27.8 ? 1 : 0.3;
      sarcasmRaw = Math.max(14 * dramaticArc, 14.5 * pauseSarcasm) * notWhisper;

      const flatPitch = pos(5.2 - spanSt) * 1.4;
      const coldDetached = (effPauses >= 1.0 && tailSt <= -1.2 ? 1.2 : 0.25) + pos(-tailSt - 0.8) * 0.45 + pos(-hfShift - 0.3) * 0.35;
      coldRaw = (8.0 * flatPitch + 9.0 * coldDetached * sig(5.3 - spanSt, 0, 1.6)) * (curDb > -27.8 && dbRel > -1.2 ? 1 : 0.35);

      const pitchLift = pos(f0RelSt - (isLowBand ? 1.15 : 0.75)) * 1.85;
      const brightBonus = pos(hfShift - 0.4) * 1.15 + pos(dbRel - 1.2) * 0.45;
      const notColdSarcasm = (hasDraggedPause && hfShift <= 0.1 && curDb <= refDb + 1.0) ? 0.22
        : (tailSt <= -3.0 && pauseCount >= 2) ? 0.25 : 1.0;
      happyRaw = 16 * (pitchLift + pos(spanSt - 6.2) * 0.55 + brightBonus + pos(sylRate - 5.2) * 0.4)
        * notColdSarcasm * (curDb >= -26.8 ? 1 : 0.35) * sig(f0RelSt - (isLowBand ? 1.1 : 0.75), 0, 1.8);

      warmRaw = 15 * Math.exp(-0.42 * ((f0RelSt - 1.1) ** 2 + ((spanSt - 6.8) / 1.8) ** 2))
        * (tailSt >= -2.4 ? 1 : 0.4) * (!hasDraggedPause ? 1 : 0.45) * (curDb >= -26.6 ? 1 : 0.4);

      const cheerGuard = (f0RelSt >= 1.9 && spanSt >= 6.2 && sylRate >= 5.2 && tailSt > -2.8) ? 0.22 : 1.0;
      const hardDown = pos(-tailSt - 1.5) * 1.1;
      const vocalPunch = pos(dbRel - 2.2) * 1.05 + pos(crest - 18.2) * 0.85 + pos(hfShift - 1.1) * 0.6;
      suppressedRaw = (spanSt <= 8.2 && pauseCount <= 1 && f0RelSt < 2.1)
        ? (11 * hardDown * (0.45 + 0.55 * sig(vocalPunch, 0.9, 1.5)) + 6.5 * vocalPunch) * cheerGuard
        : 0;

      const angryDbGate = pos(dbRel - 2.6);
      const loudDrive = angryDbGate * 2.3 + pos(hfShift - 1.5) * 1.2 + pos((ac.rawMaxRms || 0) - 0.30) * 45;
      const fastTense = pos(sylRate - 5.0) * 0.5 + pos(crest - 18.5) * 0.7;
      angryRaw = (11 * loudDrive + 5 * fastTense * sig(dbRel, 2.5, 1.6)) * (pauseCount <= 1 ? 1 : 0.35) * cheerGuard;

      const lowEnergy = pos(-27.4 - curDb) * 2.2 + (f0RelSt <= 0.6 && tailSt <= -1.5 ? pos(-dbRel - 1.4) * 1.5 : 0);
      const pitchNotLifted = f0RelSt < 1.1 ? 1.0 : 0.12;
      const hurtSignal = lowEnergy * (1.0 + 0.35 * pauseCount + 0.45 * pos(-tailSt - 0.8) + 0.3 * pos(6.0 - spanSt)) * pitchNotLifted;
      wearyRaw = lowEnergy > 0.35 ? 15 * hurtSignal : 0;
      sadRaw = lowEnergy > 0.5 ? 12 * hurtSignal * (0.65 + 0.35 * pos(-tailSt - 0.5)) : 0;

      const jitterPause = pos(effPauses - 2.2) * 1.6 + pos((ac.f0StdSt || 0) - 3.3) * 1.3;
      anxiousRaw = jitterPause > 0.9 ? 8 * jitterPause : 0;
    }

    const raw10 = {
      "喜悅興奮": happyRaw,
      "真誠溫暖": warmRaw,
      "平靜中性": calmScore,
      "冷淡敷衍": coldRaw,
      "反諷嘲弄": sarcasmRaw,
      "憤怒激動": angryRaw,
      "壓抑不滿": suppressedRaw,
      "委屈難過": sadRaw,
      "疲倦無奈": wearyRaw,
      "焦慮猶豫": anxiousRaw
    };

    // 防稀釋溫度銳化：突出前 3～4 個有效情緒，微小雜訊歸零
    const entries = Object.entries(raw10).sort((a, b) => b[1] - a[1]);
    const topVal = Math.max(1e-3, entries[0][1]);
    const sharp10 = {};
    entries.forEach(([k, v], idx) => {
      sharp10[k] = (idx < 4 && v >= topVal * 0.16 && v >= 2.2) ? Math.pow(v, 1.35) : 0;
    });
    const emo10 = normalizeProbMap(sharp10, Object.keys(raw10), "平靜中性");
    const sorted10 = Object.keys(emo10).sort((a, b) => emo10[b] - emo10[a]);
    const top10 = sorted10[0];

    // 映射至語音對話頁 5 類心情（保持高一致度）
    const raw5 = {
      "真心開心": emo10["喜悅興奮"] + emo10["真誠溫暖"] * 0.65,
      "平靜自然": emo10["平靜中性"] + emo10["真誠溫暖"] * 0.35 + emo10["冷淡敷衍"] * 0.2,
      "冷淡嘲諷": emo10["反諷嘲弄"] + emo10["冷淡敷衍"] * 0.8 + emo10["壓抑不滿"] * 0.25,
      "激動生氣": emo10["憤怒激動"] + emo10["壓抑不滿"] * 0.75,
      "放棄委屈": emo10["委屈難過"] + emo10["疲倦無奈"] + emo10["焦慮猶豫"] * 0.6
    };
    const emo5 = normalizeProbMap(raw5, Object.keys(raw5), "平靜自然");

    // 動態心理四軸
    const clamp100 = v => Math.max(5, Math.min(98, Math.round(v)));
    const dimensions = {
      arousal: clamp100(42 + dbRel * 9 + (spanSt - 6) * 4.5 + pos(sylRate - 4.5) * 4 - pauseCount * 6),
      valence: clamp100(52 + (emo10["喜悅興奮"] + emo10["真誠溫暖"] - emo10["反諷嘲弄"] - emo10["憤怒激動"] - emo10["壓抑不滿"] - emo10["疲倦無奈"] - emo10["委屈難過"]) * 0.42),
      tension: clamp100(36 + pos(crest - 14) * 5 + pos(hfShift) * 6 + pos(dbRel) * 5 + pos(-tailSt) * 4),
      spontaneity: clamp100(78 - pauseCount * 8 - pos(spanSt - 9.5) * 3)
    };

    // 具體數據驅動之線索、結論與說明
    const cues = [];
    cues.push(`基頻 ${curF0}Hz（相較參考 ${f0RelSt >= 0 ? "+" : ""}${f0RelSt} 半音・跨度 ${spanSt} 半音）`);
    cues.push(`原始音量 ${curDb}dB（相對參考 ${dbRel >= 0 ? "+" : ""}${dbRel}dB・峰值比 ${crest}dB）`);
    cues.push(pauseCount > 0 || microPauses > 0
      ? `停頓 ${pauseCount} 次${microPauses ? `+${microPauses}微頓` : ""} · 句尾 ${tailLabel}`
      : `連續無顯著停頓 · 句尾 ${tailLabel}`);

    const toneDescMap = {
      "反諷嘲弄": spanSt >= 8 && tailSt <= -1.8
        ? `音高拉出 ${spanSt} 半音劇烈拱形後句尾下墜 (${tailSt} 半音)，呈現明顯反諷／反話轉折`
        : "刻意斷句停頓與尾音下沉交錯的冷嘲反諷語調",
      "冷淡敷衍": `音域壓縮單調 (僅 ${spanSt} 半音) 且偏冷頓挫，透出敷衍或拉開距離感`,
      "壓抑不滿": `音量重音出力 (${curDb}dB / 峰值比 ${crest}dB) 搭配句尾下壓 (${tailSt} 半音)，呈現壓抑不滿`,
      "憤怒激動": `高聲壓出力 (${curDb}dB / +${dbRel}dB) 且緊湊無猶豫停頓的激動抗議語調`,
      "疲倦無奈": `能量偏弱 (${curDb}dB) 且音域低沉壓縮，帶出心累無奈與退讓感`,
      "委屈難過": `低能量弱收音 (${curDb}dB) 配上沉墜收尾，透出委屈想放棄的情緒`,
      "喜悅興奮": `音高明顯明亮開展 (+${f0RelSt} 半音 / ${spanSt} 半音) 且節奏輕快流暢`,
      "真誠溫暖": `音高柔和親切 (+${f0RelSt} 半音) 且無銳利斷點，屬友善肯定的自然語氣`,
      "焦慮猶豫": `語氣多次微斷續與音高晃動，顯現緊張猶豫或缺乏把握`,
      "平靜中性": `基頻 (${curF0}Hz)、音量 (${curDb}dB) 與收尾均落在本音域平穩區間`
    };

    const vocalTone = toneDescMap[top10] || `以「${top10}」為主的發聲輪廓`;
    const isNeg = ["反諷嘲弄", "冷淡敷衍", "憤怒激動", "壓抑不滿", "委屈難過", "疲倦無奈"].includes(top10);
    const mismatch = isNeg && (top10 === "反諷嘲弄" || top10 === "疲倦無奈" || top10 === "委屈難過" || top10 === "壓抑不滿");
    const reasoning = `自適應音域參考 ${refF0}Hz / ${refDb}dB：測得基頻 ${f0RelSt >= 0 ? "+" : ""}${f0RelSt} 半音、起伏 ${spanSt} 半音、句尾 ${tailSt} 半音、音量 ${dbRel >= 0 ? "+" : ""}${dbRel}dB（峰值比 ${crest}dB）、停頓 ${pauseCount} 次，綜合鎖定為「${top10} (${emo10[top10]}%)」。`;

    return {
      emo10,
      emo5,
      top10,
      dimensions,
      cues,
      vocalTone,
      mismatch,
      mismatchReason: isNeg
        ? `聲波偵測到「${top10}」特徵（${cues[0]}；${cues[2]}），若字面講客套好話即形成言不由衷反差。`
        : "聲波節奏與音高自然平穩或明亮，未見刻意壓低或重摔斷點。",
      reasoning,
      tip: baseline
        ? "已套用你的「3 秒平靜基準」校準！貼上免費 Gemini Key 還可同時精準辨識你講的每個字。"
        : "若想讓系統更準確區分你的「開心／生氣／委屈」落差，強烈建議按左欄「3秒校準」一次；貼免費 Gemini Key 更能同時讀懂字面文字！",
      deltaSummary: delta?.summary || (!isPreset ? `自適應${isLowBand ? "男聲/低音域" : "音域"}中心 ${refF0}Hz · 收音基準 ${refDb}dB` : "")
    };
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

  window.VoiceCore = {
    CAL_SCRIPT_LINE: "今天下午三點，我們在教室門口集合。",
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
    blendDualTrack,
    extractProsodyFeatures,
    scoreContinuousProsody,
    probeLocalStt,
    hasLocalStt: () => localSttAvailable,
    getLocalSttModel: () => localSttModel,
    transcribeLocalWav,
    createBrowserSpeechSession
  };
})();

// ===== 課堂雲端收集器（Google 試算表 ＋ Google 雲端硬碟資料夾 + 老師後台通行碼） =====
(function () {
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
    return clean;
  }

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

  function setSharedWho(w) {
    const clean = String(w || "").trim();
    if (!clean) return;
    try { localStorage.setItem(WHO_KEY, clean); } catch (e) {}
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
    return next;
  }

  function isCloudEnabled() {
    return !cloudForcedOff && Boolean(getGasUrl());
  }

  function syncStatusPill() {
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

  async function uploadRecord(branch, rec, opts = {}) {
    if (!isCloudEnabled() || !rec || !rec.uid) return { skipped: true };
    const actionMap = { voice: "submit_voice", typing: "submit_typing", prosody: "submit_prosody" };
    const action = actionMap[branch];
    if (!action) return { skipped: true };

    const doSend = async () => {
      const hasNewAudio = Boolean(opts.wav16kB64 && !uploadedAudioUids.has(rec.uid));
      statusMode = "syncing";
      statusText = hasNewAudio ? `上傳聲音檔與數據 (${getClassCode()})…` : `同步數據 (${getClassCode()})…`;
      syncStatusPill();
      try {
        const res = await sendPostToGas({
          action,
          classCode: getClassCode(),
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

  function getSavedPin() {
    try { return sessionStorage.getItem(ADMIN_UNLOCK_KEY) || ""; } catch (e) { return ""; }
  }

  function savePin(pin) {
    try { sessionStorage.setItem(ADMIN_UNLOCK_KEY, String(pin || "")); } catch (e) {}
  }

  function ensureAdminPin(forcePrompt = false) {
    const isLocal = /^(localhost|127\.0\.0\.1)$/i.test(location.hostname) || location.protocol === "file:";
    if (!forcePrompt && isLocal && !isCloudEnabled()) return "8888";
    let pin = getSavedPin();
    if (!pin || forcePrompt) {
      const hint = cfgDefaults().ADMIN_PIN_HINT || "預設 8888";
      const entered = prompt(`請輸入管理者後台通行碼（${hint}）：`, pin || "");
      if (entered === null) return null;
      pin = entered.trim();
      if (!pin) return null;
      savePin(pin);
    }
    return pin;
  }

  async function pullClassRecords(branch, classCode = "", pin = "") {
    const url = getGasUrl();
    if (!url) throw new Error("尚未設定課堂雲端收集網址（Apps Script URL）。");
    const usePin = pin || ensureAdminPin(false);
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

  async function fetchDriveAudioUrl(fileId, pin = "") {
    if (!fileId) return null;
    if (audioCache.has(fileId)) return audioCache.get(fileId);
    const url = getGasUrl();
    if (!url) return null;
    const usePin = pin || ensureAdminPin(false);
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
    const header = document.querySelector("header.top");
    if (!header || document.getElementById("cloudPill")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "cloudPill";
    btn.className = "cloud-pill";
    btn.title = "設定課堂代碼、Google 試算表／雲端硬碟收集與複製學生連結";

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
          🎙️ 課堂實測需要收集每位同學的聲音檔（.wav）、打字毫秒節奏與拉桿調整數據；送出後會自動存入老師專屬 Google 雲端硬碟資料夾與試算表。
        </div>
        <div class="cloud-field">
          <label for="cloudRoomInp">課堂代碼（同班同學填相同代碼，方便區分班級／場次）</label>
          <input type="text" id="cloudRoomInp" maxlength="24" value="${esc(getClassCode())}" placeholder="例如：1127-A班">
        </div>
        <div class="cloud-field">
          <label for="cloudGasInp">老師 Apps Script 收集網址（部署一次後貼上，可產生全班自動連線網址）</label>
          <input type="url" id="cloudGasInp" value="${esc(getGasUrl())}" placeholder="https://script.google.com/macros/s/.../exec">
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn btn-primary btn-sm" id="saveTestCloudBtn">儲存並測試連線</button>
          <button type="button" class="btn btn-sm" id="copyStudentLinkBtn">📋 複製學生專屬連結</button>
          ${sheetUrl ? `<a class="btn btn-sm" href="${esc(sheetUrl)}" target="_blank" rel="noopener">打開課堂試算表 ↗</a>` : ""}
        </div>
        <div id="cloudModalMsg" class="note" style="font-size:12.5px"></div>
        <details class="more-fold">
          <summary>老師尚未部署 Apps Script？點看 3 步快速設定</summary>
          <div class="fold-body" style="font-size:12.5px;line-height:1.55">
            1. 打開專案試算表 → 上方選單點「擴充功能」→「Apps Script」。<br>
            2. 清空原有程式，貼入資料夾內的 <code>雲端收集器_AppsScript.gs</code> 全文並儲存。<br>
            3. 點右上「部署」→「新增部署作業」→ 選「網頁應用程式」（執行身分：<b>我</b>、存取權：<b>所有人</b>），複製 <code>.../exec</code> 網址貼回上方即可！
          </div>
        </details>
      </div>`;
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
        msgEl.textContent = `✓ 連線成功！（課堂「${room}」，試算表已就緒）現在可複製學生專屬連結發給全班！`;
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
        msgEl.textContent = `✓ 已複製學生專屬連結！全班點開即自動連到「${getClassCode()}」`;
      } catch (e) {
        prompt("請複製以下課堂連結發給同學：", link);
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
    ensureAdminPin,
    pullClassRecords,
    fetchDriveAudioUrl,
    buildStudentShareUrl,
    mountHeaderCloudUI,
    syncStatusPill
  };
})();
