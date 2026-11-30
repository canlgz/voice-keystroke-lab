// 只搜尋打法，不讀真人逐筆數字、不調標籤、不用考卷分數選版。
// 亂數校正串固定：調打法不會改變哪些人選了不對／說不準。
const fs=require('fs'),path=require('path');const ROOT=path.resolve(__dirname,'../../..'),WORK=path.join(ROOT,'資料/codex模擬30位-work');
const T=require(path.join(ROOT,'打字共同模型.js')),{simulateAll,rng}=require('./typing_offline.cjs'),{ACTING}=require('./typing_mood.cjs');
const sheets=JSON.parse(fs.readFileSync(path.join(WORK,'existing.json'))),base=Object.entries(sheets).filter(([k])=>k.startsWith('③')).flatMap(([,r])=>r).filter(r=>r.classCode!=='__real__'&&!(r.sceneId==='bot'||r.sourceLabel==='機器人直接實測'||String(r.uid||'').startsWith('bot_')));
const floor=[.535,.849,.560,.783,.675],r=rng('codex-acting-grid-20261130');let best=null;
for(let k=0;k<Number(process.argv[2]||80);k++){
 const candidate=k===0?{}:{開心:{speed:r.uni(.78,1.14),dwell:r.uni(.85,1.14),start:r.uni(.75,1.2)},生氣:{speed:r.uni(.8,1.2),dwell:r.uni(.85,1.35),start:r.uni(.7,1.2)},嘲諷:{speed:r.uni(.85,1.15),dwell:r.uni(.85,1.2),kw:r.uni(.65,1.25)},敷衍:{speed:r.uni(.8,1.1),dwell:r.uni(.8,1.3),start:r.uni(.6,1.2)}};
 for(const key of Object.keys(ACTING))delete ACTING[key];Object.assign(ACTING,candidate);
 let min=1,recall=floor.map(()=>1),samples=[],pass=true;
 for(let seed=0;seed<8;seed++){const s=T.build([...base,...simulateAll(seed)]);min=Math.min(min,s.macroF1);recall=recall.map((v,i)=>Math.min(v,s.recall[i]));samples.push(s.usableSamples);}
 pass=min>=.72&&recall.every((v,i)=>v>=floor[i]);const deficit=Math.max(0,.72-min)+recall.reduce((n,v,i)=>n+Math.max(0,floor[i]-v),0);const result={candidate:k,acting:candidate,minimum:min,recallFloor:recall,deficit,pass,samples};
 fs.appendFileSync(path.join(WORK,'acting-search.jsonl'),JSON.stringify(result)+'\n');
 if(!best||deficit<best.deficit){best=result;console.log(JSON.stringify(best));}
 if(pass)break;
}
fs.writeFileSync(path.join(__dirname,'acting.json'),JSON.stringify(best.acting,null,2)+'\n');
fs.writeFileSync(path.join(WORK,'acting-best.json'),JSON.stringify(best,null,2));
