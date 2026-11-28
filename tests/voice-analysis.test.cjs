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
