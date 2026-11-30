/* 畫圖用的數字放 createStore；2026-11-30 起老師決定錄音可以留在共用電腦，錄音本身另放 createAudioStore（分開的資料庫）。 */
(function (root) {
  const MAX_BYTES = 200 * 1024, MAX_POINTS = 600, MAX_RECORDS = 200;

  // Keep extrema and a silence marker in each bucket, with their original x positions.
  // Uniformly skipping frames would lose short accents and join pitch across pauses.
  function reduceLine(values, positions, wave = false) {
    const n = values.length;
    if (n <= MAX_POINTS) return {values, positions};
    const indices = new Set([0, n - 1]);
    const buckets = Math.floor((MAX_POINTS - 2) / 3);
    for (let b = 0; b < buckets; b++) {
      const start = 1 + Math.floor(b * (n - 2) / buckets);
      const end = 1 + Math.floor((b + 1) * (n - 2) / buckets);
      let lo = -1, hi = -1, gap = -1;
      for (let i = start; i < end; i++) {
        if (values[i] == null) { if (gap < 0) gap = i; continue; }
        if (lo < 0 || values[i] < values[lo]) lo = i;
        if (hi < 0 || values[i] > values[hi]) hi = i;
      }
      for (const i of [lo, hi, gap]) if (i >= 0) indices.add(i);
    }
    const picked = [...indices].sort((a, b) => a - b);
    return {values:picked.map(i => values[i]), positions:picked.map(i => positions?.[i] ?? i / Math.max(1, wave ? n : n - 1))};
  }

  function prepare(contour) {
    // Explicit allowlist: never persist a Blob, WAV, base64 audio, or record payload.
    const out = {
      dur:contour.dur, hopSec:contour.hopSec, maxRms:contour.maxRms,
      rmsArr:Array.from(contour.rmsArr), f0Arr:Array.from(contour.f0Arr),
      wavePeaks:Array.from(contour.wavePeaks),
      pauseSpans:contour.pauseSpans.map(p => ({start:p.start, end:p.end, dur:p.dur}))
    };
    for (const key of ['rmsX', 'f0X', 'waveX']) if (contour[key]) out[key] = Array.from(contour[key]);
    // The allowlisted JSON contains ASCII property names and numeric values only.
    if (JSON.stringify(out).length > MAX_BYTES) {
      for (const [key, x, wave] of [['rmsArr','rmsX',false], ['f0Arr','f0X',false], ['wavePeaks','waveX',true]]) {
        const line = reduceLine(out[key], out[x], wave);
        out[key] = line.values;
        if (line.positions) out[x] = line.positions;
      }
    }
    return out;
  }

  function createStore(indexedDB) {
    let opening;
    function open() {
      if (!opening) opening = new Promise((resolve, reject) => {
        // Some privacy settings throw even when reading window.indexedDB.
        // Access it inside the promise so that the same silent fallback applies.
        const factory = indexedDB === undefined ? root.indexedDB : indexedDB;
        if (!factory) { reject(new Error('IndexedDB unavailable')); return; }
        const request = factory.open('voice-contour-v1', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('contours', {keyPath:'uid'});
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('IndexedDB blocked'));
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); opening = null; };
          resolve(db);
        };
      });
      return opening;
    }
    // Serialize reads and writes so a pending put cannot resurrect a deleted row.
    let queue = Promise.resolve();
    function transaction(mode, work) {
      const result = queue.then(async () => {
        const db = await open();
        return new Promise((resolve, reject) => {
          const tx = db.transaction('contours', mode);
          let value = null;
          tx.oncomplete = () => resolve(value);
          tx.onerror = tx.onabort = () => reject(tx.error);
          work(tx.objectStore('contours'), x => { value = x; });
        });
      }).catch(() => null); // Quota / privacy / unavailable storage never blocks analysis.
      queue = result;
      return result;
    }
    return {
      put(uid, contour, savedAt = Date.now()) {
        let data;
        try { data = prepare(contour); } catch (_) { return Promise.resolve(null); }
        return transaction('readwrite', (store, done) => {
          store.put({uid, savedAt, contour:data});
          const request = store.getAll();
          request.onsuccess = () => {
            const rows = request.result.sort((a, b) => b.savedAt - a.savedAt || String(b.uid).localeCompare(String(a.uid)));
            for (const row of rows.slice(MAX_RECORDS)) store.delete(row.uid);
            done(data);
          };
        });
      },
      get(uid) { return transaction('readonly', (store, done) => { const r = store.get(uid); r.onsuccess = () => done(r.result?.contour || null); }); },
      delete(uid) { return transaction('readwrite', store => store.delete(uid)); },
      clear() { return transaction('readwrite', store => store.clear()); }
    };
  }
  // 錄音留在這台裝置的瀏覽器裡，重新整理後紀錄清單裡的舊紀錄還能播放。
  // 只留最近 MAX_AUDIO 筆；存不進去（空間不足、隱私模式）就當作沒存，不影響分析與上傳。
  const MAX_AUDIO = 80;
  function createAudioStore(indexedDB) {
    let opening;
    function open() {
      if (!opening) opening = new Promise((resolve, reject) => {
        const factory = indexedDB === undefined ? root.indexedDB : indexedDB;
        if (!factory) { reject(new Error('IndexedDB unavailable')); return; }
        const request = factory.open('voice-audio-v1', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('audio', {keyPath:'uid'});
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('IndexedDB blocked'));
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); opening = null; };
          resolve(db);
        };
      });
      return opening;
    }
    let queue = Promise.resolve();
    function transaction(mode, work) {
      const result = queue.then(async () => {
        const db = await open();
        return new Promise((resolve, reject) => {
          const tx = db.transaction('audio', mode);
          let value = null;
          tx.oncomplete = () => resolve(value);
          tx.onerror = tx.onabort = () => reject(tx.error);
          work(tx.objectStore('audio'), x => { value = x; });
        });
      }).catch(() => null);
      queue = result;
      return result;
    }
    return {
      put(uid, blob, savedAt = Date.now()) {
        if (!uid || !blob) return Promise.resolve(null);
        return transaction('readwrite', (store, done) => {
          store.put({uid, savedAt, blob});
          const all = store.getAll();
          all.onsuccess = () => {
            const rows = all.result.sort((a, b) => b.savedAt - a.savedAt || String(b.uid).localeCompare(String(a.uid)));
            for (const row of rows.slice(MAX_AUDIO)) store.delete(row.uid);
            done(true);
          };
        });
      },
      get(uid) { return transaction('readonly', (store, done) => { const r = store.get(uid); r.onsuccess = () => done(r.result?.blob || null); }); },
      delete(uid) { return transaction('readwrite', store => store.delete(uid)); },
      clear() { return transaction('readwrite', store => store.clear()); }
    };
  }
  const api = {prepare, createStore, createAudioStore, MAX_BYTES, MAX_POINTS, MAX_RECORDS, MAX_AUDIO};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VoiceContourCache = api;
})(typeof window !== 'undefined' ? window : globalThis);
