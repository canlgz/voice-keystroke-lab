const {trainingId}=require('./model-fixtures.cjs');
const {test}=require('node:test');const assert=require('node:assert/strict');
const model=require('../共同模型.js');const fs=require('node:fs');const path=require('node:path');
// Synthetic fixtures verify gating and data isolation, not real-world emotion accuracy.
function syntheticUsers(n=10){
 const rows=[];
 for(let user=0;user<n;user++)for(let i=0;i<5;i++){
  const mean=110+user*9;
  rows.push({uid:`${user}-${i}`,participantId:trainingId(`test-user-${user}`),confirmedEmotion:model.labels[i],isPreset:false,inputMode:'microphone',
   personalBaseline:{featureVersion:'prosody-v2',meanF0:mean,sylPerSec:4},
   acoustics:{featureVersion:'prosody-v2',meanF0:mean*2**((i-2)*3/12),sylPerSec:2+i,semitones:2+i*4,tailSt:-4+i*2,pauseCount:i,speechSpanSec:5,envCv:0.2+i*0.2,rawMeanDb:-20,voicedFraction:0.7,clippedFraction:0}});
 }
 return rows;
}
test('requires labels from users, not predictions or requested demo emotion',()=>{
 const rows=syntheticUsers().map(r=>({...r,confirmedEmotion:'',topEmo:r.confirmedEmotion,intendedEmo:r.confirmedEmotion}));
 assert.equal(model.build(rows).usableSamples,0);assert(!model.build(rows).passed);
 assert.equal(model.build(syntheticUsers().map(r=>({...r,isPreset:true}))).usableSamples,0);
});
test('minimum distinct users, per-label coverage and personal baseline are enforced',()=>{
 assert(!model.build(syntheticUsers(9)).passed);
 assert(!model.build(syntheticUsers().filter(r=>r.confirmedEmotion!==model.labels[0])).passed);
 assert.equal(model.build(syntheticUsers().map(r=>({...r,personalBaseline:null}))).usableSamples,0);
});
test('validated aggregate contains no participant IDs, raw text or individual feature vectors',()=>{
 const result=model.build(syntheticUsers());assert(result.passed);assert(model.accepts(result.model));
 const json=JSON.stringify(result.model);assert(!json.includes('test-user'));assert(!json.includes('transcript'));assert(!json.includes('acoustics'));
 assert.equal(result.model.validation.method,'leave-one-user-out');
 const r=syntheticUsers()[0];assert.equal(model.predict(result.model,r.acoustics,r.personalBaseline).top,r.confirmedEmotion);
});
test('updating an existing uid does not add fake samples; one prolific person cannot satisfy validation',()=>{
 const rows=syntheticUsers();assert.equal(model.build([...rows,...rows]).usableSamples,50);
 const prolific=Array.from({length:300},(_,i)=>({...rows[i%5],uid:'repeat-'+i,participantId:'one'}));
 const result=model.build(prolific);assert.equal(result.users,1);assert(!result.passed);assert.equal(result.usableSamples,100);
});
test('unverified or malformed model is rejected',()=>{
 assert(!model.accepts({schema:model.schema,centroids:{}}));
 const result=model.build(syntheticUsers());result.model.validation.macroF1=0.2;assert(!model.accepts(result.model));
});
test('Apps Script embeds the exact same model implementation',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../共同模型.js'),'utf8');
 const gas=fs.readFileSync(path.join(__dirname,'../雲端收集器_AppsScript.gs'),'utf8');
 assert(gas.includes(source));
});
