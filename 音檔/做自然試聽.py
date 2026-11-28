#!/usr/bin/env python3
"""產生獨立試聽音檔，不覆蓋正式示範庫。

執行：uv run --with edge-tts==7.3.1 python 音檔/做自然試聽.py
每段以整句送入 TTS；語氣標籤是設計方向，不代表經驗證的情緒。
"""
import asyncio
import json
from pathlib import Path

import edge_tts

OUT = Path(__file__).resolve().parent / "自然試聽"
VOICE = "zh-TW-HsiaoChenNeural"
SAMPLES = [
    {"id": "01-warm", "tone": "真心開心", "old": "學生S1-真心.m4a",
     "text": "哇，你這次真的幫了超大的忙耶！太罩了吧！", "rate": "+3%", "pitch": "+2Hz"},
    {"id": "02-calm", "tone": "平靜回應", "old": "學生S1-平靜.m4a",
     "text": "喔好，收到。那最後兩頁就先這樣吧。", "rate": "+0%", "pitch": "+0Hz"},
    {"id": "03-ironic", "tone": "帶點反諷", "old": "學生S1-嘲諷.m4a",
     "text": "喔，哇。你這次，真的幫了超大的忙耶。", "rate": "-5%", "pitch": "-2Hz"},
    {"id": "04-upset", "tone": "不滿生氣", "old": "學生S1-生氣.m4a",
     "text": "欸，太扯了吧！整週消失，只貼這兩張亂七八糟的圖，明天怎麼上台啦！", "rate": "+4%", "pitch": "+2Hz"},
    {"id": "05-tired", "tone": "疲倦委屈", "old": "學生S1-委屈.m4a",
     "text": "唉，算了啦。沒關係，剩下的簡報，我自己熬夜改完就好。", "rate": "-6%", "pitch": "-2Hz"},
]


async def main():
    OUT.mkdir(exist_ok=True)
    for sample in SAMPLES:
        output = OUT / (sample["id"] + ".mp3")
        # Generate to a temporary file so a failed request never replaces a complete clip.
        temp = output.with_suffix(".tmp.mp3")
        for attempt in range(3):
            try:
                await edge_tts.Communicate(
                    sample["text"], voice=VOICE, rate=sample["rate"],
                    pitch=sample["pitch"], volume="+0%",
                ).save(str(temp))
                if temp.stat().st_size < 1000:
                    raise RuntimeError("Empty or incomplete TTS response")
                temp.replace(output)
                break
            except Exception:
                temp.unlink(missing_ok=True)
                if attempt == 2:
                    raise
                await asyncio.sleep(1)
        print(f"完成 {sample['tone']}：{output.name}", flush=True)
    (OUT / "samples.json").write_text(json.dumps({
        "source": "Microsoft Edge TTS", "voice": VOICE, "synthetic": True,
        "method": "每段一次整句合成；不分段拼接、不人工插入靜音、不後製變速或變調。",
        "note": "語氣標籤為試聽方向。此引擎未提供本次可用的情緒指令；自然程度與情緒表現需試聽評估。",
        "samples": SAMPLES,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    asyncio.run(main())
