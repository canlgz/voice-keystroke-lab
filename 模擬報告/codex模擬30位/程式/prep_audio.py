"""做一位模擬測試者的假人聲與逐字稿（第二版）。
usage: WORK=<資料夾> python3 -I prep_audio.py AI模擬C01 [AI模擬02 ...] [--no-asr]

和上一批的差別：
- 音高不再用 Mac `say` 的 pbas（不同聲音對應亂跳），改用「後製變速變調」：整句音高、句尾上揚或下沉、
  嘲諷的關鍵字突然拉高，都用逐段改變播放速度做出來；語速用 say 的 -r 補回。
- 音量起伏用後製的音量包絡（生氣有幾個字特別重、委屈越講越小聲），不用 say 的 volm（有些聲音會斷掉）。
- 表現力很平的人演起來也會有一點差別（有效表現力 = 0.45 + 0.6 × 人物表的表現力）。
- 每一句先決定「自己聽完覺得像不像」，存在 manifest，現場操作照這個點校正。
寫到 $WORK/clips/<代稱>/：每句一個 wav，加 manifest.json。
"""
import hashlib, json, math, os, random, re, shutil, subprocess, sys, tempfile, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '../../..'))
WORK = os.environ.get('WORK', os.path.join(REPO, '資料/codex模擬30位-work'))
if not os.path.realpath(WORK).startswith(os.path.join(REPO, '資料') + os.sep):
    raise RuntimeError('WORK 必須在資料資料夾內')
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
BOT_TEXT = '好啊，這次就照你說的安排吧。'
EMOS = ['真心開心', '平靜自然', '冷淡嘲諷', '激動生氣', '放棄委屈']
# 舊人物表的「平常音高」是相對這些頻率的半音數；實際合成聲的原始音高是另外量的。
OLD_F0 = {'Eddy': 119, 'Reed': 106, 'Rocko': 86.5, 'Grandpa': 94, 'Grandma': 115, 'Meijia': 216, 'Flo': 222, 'Sandy': 250, 'Shelley': 168}
VOICE_F0 = {'Eddy': 109, 'Reed': 102, 'Rocko': 103, 'Grandpa': 96, 'Grandma': 110, 'Meijia': 222, 'Flo': 205, 'Sandy': 222, 'Shelley': 160}
F0_MIN, F0_MAX = 112.0, 255.0
SR = 48000
DEFAULT_ACTING = {
    'schema': 1, 'expression': {'floor': 0.45, 'multiplier': 0.6},
    'moods': {
        '平靜自然': {'pitch': [-0.4, 0.4], 'speed': [0.95, 1.05], 'pause': [200, 420]},
        '真心開心': {'up': [3.0, 4.2], 'rise': [3.5, 5.0], 'speed': [0.15, 0.28], 'gain': [2, 4]},
        '激動生氣': {'up': [3.0, 4.0], 'fall': [4.0, 6.0], 'speed': [0.10, 0.22], 'gain': [5, 7], 'boost': [6, 8]},
        '冷淡嘲諷': {'down': [0.5, 1.1], 'jump': [3.5, 5.5], 'speed': [0.18, 0.30], 'pause': [420, 750], 'tailfall': [1.0, 2.2]},
        '放棄委屈': {'down': [2.5, 4.0], 'sink': [2.5, 4.0], 'speed': [0.22, 0.34], 'gain': [3, 5], 'pause': [450, 850], 'fade': [4, 7]},
    },
    'post': {}
}
ACTING_PATH = os.environ.get('ACTING_VOICE', os.path.join(HERE, 'acting_voice.json'))
ACTING = json.loads(json.dumps(DEFAULT_ACTING))
if os.path.exists(ACTING_PATH):
    supplied = json.load(open(ACTING_PATH))
    if supplied.get('schema') != 1:
        raise ValueError('acting_voice.json schema 必須是1')
    for section in ('expression', 'moods', 'post'):
        if section in supplied:
            if section == 'moods':
                for emo, values in supplied[section].items():
                    ACTING[section][emo].update(values)
            else:
                ACTING[section].update(supplied[section])
CODE_HASH = hashlib.sha256(open(__file__, 'rb').read()).hexdigest()
FAKE_DIR = os.environ.get('VOICE_FAKE_SAY_DIR')
if FAKE_DIR and not os.path.basename(WORK).startswith('voice-selftest-'):
    raise RuntimeError('假say只可寫入隔離的 voice-selftest-* WORK')


def say_name(v):
    return v if v == 'Meijia' else f'{v} (Chinese (Taiwan))'


def eff_scale(p):
    return ACTING['expression']['floor'] + ACTING['expression']['multiplier'] * p['expressScale']


def base_f0(p):
    return min(F0_MAX, max(F0_MIN, OLD_F0[p['voice']] * 2 ** (p['pitchSemitone'] / 12)))


def say_wav(p, text, rate):
    """原始 say 以（完整聲音名稱、實際整數語速、文字）快取；假輸出只用於隔離自測。"""
    cache = os.path.join(WORK, 'say-cache')
    os.makedirs(cache, exist_ok=True)
    for attempt in range(4):
        actual_rate = int(rate) + attempt * 3
        key = hashlib.sha256(json.dumps([say_name(p['voice']), actual_rate, text], ensure_ascii=False).encode()).hexdigest()
        wav = os.path.join(cache, key + '.wav')
        if os.path.exists(wav):
            break
        if FAKE_DIR:
            # 不呼叫 say / afconvert。以現有的一段 wav 假裝原始輸出，不將分數當效果。
            source = os.path.join(FAKE_DIR, p['id'], 'cal.wav')
            with wave.open(source) as w:
                x = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').astype(np.float32) / 32768
            st0 = 12 * math.log2(base_f0(p) / VOICE_F0[p['voice']])
            # 把已後製的校準音近似退回原音域，避免再變調使假校準短於5秒。
            x = varispeed(x, lambda u: np.full_like(u, -st0))
            write_wav(wav, x)
            break
        with tempfile.TemporaryDirectory(dir=WORK, prefix='say-') as tmp:
            aiff = os.path.join(tmp, 'raw.aiff')
            converted = os.path.join(tmp, 'raw.wav')
            try:
                subprocess.run([os.environ.get('SAY_BIN', 'say'), '-v', say_name(p['voice']), '-r', str(actual_rate), '-o', aiff, text], check=True, timeout=40)
            except subprocess.TimeoutExpired:
                if attempt == 3:
                    raise
                continue
            subprocess.run(['afconvert', '-f', 'WAVE', '-d', f'LEI16@{SR}', '-c', '1', aiff, converted], check=True, timeout=20)
            with wave.open(converted) as w:
                samples = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2')
                if w.getframerate() != SR or len(samples) < SR * 0.3 or np.max(np.abs(samples.astype(np.float32))) < 66:
                    raise RuntimeError('say 沒跑成：空音檔／沒有有效人聲；不快取失敗輸出。')
            os.replace(converted, wav)
        break
    with wave.open(wav) as w:
        if w.getframerate() != SR or w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise RuntimeError('say 快取必須是48kHz單聲道PCM16')
        x = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').astype(np.float32) / 32768
    if len(x) < SR * 0.3 or float(np.max(np.abs(x))) < 0.002:
        raise RuntimeError('say 沒跑成：空音檔／沒有有效人聲（沙盒可能回報 sandbox_extension_issue_file: Operation not permitted）。不可繼續當成成功。')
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
    mood_params = ACTING['moods'][emo]
    draw = lambda key: rng.uniform(*mood_params[key])
    if emo == '平靜自然':
        d = draw('pitch')
        rate *= draw('speed')
        curve = lambda u, d=d: np.full_like(u, st0 + d)
        if rng.random() < p['pauseTendency'] * 0.5:
            say_text = say_text.replace('，', f'，[[slnc {int(draw("pause"))}]]', 1)
    elif emo == '真心開心':
        up = draw('up') * s
        rise = draw('rise') * s
        rate *= 1 + draw('speed') * s
        gain = draw('gain') * s
        # 整句偏高，最後三分之一明顯往上揚
        curve = lambda u, up=up, rise=rise: st0 + up + 0.5 * s * np.sin(np.pi * np.clip(u / 0.55, 0, 1)) + rise * smoothstep(0.55, 0.95, u)
        env = lambda u: 1 + 0.2 * smoothstep(0.55, 1.0, u)
    elif emo == '激動生氣':
        up = draw('up') * s
        fall = draw('fall') * s
        rate *= 1 + draw('speed') * s
        gain = min(7.0, draw('gain') * s)
        # 一開口就衝很高，句尾重重往下砸
        curve = lambda u, up=up, fall=fall: st0 + up + 0.8 * s * (1 - smoothstep(0.0, 0.4, u)) - fall * smoothstep(0.5, 0.95, u)
        # 幾個字特別重（加重幅度溫和，避免網站把其他字誤算成停頓）
        hits = sorted(rng.uniform(0.05, 0.9) for _ in range(rng.choice([3, 4])))
        boost = 10 ** (draw('boost') * min(1.2, s) / 20)

        def env(u, hits=hits, boost=boost):
            g = np.full_like(u, 0.82)
            for h in hits:
                g += (boost - 0.82) * np.exp(-0.5 * ((u - h) / 0.055) ** 2)
            return np.minimum(g, boost)
    elif emo == '冷淡嘲諷':
        down = draw('down') * s
        jump = draw('jump') * s
        rate *= 1 - draw('speed') * min(s, 1.2)
        pause = int(draw('pause') * min(1.1, s + 0.3))
        if kw:
            pre_n, kw_n, tot = kw
            pre, post = text.split('|', 1)
            say_text = f'{pre}[[slnc {pause}]]{post}'
            a = (pre_n + 0.6) / max(1, tot) + 0.04
            b = min(0.98, a + kw_n / max(1, tot) * 1.4)
        else:
            say_text = plain.replace('，', f'，[[slnc {pause}]]', 1)
            a, b = 0.35, 0.55
        tailfall = draw('tailfall') * s
        curve = lambda u, a=a, b=b, down=down, jump=jump, tf=tailfall: st0 - down + jump * (smoothstep(a - 0.03, a + 0.02, u) - smoothstep(b - 0.02, b + 0.06, u)) - tf * smoothstep(0.85, 1.0, u)
        env = lambda u, a=a, b=b: 0.9 + 0.35 * (smoothstep(a - 0.03, a + 0.02, u) - smoothstep(b - 0.02, b + 0.06, u))
    elif emo == '放棄委屈':
        down = draw('down') * s
        sink = draw('sink') * s
        rate *= 1 - draw('speed') * min(s, 1.2)
        gain = -draw('gain') * s
        pause = int(draw('pause') * min(1.1, s + 0.35))
        say_text = re.sub(r'(…|，|。)', lambda m: m.group(1) + f'[[slnc {pause}]]', plain, count=3)
        if say_text == plain:  # 沒有逗點的句子：中間停一下
            chars = list(plain); mid = len(chars) // 2
            say_text = ''.join(chars[:mid]) + f'[[slnc {pause}]]' + ''.join(chars[mid:])
        fade = draw('fade') * s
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


def retime_pauses(x, factor):
    """只縮放至少140ms的低能量段；不改有聲段音高，停頓仍須由網站重新量測。"""
    if factor == 1:
        return x
    hop = int(SR * 0.01)
    n = len(x) // hop
    rms = np.sqrt(np.mean(x[:n * hop].reshape(n, hop) ** 2, axis=1))
    quiet = rms < max(0.004, float(np.max(rms)) * 0.05)
    edges = np.diff(np.r_[False, quiet, False].astype(int))
    spans = [(a * hop, b * hop) for a, b in zip(np.where(edges == 1)[0], np.where(edges == -1)[0]) if b-a >= 14]
    parts, pos = [], 0
    for a, b in spans:
        parts.extend([x[pos:a], np.interp(np.linspace(0, b-a-1, max(1, round((b-a)*factor))), np.arange(b-a), x[a:b]).astype(np.float32)])
        pos = b
    parts.append(x[pos:])
    return np.concatenate(parts)


def make_clip(p, c, rng, destination=None, force=False):
    if c['key'] == 'cal':
        st0 = 12 * math.log2(base_f0(p) / VOICE_F0[p['voice']])
        text, rate = c['say'], c['rate']
        curve = lambda u: np.full_like(u, st0)
        env = lambda u: np.ones_like(u)
        post = {}
    else:
        emo = c.get('performedEmotion', c['emo'])
        text, rate, curve, env, gain = render(p, c['raw'], emo, rng)
        c['say'], c['rate'], c['gainDb'] = text, int(rate), gain
        post = ACTING['post'].get(emo, {})
        # say 的文字／語速保持原版，再改後製；變調帶來少量速度變化，保留人物差異。
        st0 = 12 * math.log2(base_f0(p) / VOICE_F0[p['voice']])
        if post:
            original_curve, original_env = curve, env
            q = eff_scale(p)
            hi, lo = 12 * math.log2(400 / VOICE_F0[p['voice']]), 12 * math.log2(92 / VOICE_F0[p['voice']])
            curve = lambda u: np.clip(st0 + post.get('contourScale', 1) * (original_curve(u)-st0)
                                      + q * post.get('pitchSt', 0)
                                      + (q * post.get('tailSt', 0) + max(0, 1-p['expressScale']) * post.get('flatTailSt', 0)) * smoothstep(0.55, 0.95, u), lo, hi)
            env = lambda u: original_env(u) ** post.get('envPower', 1)
        c['gainDb'] = round(gain + post.get('gainDb', 0), 1)
    grid = np.linspace(0, 1, 257)
    recipe = [CODE_HASH, p['voice'], text, int(rate), c['key'] == 'cal', post.get('pauseScale', 1),
              curve(grid).tolist(), env(grid).tolist(), bool(FAKE_DIR)]
    c['audioRecipe'] = hashlib.sha256(json.dumps(recipe, sort_keys=True).encode()).hexdigest()
    cache = os.path.join(WORK, 'render-cache', c['audioRecipe'] + '.wav')
    os.makedirs(os.path.dirname(cache), exist_ok=True)
    if destination and not force and os.path.exists(cache):
        shutil.copyfile(cache, destination)
        with wave.open(destination) as w:
            return round(w.getnframes() / w.getframerate(), 2)
    x = say_wav(p, text, rate)
    if c['key'] != 'cal':
        x = trim(x)
    x = varispeed(x, curve)
    if c['key'] != 'cal':
        x = x * env(np.arange(len(x)) / max(1, len(x) - 1)).astype(np.float32)
        x = retime_pauses(x, post.get('pauseScale', 1))
    if destination:
        duration = write_wav(destination, x)
        shutil.copyfile(destination, cache)
        return duration
    return x


def main(pid, asr=True, force=False):
    p = dict(P[pid])
    p['baseF0'] = round(base_f0(p), 1)
    p['effScale'] = round(eff_scale(p), 2)
    rng = random.Random('sim30c-' + pid)
    clips_root = os.path.realpath(os.environ.get('PREP_CLIPS', os.path.join(WORK, 'clips')))
    if not clips_root.startswith(os.path.realpath(WORK) + os.sep):
        raise RuntimeError('PREP_CLIPS 必須在 WORK 內')
    out = os.path.join(clips_root, pid)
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
    for emo in EMOS:
        clips.append({'key': 'bot_' + emo, 'station': 'bot', 'emo': emo, 'raw': BOT_TEXT, 'text': BOT_TEXT})
    for c in clips:
        wav = os.path.join(out, c['key'] + '.wav')
        # 約3%的「演成別的」要真的以另一個語氣演，不是把別的標籤貼在原目標波形上。
        # 演出計畫先定；本人標註在音檔完成後才寫入，且不讀任何模型答案。
        self_seed = 'codex-voice-self:' + pid + ':' + c['key']
        if c['key'] != 'cal':
            latent = self_check(p, c['emo'], random.Random(self_seed)) if c['station'] != 'bot' else ('fits', c['emo'])
            c['performedEmotion'] = latent[1] if latent[0] == 'differs' else c['emo']
        c['wav'] = wav
        c['durationSec'] = make_clip(p, c, rng, wav, force)
        if c['key'] == 'cal' and c['durationSec'] < 9.3:  # 念得快的人三句之間停久一點
            add = int((9.3 - c['durationSec']) / 2 * 1000)
            c['say'] = re.sub(r'\[\[slnc (\d+)\]\]', lambda m: f'[[slnc {int(m.group(1)) + add}]]', c['say'])
            c['durationSec'] = make_clip(p, c, rng, wav, force)
        if c['key'] != 'cal':
            c['selfFeedback'], c['selfLabel'] = self_check(p, c['emo'], random.Random(self_seed)) if c['station'] != 'bot' else ('fits', c['emo'])
        c['transcript'] = ''
        for _try in range(4 if (asr and c['key'] != 'cal') else 0):  # 本機辨識偶爾空手而回：同一段音最多再聽三次
            c['transcript'] = transcribe(wav)
            if c['transcript']: break
        # 聽了四次都沒有字：照實記「本機辨識不到」，逐字稿留空（不假填原台詞），網站就只靠聲音判讀
        c['transcriptSource'] = 'Mac本機ASR' if c['transcript'] else ('本機辨識不到' if (asr and c['key'] != 'cal') else '尚未辨識')
    json.dump({'persona': p, 'clips': clips, 'selftest': bool(FAKE_DIR)}, open(os.path.join(out, 'manifest.json'), 'w'), ensure_ascii=False, indent=1)
    print(pid, p['voice'], p['baseF0'], 'Hz', 'eff', p['effScale'], '|', ' '.join(f"{c['key']}:{c['durationSec']}s" for c in clips))


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    for pid in args:
        main(pid, asr='--no-asr' not in sys.argv, force='--force-render' in sys.argv)
