// SEN Test Bench (V2.0.0+): the merged app — Probe + Boards (former POC Console) in one page — and the
// Command tab (V2.1.0). Real-DOM (jsdom) test with a simulated SEN board on USB (Web Serial: reads AND a
// writable that records every byte) and simulated BLE devices (a Calypso and an unknown ISSC device).
// Checks: tabs, Boards ids don't collide with the Probe's, Boards system lines in the shared Log, Command
// targets (USB board + every writable characteristic), nothing written without Send + "Allow writes",
// the tick clears on target change, text / line endings / hex, BLE write to the chosen characteristic,
// per-target log (RX + TX), Clear view, history (kept, sanitised), disconnect drops the target, no HTML sinks.
// Usage: node benchtest.js <index.html>   (needs jsdom)
const {JSDOM}=require('jsdom'),fs=require('fs');
const FILE=process.argv[2]||'../index.html';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let pass=0,fail=0;
const chk=(n,ok,extra)=>{console.log((ok?'  PASS  ':'  FAIL  ')+n+(extra?'   '+extra:''));ok?pass++:fail++;};
const enc=new TextEncoder(),B='-0000-1000-8000-00805f9b34fb',ISSC='49535343-fe7d-4ae5-8fa9-9fafd205e455';

function mkPort(){   // Web Serial port: readable like pocconsoletest's, plus a writable that records bytes
  const q=[];let wake=null,ended=false,locked=false;
  const port={written:[],opened:null,
    async open(o){this.opened=o;},async close(){this.closed=true;},
    readable:{getReader(){return{
      read(){return new Promise(res=>{const go=()=>{if(q.length)res({value:q.shift(),done:false});else if(ended)res({value:undefined,done:true});else wake=go;};go();});},
      async cancel(){ended=true;if(wake){const f=wake;wake=null;f();}},releaseLock(){}};}},
    writable:{getWriter(){if(locked)throw new Error('writer locked');locked=true;return{async write(b){port.written.push(Uint8Array.from(b));},releaseLock(){locked=false;}};}},
    push(t){q.push(enc.encode(t));if(wake){const f=wake;wake=null;f();}},
    end(){ended=true;this.writable=null;if(wake){const f=wake;wake=null;f();}}};
  return port;
}
function mkIssc(name,id){
  const dev={name,id,ls:{},writes:[],addEventListener(t,f){(this.ls[t]=this.ls[t]||[]).push(f)},fire(t,e){(this.ls[t]||[]).forEach(f=>f(e))},watchAdvertisements:async function(){}};
  const svc={uuid:ISSC};
  const mk=(u,props)=>({uuid:u,properties:props,service:svc,ls:[],addEventListener(t,f){this.ls.push(f)},async startNotifications(){},
    async readValue(){return new DataView(new Uint8Array([1]).buffer)},
    async writeValueWithoutResponse(b){dev.writes.push({u,how:'nr',b:Buffer.from(b)})},async writeValueWithResponse(b){dev.writes.push({u,how:'wr',b:Buffer.from(b)})}});
  svc.chars=[mk('0000fff1'+B,{write:true,writeWithoutResponse:true}),mk('0000fff2'+B,{notify:true}),mk('0000fff3'+B,{write:true})];
  svc.getCharacteristics=async()=>svc.chars;
  dev.notify=t=>{const b=enc.encode(t);svc.chars[1].ls.forEach(f=>f({target:{value:new DataView(b.buffer)}}));};
  dev.gatt={connected:false,async connect(){this.connected=true;return{getPrimaryServices:async()=>[svc]}},disconnect(){this.connected=false;dev.fire('gattserverdisconnected')}};
  return dev;
}

(async()=>{
console.log('=== SEN TEST BENCH TEST: '+FILE+' ===');
const html=fs.readFileSync(FILE,'utf8');
const ports=[],bts=[],alerts=[];
const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://sprukk.github.io/SEN-Testing/',beforeParse(w){
  w.navigator.serial={requestPort:async()=>{const p=ports.shift();if(!p)throw new Error('cancelled');return p;},getPorts:async()=>[],addEventListener(){}};
  w.navigator.bluetooth={requestDevice:async()=>bts.shift(),getAvailability:async()=>true,getDevices:async()=>[]};
  w.BluetoothDevice=function(){};w.BluetoothDevice.prototype.watchAdvertisements=function(){};
  w.alert=m=>alerts.push(m);w.confirm=()=>true;w.errs=[];w.addEventListener('error',e=>w.errs.push(e.message));
  w.localStorage.setItem('sen_lab_cmdhist',JSON.stringify(['ok',42,{x:1},'y'.repeat(500)]));}});
const w=dom.window,d=w.document;
const $=id=>d.getElementById(id),click=e=>e.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
const setv=(e,v)=>{e.value=v;e.dispatchEvent(new w.Event('change'));};
await sleep(150);

// ---- shell ----
const ids=[...d.querySelectorAll('[id]')].map(e=>e.id),dup=ids.filter((x,i)=>ids.indexOf(x)!==i);
chk('no duplicate element ids (Probe + Boards in one page)',dup.length===0,dup.join(','));
chk('title / header / Boards version agree',/^SEN Test Bench V\d+\.\d+\.\d+$/.test(d.title)&&d.querySelector('h1').textContent.includes(w.__poc.VERSION)&&d.title.endsWith(w.__poc.VERSION));
const tabs=[...d.querySelectorAll('.tabbar button')].map(b=>b.textContent);
chk('tab bar: Devices, Boards, Command, … Log, Data',['Devices','Boards','Command','Capture','Lane','Log','Data'].every(t=>tabs.includes(t)),tabs.join(' '));
click($('tb-boards'));await sleep(20);
chk('Boards tab shows the board console, Devices hidden',!$('tab-boards').hidden&&$('tab-devices').hidden&&!!$('pc-boards'));
chk('history from storage sanitised (strings ≤ 200 chars only)',JSON.parse(w.localStorage.getItem('sen_lab_cmdhist')).length===4);   // raw store untouched until the next send

// ---- board on USB (through the Boards tab) ----
const port=mkPort();ports.push(port);click($('pc-btnUsb'));await sleep(50);
port.push('{"ev":"boot","id":"F009","role":"Hub","fw":"S10-0.11.0"}\n');await sleep(30);
chk('Boards system line ("USB port open") also in the shared Log',/\[Boards USB\d+ [\d:.]+\] USB port open/.test($('log').textContent));

// ---- BLE devices ----
const CAL=mkIssc('WDOT-B1F9A6','idC'),UNK=mkIssc('SCRF-S24-001301','idU');
$('optInit').checked=false;   // no auto handshake: this test counts only Command writes
bts.push(CAL);click($('addbtn'));await sleep(500);
bts.push(UNK);click($('addbtn'));await sleep(1200);

click($('tb-command'));await sleep(50);
const opts=[...$('cmdTarget').options].map(o=>o.textContent);
chk('targets: the USB board + every writable characteristic (2 per device), not notify-only',opts.length===5&&/SEN board F009 \(USB serial\)/.test(opts[0])&&opts.filter(o=>/fff1|fff3/i.test(o)).length===4&&!opts.some(o=>/fff2/i.test(o)),opts.join(' | '));
chk('"Allow writes" off at start',!$('cmdArm').checked);
chk('USB board: line ending \\n by default, no BLE write type',$('cmdTerm').value==='n'&&$('cmdWtWrap').style.display==='none');
$('cmdIn').value='status';click($('cmdSend'));await sleep(30);
chk('without the tick nothing is written (and you are told why)',port.written.length===0&&/Allow writes/.test(alerts[alerts.length-1]||''));
$('cmdArm').checked=true;$('cmdIn').value='status';click($('cmdSend'));await sleep(400);
chk('Send with the tick → exactly "status\\n" on the serial port',port.written.length===1&&Buffer.from(port.written[0]).toString()==='status\n');
chk('TX shown in the target log and in the Boards log',/TX \[73 74 61 74 75 73 0a\]/.test($('cmdOut').textContent)&&/TX \[73 74/.test($('pc-log').textContent));
port.push('{"ev":"log","lvl":"info","msg":"unknown command: status"}\n');await sleep(700);
chk('board reply appears in the target log',/unknown command: status/.test($('cmdOut').textContent));
setv($('cmdMode'),'hex');$('cmdIn').value='0x01 02,ff';$('cmdIn').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter'}));await sleep(30);
chk('hex mode + Enter key: exact bytes 01 02 ff, no line ending',port.written.length===2&&Buffer.from(port.written[1]).toString('hex')==='0102ff');
$('cmdIn').value='zz';click($('cmdSend'));await sleep(30);
chk('bad hex refused, nothing written',port.written.length===2&&/bad byte/.test(alerts[alerts.length-1]));
setv($('cmdMode'),'ascii');
const hist=[...d.querySelectorAll('#cmdHist button')].map(b=>b.textContent);
chk('history: newest first, sanitised store + sends',hist[0]==='0x01 02,ff'&&hist[1]==='status'&&hist.includes('ok')&&!hist.some(h=>h.length>200),hist.join(' | '));
click(d.querySelector('#cmdHist button:nth-child(2)'));
chk('history button puts the command back (does not send it)',$('cmdIn').value==='status'&&port.written.length===2);

// ---- BLE ----
const calKey=[...$('cmdTarget').options].find(o=>/WDOT.*fff3/i.test(o.textContent)).value;
setv($('cmdTarget'),calKey);
chk('target change clears "Allow writes"; Calypso gets \\r\\r; BLE write type shown',!$('cmdArm').checked&&$('cmdTerm').value==='rr'&&$('cmdWtWrap').style.display==='');
$('cmdIn').value=':GK';click($('cmdSend'));await sleep(30);
chk('BLE: nothing written without the tick',CAL.writes.length===0);
$('cmdArm').checked=true;$('cmdIn').value=':GK';click($('cmdSend'));await sleep(60);
chk('BLE: written once to the chosen characteristic (fff3, with response), text + \\r\\r',CAL.writes.length===1&&CAL.writes[0].u.startsWith('0000fff3')&&CAL.writes[0].how==='wr'&&CAL.writes[0].b.toString()===':GK\r\r',JSON.stringify(CAL.writes.map(x=>[x.u.slice(0,8),x.how,x.b.toString()])));
CAL.notify(':AK');await sleep(700);
chk('BLE target log: TX and the device reply',/TX→fff3/.test($('cmdOut').textContent)&&/:AK|3a 41 4b/i.test($('cmdOut').textContent));
const unkKey=[...$('cmdTarget').options].find(o=>/SCRF.*fff1/i.test(o.textContent)).value;
setv($('cmdTarget'),unkKey);
chk('unknown device: no line ending by default, tick cleared again',$('cmdTerm').value==='none'&&!$('cmdArm').checked);
chk('ZERO writes to the unknown device',UNK.writes.length===0);
setv($('cmdTarget'),calKey);click($('cmdClear'));await sleep(30);
chk('Clear view empties the target log only',$('cmdOut').textContent===''&&/TX→fff3/.test($('log').textContent));

// ---- disconnects ----
CAL.gatt.disconnect();port.end();await sleep(900);
const left=[...$('cmdTarget').options].map(o=>o.textContent);
chk('disconnected USB board and BLE device leave the target list',left.length===2&&left.every(o=>/SCRF/.test(o)),left.join(' | '));
chk('ZERO writes to the unknown device in the whole run',UNK.writes.length===0);
chk('no HTML sinks in the page',!/\.innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=|document\.write|eval\(|new Function\(/.test(html));
chk('ZERO uncaught errors',w.errs.length===0,w.errs.join(' | '));
console.log(`\nPASS ${pass} / FAIL ${fail}`);process.exit(fail?1:0);
})().catch(e=>{console.error('TEST CRASH:',e);process.exit(1);});
