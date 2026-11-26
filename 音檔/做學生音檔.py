#!/usr/bin/env python3
"""
產生校園學生對話情境的 20 個高表現力台灣神經語音示範音檔（4 情境 × 5 種情緒），
並自動打包成 `音檔/預設音檔庫.js`，讓網頁無論用 http://localhost 或直接點開 file:// 都能零錯誤秒播與測試！

執行：uv run --with edge-tts python3 音檔/做學生音檔.py
"""
import asyncio
import base64
import json
import math
import struct
import subprocess
import tempfile
import wave
from pathlib import Path
import edge_tts

AUDIO_DIR = Path(__file__).resolve().parent
SR = 24000

# 每個情境皆備齊 5 種情緒音檔：(檔名, 聲線, 台詞顯示文字, [(分段文字, rate, pitch, volume, pause_ms, gain_mult), ...])
JOBS = [
    # ===== S1：報告躺分隊友 阿凱 =====
    ("學生S1-真心", "zh-TW-HsiaoChenNeural", "哇～！你這次真的幫了超大的忙耶！太罩了吧！", [
        ("哇～！", "+16%", "+22Hz", "+8%", 60, 1.15),
        ("你這次真的幫了超大的忙耶！", "+15%", "+16Hz", "+6%", 70, 1.12),
        ("太罩了吧！", "+14%", "+20Hz", "+8%", 0, 1.15),
    ]),
    ("學生S1-平靜", "zh-TW-HsiaoChenNeural", "喔好，收到，那最後兩頁就先這樣吧。", [
        ("喔好，收到，", "+2%", "+0Hz", "+0%", 150, 0.95),
        ("那最後兩頁就先這樣吧。", "+0%", "-2Hz", "+0%", 0, 0.95),
    ]),
    ("學生S1-嘲諷", "zh-TW-HsiaoChenNeural", "喔…哇，你這次，真～的幫了超大的忙耶。", [
        ("喔…哇，", "-28%", "-12Hz", "-4%", 480, 0.92),
        ("你這次，", "-24%", "-9Hz", "-2%", 380, 0.92),
        ("真～的～", "-36%", "+14Hz", "+4%", 240, 1.02),
        ("幫了超大的忙耶。", "-30%", "-18Hz", "-8%", 0, 0.88),
    ]),
    ("學生S1-生氣", "zh-TW-HsiaoChenNeural", "欸太扯了吧！整週消失只貼這兩張亂七八糟的圖，明天怎麼上台啦！", [
        ("欸太扯了吧！", "+22%", "+18Hz", "+20%", 130, 1.35),
        ("整週消失只貼這兩張亂七八糟的圖，", "+20%", "+12Hz", "+18%", 120, 1.32),
        ("明天怎麼上台啦！", "+18%", "+15Hz", "+22%", 0, 1.38),
    ]),
    ("學生S1-委屈", "zh-TW-HsiaoChenNeural", "唉…算了啦，沒關係，剩下的簡報我自己熬夜改完就好。", [
        ("唉…算了啦，", "-26%", "-12Hz", "-14%", 620, 0.68),
        ("沒關係，", "-28%", "-15Hz", "-16%", 450, 0.64),
        ("剩下的簡報我自己熬夜改完就好。", "-30%", "-20Hz", "-20%", 0, 0.58),
    ]),

    # ===== S2：社團成發改期 小琳 =====
    ("學生S2-真心", "zh-TW-HsiaoYuNeural", "耶～！真的假的！居然爭取到壓軸加演一場，太棒了吧！", [
        ("耶～！真的假的！", "+18%", "+22Hz", "+8%", 70, 1.16),
        ("居然爭取到壓軸加演一場，", "+15%", "+16Hz", "+6%", 60, 1.12),
        ("太棒了吧！", "+15%", "+22Hz", "+8%", 0, 1.16),
    ]),
    ("學生S2-平靜", "zh-TW-HsiaoYuNeural", "好喔，我知道了，那我再跟團員確認一下新的時間。", [
        ("好喔，我知道了，", "+2%", "+0Hz", "+0%", 150, 0.95),
        ("那我再跟團員確認一下新的時間。", "+0%", "-2Hz", "+0%", 0, 0.95),
    ]),
    ("學生S2-嘲諷", "zh-TW-HsiaoYuNeural", "哇…好棒喔，我們這組，居然又～要改時間了耶。", [
        ("哇…", "-28%", "-10Hz", "-4%", 460, 0.92),
        ("好棒喔，", "-30%", "+12Hz", "+2%", 400, 0.98),
        ("我們這組，", "-24%", "-10Hz", "-4%", 320, 0.90),
        ("居然又要改時間了耶。", "-30%", "-18Hz", "-8%", 0, 0.86),
    ]),
    ("學生S2-生氣", "zh-TW-HsiaoYuNeural", "太誇張了吧！我們練了一整個月耶，為什麼每次都是我們這組被改時間！", [
        ("太誇張了吧！", "+22%", "+18Hz", "+22%", 130, 1.38),
        ("我們練了一整個月耶，", "+20%", "+14Hz", "+20%", 110, 1.34),
        ("為什麼每次都是我們這組被改時間！", "+19%", "+12Hz", "+22%", 0, 1.38),
    ]),
    ("學生S2-委屈", "zh-TW-HsiaoYuNeural", "唉…隨便啦，反正我們練那麼久也沒人在乎，你們說改就改吧。", [
        ("唉…隨便啦，", "-26%", "-12Hz", "-14%", 600, 0.68),
        ("反正我們練那麼久也沒人在乎，", "-28%", "-16Hz", "-18%", 460, 0.62),
        ("你們說改就改吧。", "-32%", "-20Hz", "-22%", 0, 0.56),
    ]),

    # ===== S3：獨扛校慶海報 小宇 =====
    ("學生S3-真心", "zh-TW-HsiaoChenNeural", "好啊快去買！只剩最後兩筆就畫完了，順便幫我帶一杯無糖綠茶謝啦！", [
        ("好啊快去買！", "+16%", "+20Hz", "+8%", 70, 1.14),
        ("只剩最後兩筆就畫完了，", "+14%", "+15Hz", "+6%", 70, 1.12),
        ("順便幫我帶一杯無糖綠茶謝啦！", "+15%", "+18Hz", "+8%", 0, 1.14),
    ]),
    ("學生S3-平靜", "zh-TW-HsiaoChenNeural", "喔好啊，你先去福利社沒關係，這邊我收尾就好。", [
        ("喔好啊，你先去福利社沒關係，", "+2%", "+0Hz", "+0%", 150, 0.95),
        ("這邊我收尾就好。", "+0%", "-2Hz", "+0%", 0, 0.95),
    ]),
    ("學生S3-嘲諷", "zh-TW-HsiaoChenNeural", "喔…去啊，反正海報從頭到尾都是我在畫，你慢慢逛喔。", [
        ("喔…去啊，", "-28%", "-12Hz", "-4%", 480, 0.92),
        ("反正海報從頭到尾，", "-25%", "-8Hz", "-2%", 340, 0.92),
        ("都是我在畫，", "-32%", "+10Hz", "+2%", 320, 0.96),
        ("你慢慢逛喔。", "-30%", "-18Hz", "-8%", 0, 0.86),
    ]),
    ("學生S3-生氣", "zh-TW-HsiaoChenNeural", "剩半小時就要交了你還要去買珍奶？！我都自己畫三個小時了耶！", [
        ("剩半小時就要交了你還要去買珍奶？！", "+21%", "+18Hz", "+22%", 130, 1.38),
        ("我都自己畫三個小時了耶！", "+20%", "+14Hz", "+22%", 0, 1.38),
    ]),
    ("學生S3-委屈", "zh-TW-HsiaoChenNeural", "沒關係啦…你去買吧，剩下的…我自己一個人弄完就好。", [
        ("沒關係啦…", "-26%", "-12Hz", "-14%", 640, 0.66),
        ("你去買吧，剩下的…", "-28%", "-16Hz", "-18%", 480, 0.62),
        ("我自己一個人弄完就好。", "-32%", "-22Hz", "-22%", 0, 0.56),
    ]),

    # ===== S4：考前閒聊 小安 =====
    ("學生S4-真心", "zh-TW-HsiaoYuNeural", "哈哈我剛把考古題全部算通了！這次超有信心，要不要教你那幾題公式！", [
        ("哈哈我剛把考古題全部算通了！", "+16%", "+20Hz", "+8%", 70, 1.15),
        ("這次超有信心，", "+15%", "+18Hz", "+6%", 60, 1.12),
        ("要不要教你那幾題公式！", "+14%", "+20Hz", "+8%", 0, 1.15),
    ]),
    ("學生S4-平靜", "zh-TW-HsiaoYuNeural", "嗯，應該還可以吧，我剛把第三章課本看完而已。", [
        ("嗯，應該還可以吧，", "+2%", "+0Hz", "+0%", 150, 0.95),
        ("我剛把第三章課本看完而已。", "+0%", "-2Hz", "+0%", 0, 0.95),
    ]),
    ("學生S4-嘲諷", "zh-TW-HsiaoYuNeural", "呵…一點都不難喔，不過才五十個公式而已，真～輕鬆耶。", [
        ("呵…一點都不難喔，", "-28%", "-12Hz", "-4%", 460, 0.92),
        ("不過才五十個公式而已，", "-24%", "-8Hz", "-2%", 360, 0.92),
        ("真～輕鬆耶。", "-34%", "-18Hz", "-8%", 0, 0.88),
    ]),
    ("學生S4-生氣", "zh-TW-HsiaoYuNeural", "煩死人了啦！老師考前一天才臨時加考兩大章，根本背不完啊！", [
        ("煩死人了啦！", "+22%", "+18Hz", "+22%", 130, 1.38),
        ("老師考前一天才臨時加考兩大章，", "+20%", "+14Hz", "+20%", 110, 1.34),
        ("根本背不完啊！", "+19%", "+14Hz", "+22%", 0, 1.38),
    ]),
    ("學生S4-委屈", "zh-TW-HsiaoYuNeural", "嗯…應該還可以吧…其實我看了三遍還是看不懂，這次死定了。", [
        ("嗯…", "-26%", "-12Hz", "-14%", 560, 0.66),
        ("應該還可以吧…", "-28%", "-16Hz", "-18%", 500, 0.62),
        ("其實我看了三遍還是看不懂，這次死定了。", "-30%", "-20Hz", "-22%", 0, 0.56),
    ]),
]


async def synth_part(text, voice, rate, pitch, volume, gain_mult, mp3_path, wav_path):
    fallbacks = [
        (voice, rate, pitch, volume),
        ("zh-TW-HsiaoChenNeural", rate, pitch, volume),
        (voice, "+0%", "+0Hz", "+0%"),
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
            await asyncio.sleep(0.35)
    else:
        raise last_err or RuntimeError(f"Failed synth {text}")

    subprocess.run(
        ["afconvert", "-f", "WAVE", "-d", f"LEI16@{SR}", "-c", "1", str(mp3_path), str(wav_path)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    )
    with wave.open(str(wav_path), "rb") as w:
        raw = w.readframes(w.getnframes())
    samples = list(struct.unpack(f"<{len(raw)//2}h", raw))
    pad = int(SR * 0.025)
    s0 = 0
    while s0 < len(samples) and abs(samples[s0]) < 220:
        s0 += 1
    s1 = len(samples) - 1
    while s1 > s0 and abs(samples[s1]) < 220:
        s1 -= 1
    seg = samples[max(0, s0 - pad):min(len(samples), s1 + pad + 1)]
    if gain_mult != 1.0:
        seg = [max(-32700, min(32700, int(x * gain_mult))) for x in seg]
    fade = min(int(SR * 0.008), max(1, len(seg) // 4))
    for i in range(fade):
        g = 0.5 * (1 - math.cos(math.pi * i / fade))
        seg[i] = int(seg[i] * g)
        seg[-1 - i] = int(seg[-1 - i] * g)
    return seg


async def build_one(sem, tdir, job):
    name, voice, line_text, parts = job
    out_m4a = AUDIO_DIR / f"{name}.m4a"
    async with sem:
        out_samples = [0] * int(SR * 0.03)
        for idx, (txt, rate, pitch, vol, pause_ms, gain_mult) in enumerate(parts):
            seg = await synth_part(
                txt, voice, rate, pitch, vol, gain_mult,
                tdir / f"{name}_{idx}.mp3", tdir / f"{name}_{idx}.wav"
            )
            out_samples.extend(seg)
            if pause_ms > 0:
                out_samples.extend([0] * int(SR * pause_ms / 1000))
        out_samples.extend([0] * int(SR * 0.07))
        out_wav = tdir / f"{name}_out.wav"
        with wave.open(str(out_wav), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes(struct.pack(f"<{len(out_samples)}h", *out_samples))
        if out_m4a.exists():
            out_m4a.unlink()
        subprocess.run(
            ["afconvert", "-f", "m4af", "-d", "aac", str(out_wav), str(out_m4a)],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        dur = round(len(out_samples) / SR, 2)
        print(f"做好 {out_m4a.name} ({dur}s, {out_m4a.stat().st_size} bytes)")
        return f"音檔/{out_m4a.name}", out_m4a, line_text, dur


async def main():
    sem = asyncio.Semaphore(3)
    with tempfile.TemporaryDirectory() as td:
        tdir = Path(td)
        results = await asyncio.gather(*(build_one(sem, tdir, job) for job in JOBS))

    bundle = {}
    meta = {}
    for rel_path, m4a_path, line_text, dur in results:
        b64 = base64.b64encode(m4a_path.read_bytes()).decode("ascii")
        bundle[rel_path] = b64
        meta[rel_path] = {"line": line_text, "dur": dur}

    js_out = AUDIO_DIR / "預設音檔庫.js"
    js_content = (
        "// 自動產生的校園情境 20 組預設情緒音檔 Base64 內嵌庫（支援 file:// 與離線直接播放與測試）\n"
        f"window.PRESET_AUDIO_META = {json.dumps(meta, ensure_ascii=False, indent=2)};\n"
        f"window.PRESET_AUDIO_B64 = {json.dumps(bundle, ensure_ascii=False)};\n"
    )
    js_out.write_text(js_content, encoding="utf-8")
    print(f"已打包 {len(bundle)} 個預設音檔至 {js_out.name} ({round(js_out.stat().st_size / 1024, 1)} KB)")


if __name__ == "__main__":
    asyncio.run(main())
