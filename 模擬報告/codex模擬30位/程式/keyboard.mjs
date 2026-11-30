import {sleep} from './cdp.mjs';
export async function dispatchEvents(B,events,openedAt){
 const send=(type,o)=>B.call('Input.dispatchKeyEvent',{type,...o},8000);
 for(const e of events){
  const ms=openedAt+e.t-Date.now();if(ms < -500)throw Error('送鍵落後時間表超過500ms，請降低同時執行人數');if(ms>2)await sleep(ms);
  if(e.k==='down')await send('rawKeyDown',{key:'Process',code:e.code,windowsVirtualKeyCode:229});
  else if(e.k==='up')await send('keyUp',{key:'Process',code:e.code,windowsVirtualKeyCode:229});
  else if(e.k==='comp')await B.call('Input.imeSetComposition',{text:e.text,selectionStart:e.text.length,selectionEnd:e.text.length});
  else if(e.k==='commit')await B.call('Input.insertText',{text:e.text});
  else if(e.k==='pdown')await send('keyDown',{key:e.text,code:e.code,text:e.text,unmodifiedText:e.text,windowsVirtualKeyCode:188});
  else if(e.k==='pup')await send('keyUp',{key:e.text||'',code:e.code,windowsVirtualKeyCode:188});
  else if(e.k==='bsdown')await send('rawKeyDown',{key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8,commands:['deleteBackward']});
  else if(e.k==='bsup')await send('keyUp',{key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
 }
}
