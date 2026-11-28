/**
 * 「聽得出真心話嗎？ × 打字藏著心情嗎？ × 純語調解析室」課堂雲端收集轉接器
 *
 * 【老師 1 分鐘一次性部署步驟】
 * 1. 打開你的 Google 試算表：
 *    https://docs.google.com/spreadsheets/d/14PuePauh_7N72j5RNepJKwuO3ZMQOndsEuybpjSKw_I/edit
 * 2. 上方選單點「擴充功能」→「Apps Script」，把編輯器裡原本的程式碼全刪，貼上本檔全部內容並按 Ctrl/Cmd+S 儲存。
 * 3. 右上角「部署」→「新增部署作業」→ 類型選「網頁應用程式」：
 *    - 執行身分：我（老師本人帳號）
 *    - 誰可以存取：所有人（含匿名課堂同學）
 * 4. 點「部署」並完成 Google 授權提示，複製產生的「網頁應用程式網址」（https://script.google.com/macros/s/.../exec）。
 *    貼回課堂網頁右上角「☁️ 課堂雲端」即可一鍵產生帶設定的學生專屬網址，全班點開自動收集聲音檔與數據！
 */

var SPREADSHEET_ID = "14PuePauh_7N72j5RNepJKwuO3ZMQOndsEuybpjSKw_I";
var AUDIO_ROOT_FOLDER_NAME = "語音語調課堂實驗_錄音檔庫";
var ADMIN_PIN = "8888"; // 若要修改管理者後台拉取/聽音通行碼，請同步修改此密碼後重新部署

var SHEET_NAMES = {
  overview: "課堂總覽",
  voice: "語音對話實測",
  typing: "打字節奏實測",
  prosody: "語調剖析紀錄"
};

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function safeName_(s) {
  return String(s || "未命名")
    .replace(/[\\/:*?"<>|\r\n]+/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 32);
}

function getOrCreateFolder_(parentFolder, name) {
  var it = parentFolder.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return parentFolder.createFolder(name);
}

function ensureAudioRootFolder_(ss) {
  var ssFile = DriveApp.getFileById(ss.getId());
  var parents = ssFile.getParents();
  var baseParent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  var rootFolder = getOrCreateFolder_(baseParent, AUDIO_ROOT_FOLDER_NAME);

  var ov = ss.getSheetByName(SHEET_NAMES.overview);
  if (ov) {
    var b8 = String(ov.getRange("B8").getValue() || "");
    if (!b8 || b8.indexOf("http") !== 0) {
      ov.getRange("B8").setFormula('=HYPERLINK("' + rootFolder.getUrl() + '","開啟雲端錄音檔庫資料夾")');
    }
  }
  return rootFolder;
}

function saveWavToClassFolder_(ss, classCode, fileName, wavB64) {
  var rootFolder = ensureAudioRootFolder_(ss);
  var subFolder = getOrCreateFolder_(rootFolder, safeName_(classCode || "課堂實測"));
  var bytes = Utilities.base64Decode(wavB64);
  var blob = Utilities.newBlob(bytes, "audio/wav", fileName);
  var file = subFolder.createFile(blob);
  // 保持老師私人權限，不對外公開；僅老師 Google 帳號與授權通行碼後台可讀取
  return {
    fileId: file.getId(),
    viewUrl: file.getUrl()
  };
}

function upsertRowByUid_(sheet, uid, rowValues, audioUrlColIdx, audioIdColIdx) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var lastRow = sheet.getLastRow();
    if (lastRow >= 2 && uid) {
      var idRange = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (var i = idRange.length - 1; i >= 0; i--) {
        if (String(idRange[i][0]) === String(uid)) {
          var rowNum = i + 2;
          // 保留原先已上傳好的 Drive 音檔連結與 ID，避免只更新拉桿或貼切度時洗掉音檔資訊
          if (audioUrlColIdx > 0 && audioIdColIdx > 0 && !rowValues[audioIdColIdx - 1]) {
            var existingFormulaOrVal = sheet.getRange(rowNum, audioUrlColIdx).getFormula() || sheet.getRange(rowNum, audioUrlColIdx).getValue();
            var existingId = sheet.getRange(rowNum, audioIdColIdx).getValue();
            if (existingFormulaOrVal) rowValues[audioUrlColIdx - 1] = existingFormulaOrVal;
            if (existingId) rowValues[audioIdColIdx - 1] = existingId;
          }
          sheet.getRange(rowNum, 1, 1, rowValues.length).setValues([rowValues]);
          return { mode: "updated", row: rowNum };
        }
      }
    }
    sheet.appendRow(rowValues);
    return { mode: "appended", row: sheet.getLastRow() };
  } finally {
    lock.releaseLock();
  }
}

function buildVoiceRow_(r, driveInfo) {
  var ac = r.acoustics || {};
  var lexTop = topKey_(r.lexicalProbs);
  var vocTop = topKey_(r.vocalProbs);
  var linkCell = driveInfo && driveInfo.viewUrl
    ? '=HYPERLINK("' + driveInfo.viewUrl + '","▶ 聽原始錄音")'
    : (r.driveViewUrl ? '=HYPERLINK("' + r.driveViewUrl + '","▶ 聽原始錄音")' : "（示範音檔／未附檔）");
  var fileId = (driveInfo && driveInfo.fileId) || r.driveFileId || "";

  return [
    r.uid || "",
    r.timestamp || new Date().toISOString(),
    r.classCode || "課堂實測",
    r.who || "同學",
    r.sceneId || "",
    r.sceneName || "",
    r.sourceLabel || "",
    r.intendedEmo || "",
    r.topEmo || "",
    (r.intendedEmo && r.topEmo && r.intendedEmo === r.topEmo) ? "是" : "否",
    r.vocalWeight != null ? r.vocalWeight : 65,
    r.vocalWeight != null ? (100 - Number(r.vocalWeight)) : 35,
    r.sliderMoves || 0,
    lexTop,
    vocTop,
    r.transcript || "",
    r.toneNote || "",
    ac.meanF0 || "",
    ac.semitones || "",
    ac.tailSt != null ? ac.tailSt : "",
    ac.rawMeanDb != null ? ac.rawMeanDb : "",
    ac.pauseCount != null ? ac.pauseCount : (ac.pauses != null ? ac.pauses : ""),
    r.reply || "",
    r.fitRating || "",
    r.engineLabel || "",
    linkCell,
    fileId,
    JSON.stringify(r)
  ];
}

function buildTypingRow_(r) {
  return [
    r.uid || "",
    r.timestamp || new Date().toISOString(),
    r.classCode || "課堂實測",
    r.who || "同學",
    r.ime || "",
    r.hand || "",
    r.trialId || "",
    r.scriptName || "",
    r.emo || "",
    r.typedText || "",
    r.preLatency != null ? Math.round(r.preLatency) : "",
    r.msPerChar != null ? Number(r.msPerChar).toFixed(1) : "",
    r.meanDwell != null ? Number(r.meanDwell).toFixed(1) : "",
    r.meanDD != null ? Number(r.meanDD).toFixed(1) : "",
    r.meanUD != null ? Number(r.meanUD).toFixed(1) : "",
    r.rhythmCV != null ? Number(r.rhythmCV).toFixed(1) : "",
    r.longPauses != null ? r.longPauses : "",
    r.delRatio != null ? Number(r.delRatio).toFixed(1) : "",
    r.selfRating != null ? r.selfRating : "",
    r.distracted ? "有分心/卡住" : "",
    JSON.stringify(r)
  ];
}

function buildProsodyRow_(r, driveInfo) {
  var ac = r.acoustics || {};
  var run = (r.runs && r.runs.length) ? r.runs[r.runs.length - 1] : {};
  var probs = run.emotions || {};
  var lexTop = topKey_(run.lexicalEmotions);
  var vocTop = topKey_(run.vocalEmotions);
  var linkCell = driveInfo && driveInfo.viewUrl
    ? '=HYPERLINK("' + driveInfo.viewUrl + '","▶ 聽原始錄音")'
    : (r.driveViewUrl ? '=HYPERLINK("' + r.driveViewUrl + '","▶ 聽原始錄音")' : "（範例／無音檔）");
  var fileId = (driveInfo && driveInfo.fileId) || r.driveFileId || "";
  var dims = run.dimensions || {};

  return [
    r.uid || "",
    r.timestamp || new Date().toISOString(),
    r.classCode || "課堂實測",
    r.who || "同學",
    r.sourceName || "",
    r.selfIntent || "",
    run.topEmo || "",
    run.secondEmo || "",
    run.mismatch ? "衝突" : "一致",
    run.vocalWeight != null ? run.vocalWeight : 65,
    r.sliderMoves || 0,
    r.slowPlayCount || 0,
    lexTop,
    vocTop,
    ac.speechSpanSec || "",
    ac.meanF0 || "",
    ac.semitones || "",
    ac.tailLabel || "",
    ac.pauseCount != null ? ac.pauseCount : "",
    ac.rawMeanDb != null ? ac.rawMeanDb : "",
    dims.arousal != null ? dims.arousal : "",
    dims.valence != null ? dims.valence : "",
    dims.tension != null ? dims.tension : "",
    run.transcript || "",
    run.vocalTone || "",
    linkCell,
    fileId,
    JSON.stringify(r)
  ];
}

function topKey_(obj) {
  if (!obj) return "";
  var bestK = "", bestV = -1;
  for (var k in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, k)) {
      var v = Number(obj[k]) || 0;
      if (v > bestV) { bestV = v; bestK = k; }
    }
  }
  return bestK;
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    var data = JSON.parse(raw);
    var action = data.action || "ping";
    if (action === "ping") {
      return jsonOut_({ ok: true, spreadsheetId: SPREADSHEET_ID, version: "v4.0" });
    }

    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var classCode = data.classCode || (data.record && data.record.classCode) || "課堂實測";
    var driveInfo = null;

    if (data.wav16kB64 && (action === "submit_voice" || action === "submit_prosody")) {
      var rec = data.record || {};
      var who = safeName_(rec.who || "同學");
      var tag = safeName_(data.fileTag || rec.intendedEmo || rec.selfIntent || "語音");
      var stamp = Utilities.formatDate(new Date(), "Asia/Taipei", "MMdd_HHmmss");
      var fname = safeName_(classCode) + "_" + who + "_" + tag + "_" + stamp + ".wav";
      driveInfo = saveWavToClassFolder_(ss, classCode, fname, data.wav16kB64);
    }

    var result = { ok: true, driveFileId: driveInfo ? driveInfo.fileId : "", driveViewUrl: driveInfo ? driveInfo.viewUrl : "" };

    if (action === "submit_voice") {
      var vSheet = ss.getSheetByName(SHEET_NAMES.voice);
      var vRec = data.record || {};
      vRec.classCode = classCode;
      if (driveInfo) { vRec.driveFileId = driveInfo.fileId; vRec.driveViewUrl = driveInfo.viewUrl; }
      var vRow = buildVoiceRow_(vRec, driveInfo);
      upsertRowByUid_(vSheet, vRec.uid, vRow, 26, 27);
      PropertiesService.getScriptProperties().setProperty("COMMUNITY_DIRTY", "1");
      return jsonOut_(result);
    }

    if (action === "submit_typing") {
      var tSheet = ss.getSheetByName(SHEET_NAMES.typing);
      var tRec = data.record || {};
      tRec.classCode = classCode;
      var tRow = buildTypingRow_(tRec);
      upsertRowByUid_(tSheet, tRec.uid, tRow, 0, 0);
      PropertiesService.getScriptProperties().setProperty("COMMUNITY_DIRTY", "1");
      return jsonOut_(result);
    }

    if (action === "submit_prosody") {
      var pSheet = ss.getSheetByName(SHEET_NAMES.prosody);
      var pRec = data.record || {};
      pRec.classCode = classCode;
      if (driveInfo) { pRec.driveFileId = driveInfo.fileId; pRec.driveViewUrl = driveInfo.viewUrl; }
      var pRow = buildProsodyRow_(pRec, driveInfo);
      upsertRowByUid_(pSheet, pRec.uid, pRow, 26, 27);
      PropertiesService.getScriptProperties().setProperty("COMMUNITY_DIRTY", "1");
      return jsonOut_(result);
    }

    return jsonOut_({ ok: false, error: "Unknown action: " + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = params.action || "ping";
    if (action === "ping") {
      return jsonOut_({ ok: true, spreadsheetId: SPREADSHEET_ID, version: "v4.0" });
    }

    if (action === "community_model") {
      return jsonOut_(communityModelResponse_());
    }

    if (String(params.pin || "") !== String(ADMIN_PIN)) {
      return jsonOut_({ ok: false, error: "通行碼錯誤（請輸入老師設定的管理者通行碼）" });
    }

    if (action === "audio") {
      var fid = String(params.fileId || "").trim();
      if (!fid) return jsonOut_({ ok: false, error: "缺少 fileId" });
      var file = DriveApp.getFileById(fid);
      var b64 = Utilities.base64Encode(file.getBlob().getBytes());
      return jsonOut_({ ok: true, fileId: fid, mime: "audio/wav", b64: b64 });
    }

    if (action === "pull") {
      var branch = params.branch || "voice";
      var sheetName = SHEET_NAMES[branch];
      if (!sheetName) return jsonOut_({ ok: false, error: "未知支線: " + branch });
      var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
      var sheet = ss.getSheetByName(sheetName);
      if (!sheet || sheet.getLastRow() < 2) return jsonOut_({ ok: true, records: [] });

      var filterClass = String(params.classCode || "").trim();
      var vals = sheet.getDataRange().getValues();
      var hdr = vals[0];
      var jsonCol = hdr.length - 1;
      var fileIdCol = hdr.indexOf("Drive音檔ID");
      var classCol = hdr.indexOf("課堂代碼");

      var out = [];
      for (var r = 1; r < vals.length; r++) {
        var row = vals[r];
        if (filterClass && classCol >= 0 && String(row[classCol] || "").trim() !== filterClass) continue;
        var rawJson = row[jsonCol];
        if (!rawJson) continue;
        try {
          var parsed = JSON.parse(String(rawJson));
          if (fileIdCol >= 0 && row[fileIdCol] && !parsed.driveFileId) {
            parsed.driveFileId = String(row[fileIdCol]);
          }
          out.push(parsed);
        } catch (parseErr) {}
      }
      return jsonOut_({ ok: true, count: out.length, records: out });
    }

    return jsonOut_({ ok: false, error: "Unknown action: " + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

// 公開模型只含彙總參數與驗證統計，不含姓名、逐字稿、個別特徵或音檔連結。
function communityModelResponse_() {
  var props = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  if (props.getProperty("COMMUNITY_DIRTY") === "1" && Date.now() - Number(props.getProperty("COMMUNITY_REVIEW_AT") || 0) > 30000 && lock.tryLock(500)) {
    try {
      props.setProperty("COMMUNITY_REVIEW_AT", String(Date.now()));
      var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
      var records = [];
      [SHEET_NAMES.voice, SHEET_NAMES.prosody].forEach(function(name) {
        var sheet = ss.getSheetByName(name);
        if (!sheet || sheet.getLastRow() < 2) return;
        var values = sheet.getDataRange().getValues();
        var col = values[0].length - 1;
        for (var i = 1; i < values.length; i++) {
          try { records.push(JSON.parse(String(values[i][col] || ""))); } catch(e) {}
        }
      });
      var review = CommunityModel.build(records);
      if (review.passed && CommunityModel.accepts(review.model)) {
        var previous = props.getProperty("COMMUNITY_ACTIVE");
        if (previous) props.setProperty("COMMUNITY_PREVIOUS", previous);
        props.setProperty("COMMUNITY_ACTIVE", JSON.stringify(review.model));
      }
      delete review.model;
      props.setProperty("COMMUNITY_STATUS", JSON.stringify(review));
      props.deleteProperty("COMMUNITY_DIRTY");
    } finally { lock.releaseLock(); }
  }
  var active = props.getProperty("COMMUNITY_ACTIVE");
  var status = props.getProperty("COMMUNITY_STATUS");
  return {ok:true, model:active ? JSON.parse(active) : null,
    status:status ? JSON.parse(status) : {passed:false,users:0,usableSamples:0,reason:"等待使用者本人標註與個人基準資料。"}};
}

// BEGIN GENERATED COMMUNITY MODEL — source: 共同模型.js
// 共用的純資料模型：瀏覽器與 Apps Script 使用同一份程式。
// 只使用本人確認的標籤；採留一使用者驗證，不把同一人的不同輪次拆到訓練與驗證兩邊。
var CommunityModel = (() => {
  const labels = ["真心開心", "平靜自然", "冷淡嘲諷", "激動生氣", "放棄委屈"];
  const schema = "community-voice-v1";
  const scale = [3, 0.4, 4, 3, 0.5, 0.5];
  function features(ac, base) {
    if (!ac || ac.featureVersion !== "prosody-v2" || !base || base.featureVersion !== "prosody-v2" || !(base.meanF0 > 50) || !(base.sylPerSec > 0)) return null;
    if (!(ac.meanF0 > 50) || ac.speechSpanSec < 0.8 || ac.voicedFraction < 0.12 || ac.rawMeanDb <= -55 || ac.clippedFraction >= 0.1) return null;
    const x = [12*Math.log2(ac.meanF0/base.meanF0),Math.log(Math.max(0.1,ac.sylPerSec)/base.sylPerSec),ac.semitones,ac.tailSt,(ac.pauseCount||0)/Math.max(1,ac.speechSpanSec),ac.envCv];
    return x.every(Number.isFinite) ? x : null;
  }
  function centroids(rows) {
    const result = {};
    for (const label of labels) {
      const users = {};
      rows.filter(r=>r.label===label).forEach(r=>(users[r.user] || (users[r.user] = [])).push(r.x));
      const means = Object.values(users).map(xs=>scale.map((_,i)=>xs.reduce((a,x)=>a+x[i],0)/xs.length));
      if (!means.length) return null;
      result[label] = scale.map((_,i)=>means.reduce((a,x)=>a+x[i],0)/means.length);
    }
    return result;
  }
  function predict(model, ac, base) {
    const x = features(ac,base);
    if (!x || !model || model.schema!==schema || !model.centroids) return null;
    const raw = labels.map(label=>{
      const c=model.centroids[label];
      if (!Array.isArray(c)||c.length!==scale.length||!c.every(Number.isFinite)) return 0;
      const d=x.reduce((n,v,i)=>n+((v-c[i])/scale[i])**2,0);
      return Math.exp(-0.5*Math.min(d,80))+0.005;
    });
    const sum=raw.reduce((a,b)=>a+b,0);if(!sum)return null;
    const probs=Object.fromEntries(labels.map((k,i)=>[k,Math.round(raw[i]/sum*100)]));
    const top=labels.slice().sort((a,b)=>probs[b]-probs[a])[0];
    probs[top]+=100-Object.values(probs).reduce((a,b)=>a+b,0);
    return {probs,top};
  }
  function build(records) {
    const unique=new Map();
    for(const r of records||[]) if(r?.uid) unique.set(r.uid,r);
    const rows=[];
    for(const r of unique.values()) {
      if(r.isPreset || r.inputMode !== "microphone" || r.emotionFeedback === "unsure" || !r.participantId || !labels.includes(r.confirmedEmotion))continue;
      const x=features(r.acoustics,r.personalBaseline);if(!x)continue;
      rows.push({user:r.participantId,label:r.confirmedEmotion,x,ac:r.acoustics,base:r.personalBaseline});
    }
    // 每人每一類最多保留最近 20 筆；不讓大量重複送件的單一使用者主導模型。
    const groups={};rows.forEach(r=>(groups[r.user+":"+r.label] || (groups[r.user+":"+r.label] = [])).push(r));
    const sampled=Object.values(groups).flatMap(a=>a.slice(-20));
    const users=[...new Set(sampled.map(r=>r.user))];
    const counts=Object.fromEntries(labels.map(l=>[l,sampled.filter(r=>r.label===l).length]));
    const coverage=labels.every(l=>new Set(sampled.filter(r=>r.label===l).map(r=>r.user)).size>=3);
    const status={schema,usableSamples:sampled.length,users:users.length,counts,passed:false,method:"leave-one-user-out"};
    if(users.length<10||sampled.length<50||!coverage)return {...status,reason:"待累積：至少 10 位使用者、50 筆本人標註資料，各情緒至少 3 位使用者。"};
    const cm=labels.map(()=>labels.map(()=>0));let evaluated=0;
    for(const user of users) {
      const train=sampled.filter(r=>r.user!==user),test=sampled.filter(r=>r.user===user);
      const c=centroids(train);if(!c)continue;
      // 每位使用者、每種情緒合計權重 1，避免多輪資料扭曲驗證。
      for(const r of test) {
        const p=predict({schema,centroids:c},r.ac,r.base);
        const weight=1/test.filter(t=>t.label===r.label).length;
        cm[labels.indexOf(r.label)][labels.indexOf(p.top)]+=weight;evaluated++;
      }
    }
    const recall=labels.map((_,i)=>cm[i][i]/Math.max(1,cm[i].reduce((a,b)=>a+b,0)));
    const f1=labels.map((_,i)=>{
      const tp=cm[i][i],actual=cm[i].reduce((a,b)=>a+b,0),pred=cm.reduce((n,row)=>n+row[i],0);
      return 2*tp/Math.max(1,actual+pred);
    });
    const macroF1=f1.reduce((a,b)=>a+b,0)/labels.length;
    // 工程發布門檻，不代表達到實務準確率；仍需持續以新使用者驗證。
    const passed=evaluated===sampled.length&&macroF1>=0.55&&Math.min(...recall)>=0.3;
    return {...status,passed,macroF1,recall,reason:passed?"通過分使用者驗證":"跨使用者驗證未達發布門檻，保留既有模型。",
      model:passed?{schema,version:new Date().toISOString(),centroids:centroids(sampled),validation:{method:status.method,users:users.length,samples:sampled.length,macroF1,recall}}:null};
  }
  function accepts(model) {
    return model?.schema===schema && model.validation?.method==="leave-one-user-out" && model.validation.users>=10 && model.validation.samples>=50 && Number.isFinite(model.validation.macroF1) && model.validation.macroF1>=0.55 && model.validation.macroF1<=1 &&
      Array.isArray(model.validation.recall)&&model.validation.recall.length===5&&model.validation.recall.every(x=>Number.isFinite(x)&&x>=0.3&&x<=1)&&
      labels.every(k=>Array.isArray(model.centroids?.[k])&&model.centroids[k].length===scale.length&&model.centroids[k].every(Number.isFinite));
  }
  return {labels,schema,features,predict,build,accepts};
})();
if(typeof module!=="undefined")module.exports=CommunityModel;

// END GENERATED COMMUNITY MODEL
