// Run: node --test tests/voice-analysis.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
const storage = () => {const m = new Map(); return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};};
const ctx = {document:{addEventListener(){}},navigator:{},localStorage:storage(),sessionStorage:storage(),console,
  btoa:x=>Buffer.from(x,'binary').toString('base64'),Float32Array,Uint8Array,ArrayBuffer,DataView,setTimeout,clearTimeout};
ctx.window=ctx;vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root,'共用.js'),'utf8').split('// ===== 課堂雲端收集器')[0],ctx);
const v=ctx.VoiceCore;
const fixtures=JSON.parse(fs.readFileSync(path.join(__dirname,'voice-fixtures.json'),'utf8'));
const ac=fixtures[0].ac;
const plain=x=>JSON.parse(JSON.stringify(x));
const keys=Object.keys(v.scoreContinuousProsody(ac).emo10);
const mix=(score,text,w=65,extra={})=>{
 const lex=v.analyzeChineseLexical(text,'emo10');
 return v.blendDualTrack({keys,mode:'emo10',lexicalProbs:lex.probs,vocalProbs:score.emo10,
  hasLexical:lex.hasLexical,vocalWeightPct:w,vocalEvidence:score.evidence,...extra});
};

test('20 clips: source flag and intended label cannot change a voice result',()=>{
 for(const f of fixtures){
  const a=v.scoreContinuousProsody(f.ac,{isPreset:true,intendedEmo:'反諷嘲弄'});
  const b=v.scoreContinuousProsody(f.ac,{isPreset:false,intendedEmo:'喜悅興奮'});
  assert.deepEqual(plain(a),plain(b),f.file);
  for(const probs of [a.emo5,a.emo10,mix(a,f.line).probs]){
   assert.equal(Object.values(probs).reduce((s,n)=>s+n,0),100);
   assert(Object.values(probs).every(n=>Number.isFinite(n)&&n>=0));
  }
 }
});
test('uncalibrated clips prefer neutral; a clip identical to its baseline never reads as raised',()=>{
 for(const f of fixtures){
  const none=v.scoreContinuousProsody(f.ac);
  assert(none.evidence.valid,f.file);
  assert(none.emo5['平靜自然']>Math.max(...Object.entries(none.emo5).filter(([k])=>k!=='平靜自然').map(([,n])=>n)),f.file);
  for(const baseline of [undefined, f.ac, {...f.ac,meanF0:f.ac.meanF0*2**(0.5/12),sylPerSec:f.ac.sylPerSec*1.03}]){
   const s=v.scoreContinuousProsody(f.ac,{baseline});
   assert.equal(s.top10,'平靜中性',f.file);
   assert(s.emo10['喜悅興奮']+s.emo10['真誠溫暖']<=s.emo10['平靜中性'],f.file);
   assert(Math.max(s.emo5['真心開心'],s.emo5['激動生氣'])<s.emo5['平靜自然'],f.file);
  }
 }
});
test('five-class voice score compares pitch, pauses and loudness with the personal baseline',()=>{
 for(const f of fixtures){
  const baseline={...f.ac,pauseRatioPct:6};
  const same={...baseline};
  // 音高有中位數時比中位數，所以平均和中位數一起移。
  const at=st=>({meanF0:baseline.meanF0*2**(st/12),medianF0:baseline.medianF0*2**(st/12)});
  const high=v.scoreContinuousProsody({...same,...at(4)},{baseline});
  const loud=v.scoreContinuousProsody({...same,...at(2),rawMeanDb:baseline.rawMeanDb+6},{baseline});
  const low=v.scoreContinuousProsody({...same,...at(-3),pauseRatioPct:25,rawMeanDb:baseline.rawMeanDb-4},{baseline});
  const dry=v.scoreContinuousProsody({...same,pauseRatioPct:25},{baseline});
  const neutral=v.scoreContinuousProsody(same,{baseline});
  const raised=s=>s.emo5['真心開心']+s.emo5['激動生氣'];
  const lowered=s=>s.emo5['放棄委屈']+s.emo5['冷淡嘲諷'];
  const top=s=>Object.keys(s.emo5).sort((a,b)=>s.emo5[b]-s.emo5[a])[0];
  assert.equal(top(neutral),'平靜自然',f.file);
  assert.equal(top(high),'真心開心',f.file);
  assert.equal(top(loud),'激動生氣',f.file);
  assert.equal(top(low),'放棄委屈',f.file);
  assert.equal(top(dry),'冷淡嘲諷',f.file);
  assert(raised(high)>raised(neutral)&&lowered(low)>lowered(neutral),f.file);
  // 校準沒有存音量（舊資料）時不看音量：大聲不會單獨把開心推成生氣。
  const {rawMeanDb,...oldBase}=baseline;
  const loudOld=v.scoreContinuousProsody({...same,...at(4),rawMeanDb:baseline.rawMeanDb+6},{baseline:oldBase});
  assert.deepEqual(plain(loudOld.emo5),plain(v.scoreContinuousProsody({...same,...at(4)},{baseline:oldBase}).emo5),f.file);
  for(const s of [neutral,high,loud,low,dry]){
   assert(s.emo10['反諷嘲弄']<10,f.file);
   for(const probs of [s.emo5,s.emo10]) assert.equal(Object.values(probs).reduce((a,b)=>a+b,0),100);
  }
 }
});
test('短句沒有停頓也認得出嘲諷與委屈：拖長變慢算線索，一口氣念完不扣分；沒有基準不猜',()=>{
 const base={...ac,pauseRatioPct:6};
 const top=s=>Object.keys(s.emo5).sort((a,b)=>s.emo5[b]-s.emo5[a])[0];
 const lowered=s=>s.emo5['放棄委屈']+s.emo5['冷淡嘲諷'];
 const at=st=>({meanF0:base.meanF0*2**(st/12),medianF0:base.medianF0*2**(st/12)});
 const neutral=v.scoreContinuousProsody({...base,pauseRatioPct:0},{baseline:base});
 assert.equal(top(neutral),'平靜自然');
 // 沒有停頓：聲音變悶、稍微拖長 → 嘲諷；低、小聲、悶、慢 → 委屈。
 const drawl=v.scoreContinuousProsody({...base,...at(0.6),pauseRatioPct:0,sylPerSec:base.sylPerSec*0.9,semitones:base.semitones+0.5,hfTiltDb:base.hfTiltDb-2},{baseline:base});
 const sigh=v.scoreContinuousProsody({...base,...at(-1.5),pauseRatioPct:0,sylPerSec:base.sylPerSec*0.9,rawMeanDb:base.rawMeanDb-3,semitones:base.semitones-1.5,hfTiltDb:base.hfTiltDb-1.5},{baseline:base});
 assert.equal(top(drawl),'冷淡嘲諷');assert.equal(top(sigh),'放棄委屈');
 assert(lowered(drawl)>lowered(neutral));
 // 停頓比例很低時不拿停頓來比：0% 和 6% 結果一樣。
 assert.deepEqual(plain(v.scoreContinuousProsody({...base,pauseRatioPct:6},{baseline:base}).emo5),plain(neutral.emo5));
 // 沒有基準時，即使絕對音高、語速、起伏極端，也不猜正負向。
 assert.deepEqual(plain(v.scoreContinuousProsody({...ac,meanF0:400,sylPerSec:12,semitones:24}).emo5),plain(v.scoreContinuousProsody(ac).emo5));
});
test('自己校正過的句子只會讓五種典型樣子一起平移，而且只收同一次校準後、明確校正過的現場錄音',()=>{
 const base={...ac,pauseRatioPct:0,updatedAt:'t1'};
 const at=st=>({meanF0:base.meanF0*2**(st/12),medianF0:base.medianF0*2**(st/12)});
 const top=s=>Object.keys(s.emo5).sort((a,b)=>s.emo5[b]-s.emo5[a])[0];
 // 這個人講短句本來就比校準高 2 個半音：沒學過會被當成開心，校正過兩句平靜後就知道那是他的平常。
 const calmShort={...base,...at(2)};
 const rec=(patch)=>({participantId:'u-1',inputMode:'microphone',personalBaseline:{updatedAt:'t1'},emotionFeedback:'fits',confirmedEmotion:'平靜自然',acoustics:calmShort,...patch});
 const records=[rec({}),rec({}),rec({emotionFeedback:'unsure'}),rec({personalBaseline:{updatedAt:'t0'}}),rec({inputMode:'upload'}),rec({isPreset:true}),rec({participantId:'u-2'}),rec({confirmedEmotion:''})];
 const personal=v.personalVoiceSamples(records,'u-1',base);
 assert.equal(personal.length,2);
 assert.deepEqual(plain(v.personalVoiceSamples(records,'u-1',{...base,updatedAt:undefined})),[]);
 const before=v.scoreContinuousProsody(calmShort,{baseline:base}), after=v.scoreContinuousProsody(calmShort,{baseline:base,personal});
 assert.notEqual(top(before),'平靜自然');assert.equal(top(after),'平靜自然');
 assert.equal(before.evidence.personalSamples,0);assert.equal(after.evidence.personalSamples,2);
 // 平移之後，比他的短句再低一截的句子仍然認得出委屈（間距沒有被弄亂）。
 const low=v.scoreContinuousProsody({...base,...at(0),rawMeanDb:base.rawMeanDb-3,hfTiltDb:base.hfTiltDb-2,sylPerSec:base.sylPerSec*0.85},{baseline:base,personal});
 assert.equal(top(low),'放棄委屈');
 // 十類（① 聲音校準室）也跟著本人校正過的句子平移。
 assert.equal(after.top10,'平靜中性');assert.notEqual(before.top10,'平靜中性');
});
test('microphone rerecord advice is pure and names the actual quality problem in Traditional Chinese',()=>{
 for(const [change,reason] of [
  [{totalDur:0.3,speechSpanSec:0.12},'有效片段太短'],
  [{rawMeanDb:-70},'收音過弱'],
  [{clippedFraction:0.2},'錄音嚴重削波'],
  [{meanF0:0,voicedFraction:0},'可追蹤的語音音高不足']
 ]){
  const evidence=v.scoreContinuousProsody({...ac,...change}).evidence;
  const before=plain(evidence);
  const advice=v.getMicRerecordAdvice(evidence);
  assert.equal(advice.shouldRerecord,true);
  assert(advice.reason.includes(reason));
  assert.match(advice.message,/同學.*請.*重新錄製/);
  assert(!advice.reason.includes('尚無個人平靜基準'));
  assert.deepEqual(plain(evidence),before);
 }
 const good=v.getMicRerecordAdvice(v.scoreContinuousProsody(ac).evidence);
 assert.equal(good.shouldRerecord,false);assert.equal(good.message,'');
 const unknown=v.getMicRerecordAdvice({valid:false});assert.match(unknown.reason,/聲音資料不足/);
});
test('recording gain alone cannot turn the same voice into anger or sadness',()=>{
 const expected=v.scoreContinuousProsody(ac).emo10;
 for(const db of [-40,-30,-20,-10]) assert.deepEqual(plain(v.scoreContinuousProsody({...ac,rawMeanDb:db,rawMaxRms:0.1}).emo10),plain(expected));
});
test('same relative pitch with different speakers gives the same result',()=>{
 const low=v.scoreContinuousProsody({...ac,meanF0:120},{baseline:{meanF0:100,sylPerSec:4}});
 const high=v.scoreContinuousProsody({...ac,meanF0:240},{baseline:{meanF0:200,sylPerSec:4}});
 assert.deepEqual(plain(low.emo10),plain(high.emo10));
});
test('long sentences, pauses and falling endings do not manufacture sarcasm',()=>{
 const score=v.scoreContinuousProsody({...ac,speechSpanSec:20,pauseCount:15,tailSt:-8,longestPauseMs:1500});
 assert(score.emo10['反諷嘲弄']<10);
 assert.equal(score.mismatch,false);
});
test('missing, short, clipped or silent audio is explicitly insufficient',()=>{
 for(const bad of [{},{...ac,speechSpanSec:0.2},{...ac,meanF0:0,voicedFraction:0},{...ac,clippedFraction:0.2},{...ac,rawMeanDb:-70}]){
  const score=v.scoreContinuousProsody(bad);
  assert.equal(score.evidence.valid,false);
  const b=mix(score,'',100);assert.equal(b.available,false);assert.equal(b.label,'資料不足');
  assert.throws(()=>v.saveVoiceBaseline('test',bad,''));
 }
});
test('weak audio cannot force positive text into sarcasm; slider endpoints remain exact',()=>{
 const s=v.scoreContinuousProsody(ac),lex=v.analyzeChineseLexical('謝謝你幫忙，太好了！','emo10');
 assert.deepEqual(plain(mix(s,'謝謝你幫忙，太好了！',0).probs),plain(lex.probs));
 assert.deepEqual(plain(mix(s,'謝謝你幫忙，太好了！',100).probs),plain(s.emo10));
 const a=mix(s,'謝謝你幫忙，太好了！'),b=mix(s,'謝謝你幫忙，太好了！',65,{hintMismatch:true});
 assert.deepEqual(plain(a.probs),plain(b.probs));assert.equal(a.mismatch,false);
 assert(a.vocalWeight<65);assert(a.uncertain);
 const noText=mix(s,'');assert.equal(noText.vocalWeight,100);assert(noText.uncertain);
});
test('typed mode retains pre-change fusion results at 0/65/100 percent',()=>{
 const cases=JSON.parse(fs.readFileSync(path.join(__dirname,'typing-fusion-legacy.json'),'utf8'));
 for(const {args,expected} of cases) assert.deepEqual(plain(v.blendDualTrack({...args,channel:'typing'})),expected);
});
test('feature extraction is stable across 16/24/48 kHz sampling',()=>{
 const result=[];
 for(const sr of [16000,24000,48000]){
  const samples=Float32Array.from({length:sr*2},(_,i)=>0.25*Math.sin(2*Math.PI*200*i/sr)+0.035*Math.sin(2*Math.PI*3000*i/sr));
  const a=v.extractProsodyFeatures(samples,sr,{rawMeanDb:-16,clippedFraction:0}).metrics;
  result.push(a);assert(Math.abs(a.meanF0-200)<5);assert.equal(a.featureVersion,'prosody-v2');
 }
 assert(Math.max(...result.map(a=>a.hfTiltDb))-Math.min(...result.map(a=>a.hfTiltDb))<2);
});
