// SEN Companion knob link test (Test Bench V2.4.0, knob firmware C2-0.2.0). A simulated knob that behaves like
// the firmware: STATE and TABLE need a paired link (the first STATE read starts pairing; a wrong code throws),
// INFO is open, overlapping GATT operations are rejected like Chrome does, TABLE frames are decoded by a decoder
// written here from the handoff doc (not the page's encoder), bad frames are ignored like link.cpp parseTable,
// the knob snaps a session distance to the nearest row and notifies STATE when it is turned.
// Usage: node knobtest.js <index.html>   (needs jsdom)
const {JSDOM}=require('jsdom'),fs=require('fs');
const FILE=process.argv[2]||'../index.html';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let pass=0,fail=0;
const chk=(n,ok,extra)=>{console.log((ok?'  PASS  ':'  FAIL  ')+n+(extra!==undefined?'   '+extra:''));ok?pass++:fail++;};
const SVC='5e4e0400-0000-4000-8000-5e4e5e4e0000',TABLE='5e4e0401-0000-4000-8000-5e4e5e4e0000',
      STATE='5e4e0402-0000-4000-8000-5e4e5e4e0000',INFO='5e4e0403-0000-4000-8000-5e4e5e4e0000';

// Independent decoder (SEN-Companion-BLE-Handoff-V1, TABLE v1) — same rules as the firmware's parseTable.
function decode(b){
  const u16=o=>b[o]|(b[o+1]<<8),i16=o=>{const v=u16(o);return v>32767?v-65536:v;};
  if(b.length<15||b[0]!==1)return null;
  const nl=b[14];if(nl>24)return null;
  const n=b[7],head=15+nl;
  if(n<1||n>100||b.length!==head+n*4||u16(1)===0||b[3]!==0||u16(4)<1||b[6]<1)return null;
  const rows=[];for(let i=0;i<n;i++)rows.push([i16(head+i*4)/100,i16(head+i*4+2)/100]);
  return{id:u16(1),start:u16(4),step:b[6],n,current:u16(8),mv:u16(10)/10,wind:b[12]/10,from:b[13]*2,
    name:String.fromCharCode(...b.slice(15,15+nl)),rows};
}

function mkKnob(name,opt={}){
  const k={name,id:'idKnob',ls:{},paired:false,pairRefuse:!!opt.refuse,pairPrompts:0,busy:false,overlaps:0,writes:[],
    table:null,dist:0,mv:3950,stateReads:0,
    addEventListener(t,f){(this.ls[t]=this.ls[t]||[]).push(f)},fire(t,e){(this.ls[t]||[]).forEach(f=>f(e))}};
  const guard=async(fn)=>{if(k.busy){k.overlaps++;throw new Error('GATT operation already in progress.');}
    k.busy=true;try{await sleep(5);return fn();}finally{k.busy=false;}};
  const needPair=()=>{if(k.paired)return;k.pairPrompts++;if(k.pairRefuse)throw new Error('Authentication failed.');k.paired=true;};
  const stateBytes=()=>{const s=new Uint8Array(8),v=new DataView(s.buffer);s[0]=1;
    v.setUint16(1,k.table?k.dist:0,true);v.setUint16(3,k.table?k.table.id:0,true);v.setUint16(5,k.mv,true);s[7]=k.table?1:0;return s;};
  const dv=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
  const svc={uuid:SVC};
  k.state={uuid:STATE,properties:{read:true,notify:true},ls:[],addEventListener(t,f){this.ls.push(f)},
    async readValue(){return guard(()=>{needPair();k.stateReads++;return dv(stateBytes());});},
    async startNotifications(){return guard(()=>{if(!k.paired)throw new Error('Insufficient authentication');});}};
  k.tableChr={uuid:TABLE,properties:{write:true},async writeValueWithResponse(b){return guard(()=>{
    if(!k.paired)throw new Error('Insufficient authentication');
    const bytes=new Uint8Array(b);k.writes.push(bytes);
    if(bytes.length>512)throw new Error('Value too long');
    const t=decode(bytes);if(!t)return;                                     // firmware ignores a bad table
    const keep=k.table?k.dist:0,want=t.current||keep;let best=0;
    for(let i=1;i<t.n;i++)if(Math.abs(t.start+i*t.step-want)<Math.abs(t.start+best*t.step-want))best=i;
    k.table=t;k.idx=best;k.dist=t.start+best*t.step;setTimeout(()=>k.notify(),10);});}};
  k.info={uuid:INFO,properties:{read:true},async readValue(){return guard(()=>dv(new TextEncoder().encode('SEN Companion C2-0.2.0')));}};
  const chars={[TABLE]:k.tableChr,[STATE]:k.state,[INFO]:k.info};
  svc.getCharacteristic=async u=>{if(!chars[u])throw new Error('No Characteristics matching UUID '+u);return chars[u];};
  k.gatt={connected:false,async connect(){if(opt.noService)return{getPrimaryService:async()=>{throw new Error('No Services matching UUID '+SVC);}};
    this.connected=true;return{getPrimaryService:async u=>{if(u!==SVC)throw new Error('No Services matching UUID '+u);return svc;}};},
    disconnect(){if(!this.connected)return;this.connected=false;k.fire('gattserverdisconnected');}};
  k.notify=bytes=>k.state.ls.forEach(f=>f({target:{value:dv(bytes||stateBytes())}}));
  k.turn=n=>{if(!k.table)return;k.idx=Math.max(0,Math.min(k.table.n-1,k.idx+n));k.dist=k.table.start+k.idx*k.table.step;k.notify();};
  return k;
}

let queue=[],opts=[];
const dom=new JSDOM(fs.readFileSync(FILE,'utf8'),{runScripts:'dangerously',pretendToBeVisual:true,url:'https://sprukk.github.io/SEN-Testing/',beforeParse(w){
  w.navigator.bluetooth={requestDevice:async o=>{opts.push(o);const d=queue.shift();if(!d){const e=new Error('User cancelled');e.name='NotFoundError';throw e;}return d;},getAvailability:async()=>true,getDevices:async()=>[]};
  w.BluetoothDevice=function(){};w.alert=()=>{};w.confirm=()=>true;}});
const w=dom.window,d=w.document;w.errs=[];w.addEventListener('error',e=>w.errs.push(e.message));
const $=id=>d.getElementById(id),click=e=>e.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
const tile=l=>{const t=[...$('cmpTiles').querySelectorAll('.sc')].find(x=>x.querySelector('.l').textContent===l);return t?t.querySelector('.v').textContent:null;};
const logText=()=>$('cmpLog').textContent;
const setCur=v=>{$('cmpCur').value=v;};

(async()=>{
console.log('=== SEN COMPANION KNOB TEST: '+FILE+' ===');
await sleep(200);
const src=fs.readFileSync(FILE,'utf8');
// ---- page ----
const tabs=[...d.querySelectorAll('.tabbar button')].map(b=>b.textContent);
chk('Knob tab in the tab bar (9 tabs)',tabs.includes('Knob')&&tabs.length===9,tabs.join(','));
click($('tb-knob'));await sleep(50);
chk('Knob tab shows, Devices hidden',!$('tab-knob').hidden&&$('tab-devices').hidden);
const ver=(/<title>SEN Test Bench (V[\d.]+)<\/title>/.exec(src)||[])[1];
chk('title, header and VERSION agree ('+ver+')',/^V2\.\d+\.\d+$/.test(ver)&&src.includes(ver+'</span></h1>')&&src.includes("const VERSION = '"+ver+"';")&&src.includes('<title>SEN Test Bench '+ver+'</title>'),ver);
chk('send buttons off before connecting',$('cmpSendDemo').disabled&&$('cmpSendTest').disabled);

// ---- chooser cancelled ----
click($('cmpConnect'));await sleep(100);
chk('chooser cancelled: nothing logged as an error',!/failed/.test(logText()));
chk('chooser: name prefix SEN-Companion or the service, service listed',
  opts[0]&&opts[0].filters.some(f=>f.namePrefix==='SEN-Companion')&&opts[0].filters.some(f=>f.services&&f.services.includes(SVC))&&opts[0].optionalServices.includes(SVC));

// ---- wrong pairing code ----
const bad=mkKnob('SEN-Companion-AB12',{refuse:true});
queue.push(bad);click($('cmpConnect'));await sleep(300);
chk('wrong pairing code: error names pairing, link dropped',/pairing refused or code wrong/.test(logText())&&!bad.gatt.connected,logText().split('\n').slice(-2).join(' | '));
chk('wrong pairing code: nothing written',bad.writes.length===0);

// ---- old firmware (no Companion service) ----
const old=mkKnob('SEN-Companion-0001',{noService:true});
queue.push(old);click($('cmpConnect'));await sleep(200);
chk('firmware without the service: says C2-0.2.0 is needed',/firmware C2-0.2.0 or newer/.test(logText()));

// ---- connect + pair ----
const K=mkKnob('SEN-Companion-7F3A');
queue.push(K);click($('cmpConnect'));await sleep(400);
chk('pairing prompted once, by the first STATE read',K.pairPrompts===1&&K.paired&&K.stateReads===1);
chk('firmware text read and shown',/SEN Companion C2-0\.2\.0/.test($('cmpStatus').textContent),$('cmpStatus').textContent);
chk('connected: nothing written yet',K.writes.length===0);
chk('no table yet: tiles say none (DEMO), distance —',tile('Table in use')==='none (DEMO)'&&tile('Knob distance')==='—');
chk('battery 3950 mV → 3.95 V',tile('Battery')==='3.95',tile('Battery'));
chk('send buttons on once connected',!$('cmpSendDemo').disabled&&!$('cmpSendTest').disabled);

// ---- DEMO table ----
setCur('');click($('cmpSendDemo'));await sleep(200);
let t=decode(K.writes[0]||new Uint8Array());
chk('DEMO decodes: id 1, 10 m every 5 m, 29 rows (10–150 m)',t&&t.id===1&&t.start===10&&t.step===5&&t.n===29,t&&JSON.stringify([t.id,t.start,t.step,t.n]));
chk('DEMO 100 m = U 2.89 / R 0.34 mrad (Main V2.19.1 solver)',t&&t.rows[18][0]===2.89&&t.rows[18][1]===0.34);
chk('DEMO 25 m = D 0.73 (negative kept)',t&&t.rows[3][0]===-0.73);
chk('DEMO header: MV 280, wind 3.0 m/s from 90°, name, no session distance',t&&t.mv===280&&t.wind===3&&t.from===90&&t.name==='DEMO Queen .25'&&t.current===0,t&&JSON.stringify([t.mv,t.wind,t.from,t.name,t.current]));
chk('DEMO rows equal the knob firmware\'s own DEMO table',(()=>{const ino=fs.existsSync(__dirname+'/fixtures/companion-demo.json')?JSON.parse(fs.readFileSync(__dirname+'/fixtures/companion-demo.json','utf8')):null;
  return ino&&t&&ino.length===t.n&&ino.every((r,i)=>r[0]===t.start+i*t.step&&r[1]===t.rows[i][0]&&r[2]===t.rows[i][1]);})());
chk('table in use #1 after the knob reports',tile('Table in use')==='#1'&&/\(in use\)/.test($('cmpStatus').textContent),tile('Table in use'));

// ---- session distance snaps to the nearest row ----
setCur('103');click($('cmpSendDemo'));await sleep(200);
t=decode(K.writes[1]);
chk('session distance 103 m sent, id 2',t&&t.current===103&&t.id===2);
chk('knob snapped to 105 m, tile shows it',tile('Knob distance')==='105',tile('Knob distance'));

// ---- test pattern: scale + signs end to end ----
setCur('100');click($('cmpSendTest'));await sleep(200);
t=decode(K.writes[2]);
chk('test pattern: 10–300 m every 10 m (30 rows), id 3',t&&t.start===10&&t.step===10&&t.n===30&&t.id===3);
chk('test pattern 100 m = U 1.00 / L 0.10 (wind negative = left)',t&&t.rows[9][0]===1&&t.rows[9][1]===-0.1,t&&JSON.stringify(t.rows[9]));
chk('test pattern 300 m = U 3.00 / L 0.30',t&&t.rows[29][0]===3&&t.rows[29][1]===-0.3);
chk('frame size = 15 + name + 4 × rows (fits one 512-byte write)',K.writes[2].length===15+12+120&&K.writes[2].length<=512);

// ---- knob turned ----
K.turn(+3);await sleep(50);
chk('knob turned 3 detents → 130 m live',tile('Knob distance')==='130'&&/knob: 130 m · table #3/.test(logText()));
K.turn(-50);await sleep(50);
chk('knob at the start of the table → 10 m',tile('Knob distance')==='10');

// ---- bad input / frames ----
const nw=K.writes.length;
setCur('0');click($('cmpSendDemo'));await sleep(100);
setCur('5000');click($('cmpSendDemo'));await sleep(100);
chk('session distance 0 or 5000 m: nothing written, said why',K.writes.length===nw&&/1–1500 m or empty/.test(logText()));
K.notify(new Uint8Array([9,1,2]));await sleep(30);
chk('malformed STATE ignored, distance kept',tile('Knob distance')==='10'&&/STATE ignored/.test(logText()));

// ---- queued writes: two taps at once never overlap ----
setCur('');click($('cmpSendDemo'));click($('cmpSendTest'));await sleep(300);
chk('two sends at once: both written, zero overlapping GATT operations',K.writes.length===nw+2&&K.overlaps===0,K.overlaps+' overlaps');

// ---- disconnect + reconnect without reload ----
K.gatt.disconnect();await sleep(50);
chk('disconnect: logged, send buttons off, connect on',/knob disconnected/.test(logText())&&$('cmpSendDemo').disabled&&!$('cmpConnect').disabled);
queue.push(K);click($('cmpConnect'));await sleep(400);
chk('reconnect: no new pairing prompt (bond kept)',K.pairPrompts===1);
const before=(logText().match(/knob: /g)||[]).length;
K.turn(+1);await sleep(50);
chk('reconnect: one STATE → one log line, one listener on the reused characteristic',(logText().match(/knob: /g)||[]).length===before+1&&K.state.ls.length===1,K.state.ls.length+' listeners');
setCur('');click($('cmpSendDemo'));await sleep(200);
chk('reconnect: table ids carry on (no reuse)',decode(K.writes[K.writes.length-1]).id===6,decode(K.writes[K.writes.length-1]).id);

// ---- encoder limits ----
const T=w.cmpTest;
let threw=false;try{T.encodeTable({id:1,start:10,step:5,name:'x',rows:[[400,0]]});}catch(e){threw=true;}
chk('encoder refuses values beyond ±327.67 mrad',threw);
threw=false;try{T.encodeTable({id:1,start:10,step:5,name:'x',rows:[]});}catch(e){threw=true;}
chk('encoder refuses an empty table',threw);
const nm=decode(T.encodeTable({id:1,start:10,step:5,name:'Žabica <b>long name over twenty-four chars',rows:[[1,1]]}));
chk('name: non-ASCII replaced, cut to 24',nm&&nm.name.length===24&&!/[^\x20-\x7e]/.test(nm.name),nm&&nm.name);

// ---- safety ----
const block=src.slice(src.indexOf('V2.4.0 — SEN Companion knob link'),src.indexOf('<script>flInit();</script>'));
chk('knob code: no innerHTML / insertAdjacentHTML / document.write',block.length>1000&&!/innerHTML|insertAdjacentHTML|document\.write/.test(block));
chk('hostile firmware text shown as text only',(()=>{const box=$('cmpStatus');return box.children.length===0;})());
chk('no page errors',w.errs.length===0,w.errs.join(' | '));

console.log('\nPASS '+pass+' / FAIL '+fail);
process.exit(fail?1:0);
})();
