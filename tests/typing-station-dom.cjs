// Small deterministic DOM/timer adapter. Production functions and correction handlers run unmodified.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {VoiceCorrection,correctionDOM}=require('./correction-dom.cjs');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const model=require('../打字共同模型.js');
const metric={keyCount:20,charCount:10,msPerChar:300,meanDwell:90,rhythmCV:25,pausePer10:1,delRatio:2,pauseCount:1,matchRatio:1};
function stationHarness(){
 const html=read('打字語氣測試.html'),elements=new Map(),uploads=[],lines=[],timers=[],chats=[];
 let correction,serial=0;
 const $=id=>{
  if(!elements.has(id)) {
   const el={value:'',textContent:'',dataset:{},hidden:false,focus(){el.focused=true;},addEventListener(){},querySelector:()=>correction?.card};
   let content='';Object.defineProperty(el,'innerHTML',{get:()=>content,set(value){content=value;
    if(id==='replyDock'){
     const target=/data-target-emotion="([^"]+)"/.exec(value)?.[1];
     if(target)correction=correctionDOM(target);
     lines.length=0;
     const uid=/data-typing-eligibility="([^"]+)"/.exec(value)?.[1];
     if(uid)lines.push({dataset:{typingEligibility:uid},textContent:''});
    }
   }});elements.set(id,el);
  }return elements.get(id);
 };
 const ctx={$,document:{getElementById:$,addEventListener(){},querySelectorAll:()=>lines},navigator:{},localStorage:{getItem:()=>null},
  TypingCommunityModel:model,VoiceCorrection,realRows:[],simSessionRecords:[],simIndex:0,simQueue:[{}],simTimers:[],typingActiveModel:null,
  activeTrial:null,extractMetrics:()=>({...metric}),uidGen:()=>`row-${++serial}`,whoNow:()=>$('who').value,
  ClassroomCloud:{getClassCode:()=> 'offline',uploadRecord:(kind,r)=>uploads.push({...r})},
  saveReal(){ctx.saves=(ctx.saves||0)+1;},updateNavBadge(){},runCurrentTurn(){ctx.continued=true;},
  appendChatEl:s=>chats.push(s),clearSimTimers(){timers.length=0;},saveBridge(){},allRows:()=>ctx.realRows,
  renderSideSimState(){},setMode(){},exportJson(){},startSimulation(){ctx.restarted=true;},
  setTimeout:fn=>{timers.push(fn);return timers.length;},performance:{now:()=>1}};
 ctx.window=ctx;vm.createContext(ctx);
 vm.runInContext(read('共用.js').split('// ===== 課堂雲端收集器')[0],ctx);
 ctx.VoiceCore.sampleIdentity=()=>({participantId:require('./model-fixtures.cjs').trainingId('anonymous')});
 vm.runInContext(read('打字判讀.js')+'\n'+read('打字流程.js'),ctx);
 vm.runInContext(html.slice(html.indexOf('const SCRIPTS ='),html.indexOf('const FEATURES =')),ctx);
 vm.runInContext(html.slice(html.indexOf('function updateTypingJourney('),html.indexOf('function startSimulation(')),ctx);
 vm.runInContext(html.slice(html.indexOf('function submitReply('),html.indexOf('// ===== 7.')),ctx);
 ctx.updateTypingClassProgress=()=>{};
 $('who').value='同學甲';
 const submit=(turn,overrides={})=>{
  ctx.activeTrial={turn,sc:{name:'校準',av:'安'},keys:[{}],snaps:[],...overrides};
  $('chatInp').value=turn.target;
  ctx.submitReply();
  while(timers.length)timers.shift()();
 };
 const key=(key,overrides={})=>correction.card.onkeydown({key,preventDefault(){},...overrides});
 return {ctx,$,uploads,lines,chats,submit,key,timers,get correction(){return correction;}};
}
module.exports={stationHarness,metric,read};
