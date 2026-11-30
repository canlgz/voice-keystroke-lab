// 執行③目前的原始 extractMetrics，不另維護公式；只把共用時間表轉成鍵／輸入快照。
const fs=require('fs'),path=require('path'),vm=require('vm');
const html=fs.readFileSync(path.resolve(__dirname,'../../../打字語氣測試.html'),'utf8');
const math=html.slice(html.indexOf('const mean = arr =>'),html.indexOf('const fmt ='));
const extract=html.slice(html.indexOf('function calcMatchRatio('),html.indexOf('// ===== 4. 內建'));
const c={PAUSE_MS:600};vm.createContext(c);vm.runInContext(math+'\n'+extract+'\nthis.extractMetrics=extractMetrics;',c);
function metricsOf(ev,target){
 const keys=[],open=new Map(),snaps=[];let value='',commits=0;
 for(const e of ev){
  const t=Math.round(e.t),code=e.code||'Backspace';
  if(['down','pdown','bsdown'].includes(e.k)){const key={down:t,up:null,code,del:e.k==='bsdown'};keys.push(key);open.set(code,key);}
  if(['up','pup','bsup'].includes(e.k)){if(open.has(code))open.get(code).up=t;open.delete(code);}
  if(e.k==='commit'||e.k==='pdown'){value+=e.text;snaps.push({t,v:value});if(e.k==='commit')commits++;}
  if(e.k==='bsdown'){value=[...value].slice(0,-1).join('');snaps.push({t,v:value});}
 }
 if(value!==target)throw Error('離線時間表無法打出指定文字');
 const m=c.extractMetrics(keys,snaps,target,value,commits,[]);
 return Object.fromEntries(Object.entries(m).filter(([k])=>!['pauses','compSpans'].includes(k)));
}
module.exports={metricsOf};
