#!/usr/bin/env python3
"""
產生校園學生對話情境的 8 個台灣神經網路示範音檔（edge-tts）。
執行：uv run --with edge-tts python3 音檔/做學生音檔.py
"""
import asyncio
import math
import struct
import subprocess
import tempfile
import wave
from pathlib import Path
import edge_tts

AUDIO_DIR = Path(__file__).resolve().parent
SR = 24000

JOBS = [
    ("學生1-真心", "zh-TW-HsiaoChenNeural", [
        ("哇！你這次真的幫了超大的忙耶！", "+10%", "+8Hz", "+0%", 0),
    ]),
    ("學生1-嘲諷", "zh-TW-HsiaoChenNeural", [
        ("哇，", "-24%", "-6Hz", "+0%", 380),
        ("你這次，", "-20%", "-8Hz", "+0%", 320),
        ("真的幫了超大的忙耶。", "-26%", "-10Hz", "+0%", 0),
    ]),
    ("學生2-真心", "zh-TW-HsiaoYuNeural", [
        ("好棒喔！居然又加演一次！", "+10%", "+8Hz", "+0%", 0),
    ]),
    ("學生2-生氣", "zh-TW-HsiaoYuNeural", [
        ("太誇張了吧！", "+8%", "+6Hz", "+12%", 180),
        ("怎麼又是我們這組改時間！", "+6%", "+2Hz", "+12%", 0),
    ]),
    ("學生3-平靜", "zh-TW-HsiaoChenNeural", [
        ("沒關係啦，剩下的我自己弄完就好！", "+6%", "+5Hz", "+0%", 0),
    ]),
    ("學生3-委屈", "zh-TW-HsiaoChenNeural", [
        ("沒關係啦，", "-24%", "-10Hz", "-12%", 620),
        ("剩下的，", "-25%", "-12Hz", "-15%", 340),
        ("我自己弄完就好。", "-28%", "-14Hz", "-18%", 0),
    ]),
    ("學生4-平靜", "zh-TW-HsiaoYuNeural", [
        ("嗯，應該還可以吧。", "+2%", "+2Hz", "+0%", 0),
    ]),
    ("學生4-委屈", "zh-TW-HsiaoYuNeural", [
        ("嗯，", "-20%", "-8Hz", "-8%", 460),
        ("應該還可以吧。", "-22%", "-10Hz", "-10%", 0),
    ]),
]

async def synth_part(text, voice, rate, pitch, volume, mp3_path, wav_path):
    fallbacks = [
        (voice, rate, pitch, volume),
        ("zh-TW-HsiaoChenNeural", rate, pitch, volume),
        ("zh-TW-HsiaoChenNeural", "+0%", "+0Hz", "+0%"),
    ]
    last_err = None
    for v_name, r, p, vol in fallbacks:
        try:
            comm = edge_tts.Communicate(text, voice=v_name, rate=r, pitch=p, volume=vol)
            with open(mp3_path, "wb") as f:
                async for ch in comm.stream():
                    if ch["type"] == "audio":
                        f.write(ch["data"])
            if mp3_path.exists() and mp3_path.stat().st_size > 200:
                break
        except Exception as e:
            last_err = e
            await asyncio.sleep(0.3)
    else:
        raise last_err or RuntimeError(f"Failed synth {text}")
    subprocess.run(["afconvert", "-f", "WAVE", "-d", f"LEI16@{SR}", "-c", "1", str(mp3_path), str(wav_path)],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with wave.open(str(wav_path), "rb") as w:
        raw = w.readframes(w.getnframes())
    samples = list(struct.unpack(f"<{len(raw)//2}h", raw))
    pad = int(SR * 0.028)
    s0 = 0
    while s0 < len(samples) and abs(samples[s0]) < 220: s0 += 1
    s1 = len(samples) - 1
    while s1 > s0 and abs(samples[s1]) < 220: s1 -= 1
    seg = samples[max(0, s0 - pad):min(len(samples), s1 + pad + 1)]
    fade = min(int(SR * 0.008), len(seg) // 4)
    for i in range(fade):
        g = 0.5 * (1 - math.cos(math.pi * i / fade))
        seg[i] = int(seg[i] * g)
        seg[-1 - i] = int(seg[-1 - i] * g)
    return seg

async def main():
    with tempfile.TemporaryDirectory() as td:
        tdir = Path(td)
        for name, voice, parts in JOBS:
            out_m4a = AUDIO_DIR / f"{name}.m4a"
            if out_m4a.exists() and out_m4a.stat().st_size > 2000:
                print(f"已存在 {out_m4a.name} ({out_m4a.stat().st_size} bytes)")
                continue
            out_samples = [0] * int(SR * 0.03)
            for idx, (txt, rate, pitch, vol, pause_ms) in enumerate(parts):
                seg = await synth_part(txt, voice, rate, pitch, vol, tdir / f"{name}_{idx}.mp3", tdir / f"{name}_{idx}.wav")
                out_samples.extend(seg)
                if pause_ms > 0:
                    out_samples.extend([0] * int(SR * pause_ms / 1000))
            out_samples.extend([0] * int(SR * 0.08))
            out_wav = tdir / f"{name}_out.wav"
            with wave.open(str(out_wav), "wb") as w:
                w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
                w.writeframes(struct.pack(f"<{len(out_samples)}h", *out_samples))
            subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", str(out_wav), str(out_m4a)],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            print(f"做好 {out_m4a.name} ({round(len(out_samples)/SR, 2)}s)")

if __name__ == "__main__":
    asyncio.run(main())
