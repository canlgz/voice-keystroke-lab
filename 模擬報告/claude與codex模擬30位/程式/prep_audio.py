"""Generate one tester's synthetic voice clips + on-device zh_TW transcripts.
usage: python3 -I prep_audio.py AI模擬01
Writes clips/<id>/*.wav and clips/<id>/manifest.json
"""
import json, os, random, re, subprocess, sys, wave

HERE = os.path.dirname(os.path.abspath(__file__))
VOICE_TEXT = os.environ.get('VOICE_TEXT', 'voice-text')  # Mac 本機語音辨識小工具（SpeechTranscriber）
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


def say_name(v):
    return v if v == 'Meijia' else f'{v} (Chinese (Taiwan))'


DEF_F0 = {'Eddy': 119, 'Reed': 106, 'Rocko': 86.5, 'Grandpa': 94, 'Grandma': 115, 'Meijia': 216, 'Flo': 222, 'Sandy': 250, 'Shelley': 168}
MIN_F0 = 105.0


def floor_pitch(p):
    import math
    f0 = DEF_F0[p['voice']] * 2 ** (p['pitchSemitone'] / 12)
    if f0 < MIN_F0:
        p['pitchSemitoneSet'] = p['pitchSemitone']
        p['pitchSemitone'] = round(12 * math.log2(MIN_F0 / DEF_F0[p['voice']]), 2)
    return p


def pbas(st):
    return round(44.5 + st / 0.75, 1)


def render(p, text, emo, rng):
    """Return (say markup, rate, gainDb) for one sentence in one emotion."""
    s = p['expressScale']
    base_st = p['pitchSemitone']
    rate = p['rateWpm']
    gain = 0.0
    st, pm = base_st, 1.0
    pieces = text
    if emo == '真心開心':
        st += rng.uniform(3, 5) * s; rate *= 1 + rng.uniform(0.15, 0.30) * s; gain += rng.uniform(2, 4) * s
    elif emo == '冷淡嘲諷':
        st -= rng.uniform(1, 3) * s; rate *= 1 - rng.uniform(0.2, 0.4) * min(s, 1.2)
        pause = int(rng.uniform(300, 700) * min(1.0, s + 0.25))
        if '|' in pieces:
            pre, post = pieces.split('|', 1)
            kw, rest = post[:3], post[3:]
            drag = max(90, int(rate * (1 - 0.3 * min(s, 1.2))))
            pieces = f"{pre}[[slnc {pause}]][[rate {drag}]][[pbas {pbas(st + 1.5 * s)}]]{kw}[[rate {int(rate)}]][[pbas {pbas(st)}]]{rest}"
    elif emo == '激動生氣':
        st += rng.uniform(1.5, 3.5) * s; rate *= 1 + rng.uniform(0.12, 0.25) * s; gain += rng.uniform(4, 8) * s
        pieces = '[[emph +]]' + pieces
    elif emo == '放棄委屈':
        st -= rng.uniform(2, 4) * s; rate *= 1 - rng.uniform(0.2, 0.35) * min(s, 1.2); gain -= rng.uniform(3, 6) * s
        pause = int(rng.uniform(350, 700) * min(1.0, s + 0.3))
        pieces = re.sub(r'(…|，)', lambda m: m.group(1) + f'[[slnc {pause}]]', pieces, count=2)
        tail = 4
        plain = re.sub(r'\[\[[^\]]*\]\]', '', pieces)
        if len(plain) > tail + 3:
            idx = pieces.rfind(plain[-tail:])
            if idx > 0:
                pieces = pieces[:idx] + f'[[pbas {pbas(st - 2 * s)}]]' + pieces[idx:]
    pieces = pieces.replace('|', '')
    # pauseTendency: an occasional extra mid-sentence pause for hesitant speakers
    if emo in ('平靜自然', '真心開心') and rng.random() < p['pauseTendency'] * 0.5:
        pieces = pieces.replace('，', f'，[[slnc {int(rng.uniform(200, 450))}]]', 1)
    rate = max(90, min(320, int(rate)))
    return f'[[pbas {pbas(st)}]][[rate {rate}]]' + pieces, rate, round(gain, 1)


def synth(p, markup, rate, path_wav):
    aiff = path_wav[:-4] + '.aiff'
    subprocess.run(['say', '-v', say_name(p['voice']), '-r', str(rate), '-o', aiff, markup], check=True)
    subprocess.run(['afconvert', '-f', 'WAVE', '-d', 'LEI16@48000', '-c', '1', aiff, path_wav], check=True)
    os.remove(aiff)
    with wave.open(path_wav) as w:
        return round(w.getnframes() / w.getframerate(), 2)


def transcribe(path_wav):
    r = subprocess.run([VOICE_TEXT, path_wav, 'zh_TW'], capture_output=True, text=True, timeout=120)
    return r.stdout.strip() if r.returncode == 0 else ''


def main(pid):
    p = floor_pitch(dict(P[pid]))
    rng = random.Random('sim30-' + pid)
    out = os.path.join(HERE, 'clips', pid)
    os.makedirs(out, exist_ok=True)
    clips = []
    # calibration: plain voice, natural gaps between the three lines
    est = sum(len(t) for t in CAL) / (p['rateWpm'] / 60) * 1.05  # rough speech seconds
    extra = max(0.0, 9.4 - est) / 2  # people who read fast leave longer breaths between lines
    gap = lambda: f'[[slnc {int(rng.uniform(450, 900) + extra * 1000)}]]'
    markup = f"[[pbas {pbas(p['pitchSemitone'])}]][[rate {p['rateWpm']}]]" + gap().join(CAL)
    clips.append({'key': 'cal', 'station': 'cal', 'emo': '平靜自然', 'text': ''.join(CAL), 'markup': markup, 'rate': p['rateWpm'], 'gainDb': 0})
    used = set()
    for emo in EMOS:
        pool = LINES['在職平靜'] + LINES['平靜自然'][:4] if (emo == '平靜自然' and p['age'].startswith('在職')) else LINES[emo]
        choices = [t for t in pool if t not in used]
        text = rng.choice(choices); used.add(text)
        m, rate, g = render(p, text, emo, rng)
        clips.append({'key': 'v1_' + emo, 'station': 'v1', 'emo': emo, 'text': text.replace('|', ''), 'markup': m, 'rate': rate, 'gainDb': g})
    for (scene, emo), opts in SCENE_LINES.items():
        text = opts[0] if rng.random() < 0.7 else opts[1]
        m, rate, g = render(p, text, emo, rng)
        clips.append({'key': f'v2_{scene}_{emo}', 'station': 'v2', 'scene': scene, 'emo': emo, 'text': text.replace('|', ''), 'markup': m, 'rate': rate, 'gainDb': g})
    for c in clips:
        wav = os.path.join(out, c['key'] + '.wav')
        c['wav'] = wav
        c['durationSec'] = synth(p, c['markup'], c['rate'], wav)
        if c['key'] == 'cal' and c['durationSec'] < 9.3:  # fast readers pause longer between the three lines
            add = int((9.3 - c['durationSec']) / 2 * 1000)
            c['markup'] = re.sub(r'\[\[slnc (\d+)\]\]', lambda m: f'[[slnc {int(m.group(1)) + add}]]', c['markup'])
            c['durationSec'] = synth(p, c['markup'], c['rate'], wav)
        c['transcript'] = '' if c['key'] == 'cal' else transcribe(wav)
    json.dump({'persona': p, 'clips': clips}, open(os.path.join(out, 'manifest.json'), 'w'), ensure_ascii=False, indent=1)
    for c in clips:
        print(c['key'], c['durationSec'], 's |', c['text'], '=>', c['transcript'])


if __name__ == '__main__':
    for pid in sys.argv[1:]:
        main(pid)
