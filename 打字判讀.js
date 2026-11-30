// ③④共用打字判讀；保留原小聆規則與輸出。
const TypingCalibrationEngine = (() => {
  const EMOS = ["真心開心", "平靜自然", "冷淡嘲諷", "激動生氣", "放棄委屈"];
  const EMO_MAP = {
    "平靜基準": "平靜自然",
    "開心": "真心開心",
    "生氣": "激動生氣",
    "嘲諷": "冷淡嘲諷",
    "敷衍": "冷淡嘲諷",
    "猶豫無奈": "放棄委屈",
    "焦慮": "放棄委屈"
  };

  const TYPING_SEED_BANK = [
    // 真心開心 (4)
    { emo: "真心開心", relSpd: 0.82, relDw: 0.90, cv: 26, delPct: 2,  pause10: 0.1 },
    { emo: "真心開心", relSpd: 0.78, relDw: 0.88, cv: 24, delPct: 0,  pause10: 0.0 },
    { emo: "真心開心", relSpd: 0.87, relDw: 0.94, cv: 29, delPct: 4,  pause10: 0.2 },
    { emo: "真心開心", relSpd: 0.84, relDw: 0.91, cv: 27, delPct: 2,  pause10: 0.0 },
    // 平靜自然 (4)
    { emo: "平靜自然", relSpd: 1.00, relDw: 1.00, cv: 25, delPct: 2,  pause10: 0.2 },
    { emo: "平靜自然", relSpd: 0.96, relDw: 0.98, cv: 22, delPct: 0,  pause10: 0.0 },
    { emo: "平靜自然", relSpd: 1.05, relDw: 1.02, cv: 28, delPct: 4,  pause10: 0.3 },
    { emo: "平靜自然", relSpd: 0.99, relDw: 1.00, cv: 24, delPct: 2,  pause10: 0.1 },
    // 激動生氣 (4)
    { emo: "激動生氣", relSpd: 0.84, relDw: 1.25, cv: 46, delPct: 11, pause10: 0.4 },
    { emo: "激動生氣", relSpd: 0.78, relDw: 1.32, cv: 50, delPct: 14, pause10: 0.2 },
    { emo: "激動生氣", relSpd: 0.94, relDw: 1.20, cv: 43, delPct: 9,  pause10: 0.5 },
    { emo: "激動生氣", relSpd: 0.88, relDw: 1.28, cv: 52, delPct: 15, pause10: 0.3 },
    // 冷淡嘲諷 (4)
    { emo: "冷淡嘲諷", relSpd: 0.91, relDw: 0.81, cv: 20, delPct: 0,  pause10: 0.1 },
    { emo: "冷淡嘲諷", relSpd: 1.18, relDw: 1.05, cv: 42, delPct: 6,  pause10: 1.2 },
    { emo: "冷淡嘲諷", relSpd: 1.25, relDw: 1.08, cv: 46, delPct: 7,  pause10: 1.5 },
    { emo: "冷淡嘲諷", relSpd: 1.04, relDw: 0.95, cv: 36, delPct: 5,  pause10: 0.8 },
    // 放棄委屈 (4)
    { emo: "放棄委屈", relSpd: 1.36, relDw: 1.10, cv: 50, delPct: 12, pause10: 1.6 },
    { emo: "放棄委屈", relSpd: 1.48, relDw: 1.14, cv: 54, delPct: 18, pause10: 2.2 },
    { emo: "放棄委屈", relSpd: 1.22, relDw: 0.92, cv: 56, delPct: 22, pause10: 1.5 },
    { emo: "放棄委屈", relSpd: 1.32, relDw: 1.06, cv: 49, delPct: 15, pause10: 1.9 }
  ];

  const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  const pct = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)))] : 0;

  function computeSeedCentroids() {
    const out = {};
    for (const emo of EMOS) {
      const sub = TYPING_SEED_BANK.filter(s => s.emo === emo);
      out[emo] = {
        n: 0,
        rSpd: +avg(sub.map(x => x.relSpd)).toFixed(2),
        rDw: +avg(sub.map(x => x.relDw)).toFixed(2),
        cv: +avg(sub.map(x => x.cv)).toFixed(1),
        del: +avg(sub.map(x => x.delPct)).toFixed(1),
        p10: +avg(sub.map(x => x.pause10)).toFixed(2)
      };
    }
    return out;
  }

  function buildTypingModel(rawTypingRecords, opts = {}) {
    const rawList = Array.isArray(rawTypingRecords) ? rawTypingRecords : [];
    const realNonDemo = rawList.filter(r => r && !r.isDemo);
    let filteredNoiseCount = 0;
    const valid = [];

    for (const r of realNonDemo) {
      const mapped = EMO_MAP[String(r.emo || "").trim()];
      if (!mapped || r.emo === "干擾" || r.distracted || r.g === "N") {
        filteredNoiseCount++;
        continue;
      }
      if ((Number(r.keyCount) || 0) < 3 || !Number.isFinite(Number(r.msPerChar)) || Number(r.msPerChar) <= 0 || Number(r.selfRating) === 1) {
        filteredNoiseCount++;
        continue;
      }
      valid.push({ r, mapped });
    }

    const bySpeaker = new Map();
    for (const item of valid) {
      const spk = String(item.r.who || "同學").trim().replace(/#R\d+$/i, "").trim() || "同學";
      if (!bySpeaker.has(spk)) bySpeaker.set(spk, []);
      bySpeaker.get(spk).push(item);
    }

    const speakerBaselines = {};
    const cleanSamples = [];

    for (const [spk, list] of bySpeaker.entries()) {
      const calms = list.filter(x => x.r.g === "B" || x.r.emo === "平靜基準");
      const spds = list.map(x => Number(x.r.msPerChar)).sort((a, b) => a - b);
      const dwList = (calms.length ? calms : list).map(x => Number(x.r.meanDwell)).filter(v => Number.isFinite(v) && v >= 15);
      const refSpd = Math.max(80, calms.length ? avg(calms.map(x => Number(x.r.msPerChar))) : pct(spds, 0.40));
      const refDw = dwList.length ? Math.max(25, avg(dwList)) : 92;
      speakerBaselines[spk] = { refSpd: +refSpd.toFixed(1), refDw: +refDw.toFixed(1) };

      for (const { r, mapped } of list) {
        const relSpd = +(Math.max(40, Number(r.msPerChar)) / refSpd).toFixed(2);
        const relDw = (r.meanDwell != null && Number(r.meanDwell) >= 15) ? +(Number(r.meanDwell) / refDw).toFixed(2) : 1.0;
        const cv = Number(r.rhythmCV || 25);
        const delPct = Number(r.delRatio || 0);
        const pause10 = Number(r.pausePer10 || 0);
        cleanSamples.push({ emo: mapped, relSpd, relDw, cv, delPct, pause10, spk });
      }
    }

    const seedCentroids = computeSeedCentroids();
    const centroids = {};
    const k = cleanSamples.length;
    const priorWeightPct = Math.round((10 / (10 + k)) * 100);

    for (const emo of EMOS) {
      const grp = cleanSamples.filter(s => s.emo === emo);
      const n = grp.length;
      const wCls = n / (3 + n);
      const sd = seedCentroids[emo];
      centroids[emo] = {
        n,
        rSpd: +(sd.rSpd * (1 - wCls) + (n ? avg(grp.map(x => x.relSpd)) : 0) * wCls).toFixed(2),
        rDw: +(sd.rDw * (1 - wCls) + (n ? avg(grp.map(x => x.relDw)) : 0) * wCls).toFixed(2),
        cv: +(sd.cv * (1 - wCls) + (n ? avg(grp.map(x => x.cv)) : 0) * wCls).toFixed(1),
        del: +(sd.del * (1 - wCls) + (n ? avg(grp.map(x => x.delPct)) : 0) * wCls).toFixed(1),
        p10: +(sd.p10 * (1 - wCls) + (n ? avg(grp.map(x => x.pause10)) : 0) * wCls).toFixed(2)
      };
    }

    return {
      sourceType: k > 0 ? "class" : "seed",
      room: opts.room || "課堂實測",
      speakerCount: bySpeaker.size,
      cleanCount: k,
      filteredNoiseCount,
      priorWeightPct,
      speakerBaselines,
      cleanSamples,
      centroids,
      updatedAt: new Date().toISOString()
    };
  }

  function speakerBaseline(who, typingModelState) {
    const baseWho = String(who || "同學").trim().replace(/#R\d+$/i, "").trim() || "同學";
    const base = typingModelState?.speakerBaselines?.[baseWho];
    return base?.refSpd > 0 ? base : null;
  }

  function analyzeTypingWithClassModel(metrics, opts, typingModelState) {
    const text = String(opts.text || "");
    const hasCjk = /[\u4e00-\u9fff]/.test(text);
    const defaultSpd = hasCjk ? 320 : 190;
    const defaultDw = 92;

    let refSpd = defaultSpd;
    let refDw = defaultDw;
    const spkBase = speakerBaseline(opts.who, typingModelState);
    if (spkBase) {
      refSpd = spkBase.refSpd;
      refDw = spkBase.refDw || defaultDw;
    } else if (Array.isArray(opts.sessionRefs) && opts.sessionRefs.length >= 1) {
      const medSpds = opts.sessionRefs.map(x => x.msPerChar).filter(v => v > 40).sort((a, b) => a - b);
      const medDws = opts.sessionRefs.map(x => x.meanDwell).filter(v => v != null && v >= 15).sort((a, b) => a - b);
      if (medSpds.length) refSpd = 0.65 * defaultSpd + 0.35 * pct(medSpds, 0.5);
      if (medDws.length) refDw = 0.65 * defaultDw + 0.35 * pct(medDws, 0.5);
    }

    const hasValidDwell = metrics.meanDwell != null && metrics.meanDwell >= 15;
    const relDw = hasValidDwell ? +(metrics.meanDwell / refDw).toFixed(2) : 1.0;
    const relSpd = +(Math.max(40, metrics.msPerChar || refSpd) / refSpd).toFixed(2);
    const cv = Number(metrics.rhythmCV || 25);
    const delPct = Number(metrics.delRatio || 0);
    const pause10 = Number(metrics.pausePer10 || 0);
    const x = { relSpd, relDw, cv, delPct, pause10, hasValidDwell };

    const kernelDistSq = (a, b) => (
      ((a.relSpd - b.relSpd) / 0.22) ** 2 +
      (hasValidDwell ? ((a.relDw - b.relDw) / 0.14) ** 2 : 0) +
      ((a.cv - b.cv) / 14) ** 2 +
      ((a.delPct - b.delPct) / 7.5) ** 2 +
      ((a.pause10 - b.pause10) / 0.65) ** 2
    );

    const kCount = typingModelState?.cleanCount || 0;
    const priorW = 10 / (10 + kCount);
    const clsW = 1 - priorW;
    const rawProto = {};

    for (const emo of EMOS) {
      const seeds = TYPING_SEED_BANK.filter(s => s.emo === emo);
      const seedKern = avg(seeds.map(s => Math.exp(-0.5 * kernelDistSq(x, s))));
      const clsGrp = (typingModelState?.cleanSamples || []).filter(s => s.emo === emo);
      const clsKern = clsGrp.length
        ? avg(clsGrp.map(s => Math.exp(-0.5 * kernelDistSq(x, s))))
        : seedKern;
      const comb = clsGrp.length ? clsKern : 0;
      rawProto[emo] = Math.round(comb * 1000);
    }

    // 連續行為特徵加成：防止高特徵區被鄰近核過度稀釋
    if (hasValidDwell && relDw >= 1.18) {
      rawProto["激動生氣"] += Math.round(450 * (relDw - 1.08)) + ((relSpd <= 1.05 || delPct >= 8) ? 220 : 0);
    }
    if ((pause10 >= 0.9 && delPct >= 10) || (relSpd >= 1.28 && (pause10 >= 0.8 || delPct >= 10))) {
      rawProto["放棄委屈"] += Math.round(420 + pause10 * 70 + delPct * 9);
      rawProto["冷淡嘲諷"] += 120;
    } else if (pause10 >= 0.9 && delPct < 8 && relSpd >= 1.05) {
      rawProto["冷淡嘲諷"] += Math.round(380 + pause10 * 60);
    }
    if (relSpd <= 0.86 && delPct <= 4 && pause10 <= 0.25 && (!hasValidDwell || relDw <= 1.05)) {
      rawProto["真心開心"] += Math.round(380 + (0.90 - relSpd) * 500);
    }

    const rhythmProbs = VoiceCore.normalizeProbMap(rawProto, EMOS, "平靜自然");
    return { rel: x, rhythmProbs };
  }

  // ③ 沒有全班共同模型時的手寫規則：這一句的節奏「和自己平常比」，最像哪一種打法。
  // x 的順序同 TypingCommunityModel.features：
  //   [每字耗時（對數比）, 按鍵停留（對數比）, 節奏變異差, 每 10 字長停頓差, 刪改比例差, 起手等待（對數比）, 最長停頓（對數比）]
  // 一種語氣可以有兩種打法（例如冷淡嘲諷：慢慢酸，或很快地敷衍）。數字是手訂級距，用 考卷/評分打字.cjs 驗證。
  // 節奏變異（第 2 項）每個人、每一句差太多，不用；最長停頓（第 6 項）用來認「卡很久」的猶豫。
  // 節奏只分得出「比平常急／差不多／比平常慢又猶豫、修改多」，所以這裡給的是可能性，不是確定的心情。
  const RHYTHM_USE = [0, 1, 3, 4, 5, 6];
  const RHYTHM_SCALE = { 0: 0.25, 1: 0.06, 3: 4.0, 4: 3.0, 5: 0.35, 6: 0.9 };
  const RHYTHM_PROTOTYPES = {
    "真心開心": [{ 0: -0.14, 1: -0.06, 3: -0.7, 4: -0.3, 5: -0.06, 6: -0.27 }],
    "平靜自然": [{ 0: 0.05, 1: 0.01, 3: 0.3, 4: -0.3, 5: 0.09, 6: 0.05 }],
    "冷淡嘲諷": [{ 0: 0.30, 1: 0.09, 3: 2.1, 4: 1.7, 5: 0.35, 6: 0.33 }, { 0: -0.34, 1: -0.11, 3: -1.3, 4: -2.3, 5: -0.25, 6: -0.58 }],
    "激動生氣": [{ 0: -0.17, 1: -0.19, 3: -0.5, 4: -0.5, 5: -0.23, 6: -0.38 }],
    "放棄委屈": [{ 0: 0.36, 1: -0.03, 3: 2.8, 4: 5.8, 5: 0.22, 6: 0.17 }, { 0: 0.60, 1: 0.08, 3: 6.2, 4: 0.8, 5: 0.56, 6: 0.72 }]
  };
  function rhythmFromBaseline(x) {
    if (!Array.isArray(x) || !RHYTHM_USE.every(i => Number.isFinite(x[i]))) return null;
    // 離每一種打法有多遠；和最近的那一種比，避免「離誰都很遠」時全部變成一樣。
    const dist = Object.fromEntries(EMOS.map(emo => [emo, Math.min(...RHYTHM_PROTOTYPES[emo].map(proto =>
      RHYTHM_USE.reduce((n, i) => n + ((x[i] - proto[i]) / RHYTHM_SCALE[i]) ** 2, 0)))]));
    const nearest = Math.min(...Object.values(dist));
    const raw = Object.fromEntries(EMOS.map(emo => [emo, 1000 * (0.01 + Math.exp(-0.5 * (dist[emo] - nearest)))]));
    return VoiceCore.normalizeProbMap(raw, EMOS, "平靜自然");
  }

  return {
    EMO_MAP,
    TYPING_SEED_BANK,
    buildTypingModel,
    speakerBaseline,
    analyzeTypingWithClassModel,
    rhythmFromBaseline
  };
})();
window.TypingCalibrationEngine = TypingCalibrationEngine;
