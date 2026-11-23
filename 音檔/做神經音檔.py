#!/usr/bin/env python3
"""
使用免費的微軟神經網路台灣中文語音（edge-tts）產生「讀不出情緒的客服」8 個音檔。
特色：
- 四位顧客使用不同男女台灣神經聲線（HsiaoChen / YunJhe / HsiaoYu）
- 真心版整句自然流暢；嘲諷／放棄版分段控制語速、音高、音量並精準拼接情緒停頓
- 自動裁切過長前後空白、做平滑淡入淡出避免爆音，並輸出精準的字幕 seg 與 dur 時間表

執行方式：
  uv run --with edge-tts python3 音檔/做神經音檔.py
"""
import asyncio
import json
import math
import os
import struct
import subprocess
import tempfile
import wave
from pathlib import Path

import edge_tts

AUDIO_DIR = Path(__file__).resolve().parent
SR = 24000

# (case_id, version, voice, segments_spec)
# single_spec: {"mode": "single", "speak": "...", "rate": "...", "pitch": "...", "volume": "...", "display_segs": [...]}
# splice_spec: {"mode": "splice", "parts": [{"display": "...", "speak": "...", "rate": "...", "pitch": "...", "volume": "...", "pause_after_ms": 0}, ...]}
JOBS = [
    (1, "真心", "zh-TW-HsiaoChenNeural", {
        "mode": "single",
        "speak": "你們的服務真是太好了！",
        "rate": "+8%", "pitch": "+6Hz", "volume": "+0%",
        "display_segs": ["你們的服務", "真是", "太好了。"]
    }),
    (1, "嘲諷", "zh-TW-HsiaoChenNeural", {
        "mode": "splice",
        "parts": [
            {"display": "你們的服務", "speak": "你們的服務，", "rate": "-14%", "pitch": "-8Hz",  "volume": "+0%", "pause_after_ms": 460},
            {"display": "真是",       "speak": "真是",         "rate": "-28%", "pitch": "+4Hz",  "volume": "+0%", "pause_after_ms": 250},
            {"display": "太好了。",   "speak": "太好了。",     "rate": "-30%", "pitch": "-10Hz", "volume": "+0%", "pause_after_ms": 0},
        ]
    }),
    (2, "真心", "zh-TW-YunJheNeural", {
        "mode": "single",
        "speak": "哇！好棒喔，又一次！",
        "rate": "+10%", "pitch": "+10Hz", "volume": "+0%",
        "display_segs": ["哇，", "好棒喔，", "又一次。"]
    }),
    (2, "嘲諷", "zh-TW-YunJheNeural", {
        "mode": "splice",
        "parts": [
            {"display": "哇，",     "speak": "哇，",     "rate": "-24%", "pitch": "-6Hz",  "volume": "+0%", "pause_after_ms": 360},
            {"display": "好棒喔，", "speak": "好棒喔，", "rate": "-26%", "pitch": "-10Hz", "volume": "+0%", "pause_after_ms": 480},
            {"display": "又一次。", "speak": "又一次。", "rate": "-20%", "pitch": "-12Hz", "volume": "+0%", "pause_after_ms": 0},
        ]
    }),
    (3, "真心", "zh-TW-HsiaoYuNeural", {
        "mode": "single",
        "speak": "沒關係，我自己想辦法就好！",
        "rate": "+6%", "pitch": "+5Hz", "volume": "+0%",
        "display_segs": ["沒關係，", "我自己", "想辦法", "就好。"]
    }),
    (3, "嘲諷", "zh-TW-HsiaoYuNeural", {
        "mode": "splice",
        "parts": [
            {"display": "沒關係，", "speak": "沒關係，",   "rate": "-22%", "pitch": "-10Hz", "volume": "-10%", "pause_after_ms": 660},
            {"display": "我自己",   "speak": "我自己",     "rate": "-24%", "pitch": "-12Hz", "volume": "-15%", "pause_after_ms": 320},
            {"display": "想辦法",   "speak": "想辦法",     "rate": "-24%", "pitch": "-13Hz", "volume": "-16%", "pause_after_ms": 120},
            {"display": "就好。",   "speak": "就好。",     "rate": "-28%", "pitch": "-15Hz", "volume": "-20%", "pause_after_ms": 0},
        ]
    }),
    (4, "真心", "zh-TW-YunJheNeural", {
        "mode": "single",
        "speak": "嗯，還可以啦。",
        "rate": "+2%", "pitch": "+4Hz", "volume": "+0%",
        "display_segs": ["嗯，", "還可以啦。"]
    }),
    (4, "嘲諷", "zh-TW-YunJheNeural", {
        "mode": "splice",
        "parts": [
            {"display": "嗯，",       "speak": "嗯，",       "rate": "-15%", "pitch": "-4Hz", "volume": "-4%", "pause_after_ms": 340},
            {"display": "還可以啦。", "speak": "還可以啦。", "rate": "-14%", "pitch": "-5Hz", "volume": "-4%", "pause_after_ms": 0},
        ]
    }),
]


async def synth_mp3(text: str, voice: str, rate: str, pitch: str, volume: str, out_mp3: Path):
    comm = edge_tts.Communicate(text, voice=voice, rate=rate, pitch=pitch, volume=volume)
    words = []
    with open(out_mp3, "wb") as f:
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                words.append({
                    "text": chunk["text"],
                    "offset": chunk["offset"] / 1e7,
                    "duration": chunk["duration"] / 1e7,
                })
    return words


def mp3_to_pcm_samples(mp3_path: Path, wav_path: Path):
    subprocess.run(
        ["afconvert", "-f", "WAVE", "-d", f"LEI16@{SR}", "-c", "1", str(mp3_path), str(wav_path)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    )
    with wave.open(str(wav_path), "rb") as w:
        raw = w.readframes(w.getnframes())
    return list(struct.unpack(f"<{len(raw)//2}h", raw))


def trim_silence(samples, thresh=220, pad_ms=30):
    pad = int(SR * pad_ms / 1000)
    n = len(samples)
    start = 0
    while start < n and abs(samples[start]) < thresh:
        start += 1
    end = n - 1
    while end > start and abs(samples[end]) < thresh:
        end -= 1
    s0 = max(0, start - pad)
    s1 = min(n, end + pad + 1)
    seg = samples[s0:s1]
    # 8ms 淡入淡出避免拼接爆音
    fade = min(int(SR * 0.008), len(seg) // 4)
    for i in range(fade):
        gain = 0.5 * (1 - math.cos(math.pi * i / fade))
        seg[i] = int(seg[i] * gain)
        seg[-1 - i] = int(seg[-1 - i] * gain)
    return seg, s0 / SR


def write_m4a(samples, tmp_wav: Path, out_m4a: Path):
    with wave.open(str(tmp_wav), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(struct.pack(f"<{len(samples)}h", *samples))
    subprocess.run(
        ["afconvert", "-f", "m4af", "-d", "aac", str(tmp_wav), str(out_m4a)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    )


def map_single_segs(display_segs, words, trim_start_s, total_dur):
    """將 edge-tts WordBoundary 對應到顯示分段，確保時間單調遞增且落在音檔總長內。"""
    if not words:
        # 依字數比例平均切分
        total_chars = sum(len(s) for s in display_segs)
        cur = 0.0
        out = []
        for s in display_segs:
            d = total_dur * (len(s) / total_chars)
            out.append([s, round(cur, 2), round(cur + d, 2)])
            cur += d
        return out

    # 建立字元層級時間軸
    char_times = []
    for w in words:
        txt = w["text"].strip()
        if not txt:
            continue
        t0 = max(0.0, w["offset"] - trim_start_s)
        dt = w["duration"] / max(1, len(txt))
        for i, ch in enumerate(txt):
            char_times.append((ch, t0 + i * dt, t0 + (i + 1) * dt))

    def clean(s):
        return "".join(c for c in s if c not in "，。！？、 ")

    out = []
    idx = 0
    for s in display_segs:
        c = clean(s)
        matched = []
        for ch in c:
            while idx < len(char_times) and char_times[idx][0] != ch:
                idx += 1
            if idx < len(char_times):
                matched.append(char_times[idx])
                idx += 1
        if matched:
            st = max(0.0, matched[0][1])
            ed = min(total_dur, matched[-1][2])
            out.append([s, round(st, 2), round(max(st + 0.08, ed), 2)])
        else:
            prev_end = out[-1][2] if out else 0.0
            out.append([s, round(prev_end, 2), round(min(total_dur, prev_end + 0.3), 2)])
    if out:
        out[-1][2] = round(total_dur, 2)
    return out


async def main():
    meta = {}
    with tempfile.TemporaryDirectory() as td:
        tdir = Path(td)
        for cid, ver, voice, spec in JOBS:
            out_m4a = AUDIO_DIR / f"{cid}-{ver}.m4a"
            if spec["mode"] == "single":
                mp3 = tdir / f"{cid}_{ver}.mp3"
                wav = tdir / f"{cid}_{ver}.wav"
                words = await synth_mp3(spec["speak"], voice, spec["rate"], spec["pitch"], spec["volume"], mp3)
                samples = mp3_to_pcm_samples(mp3, wav)
                trimmed, trim_s = trim_silence(samples, pad_ms=40)
                # 尾巴加 80ms 自然留白
                final_samples = trimmed + [0] * int(SR * 0.08)
                write_m4a(final_samples, tdir / f"{cid}_{ver}_out.wav", out_m4a)
                dur = round(len(final_samples) / SR, 2)
                segs = map_single_segs(spec["display_segs"], words, trim_s, dur)
            else:
                final_samples = [0] * int(SR * 0.03)
                segs = []
                for pi, part in enumerate(spec["parts"]):
                    mp3 = tdir / f"{cid}_{ver}_{pi}.mp3"
                    wav = tdir / f"{cid}_{ver}_{pi}.wav"
                    await synth_mp3(part["speak"], voice, part["rate"], part["pitch"], part["volume"], mp3)
                    samples = mp3_to_pcm_samples(mp3, wav)
                    trimmed, _ = trim_silence(samples, pad_ms=25)
                    st = len(final_samples) / SR
                    final_samples.extend(trimmed)
                    ed = len(final_samples) / SR
                    segs.append([part["display"], round(st, 2), round(ed, 2)])
                    if part["pause_after_ms"] > 0:
                        final_samples.extend([0] * int(SR * part["pause_after_ms"] / 1000))
                final_samples.extend([0] * int(SR * 0.08))
                write_m4a(final_samples, tdir / f"{cid}_{ver}_out.wav", out_m4a)
                dur = round(len(final_samples) / SR, 2)

            meta[f"{cid}-{ver}"] = {"voice": voice, "dur": dur, "seg": segs}
            print(f"做好 {out_m4a.name} ({voice}, {dur}s) -> {segs}")

    print("\n=== JSON_META ===")
    print(json.dumps(meta, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
