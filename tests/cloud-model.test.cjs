const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../雲端收集器_AppsScript.gs'),'utf8');
function setup(initial={}){
 const data=new Map(Object.entries(initial)); let released=0;
 const ctx={console,PropertiesService:{getScriptProperties:()=>({getProperty:k=>data.get(k)||null,setProperty:(k,v)=>data.set(k,v),deleteProperty:k=>data.delete(k)})},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>released++})},SpreadsheetApp:{openById:()=>({getSheetByName:()=>null})},ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({text,setMimeType(){return this}})}};
 vm.createContext(ctx);vm.runInContext(source,ctx);return {ctx,data,released:()=>released};
}
test('public endpoint returns aggregate only; raw records still require administrator PIN',()=>{
 const {ctx}=setup();const pub=JSON.parse(ctx.doGet({parameter:{action:'community_model'}}).text);
 assert.equal(pub.ok,true);assert.equal(pub.model,null);assert.equal(pub.status.usableSamples,0);
 assert.equal(JSON.parse(ctx.doGet({parameter:{action:'pull'}}).text).ok,false);
});
test('insufficient new records preserve active model and release the lock',()=>{
 const {ctx,data,released}=setup({COMMUNITY_DIRTY:'1',COMMUNITY_ACTIVE:'{"version":"previous"}'});
 const r=ctx.communityModelResponse_();assert.equal(r.model.version,'previous');assert.equal(r.status.passed,false);
 assert.equal(data.has('COMMUNITY_DIRTY'),false);assert.equal(released(),1);
});
