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
      return jsonOut_(result);
    }

    if (action === "submit_typing") {
      var tSheet = ss.getSheetByName(SHEET_NAMES.typing);
      var tRec = data.record || {};
      tRec.classCode = classCode;
      var tRow = buildTypingRow_(tRec);
      upsertRowByUid_(tSheet, tRec.uid, tRow, 0, 0);
      return jsonOut_(result);
    }

    if (action === "submit_prosody") {
      var pSheet = ss.getSheetByName(SHEET_NAMES.prosody);
      var pRec = data.record || {};
      pRec.classCode = classCode;
      if (driveInfo) { pRec.driveFileId = driveInfo.fileId; pRec.driveViewUrl = driveInfo.viewUrl; }
      var pRow = buildProsodyRow_(pRec, driveInfo);
      upsertRowByUid_(pSheet, pRec.uid, pRow, 26, 27);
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
