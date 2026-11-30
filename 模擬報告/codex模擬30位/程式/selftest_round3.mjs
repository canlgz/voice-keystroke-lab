// 交辦3回歸檢查：不開Chrome、不送資料；用頁面原本完成判斷重播隱藏按鈕和續跑。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {run, roundDoneExpression, completedSnapshotExpression, verifyCompletedRound} from './station_typing.mjs';
import offline from './typing_offline.cjs';
import evaluator from './voice_evaluate.cjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const html=fs.readFileSync(path.join(here,'../../../打字語氣測試.html'),'utf8');
const completeSource=html.match(/function typingRoundComplete\(\) \{[\s\S]*?\n\}/)[0];
const checks=[];
const good={passed:true,macroF1:.780,recall:[...evaluator.floors]};
assert(evaluator.voicePass(good));
assert(evaluator.voicePass({...good,macroF1:.789999}));
assert(!evaluator.voicePass({...good,macroF1:.779999999}));
assert(!evaluator.voicePass({...good,passed:false}));
for(let i=0;i<5;i++){
  const recall=[...good.recall];recall[i]-=1e-9;
  assert(!evaluator.voicePass({...good,recall}));
}
checks.push('語音原始分數邊界：0.780通過、0.79只作希望值、五類差1e-9也不放水');

function page(round){
  const id={participantId:'u-simulated-selftest',roundNo:round};
  const elements={simDone:{hidden:false},simChat:{hidden:true},typingContinueBtn:{hidden:false}};
  const records=offline.TURNS.map((t,i)=>({trialId:t.id,uid:'r'+round+'-'+i,roundNo:round,
    participantId:id.participantId,emotionFeedback:i===2?'unsure':'fits',
    confirmedEmotion:i===2?'':offline.EMO5[t.emo]}));
  const context=vm.createContext({VoiceCore:{sampleIdentity:()=>id},whoNow:()=> 'AI模擬C01',
    simSessionRecords:records, simQueue:offline.TURNS, activeTrial:null,
    buildSimQueue:()=>offline.TURNS.map(turn=>({turn})),
    document:{getElementById:key=>elements[key],querySelector:()=>null}});
  vm.runInContext(completeSource,context);
  return {id,elements,records,context};
}
const originalRound=process.env.TYPING_ROUND;
try{
  for(const round of [1,2]){
    if(round===1) delete process.env.TYPING_ROUND;else process.env.TYPING_ROUND='2';
    const p=page(round);
    assert.equal(vm.runInContext(roundDoneExpression,p.context),true);
    assert(p.elements.typingContinueBtn,'完成頁的隱藏祖先裡確實仍有按鈕');
    const out={typing:[],timing:{}};let identities=0,clicks=0,saves=0;
    const ctx={B:{ev:async s=>vm.runInContext(s,p.context),
        waitFor:async s=>{const v=vm.runInContext(s,p.context);assert(v,s);return v;},
        click:async()=>{clicks++;throw Error('已完成輪次不可再點開始／重打一輪');}},
      P:{},out,DEV:true,FAST:true,note:()=>{},save:()=>saves++,think:async()=>{},
      open:async()=>{},ensureWho:async()=>{},checkIdentity:id=>{assert.equal(id,p.id.participantId);identities++;}};
    await run(ctx);
    assert.equal(out.typingCompleted.length,11);assert.equal(out.typingResumedComplete,true);
    assert.equal(out.typing.length,0);assert.equal(clicks,0);assert.equal(identities,1);assert(saves>0);
    checks.push(`③第${round}輪完成後續跑：保留隱藏按鈕、跳過開始、照樣驗完11回合並保存`);
  }
}finally{
  if(originalRound===undefined)delete process.env.TYPING_ROUND;else process.env.TYPING_ROUND=originalRound;
}
const p=page(1);
const snap=()=>JSON.parse(JSON.stringify(vm.runInContext(completedSnapshotExpression,p.context)));
const baseline=snap();
verifyCompletedRound(baseline,1,()=>{});
for(const [name,mutate] of [
  ['少一回合',s=>s.records.pop()],
  ['重複回合',s=>s.records[10].id=s.records[0].id],
  ['重複UID',s=>s.records[10].uid=s.records[0].uid],
  ['錯輪次',s=>s.records[10].roundNo=2],
  ['別人的紀錄',s=>s.records[10].participantId='other'],
  ['缺校正',s=>s.records[10].feedback=''],
  ['校正未綁定標籤',s=>s.records[10].confirmed=''],
  ['非完整劇本',s=>s.expected[10]='unknown'],
  ['完成頁未顯示',s=>s.complete=false],
]){
  const altered=structuredClone(baseline);mutate(altered);
  assert.throws(()=>verifyCompletedRound(altered,1,()=>{}),/11回合驗收失敗/);
  checks.push('拒絕假完成：'+name);
}
p.elements.simDone.hidden=true;
assert.equal(vm.runInContext(roundDoneExpression,p.context),false);
p.elements.simDone.hidden=false;p.records.pop();
assert.equal(vm.runInContext(roundDoneExpression,p.context),false);
checks.push('單有11筆但完成頁隱藏、或完成頁顯示卻少一筆，均不當完成');
for (const resumed of [false,true]) {
  const p=page(1);p.records.pop();p.elements.simDone.hidden=true;
  p.elements.simChat.hidden=!resumed;
  p.elements.startSimBtn={offsetParent:resumed?null:{}};
  p.elements.imeType={value:'注音',dispatchEvent:()=>{}};
  p.elements.styleType={value:'雙手盲打',dispatchEvent:()=>{}};
  p.elements.scriptPickSel={value:'full'};
  vm.runInContext(`activeTrial=${resumed?'{}':'null'}; Event=class {}`,p.context);
  const expectedLabel=resumed?'③ next turn input':'③ 本輪開始按鈕';
  let reached=false;
  await assert.rejects(run({B:{ev:async s=>vm.runInContext(s,p.context),
      waitFor:async(s,o)=>{assert.equal(o.label,expectedLabel);reached=true;throw Error('回歸檢查到達正確入口');},
      click:async()=>{throw Error('不應點到這裡');}},
    P:{ime:'注音',typing:'雙手盲打'},out:{typing:[],timing:{}},DEV:true,FAST:true,
    note:()=>{},save:()=>{},think:async()=>{},open:async()=>{},ensureWho:async()=>{}}),/回歸檢查到達正確入口/);
  assert(reached);
  checks.push(resumed?'未完輪次已在輸入中：接續回合，不等隱藏開始按鈕':'全新輪次仍等待本輪開始按鈕，不誤判完成');
}
console.log(JSON.stringify({passed:true,checks},null,2));
