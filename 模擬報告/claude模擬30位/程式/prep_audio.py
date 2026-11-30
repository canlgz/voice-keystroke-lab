"""做一位模擬測試者的假人聲與逐字稿（第二版）。
usage: WORK=<資料夾> python3 -I prep_audio.py AI模擬01 [AI模擬02 ...] [--no-asr]

和上一批的差別：
- 音高不再用 Mac `say` 的 pbas（不同聲音對應亂跳），改用「後製變速變調」：整句音高、句尾上揚或下沉、
  嘲諷的關鍵字突然拉高，都用逐段改變播放速度做出來；語速用 say 的 -r 補回。
- 音量起伏用後製的音量包絡（生氣有幾個字特別重、委屈越講越小聲），不用 say 的 volm（有些聲音會斷掉）。
- 表現力很平的人演起來也會有一點差別（有效表現力 = 0.45 + 0.6 × 人物表的表現力）。
- 每一句先決定「自己聽完覺得像不像」，存在 manifest，現場操作照這個點校正。
寫到 $WORK/clips/<代稱>/：每句一個 wav，加 manifest.json。
"""
import json, math, os, random, re, subprocess, sys, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.environ.get('WORK', os.path.join(HERE, 'work'))
VOICE_TEXT = os.environ.get('VOICE_TEXT', 'voice-text')  # Mac 本機語音辨識小工具
P = {p['id']: p for p in json.load(open(os.path.join(HERE, 'personas.json')))}
LINES = json.load(open(os.path.join(HERE, 'lines.json')))
CAL = ["報告是星期五早上八點上台。", "簡報總共十二頁，我負責最後兩頁。", "社團成發改到下週三晚上七點。"]
SCENE_LINES = {
    ('S1', '冷淡嘲諷'): ["喔，哇。你這次，|真的幫了超大的忙耶。", "喔，你這次|真的幫了超大的忙耶。"],
    ('S1', '真心開心'): ["哇，你這次真的幫了超大的忙耶！太罩了吧！", "哇，你這次真的幫了超大的忙，太罩了！"],
    ('S2', '激動生氣'): ["太誇張了吧！我們練了一整個月耶，為什麼每次都是我們這組被改時間！", "太誇張了吧！練了一整個月，為什麼又是我們這組被改時間！"],
    ('S2', '真心開心'): ["耶～！真的假的！居然爭取到壓軸加演一場，太棒了吧！", "真的假的！我們爭取到壓軸加演一場，太棒了吧！"],
    ('S3', '放棄委屈'): ["沒關係啦…你去買吧，剩下的…我自己一個人弄完就好。", "沒關係啦…你去吧，剩下的我自己弄完就好。"],
    ('S3', '平靜自然'): ["喔好啊，你先去福利社沒關係，這邊我收尾就好。", "好啊，你先去福利社，這邊我收尾就好。"],
}
EMOS = ['真心開心', '平靜自然', '冷淡嘲諷', '激動生氣', '放棄委屈']
# 舊人物表的「平常音高」是相對這些頻率的半音數；實際合成聲的原始音高是另外量的。
OLD_F0 = {'Eddy': 119, 'Reed': 106, 'Rocko': 86.5, 'Grandpa': 94, 'Grandma': 115, 'Meijia': 216, 'Flo': 222, 'Sandy': 250, 'Shelley': 168}
VOICE_F0 = {'Eddy': 109, 'Reed': 102, 'Rocko': 103, 'Grandpa': 96, 'Grandma': 110, 'Meijia': 222, 'Flo': 205, 'Sandy': 222, 'Shelley': 160}
F0_MIN, F0_MAX = 112.0, 255.0
SR = 48000


def say_name(v):
    return v if v == 'Meijia' else f'{v} (Chinese (Taiwan))'


def eff_scale(p):
    return 0.45 + 0.6 * p['expressScale']


def base_f0(p):
    return min(F0_MAX, max(F0_MIN, OLD_F0[p['voice']] * 2 ** (p['pitchSemitone'] / 12)))


def say_wav(p, text, rate):
    tmp = os.path.join(WORK, 'tmp')
    os.makedirs(tmp, exist_ok=True)
    aiff = os.path.join(tmp, f'{p["id"]}.aiff')
    wav = aiff[:-5] + '.wav'
    for attempt in range(4):  # Mac `say` 偶爾會卡住不結束：逾時就換一點點語速再試
        try:
            subprocess.run(['say', '-v', say_name(p['voice']), '-r', str(int(rate) + attempt * 3), '-o', aiff, text], check=True, timeout=40)
            break
        except subprocess.TimeoutExpired:
            if attempt == 3:
                raise
    subprocess.run(['afconvert', '-f', 'WAVE', '-d', f'LEI16@{SR}', '-c', '1', aiff, wav], check=True)
    os.remove(aiff)
    with wave.open(wav) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').astype(np.float32) / 32768
    os.remove(wav)
    return x


def trim(x, th=0.004):
    idx = np.where(np.abs(x) > th)[0]
    return x[idx[0]:idx[-1] + 1] if len(idx) else x


def varispeed(x, st_curve):
    """st_curve(u) → 半音（u 是在原始音檔裡的位置 0..1）。音高乘上 2^(st/12)，局部速度也跟著變。"""
    n = len(x)
    u = np.arange(n) / max(1, n - 1)
    k = 2 ** (st_curve(u) / 12)
    out_t = np.cumsum(1 / k)
    m = int(out_t[-1])
    pos = np.interp(np.arange(m), out_t, np.arange(n))
    return np.interp(pos, np.arange(n), x).astype(np.float32)


def smoothstep(a, b, u):
    t = np.clip((u - a) / max(1e-6, b - a), 0, 1)
    return t * t * (3 - 2 * t)


def write_wav(path, x):
    peak = float(np.max(np.abs(x))) if len(x) else 0
    if peak > 0.95:
        x = x * (0.95 / peak)
    pad = np.zeros(int(SR * 0.05), dtype=np.float32)
    y = np.concatenate([pad, x, pad])
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(y, -1, 1) * 32767).astype('<i2').tobytes())
    return round(len(y) / SR, 2)


def keyword_span(text):
    """'|' 後面三個字是要拉高拖長的關鍵字；回傳（前段字數、關鍵字字數、全句字數）。"""
    if '|' not in text:
        return None
    pre, post = text.split('|', 1)
    count = lambda s: len(re.findall(r'[一-鿿]', s))
    return count(pre), min(3, count(post)), count(pre) + count(post)


def render(p, text, emo, rng):
    """回傳（say 文字、say 語速、音高曲線、音量曲線、上傳時加的音量 dB、說明）。"""
    s = eff_scale(p) * rng.uniform(0.85, 1.15)
    rate = p['rateWpm']
    st0 = 12 * math.log2(base_f0(p) / VOICE_F0[p['voice']])
    plain = text.replace('|', '')
    say_text = plain
    gain = 0.0
    curve = lambda u: np.full_like(u, st0)
    env = lambda u: np.ones_like(u)
    kw = keyword_span(text)
    if emo == '平靜自然':
        d = rng.uniform(-0.4, 0.4)
        rate *= rng.uniform(0.95, 1.05)
        curve = lambda u, d=d: np.full_like(u, st0 + d)
        if rng.random() < p['pauseTendency'] * 0.5:
            say_text = say_text.replace('，', f'，[[slnc {int(rng.uniform(200, 420))}]]', 1)
    elif emo == '真心開心':
        up = rng.uniform(3.0, 4.2) * s
        rise = rng.uniform(3.5, 5.0) * s
        rate *= 1 + rng.uniform(0.15, 0.28) * s
        gain = rng.uniform(2, 4) * s
        # 整句偏高，最後三分之一明顯往上揚
        curve = lambda u, up=up, rise=rise: st0 + up + 0.5 * s * np.sin(np.pi * np.clip(u / 0.55, 0, 1)) + rise * smoothstep(0.55, 0.95, u)
        env = lambda u: 1 + 0.2 * smoothstep(0.55, 1.0, u)
    elif emo == '激動生氣':
        up = rng.uniform(3.0, 4.0) * s
        fall = rng.uniform(4.0, 6.0) * s
        rate *= 1 + rng.uniform(0.10, 0.22) * s
        gain = min(7.0, rng.uniform(5, 7) * s)
        # 一開口就衝很高，句尾重重往下砸
        curve = lambda u, up=up, fall=fall: st0 + up + 0.8 * s * (1 - smoothstep(0.0, 0.4, u)) - fall * smoothstep(0.5, 0.95, u)
        # 幾個字特別重（加重幅度溫和，避免網站把其他字誤算成停頓）
        hits = sorted(rng.uniform(0.05, 0.9) for _ in range(rng.choice([3, 4])))
        boost = 10 ** (rng.uniform(6, 8) * min(1.2, s) / 20)

        def env(u, hits=hits, boost=boost):
            g = np.full_like(u, 0.82)
            for h in hits:
                g += (boost - 0.82) * np.exp(-0.5 * ((u - h) / 0.055) ** 2)
            return np.minimum(g, boost)
    elif emo == '冷淡嘲諷':
        down = rng.uniform(0.5, 1.1) * s
        jump = rng.uniform(3.5, 5.5) * s
        rate *= 1 - rng.uniform(0.18, 0.30) * min(s, 1.2)
        pause = int(rng.uniform(420, 750) * min(1.1, s + 0.3))
        if kw:
            pre_n, kw_n, tot = kw
            pre, post = text.split('|', 1)
            say_text = f'{pre}[[slnc {pause}]]{post}'
            a = (pre_n + 0.6) / max(1, tot) + 0.04
            b = min(0.98, a + kw_n / max(1, tot) * 1.4)
        else:
            say_text = plain.replace('，', f'，[[slnc {pause}]]', 1)
            a, b = 0.35, 0.55
        tailfall = rng.uniform(1.0, 2.2) * s
        curve = lambda u, a=a, b=b, down=down, jump=jump, tf=tailfall: st0 - down + jump * (smoothstep(a - 0.03, a + 0.02, u) - smoothstep(b - 0.02, b + 0.06, u)) - tf * smoothstep(0.85, 1.0, u)
        env = lambda u, a=a, b=b: 0.9 + 0.35 * (smoothstep(a - 0.03, a + 0.02, u) - smoothstep(b - 0.02, b + 0.06, u))
    elif emo == '放棄委屈':
        down = rng.uniform(2.5, 4.0) * s
        sink = rng.uniform(2.5, 4.0) * s
        rate *= 1 - rng.uniform(0.22, 0.34) * min(s, 1.2)
        gain = -rng.uniform(3, 5) * s
        pause = int(rng.uniform(450, 850) * min(1.1, s + 0.35))
        say_text = re.sub(r'(…|，|。)', lambda m: m.group(1) + f'[[slnc {pause}]]', plain, count=3)
        if say_text == plain:  # 沒有逗點的句子：中間停一下
            chars = list(plain); mid = len(chars) // 2
            say_text = ''.join(chars[:mid]) + f'[[slnc {pause}]]' + ''.join(chars[mid:])
        fade = rng.uniform(4, 7) * s
        curve = lambda u, down=down, sink=sink: st0 - down - sink * smoothstep(0.3, 1.0, u) ** 1.3
        env = lambda u, fade=fade: 10 ** (-fade * smoothstep(0.2, 1.0, u) / 20)
    # 音高不要超出網站追得到的範圍（75–430Hz）：最高 400Hz、最低 92Hz
    hi, lo = 12 * math.log2(400 / VOICE_F0[p['voice']]), 12 * math.log2(92 / VOICE_F0[p['voice']])
    raw_curve = curve
    curve = lambda u, f=raw_curve: np.clip(f(u), lo, hi)
    # 變調會順便改速度：先把 say 的語速除回去，讓最後的語速是設定的值
    mean_st = float(np.mean(curve(np.linspace(0, 1, 200))))
    say_rate = max(90, min(330, rate / 2 ** (mean_st / 12)))
    return say_text, say_rate, curve, env, round(gain, 1)


HARD = {'真心開心': 0.08, '平靜自然': 0.0, '冷淡嘲諷': 0.22, '激動生氣': 0.12, '放棄委屈': 0.18}
NEAR = {'真心開心': ['激動生氣', '平靜自然'], '平靜自然': ['放棄委屈', '冷淡嘲諷'], '冷淡嘲諷': ['放棄委屈', '平靜自然'],
        '激動生氣': ['真心開心', '冷淡嘲諷'], '放棄委屈': ['冷淡嘲諷', '平靜自然']}


def self_check(p, emo, rng):
    """模擬者錄完聽自己一次：覺得像（fits）、說不準（unsure）、像別的（differs）。
    很平的人演難的語氣比較常說不準；說成別的很少，而且是聽起來接近的那一種。"""
    flat = p['expressScale'] < 0.45
    fit = {'普通': 0.88, '很有主見': 0.84, '常拿不定': 0.72, '很好說話': 0.95}[p['correction']]
    fit -= HARD[emo] * (1.0 if flat else 0.4)
    differs = 0.035 if p['correction'] != '很好說話' else 0.01
    r = rng.random()
    if r < fit:
        return 'fits', emo
    if r < fit + differs:
        return 'differs', rng.choice(NEAR[emo])
    return 'unsure', ''


def transcribe(path_wav):
    try:
        r = subprocess.run([VOICE_TEXT, path_wav, 'zh_TW'], capture_output=True, text=True, timeout=120)
        return r.stdout.strip() if r.returncode == 0 else ''
    except Exception:
        return ''


def make_clip(p, c, rng):
    if c['key'] == 'cal':
        x = say_wav(p, c['say'], c['rate'])
        st0 = 12 * math.log2(base_f0(p) / VOICE_F0[p['voice']])
        x = varispeed(x, lambda u: np.full_like(u, st0))
    else:
        text, rate, curve, env, gain = render(p, c['raw'], c['emo'], rng)
        c['say'], c['rate'], c['gainDb'] = text, int(rate), gain
        x = trim(say_wav(p, text, rate))
        x = varispeed(x, curve)
        x = x * env(np.arange(len(x)) / max(1, len(x) - 1)).astype(np.float32)
    return x


def main(pid, asr=True):
    p = dict(P[pid])
    p['baseF0'] = round(base_f0(p), 1)
    p['effScale'] = round(eff_scale(p), 2)
    rng = random.Random('sim30c-' + pid)
    out = os.path.join(WORK, 'clips', pid)
    os.makedirs(out, exist_ok=True)
    clips = []
    est = sum(len(t) for t in CAL) / (p['rateWpm'] / 60) * 1.05
    extra = max(0.0, 9.4 - est) / 2
    gap = lambda: f'[[slnc {int(rng.uniform(450, 900) + extra * 1000)}]]'
    st0 = 12 * math.log2(base_f0(p) / VOICE_F0[p['voice']])
    clips.append({'key': 'cal', 'station': 'cal', 'emo': '平靜自然', 'text': ''.join(CAL), 'say': gap().join(CAL),
                  'rate': int(p['rateWpm'] / 2 ** (st0 / 12)), 'gainDb': 0})
    used = set()
    for emo in EMOS:
        pool = LINES['在職平靜'] + LINES['平靜自然'][:4] if (emo == '平靜自然' and p['age'].startswith('在職')) else LINES[emo]
        text = rng.choice([t for t in pool if t not in used]); used.add(text)
        clips.append({'key': 'v1_' + emo, 'station': 'v1', 'emo': emo, 'raw': text, 'text': text.replace('|', '')})
    for (scene, emo), opts in SCENE_LINES.items():
        text = opts[0] if rng.random() < 0.7 else opts[1]
        clips.append({'key': f'v2_{scene}_{emo}', 'station': 'v2', 'scene': scene, 'emo': emo, 'raw': text, 'text': text.replace('|', '')})
    for c in clips:
        wav = os.path.join(out, c['key'] + '.wav')
        x = make_clip(p, c, rng)
        c['wav'] = wav
        c['durationSec'] = write_wav(wav, x)
        if c['key'] == 'cal' and c['durationSec'] < 9.3:  # 念得快的人三句之間停久一點
            add = int((9.3 - c['durationSec']) / 2 * 1000)
            c['say'] = re.sub(r'\[\[slnc (\d+)\]\]', lambda m: f'[[slnc {int(m.group(1)) + add}]]', c['say'])
            c['durationSec'] = write_wav(wav, make_clip(p, c, rng))
        if c['key'] != 'cal':
            c['selfFeedback'], c['selfLabel'] = self_check(p, c['emo'], rng)
        c['transcript'] = '' if (c['key'] == 'cal' or not asr) else transcribe(wav)
    json.dump({'persona': p, 'clips': clips}, open(os.path.join(out, 'manifest.json'), 'w'), ensure_ascii=False, indent=1)
    print(pid, p['voice'], p['baseF0'], 'Hz', 'eff', p['effScale'], '|', ' '.join(f"{c['key']}:{c['durationSec']}s" for c in clips))


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    for pid in args:
        main(pid, asr='--no-asr' not in sys.argv)
