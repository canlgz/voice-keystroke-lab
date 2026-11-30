#!/usr/bin/env python3
"""離線語音搜尋（最多600組／15分鐘）；不碰網站、ASR或雲端。從任意目錄 python3 /path/tune_voice.py 即可。"""
import argparse
import copy
import importlib.util
import random
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time
import uuid

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
DATA = ROOT / '資料'
LABELS = ['真心開心', '平靜自然', '冷淡嘲諷', '激動生氣', '放棄委屈']
GATE = json.loads((HERE/'voice_gate.json').read_text())
FLOORS = GATE['recallMinimum']
MIN_F1, HOPE_F1 = GATE['macroF1Minimum'], GATE['macroF1Hope']
PEOPLE = [f'AI模擬C{i:02d}' for i in range(1, 31)]
# 每類獨立。範圍依交辦2診斷＋27組實測；不讀真人逐筆特徵，也不改校正。
# (低端, 高端, 穩定度擾動步長)。生氣不再提高音高、收窄曲線或加長空隙。
SPACE = {
    '激動生氣': {'tailSt': (-1.2, 0., .15), 'pauseScale': (.45, 1., .05),
                 'envPower': (.85, 1.15, .05), 'gainDb': (-2., 1., .5)},
    '真心開心': {'contourScale': (.78, .98, .02), 'pitchSt': (-.45, .20, .05),
                 'tailSt': (0., 1.10, .10)},
    '冷淡嘲諷': {'contourScale': (.72, .90, .02), 'pitchSt': (-.50, -.20, .05),
                 'tailSt': (-.50, 0., .10), 'flatTailSt': (-1.50, -.60, .15),
                 'pauseScale': (.76, .96, .02)},
    '放棄委屈': {'contourScale': (.90, 1.04, .02), 'pitchSt': (0., .40, .05),
                 'tailSt': (0., .30, .05), 'pauseScale': (.90, 1.10, .025),
                 'envPower': (.90, 1.10, .025)},
}
CENTER = {
    '激動生氣': {'tailSt': 0., 'pauseScale': 1., 'envPower': 1., 'gainDb': 0.},
    '真心開心': {'contourScale': .85, 'pitchSt': .15, 'tailSt': .75},
    '冷淡嘲諷': {'contourScale': .80, 'pitchSt': -.35, 'tailSt': -.25,
                 'flatTailSt': -1.20, 'pauseScale': .85},
    '放棄委屈': {'contourScale': 1., 'pitchSt': 0., 'tailSt': 0., 'pauseScale': 1., 'envPower': 1.},
}
SEARCH_LIMIT, SEARCH_SECONDS, PRIMARY_LIMIT = 600, 15*60, 400


def config_key(config):
    return json.dumps(config, sort_keys=True, separators=(',', ':'))


def neighbours(config):
    # 不截在搜尋邊界，連邊界解也確實往兩邊各走一步。
    for label, fields in SPACE.items():
        for name, (_, _, step) in fields.items():
            for direction in (-1, 1):
                altered = copy.deepcopy(config)
                altered['post'][label][name] = round(config['post'][label][name] + direction*step, 6)
                yield label, name, direction*step, altered


def proposals(base, rng):
    baseline = copy.deepcopy(base)
    baseline['post'] = {}
    yield '原版', baseline
    center = copy.deepcopy(base)
    center['post'] = copy.deepcopy(CENTER)
    yield 'A0S1H2中心', center
    h0 = copy.deepcopy(center)
    h0['post']['真心開心'] = {'contourScale': 1., 'pitchSt': 0., 'tailSt': 0.}
    yield 'A0S1H0中心', h0
    # 先做每類各參數的低／中／高三點座標下降，之後重組有限的類別版本。
    # yield 的回傳值是目前最佳（只看合併驗證），用它逐類做座標下降。
    pools = {}
    best = center
    for label, fields in SPACE.items():
        pools[label] = [copy.deepcopy(CENTER[label])]
        updated = yield '逐類中心:'+label, copy.deepcopy(best)
        if updated is not None:
            best = updated
        for name, (lo, hi, _) in fields.items():
            anchor = copy.deepcopy(best['post'][label])
            for value in (lo, round((lo+hi)/2, 6), hi):
                post = copy.deepcopy(anchor); post[name] = value
                if post not in pools[label]:
                    pools[label].append(post)
                config = copy.deepcopy(best); config['post'][label] = post
                updated = yield '逐類座標:'+label+'.'+name, config
                if updated is not None:
                    best = updated
    # 60%以當前最佳為起點換1–2類；40%全部獨立重組，避免只在一個局部打轉。
    while True:
        config = copy.deepcopy(best)
        labels = rng.sample(list(SPACE), rng.choice((1, 2))) if rng.random() < .6 else list(SPACE)
        for label in labels:
            config['post'][label] = copy.deepcopy(rng.choice(pools[label]))
        updated = yield '固定種子重組', config
        if updated is not None:
            best = updated


def write_json(file, value):
    file = Path(file)
    tmp = file.with_name(file.name + '.tmp')
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
    tmp.replace(file)


def eligible(row):
    s = row['combined']
    return bool(s['passed'] and s['macroF1'] >= MIN_F1 and len(s['recall']) == 5 and all(v >= f for v, f in zip(s['recall'], FLOORS)))


def gaps(row):
    s = row['combined']
    return {'macroF1': max(0., MIN_F1-s['macroF1']), **{l: max(0., f-v) for l, f, v in zip(LABELS, FLOORS, s['recall'])}}


def rank(row):
    """holdout 完全不進選版；先過關，再F1，平手才比最低recall。未過按缺口總和。"""
    s = row['combined']
    if eligible(row):
        return (1, s['macroF1'], min(s['recall']))
    return (0, -sum(gaps(row).values()), s['macroF1'], min(s['recall']))


def selection_selftest():
    def row(f1=.81, recalls=None, holdout=0., passed=True):
        return {'combined': {'passed': passed, 'macroF1': f1, 'recall': recalls or [.85, .80, .75, .70, .85], 'holdout': {'macroF1': holdout}}}
    high, low = row(.82, holdout=0), row(.81, holdout=1)
    assert rank(high) > rank(low)
    failing = row(.95, [.842399999, .99, .99, .99, .99], 1)
    assert not eligible(failing) and rank(low) > rank(failing)
    assert not eligible(row(.779999999)) and not eligible(row(passed=False))
    assert eligible(row(.780, FLOORS[:]))
    assert eligible(row(.78999))  # 0.79只是希望值
    for i in range(5):
        rs = FLOORS[:]; rs[i] -= 1e-9
        assert not eligible(row(.9, rs)), '禁止四捨五入放水'
    assert not eligible(row(.9, FLOORS[:4]))
    assert rank(row(.81, [.90, .85, .80, .75, .85])) > rank(low)
    same = copy.deepcopy(high); same['combined']['holdout']['macroF1'] = 1
    assert rank(high) == rank(same)
    nearer = row(.78, [.85, .80, .75, .70, .85])
    assert rank(nearer) > rank(row(.77, [.83, .75, .70, .66, .80]))
    return 15


def run(command, env, log, deadline, expected=(0,)):
    remaining = deadline-time.monotonic()
    if remaining <= 0:
        raise TimeoutError('已到搜尋時間上限')
    with open(log, 'w') as stream:
        proc = subprocess.Popen(command, cwd=HERE, env=env, stdout=stream, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            while True:
                remaining = deadline-time.monotonic()
                if remaining <= 0:
                    raise TimeoutError(f'超時，已停止整組程序；詳見 {log}')
                try:
                    code = proc.wait(timeout=min(30, remaining))
                    break
                except subprocess.TimeoutExpired:
                    print(f'  執行中：{Path(log).name}', flush=True)
        except (TimeoutError, KeyboardInterrupt):
            os.killpg(proc.pid, signal.SIGTERM)
            try:
                proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL)
                proc.wait()
            raise
    if code not in expected:
        tail = Path(log).read_text(errors='replace')[-1800:]
        raise RuntimeError(f'{Path(command[0]).name} 退出{code}；詳見 {log}\n{tail}')
    return code


def table(rows):
    print('\n組合     F1       開心    平靜    嘲諷    生氣    委屈   過關   holdout（僅記錄）', flush=True)
    for row in rows:
        s = row['combined']; h = s.get('holdout', {}).get('macroF1')
        print(f"{row['candidate']:8} {s['macroF1']:.6f} " + ' '.join(f'{v:.4f}' for v in s['recall']) +
              f"  {'是' if eligible(row) else '否'}     {h if h is not None else '無'}", flush=True)


def manifest_checks(clips, source, config, source_config):
    count, differs, expressions, pitches, speeds = 0, 0, set(), set(), set()
    for pid in PEOPLE:
        m = json.loads((clips/pid/'manifest.json').read_text())
        before = source[pid] if isinstance(source, dict) else json.loads((source/pid/'manifest.json').read_text())
        assert len(m['clips']) == 17
        expressions.add(m['persona']['expressScale']); pitches.add(m['persona']['baseF0']); speeds.add(m['persona']['rateWpm'])
        ref = {c['key']:c for c in before['clips']}
        for c in m['clips']:
            assert Path(c['wav']).exists() and Path(c['wav']).stat().st_size > 1000
            if c['key'] != 'cal':
                for key in ('selfFeedback', 'selfLabel', 'performedEmotion', 'say', 'rate'):
                    assert c[key] == ref[c['key']][key], (pid, c['key'], key)
                delta = config.get('post', {}).get(c['performedEmotion'], {}).get('gainDb', 0)
                prior_delta = source_config.get('post', {}).get(c['performedEmotion'], {}).get('gainDb', 0)
                assert abs(c['gainDb'] - round(ref[c['key']]['gainDb'] - prior_delta + delta, 1)) < 1e-9
                if c['station'] != 'bot':
                    count += 1
                    differs += c['selfFeedback'] == 'differs'
                    if c['selfFeedback'] == 'differs':
                        assert c['performedEmotion'] == c['selfLabel'] != c['emo']
    assert len(expressions) > 20 and len(pitches) > 20 and len(speeds) > 15
    return {'clips': 510, 'calibrationFeedbackUnchanged': True, 'differs': differs, 'trials': count,
            'individualDifferencesPreserved': True}


def stability_report(center, probes, complete):
    complete = complete and len(probes) == 2*sum(len(v) for v in SPACE.values())
    scores = [center, *probes]
    return {'candidate': center['candidate'], 'complete': complete,
            'expectedProbes': 2*sum(len(v) for v in SPACE.values()), 'completedProbes': len(probes),
            'stable': complete and eligible(center) and all(eligible(r) for r in probes),
            'macroF1Range': [min(r['combined']['macroF1'] for r in scores), max(r['combined']['macroF1'] for r in scores)],
            'macroF1DeltaRange': [min(r['combined']['macroF1']-center['combined']['macroF1'] for r in probes)] +
                                 [max(r['combined']['macroF1']-center['combined']['macroF1'] for r in probes)] if probes else None,
            'recallRanges': [[min(r['combined']['recall'][i] for r in scores), max(r['combined']['recall'][i] for r in scores)] for i in range(5)],
            'failedProbes': [r['candidate'] for r in probes if not eligible(r)]}


def choose_stable(audits, rows):
    stable_ids = {a['candidate'] for a in audits if a['stable']}
    return max((r for r in rows if r['candidate'] in stable_ids), key=rank, default=None)


def near(config, anchor):
    # 鄰近定義：每一軸相差不超過該軸主搜尋跨度的1/4；一步擾動都在這範圍內。
    return all(label in config.get('post', {}) and all(
        abs(config['post'][label][name]-anchor['post'][label][name]) <= (hi-lo)/4+1e-12
        for name, (lo, hi, _) in fields.items()) for label, fields in SPACE.items())


def workflow_selftest(base):
    config = copy.deepcopy(base); config['post'] = copy.deepcopy(CENTER)
    ns = list(neighbours(config))
    assert len(ns) == 34 and len({config_key(c) for *_, c in ns}) == 34
    assert all(config_key(c) != config_key(config) for *_, c in ns)
    assert {d > 0 for _, _, d, _ in ns} == {False, True}
    def row(name, f1, passed=True):
        return {'candidate': name, 'combined': {'passed': passed, 'macroF1': f1, 'recall': [.86, .8, .75, .71, .84]}}
    sharp, steady, bad = row('最高但脆弱', .82), row('鄰近穩定', .81), row('掉回未過', .77)
    audits = [stability_report(sharp, [bad]*34, True), stability_report(steady, [steady]*34, True)]
    assert choose_stable(audits, [sharp, steady]) == steady
    assert choose_stable([stability_report(sharp, [], False)], [sharp]) is None
    assert not stability_report(steady, [steady], True)['complete']
    return 7


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--selftest', action='store_true', help='隔離WORK，以既有wav假裝say；12組主搜尋＋34項擾動＋完整定版，不當成果')
    args = parser.parse_args()
    started = time.monotonic()
    search_deadline = started + SEARCH_SECONDS
    # 主搜尋最多9分鐘，預留6分鐘／200組給完整擾動與鄰近修復；兩者合計600組／15分鐘。
    primary_deadline = search_deadline - 6*60
    final_deadline = search_deadline + 10*60  # 最終510段強制重製和8種子驗收，另設10分鐘防卡死。
    selection_checks = selection_selftest()
    parent_work = Path(os.environ.get('WORK', DATA/'codex模擬30位-work')).resolve()
    if not parent_work.is_relative_to(DATA.resolve()) or parent_work == DATA.resolve():
        raise ValueError('WORK 必須在資料資料夾內')
    run_id = time.strftime('%Y%m%d-%H%M%S') + '-' + uuid.uuid4().hex[:6]
    work = parent_work / ('voice-selftest-' + run_id) if args.selftest else parent_work
    work.mkdir(parents=True, exist_ok=True)
    lock = work/'voice-search.lock'
    try:
        fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError:
        raise RuntimeError(f'已有搜尋或上次中斷留下鎖：{lock}；先確認沒有搜尋在跑再刪鎖')
    os.write(fd, str(os.getpid()).encode()); os.close(fd)
    report_file = work/('voice-selftest-result.json' if args.selftest else 'voice-search-result.json')
    try:
        write_json(report_file, {'runId':run_id, 'selftest':args.selftest, 'status':'running', 'finalAllPassed':False})
        env = dict(os.environ, WORK=str(work), PYTHONUNBUFFERED='1')
        for k in ('VOICE_FAKE_SAY_DIR', 'VOICE_ENGINE', 'VOICE_NO_FEATURE_CACHE', 'PREP_CLIPS', 'ACTING_VOICE'):
            env.pop(k, None)
        if args.selftest:
            env['VOICE_FAKE_SAY_DIR'] = str(parent_work/'clips')
        active, clips = work/'voice-search-active.json', work/'voice-search-clips'
        env.update(ACTING_VOICE=str(active), PREP_CLIPS=str(clips))
        logdir = work/'voice-search-logs'/run_id
        logdir.mkdir(parents=True)
        if (parent_work/'offline-summary.json').exists():
            (logdir/'typing-reference.json').write_bytes((parent_work/'offline-summary.json').read_bytes())
        source_manifests = {pid:json.loads((parent_work/'clips'/pid/'manifest.json').read_text()) for pid in PEOPLE}
        source_config = json.loads((HERE/'acting_voice.json').read_text()) if (HERE/'acting_voice.json').exists() else {}
        write_json(logdir/'source-manifests.json', source_manifests)
        run([sys.executable, str(HERE/'extract_existing.py'), env.get('EXPORT_XLSX', str(DATA/'試算表匯出-1130晚-開始前.xlsx')), str(work/'existing.json')], env, logdir/'extract.log', primary_deadline)
        spec = importlib.util.spec_from_file_location('voice_prep', HERE/'prep_audio.py')
        module = importlib.util.module_from_spec(spec)
        saved = os.environ.get('ACTING_VOICE')
        try:
            os.environ['ACTING_VOICE'] = str(work/'nonexistent-defaults.json')
            spec.loader.exec_module(module)
        finally:
            if saved is None: os.environ.pop('ACTING_VOICE', None)
            else: os.environ['ACTING_VOICE'] = saved
        base = copy.deepcopy(module.DEFAULT_ACTING)
        workflow_checks = workflow_selftest(base)
        history = work/'voice-search.jsonl'
        rows, by_config, audits = [], {}, []
        baseline_checks, baseline_say_keys = None, None
        attempted = 0

        def evaluate(config, phase, reason, deadline):
            nonlocal attempted, baseline_checks, baseline_say_keys
            key = config_key(config)
            if key in by_config:
                return by_config[key]
            if attempted >= SEARCH_LIMIT or time.monotonic() >= deadline:
                raise TimeoutError('候選數或搜尋時間已到上限')
            attempted += 1
            candidate = f'C{attempted:03d}'
            write_json(active, config)
            t = time.monotonic()
            result_file = logdir/(candidate+'-score.json')
            try:
                run([sys.executable, str(HERE/'prep_audio.py'), *PEOPLE, '--no-asr'], env, logdir/(candidate+'-prep.log'), deadline)
                run(['node', str(HERE/'voice_evaluate.cjs'), '--evaluate', str(clips)], env, result_file, deadline)
            except TimeoutError:
                with open(history, 'a') as stream:
                    stream.write(json.dumps({'runId':run_id, 'candidate':candidate, 'phase':phase, 'reason':reason,
                                             'parameters':config, 'status':'timeout', 'selftest':args.selftest}, ensure_ascii=False)+'\n')
                raise
            row = {'runId':run_id, 'candidate':candidate, 'phase':phase, 'reason':reason, 'parameters':config,
                   'seconds':round(time.monotonic()-t, 2), 'selftest':args.selftest, **json.loads(result_file.read_text())}
            assert row['goalPassed'] == eligible(row)
            with open(history, 'a') as stream:
                stream.write(json.dumps(row, ensure_ascii=False)+'\n'); stream.flush(); os.fsync(stream.fileno())
            rows.append(row); by_config[key] = row
            if len(rows) == 1:
                baseline_checks = manifest_checks(clips, source_manifests, config, source_config)
                baseline_say_keys = {f.name for f in (work/'say-cache').glob('*.wav')}
                if args.selftest:
                    run([sys.executable, str(HERE/'prep_audio.py'), *PEOPLE, '--no-asr', '--force-render'], env, logdir/'cache-replay.log', deadline)
            if args.selftest:
                assert baseline_say_keys == {f.name for f in (work/'say-cache').glob('*.wav')}, '後製候選不應新增say原音'
            s = row['combined']
            print(f"{len(rows):3}/{SEARCH_LIMIT} {candidate} {phase} {reason} F1={s['macroF1']:.6f} recall=" +
                  '/'.join(f'{v:.6f}' for v in s['recall']) + f" {'過關' if eligible(row) else '未過'}；希望0.79={'達到' if row['hopeReached'] else '未達'}；{row['seconds']:.1f}秒", flush=True)
            return row

        print(f"{'SELFTEST：假聲分數不代表效果。' if args.selftest else '正式搜尋。'}合計最多600組或15分鐘，WORK={work}", flush=True)
        print(f'語音門檻：F1≥{MIN_F1:.3f}，recall≥{FLOORS}；直接比較原始分數，0.79只作希望值。', flush=True)
        # 假say每句使用完整校準wav，比真正短句慢；縮小主搜尋但34項擾動不能省略。
        primary_limit = 12 if args.selftest else PRIMARY_LIMIT
        generator = proposals(base, random.Random(20261130))
        proposal = next(generator)
        for draw in range(primary_limit*30):
            if len(rows) >= primary_limit or time.monotonic() >= primary_deadline:
                break
            reason, config = proposal
            try:
                evaluate(config, '主搜尋', reason, primary_deadline)
            except TimeoutError:
                print('主搜尋到時，改做已完成候選的穩定度檢查。', flush=True)
                break
            best = max(rows, key=rank)['parameters']
            # 原版不含完整post，不送進逐類座標下降。
            if not all(l in best.get('post', {}) for l in SPACE):
                best = copy.deepcopy(base); best['post'] = copy.deepcopy(CENTER)
            proposal = generator.send(best)
        if not rows:
            raise RuntimeError('搜尋上限內沒有完成任何候選；可能say缺快取或量測過慢。本輪未過，不改正式設定與clips。')
        primary_count = len(rows)
        primary_best = max((r for r in rows if eligible(r)), key=rank, default=None)
        checked, winner = set(), None
        # 最高F1若脆弱，先審核其過關的一步鄰居；之後才找主搜尋其他過關版。
        nearby = []
        while len(audits) < (1 if args.selftest else 5):
            candidates = [r for r in (nearby or rows) if eligible(r) and r['candidate'] not in checked
                          and all(l in r['parameters'].get('post', {}) for l in SPACE)
                          and (not audits or primary_best is None or near(r['parameters'], primary_best['parameters']))]
            if not candidates and nearby:
                nearby = []
                continue
            if not candidates:
                if args.selftest and not audits:
                    candidates = [r for r in rows if r['parameters'].get('post')]
                else:
                    break
            center = max(candidates, key=rank)
            checked.add(center['candidate'])
            probes, details, complete = [], [], True
            print(f"\n穩定度：{center['candidate']} 每個參數往兩邊各走一步（34組）。", flush=True)
            for label, name, step, config in neighbours(center['parameters']):
                try:
                    r = evaluate(config, '穩定度', f"{center['candidate']} {label}.{name} {step:+g}", search_deadline)
                except TimeoutError:
                    complete = False
                    break
                probes.append(r)
                details.append({'label':label, 'parameter':name, 'step':step, 'candidate':r['candidate'],
                                'macroF1':r['combined']['macroF1'], 'recall':r['combined']['recall'],
                                'macroF1Delta':r['combined']['macroF1']-center['combined']['macroF1'],
                                'recallDelta':[a-b for a,b in zip(r['combined']['recall'],center['combined']['recall'])],
                                'passed':eligible(r)})
            audit = stability_report(center, probes, complete)
            audit['probes'] = details
            audits.append(audit)
            write_json(logdir/'stability.json', audits)
            print(f"穩定度結果：完整={complete}，通過={audit['stable']}，F1範圍={audit['macroF1Range']}，recall範圍={audit['recallRanges']}", flush=True)
            winner = choose_stable(audits, rows)
            if winner or not complete or args.selftest:
                break
            nearby = [r for r in probes if eligible(r) and r['candidate'] not in checked]
            print('最高分候選有擾動掉回未過，改審核附近仍過關的版本；不拿holdout挑選。', flush=True)

        if args.selftest:
            assert len(audits) == 1 and audits[0]['complete'], 'SELFTEST未完成全部34項擾動，流程不能算通過'
        table(rows)
        report = {'runId':run_id, 'selftest':args.selftest, 'gate':GATE, 'space':SPACE,
                  'primaryCandidates':primary_count, 'attemptedCandidates':attempted, 'completedCandidates':len(rows),
                  'searchSeconds':round(time.monotonic()-started, 2), 'stability':audits,
                  'highestPrimaryPassed':primary_best['candidate'] if primary_best else None,
                  'winner':winner['candidate'] if winner else None, 'finalAllPassed':False, 'workflowPassed':False}
        if winner:
            report['selectionNote'] = ('最高合併F1版通過完整擾動檢查' if winner == primary_best else
                                       '最高分版不夠穩，改選已完整通過34項擾動檢查的鄰近過關版')
            print(report['selectionNote'], flush=True)
        else:
            print('\n沒有找到「過關且34項擾動全過」的版本。最接近三組：', flush=True)
            for r in sorted(rows, key=rank, reverse=True)[:3]:
                print(r['candidate'], '；'.join(f'{k}差{v:.6f}' for k,v in gaps(r).items() if v>0) or '單點過關，但尚無完整穩定度通過', flush=True)
            write_json(work/'voice-search-best-not-passed.json', max(rows, key=rank))
            if not args.selftest:
                report['failure'] = '無穩定過關版；未改正式acting_voice.json與clips，也未重做最終驗收'
                report['status'] = 'failed'
                write_json(report_file, report)
                print(report['failure']+'；本輪未過關。', flush=True)
                return 2
            # 自測要走未過關和最終定版流程；只在隔離WORK寫假設定。
            winner = max(rows, key=rank)
        final_config = work/'acting_voice-selftest.json' if args.selftest else HERE/'acting_voice.json'
        if not args.selftest and final_config.exists():
            (work/('acting_voice-before-'+run_id+'.json')).write_bytes(final_config.read_bytes())
        if not args.selftest and (work/'offline-summary.json').exists():
            previous_summary = json.loads((work/'offline-summary.json').read_text())
            (logdir/'offline-summary-before-final.json').write_bytes((work/'offline-summary.json').read_bytes())
            previous_summary.update(allPassed=False, pendingVoiceSearch=run_id)
            write_json(work/'offline-summary.json', previous_summary)
        write_json(final_config, winner['parameters'])
        env.update(ACTING_VOICE=str(final_config), PREP_CLIPS=str(work/'clips'))
        final_deadline = min(final_deadline, time.monotonic()+10*60)
        print(f"\n{'自測流程選用' if args.selftest else '選出'} {winner['candidate']}；完整重做30位510段，再跑combined --require-pass。", flush=True)
        run([sys.executable, str(HERE/'prep_audio.py'), *PEOPLE, '--no-asr', '--force-render'], env, logdir/'final-prep.log', final_deadline)
        final_manifest_checks = manifest_checks(work/'clips', source_manifests, winner['parameters'], source_config)
        code = run(['node', str(HERE/'offline_combined.cjs'), '--require-pass'], env, logdir/'final-combined.log', final_deadline, (0,2))
        final = json.loads((work/'offline-summary.json').read_text())
        assert final['reconciled'] and len(final['typing']) == 8 and final['typingSummary']['allPassed'], '完整驗收的基準對帳或八個打字種子未過'
        assert final['allPassed'] == (code == 0), '完整驗收退出碼與allPassed不一致'
        if args.selftest:
            assert final['selftest'] and code == 2 and not final['allPassed']
        assert abs(final['voice']['macroF1']-winner['combined']['macroF1']) < 1e-12, '重做音檔後F1無法重現；本輪未過'
        assert final['voice']['recall'] == winner['combined']['recall'], '重做音檔後recall無法重現；本輪未過'
        reference = logdir/'typing-reference.json'
        if reference.exists():
            before = json.loads(reference.read_text())
            if before.get('typing'):
                assert [(r['macroF1'],r['recall']) for r in before['typing']] == [(r['macroF1'],r['recall']) for r in final['typing']]
        report.update(winner=winner['candidate'], parameters=winner['parameters'], finalAllPassed=final['allPassed'],
                      seconds=round(time.monotonic()-started, 2), selectionAssertions=selection_checks,
                      workflowAssertions=workflow_checks, baselineManifestChecks=baseline_checks,
                      distinctCandidates=len(by_config), finalManifestChecks=final_manifest_checks,
                      workflowPassed=True, finalCombinedExit=code, hopeReached=final['voice']['hopeReached'],
                      status='completed' if args.selftest or final['allPassed'] else 'failed',
                      note='假say自測分數不能當語音成果' if args.selftest else '只依合併驗證與擾動選版；holdout僅記錄')
        write_json(report_file, report)
        success = args.selftest or final['allPassed']
        print(f"{'SELFTEST通過（不表示語音過關）' if args.selftest else '最終allPassed='+str(final['allPassed']).lower()}；希望0.79={'達到' if report['hopeReached'] else '未達'}；{report['seconds']/60:.1f}分鐘；結果：{work}", flush=True)
        return 0 if success else 2
    except (Exception, KeyboardInterrupt) as exc:
        failed = locals().get('report', {'runId':run_id, 'selftest':args.selftest})
        failed.update(status='failed', finalAllPassed=False, workflowPassed=False,
                      failure=('操作者中斷' if isinstance(exc, KeyboardInterrupt) else str(exc) or type(exc).__name__),
                      seconds=round(time.monotonic()-started, 2))
        write_json(report_file, failed)
        raise
    finally:
        lock.unlink(missing_ok=True)


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (Exception, KeyboardInterrupt) as exc:
        print(f'搜尋停止：{exc}', file=sys.stderr, flush=True)
        sys.exit(1)
