// SEN POC Console V1.4.0 (LAB-06 POC debug console). Real-DOM (jsdom) test with a simulated Hub on USB (Web Serial)
// and simulated Remotes on Bluetooth (debug service), fed with lines generated from firmware S5-0.6.0's own
// dbgf()/snprintf format strings (fixtures/poc-lines.json, generator: SEN-Wind-POC test/console/gen.py).
// Checks: line reassembly across arbitrary chunk boundaries (USB reads and 20-byte notifications), board cards from
// direct status and from the Hub's station table, battery / LOW / charging / charge-settings flags, S4 (packet v2)
// stations, Calypso and LoRa state, last boot reason and last error, slot timing (drift in ppm, phase gap), log
// filters, stale boards, disconnect / reconnect, CSV and log export, hostile text, zero writes, no HTML sinks.
// Usage: node pocconsoletest.js <index.html | POC_Console.html>   (needs jsdom)
// Test Bench V2.0.0+: the console is the Boards tab of index.html, its element ids carry a pc- prefix; the checks are the same.
const {JSDOM}=require('jsdom'),fs=require('fs'),path=require('path');
const FILE=process.argv[2]||'../index.html';
const BENCH=/<title>SEN Test Bench/.test(fs.readFileSync(FILE,'utf8')),P=BENCH?'pc-':'';
const CONSOLE_IDS=['ver','btnUsb','btnBt','btnSaveLog','btnSaveCsv','btnClear','sources','caps','boards','relayNote','relayTable','btnMap','btnFit','posNote','posTable','posPairs','posPlot','posMap','timing','fBoard','fBoards','fErr','fStatus','fNoisy','fRelay','fRaw','fText','fPause','logCount','log'];
const rw=s=>P?s.replace(/#([A-Za-z]\w*)/g,(m,id)=>CONSOLE_IDS.includes(id)?'#'+P+id:m):s;
const FX=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','poc-lines.json'),'utf8'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let pass=0,fail=0;
const chk=(n,ok,extra)=>{console.log((ok?'  PASS  ':'  FAIL  ')+n+(extra?'   '+extra:''));ok?pass++:fail++;};
const DBG_CMD='5e4e0202-0000-4000-8000-5e4e5e4e0000',DBG_SVC='5e4e0200-0000-4000-8000-5e4e5e4e0000',DBG_LOG='5e4e0201-0000-4000-8000-5e4e5e4e0000',HUB_SVC='5e4e0100-0000-4000-8000-5e4e5e4e0000';
const enc=new TextEncoder();

// ---- simulated USB port (Web Serial) ----
function mkPort(){
  const q=[];let wake=null,ended=false;
  const port={opened:null,closed:false,writes:0,
    async open(o){this.opened=o;},async close(){this.closed=true;},
    readable:{getReader(){return{
      read(){return new Promise(res=>{const go=()=>{if(q.length)res({value:q.shift(),done:false});else if(ended)res({value:undefined,done:true});else wake=go;};go();});},
      async cancel(){ended=true;if(wake){const f=wake;wake=null;f();}},releaseLock(){}};}},
    get writable(){port.writes++;return null;},
    push(bytes){q.push(bytes);if(wake){const f=wake;wake=null;f();}},
    end(){ended=true;if(wake){const f=wake;wake=null;f();}}};   // like a real unplug: the stream ends
  return port;
}
// split text into random-sized chunks (cuts inside lines and inside JSON)
function chunks(text,max){const b=enc.encode(text),out=[];let i=0,s=7;while(i<b.length){s=(s*1103515245+12345)%2147483648;const n=1+s%max;out.push(b.slice(i,i+n));i+=n;}return out;}

// ---- simulated Remote / Hub on Bluetooth ----
function mkBt(name,hasDbg=true){
  const dev={name,ls:{},writes:0,addEventListener(t,f){(this.ls[t]=this.ls[t]||[]).push(f)},fire(t){(this.ls[t]||[]).forEach(f=>f({}))}};
  const chr={uuid:DBG_LOG,ls:[],notifying:0,addEventListener(t,f){this.ls.push(f)},async startNotifications(){this.notifying++;},
    async writeValue(){dev.writes++},async writeValueWithResponse(){dev.writes++},async writeValueWithoutResponse(){dev.writes++}};
  const svc={uuid:DBG_SVC,async getCharacteristic(u){if(u!==DBG_LOG)throw new Error('no chr');return chr;}};
  dev.gatt={connected:false,async connect(){this.connected=true;return{getPrimaryService:async u=>{if(u!==DBG_SVC||!hasDbg)throw new Error('No Services matching UUID '+u+' found in Device.');return svc;}}},
    disconnect(){this.connected=false;dev.fire('gattserverdisconnected');}};
  dev.send=text=>{for(const c of chunks(text,20)){const v=new DataView(c.buffer,c.byteOffset,c.byteLength);chr.ls.forEach(f=>f({target:{value:v}}));}};
  dev.chr=chr;
  return dev;
}

function mkDom(withApis){
  const ports=[],bts=[],opts=[];
  const dom=new JSDOM(fs.readFileSync(FILE,'utf8'),{runScripts:'dangerously',pretendToBeVisual:true,url:'https://sprukk.github.io/SEN-Testing/POC_Console.html',beforeParse(w){
    if(withApis){
      w.navigator.serial={requestPort:async()=>ports.shift()};
      w.navigator.bluetooth={requestDevice:async o=>{opts.push(o);const d=bts.shift();if(!d)throw new Error('cancelled');return d;}};
    }
    w.downloads=[];w.URL.createObjectURL=b=>{w.downloads.push(b);return 'blob:x';};w.URL.revokeObjectURL=()=>{};
    w.HTMLAnchorElement.prototype.click=function(){w.lastDownload=this.download;};
    w.errs=[];w.addEventListener('error',e=>w.errs.push(e.message));}});
  const d=dom.window.document;
  if(P){const qa=d.querySelectorAll.bind(d),q1=d.querySelector.bind(d);d.querySelectorAll=s=>qa(rw(s));d.querySelector=s=>q1(rw(s));}
  return {dom,w:dom.window,d,ports,bts,opts};
}

(async()=>{
console.log('=== SEN POC CONSOLE TEST: '+FILE+' ===');
const src=fs.readFileSync(FILE,'utf8');
const {w,d,ports,bts,opts}=mkDom(true);
const $=id=>d.getElementById(P+id),click=e=>e.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
const cards=()=>[...d.querySelectorAll('#boards .card')];
const card=id=>cards().find(c=>c.querySelector('.name').textContent.endsWith('· '+id));
const val=(c,k)=>{if(!c)return null;const ks=[...c.querySelectorAll('.kv .k')];const i=ks.findIndex(x=>x.textContent===k);return i<0?null:ks[i].nextElementSibling;};
await sleep(100);
chk('version shown in title and header',BENCH?/^SEN Test Bench V\d+\.\d+\.\d+$/.test(d.title)&&w.__poc.VERSION===d.title.slice(15)&&d.querySelector('h1').textContent.includes(w.__poc.VERSION):d.title.includes(w.__poc.VERSION)&&$('ver').textContent===w.__poc.VERSION);   // V1.4.0: no hardcoded version
chk('USB and Bluetooth buttons enabled when the browser has both',!$('btnUsb').disabled&&!$('btnBt').disabled&&$('caps').textContent==='');

// ---- Hub on USB ----
const hub=mkPort();ports.push(hub);click($('btnUsb'));await sleep(50);
chk('USB opened at 115200',hub.opened&&hub.opened.baudRate===115200);
const hubText=FX.boot.replace('"200A"','"F009"').replace('"Remote"','"Hub"')+'\n'+'garbage ROM line ets_main.c\r\n'+FX.hubStatus+'\n';
for(const c of chunks(hubText,13))hub.push(c);
await sleep(50);w.__poc.render();
const hc=card('F009');
chk('Hub card from its own status line (chunks cut anywhere)',!!hc&&hc.querySelector('.name').textContent==='HUB · F009');
chk('Hub battery: 4.05 V · 92 % · charging · USB',val(hc,'Battery')&&val(hc,'Battery').textContent==='4.05 V · 92 % · charging · USB');
chk('Hub USB link badge',[...hc.querySelectorAll('.b')].some(b=>/^USB /.test(b.textContent)&&b.classList.contains('on')));
const s1=card('200A'),s2=card('68FE');
chk('both Remotes appear from the Hub station table',!!s1&&!!s2&&s1.querySelector('.name').textContent==='S1 · 200A'&&s2.querySelector('.name').textContent==='S2 · 68FE');
chk('S1 via Hub: battery 3.92 V, LoRa badge',val(s1,'Battery').textContent==='3.92 V'&&[...s1.querySelectorAll('.b')].some(b=>/^LoRa /.test(b.textContent)));
chk('S2 via Hub: 3.44 V flagged low (red)',val(s2,'Battery').textContent==='3.44 V'&&val(s2,'Battery').classList.contains('bad'));
chk('S1 at Hub: RSSI, SNR, loss 0.7 %',val(s1,'At Hub').textContent.startsWith('-24 dBm · SNR 12.3 · loss 0.7 %'));
chk('S1 via Hub: GPS fix, 9 sats, slotted',val(s1,'GPS').textContent==='fix · 9 sats · slotted');
chk('S1 wind via Hub: 1.10 m/s from 136°',s1.querySelector('.wind').textContent==='1.10 m/s from 136°');
chk('S2 wind below 0.2 m/s shown as calm',s2.querySelector('.wind').textContent==='0.10 m/s · calm');
chk('non-JSON line kept in the log as raw',w.__poc.S.logs.some(l=>l.text==='garbage ROM line ets_main.c'&&l.lvl==='raw'));

// ---- S4 board (packet v2) seen through the Hub ----
hub.push(enc.encode(FX.hubStatusV2+'\n'));await sleep(30);w.__poc.render();
chk('S4 station (packet v2): battery n/a, no satellite count',val(card('200A'),'Battery').textContent==='n/a (S4 firmware)'&&val(card('200A'),'GPS').textContent==='no fix · free-run');
hub.push(enc.encode(FX.hubStatus+'\n'));await sleep(30);

// ---- Remote S1 on Bluetooth ----
const r1=mkBt('SEN-POC-200A');bts.push(r1);click($('btnBt'));await sleep(50);
chk('chooser: SEN- name prefix, debug + hub services',opts[0]&&opts[0].filters[0].namePrefix==='SEN-'&&opts[0].optionalServices.includes(DBG_SVC)&&opts[0].optionalServices.includes(HUB_SVC));
chk('log notifications started',r1.chr.notifying===1);
r1.send(FX.boot+'\n'+FX.wu+'\n'+FX.tx+'\n'+FX.remoteStatus+'\n');await sleep(30);w.__poc.render();
const c1=card('200A');
chk('S1 card shows BT and LoRa links',[...c1.querySelectorAll('.b')].some(b=>/^BT /.test(b.textContent))&&[...c1.querySelectorAll('.b')].some(b=>/^LoRa /.test(b.textContent)));
chk('S1 direct: battery 3.92 V · 71 %',val(c1,'Battery').textContent==='3.92 V · 71 %');
chk('S1 direct: Calypso B1F9A6 streaming',val(c1,'Calypso').textContent==='B1F9A6 · streaming · 100 % · -58 dBm'&&val(c1,'Calypso').classList.contains('ok'));
chk('S1 direct: LoRa TX 404 sent, 2 failed, slotted',val(c1,'LoRa TX').textContent==='404 sent · 2 failed · duty 5.2 % · slotted');
chk('S1 direct wind from its own Calypso frame',c1.querySelector('.wind').textContent==='1.30 m/s from 136°');
chk('S1 still shows the Hub view (At Hub)',!!val(c1,'At Hub'));
chk('last boot: power-on (not an error)',val(c1,'Last boot').textContent.includes('power-on')&&!val(c1,'Last boot').classList.contains('bad'));

// ---- Remote S2 on Bluetooth: low, locked, brown-out ----
const r2=mkBt('SEN-POC-68FE');bts.push(r2);click($('btnBt'));await sleep(50);
r2.send(FX.bootBrownout+'\n'+FX.calLocked+'\n'+'{"ev":"cal_err","msg":"no known :DU unlocks WDOT-E2896A"}\n'+FX.remoteLow+'\n');await sleep(30);w.__poc.render();
const c2=card('68FE');
chk('S2: LOW battery and charge settings NOT applied flagged',val(c2,'Battery').textContent==='3.44 V · 8 % · LOW · charge settings NOT applied'&&val(c2,'Battery').classList.contains('bad'));
chk('S2: Calypso LOCKED shown red, :NA count',val(c2,'Calypso').classList.contains('bad')&&val(c2,'').textContent.includes(':NA 6'));
chk('S2: brown-out reset flagged',val(c2,'Last boot').textContent.includes('BROWNOUT')&&val(c2,'Last boot').classList.contains('bad'));
chk('S2: last error message shown',val(c2,'Last error')&&val(c2,'Last error').textContent.endsWith('no known :DU unlocks WDOT-E2896A'));
chk('S2: GPS without fix warned',val(c2,'GPS').textContent==='no fix · 3 sats · PPS —'&&val(c2,'GPS').classList.contains('warn'));
chk('board order: Hub, S1, S2',cards().map(c=>c.querySelector('.name').textContent).join('|')==='HUB · F009|S1 · 200A|S2 · 68FE');
chk('source chips name their boards',$('sources').textContent.includes('USB1 → F009')&&$('sources').textContent.includes('BT SEN-POC-200A → 200A'));

// ---- slot timing: S1 drifts −60 ppm, S2 exact ----
for(const c of chunks(FX.windSeries.join('\n')+'\n',64))hub.push(c);await sleep(80);w.__poc.render();
const rows=[...d.querySelectorAll('#timing tr')].map(r=>[...r.children].map(td=>td.textContent));
const r1row=rows.find(r=>r[0].startsWith('S1')),r2row=rows.find(r=>r[0].startsWith('S2'));
chk('timing rows for S1 and S2',!!r1row&&!!r2row&&r1row[1]==='120'&&r1row[2]==='120 / 120');
chk('S1 rate −59 ppm vs Hub clock (7 ms over 119 s)',/^-59 ppm/.test(r1row[5]),r1row[5]);
chk('S2 rate 0 ppm',/^\+0 ppm|^-0 ppm/.test(r2row[5]),r2row[5]);
chk('S1 interval 999.94 ms',r1row[4]==='999.94 ms',r1row[4]);
const ph1=(1651966+119*1000-Math.round(119*0.06))%1000,ph2=(1652124+119*1000)%1000;
chk('arrival phase = hub ms mod 1000',r1row[3]===String(ph1)&&r2row[3]===String(ph2));
const gap=((ph2-ph1)%1000+1000)%1000;
chk('gap S1→S2 '+gap+' ms vs nominal 150 (across the Hub second wrap)',gap===165&&r1row[7]===gap+' ms (nominal 150)',r1row[7]);
chk('S1 jitter small despite the wrap (966 → 959)',/^±[0-2]\./.test(r1row[6]),r1row[6]);
const ts=w.__poc.timingStats([{seq:1,hubMs:1100,slot:true},{seq:3,hubMs:3100,slot:true},{seq:4,hubMs:4400,slot:false},{seq:5,hubMs:5100,slot:true}]);
chk('timing ignores free-run packets and spans seq gaps',ts.pairs===1&&ts.interval===1000&&ts.slotted===3);
const wrap=w.__poc.timingStats([{seq:65535,hubMs:1000,slot:true},{seq:0,hubMs:2000,slot:true}]);
chk('seq wrap 65535 → 0 counted as one second',wrap.pairs===1&&wrap.ppm===0);

// ---- log filters ----
const logTxt=()=>$('log').textContent;
w.__poc.renderLog(true);
chk('status lines hidden by default',!logTxt().includes('"ev":"status"'));
chk('readable summaries (Calypso, boot, wind)',logTxt().includes('Calypso WDOT-E2896A → LOCKED')&&logTxt().includes('reset: BROWNOUT')&&logTxt().includes('S1 200A seq 322'));
$('fErr').checked=true;$('fErr').dispatchEvent(new w.Event('input'));
const errRows=[...d.querySelectorAll('#log .ln')];
chk('errors only: every row is an error or warning',errRows.length>0&&errRows.every(r=>r.classList.contains('err')||r.classList.contains('wrn')));
$('fErr').checked=false;$('fErr').dispatchEvent(new w.Event('input'));
if(!BENCH){$('fBoard').value='68FE';$('fBoard').dispatchEvent(new w.Event('input'));chk('board filter: only 68FE lines',[...d.querySelectorAll('#log .ln .s')].every(s=>s.textContent.trim()==='68FE'));$('fBoard').value='';}else{   // POC_Console.html keeps its V1.3.0 dropdown
// board filter (Test Bench V2.1.0): chips, several boards at once; a line matches the board it came from OR is about
const chipB=id=>d.querySelector('#fBoards button.fb[data-id="'+id+'"]'),rowsB=()=>[...d.querySelectorAll('#log .ln')].map(r=>({s:r.querySelector('.s').textContent.trim(),t:r.textContent}));
const allRows=rowsB().length;
chk('board chips: All + Hub, S1, S2 (named by role)',!!chipB('')&&chipB('F009').textContent==='HUB F009'&&chipB('200A').textContent==='S1 200A'&&chipB('68FE').textContent==='S2 68FE'&&chipB('').classList.contains('on'));
click(chipB('68FE'));
const r68=rowsB();
chk('S2 only: every line is from S2 or about S2',r68.length>0&&r68.every(r=>r.s==='68FE'||/\bS2\b|68FE/.test(r.t)),r68.length+' rows');
chk('S2 only: the Hub\'s lines about S2 are shown (V2.0.0 hid them)',r68.some(r=>r.s==='F009'&&/S2 68FE/.test(r.t)));
chk('S2 only: Hub lines about S1 hidden',!r68.some(r=>/S1 200A seq/.test(r.t)));
chk('ticked chip marked (on, aria-pressed), All off',chipB('68FE').classList.contains('on')&&chipB('68FE').getAttribute('aria-pressed')==='true'&&!chipB('').classList.contains('on'));
click(chipB('200A'));
const r2b=rowsB();
chk('S1 + S2 together: lines of both, nothing else',r2b.some(r=>r.s==='200A')&&r2b.some(r=>r.s==='68FE')&&r2b.length>r68.length&&r2b.every(r=>r.s==='200A'||r.s==='68FE'||/\bS[12]\b|200A|68FE/.test(r.t)));
w.__poc.render();
chk('selection survives a card refresh',chipB('68FE').classList.contains('on')&&chipB('200A').classList.contains('on'));
click(chipB('68FE'));
chk('click again un-ticks (S1 only left)',!chipB('68FE').classList.contains('on')&&rowsB().every(r=>r.s==='200A'||/\bS1\b|200A/.test(r.t)));
const relS1=w.__poc.lineBoards({id:'F009',obj:{ev:'wind',id:'68FE',st:2,via:1}});
chk('relayed line belongs to the station and to the carrier',relS1.has('68FE')&&relS1.has('200A')&&relS1.has('F009'));
chk('carried readings (tx rel) belong to the carried station',w.__poc.lineBoards({id:'200A',obj:{ev:'tx',rel:[[2,5,40]]}}).has('68FE'));
click(chipB(''));
chk('All boards: back to every line',rowsB().length===allRows&&chipB('').classList.contains('on'));
}
$('fNoisy').checked=false;$('fNoisy').dispatchEvent(new w.Event('input'));
chk('noisy lines (wind/tx/wu) can be hidden',!logTxt().includes('seq 322 ·'));
$('fNoisy').checked=true;$('fStatus').checked=true;$('fRaw').checked=true;$('fStatus').dispatchEvent(new w.Event('input'));
chk('status lines + raw JSON on request',logTxt().includes('"ev":"status"'));
$('fRaw').checked=false;$('fStatus').checked=false;$('fText').value='brownout';$('fText').dispatchEvent(new w.Event('input'));
chk('text search',d.querySelectorAll('#log .ln').length===1);
$('fText').value='';$('fText').dispatchEvent(new w.Event('input'));

// ---- hostile text ----
hub.push(enc.encode('{"ev":"cal_err","msg":"<img src=x onerror=alert(1)>"}\n<script>x</script>\n'));await sleep(30);w.__poc.render();w.__poc.renderLog(true);
chk('hostile text shown as text only',!d.querySelector('#log img')&&!d.querySelector('#log script')&&!d.querySelector('#boards img')&&logTxt().includes('<img src=x'));
chk('JSON with a non-hex id never becomes a board',(()=>{const s=w.__poc.addSource('usb','T');w.__poc.handleLine(s,'{"ev":"status","id":"<b>","role":"hub"}');w.__poc.render();return !card('<b>')&&s.boardId===null;})());
const big='x'.repeat(9000);hub.push(enc.encode(big));await sleep(30);
chk('runaway line without newline flushed as raw',w.__poc.S.logs.some(l=>l.text.length>=8000&&l.lvl==='raw'));

// ---- export ----
click($('btnSaveCsv'));await sleep(20);
const csv=await w.downloads[w.downloads.length-1].text();
const lines=csv.trim().split('\n');
chk('CSV header',lines[0]==='pc_time_utc,station,board_id,seq,hub_ms,live,speed_ms,dir_from_deg,calypso,calypso_batt_pct,rssi_dbm,snr_db,gps_fix,slotted,lost,packet_v,board_batt_mv,gps_sats,usb,charging,lat,lon,via,relay_age_ms,wind_source,ygc_live,ygc_speed_ms,ygc_dir_from_deg,air_temp_c,air_rh_pct,air_station_p_hpa');   // V1.3.0 adds the last 7
chk('CSV: one row per wind packet (240)',lines.length===241,String(lines.length-1));
chk('CSV row content',lines[1].split(',').slice(1).join(',')==='1,200A,322,1651966,1,1.1,136,streaming,100,-24,12,1,1,145,3,3920,9,0,0,,,,,calypso,,,,,,');   // direct: via / age empty; no YGC
chk('CSV file name',/^sen-poc-wind-.*\.csv$/.test(w.lastDownload));
click($('btnSaveLog'));await sleep(20);
const log=await w.downloads[w.downloads.length-1].text();
chk('log export: header, sources, every line with source and board',log.startsWith(BENCH?'SEN Test Bench '+w.__poc.VERSION+' · Boards':'SEN POC Console '+w.__poc.VERSION)&&log.includes('USB1=F009')&&log.includes('\tBT SEN-POC-68FE\t68FE\t{"ev":"boot"'));

// ---- stale + disconnect / reconnect ----
const realNow=w.Date.now;w.Date.now=()=>realNow()+12000;w.__poc.render();
chk('boards with no data for >5 s are dimmed',cards().every(c=>c.classList.contains('stale')));
w.Date.now=realNow;
r1.gatt.disconnect();await sleep(20);w.__poc.render();
const chip=[...d.querySelectorAll('#sources .chip')].find(c=>c.textContent.includes('SEN-POC-200A'));
chk('BT disconnect shown, reconnect offered',chip.classList.contains('off')&&chip.querySelector('button').textContent==='↻');
click(chip.querySelector('button'));await sleep(30);w.__poc.render();
chk('reconnect restarts the log stream',r1.chr.notifying===2&&![...d.querySelectorAll('#sources .chip')].find(c=>c.textContent.includes('SEN-POC-200A')).classList.contains('off'));
hub.end();await sleep(30);w.__poc.render();
chk('USB unplug shown as disconnected',[...d.querySelectorAll('#sources .chip')].find(c=>c.textContent.includes('USB1')).classList.contains('off')&&hub.closed);

// ---- S4 board over Bluetooth (no debug service) ----
const old=mkBt('SEN-POC-AAAA',false);bts.push(old);click($('btnBt'));await sleep(40);
chk('board without debug service: tells you to flash S5',w.__poc.S.logs.some(l=>l.lvl==='err'&&/flash S5-0\.6\.0/.test(l.text)));

// ---- real lines from the owner's first USB session (2026-11-28, firmware S5-0.6.0: role "Hub" / "Remote") ----
{const s9=w.__poc.addSource('usb');w.__poc.handleLine(s9,FX.realHub);const s8=w.__poc.addSource('usb');w.__poc.handleLine(s8,FX.realRemote);w.__poc.render();
 const rh=card('F009'),rr=card('200A');
 chk('real Hub line: card named HUB (firmware sends "Hub")',rh&&rh.querySelector('.name').textContent==='HUB · F009'&&!!val(rh,'LoRa RX'));
 chk('real Hub line: Remotes filled from its station table',rr&&!!val(rr,'At Hub')&&val(rr,'At Hub').textContent.startsWith('-12 dBm'));
 chk('real Remote line: LoRa TX shown, USB no cell',rr&&!!val(rr,'LoRa TX')&&val(rr,'Battery').textContent==='USB, no cell');}

// ---- positions (S6): geometry vs GeographicLib WGS84 geodesic (values in the fixture), table, plot, map ----
{const G=FX.geo,P=w.__poc,h={lat:G.hub[0],lon:G.hub[1]},a={lat:G.s1[0],lon:G.s1[1]},b2={lat:G.s2[0],lon:G.s2[1]};
 const r1=P.distBear(h,a),r2=P.distBear(h,b2),r12=P.distBear(a,b2);
 chk('distance Hub→S1 matches the WGS84 geodesic within 1 cm',Math.abs(r1.d-G.d_hub_s1)<0.01,r1.d.toFixed(4)+' vs '+G.d_hub_s1.toFixed(4));
 chk('distance Hub→S2 within 1 cm (100 m)',Math.abs(r2.d-G.d_hub_s2)<0.01,r2.d.toFixed(4)+' vs '+G.d_hub_s2.toFixed(4));
 chk('distance S1→S2 within 1 cm',Math.abs(r12.d-G.d_s1_s2)<0.01);
 chk('bearing Hub→S1 within 0.01°',Math.abs(r1.brg-G.az_hub_s1)<0.01,r1.brg.toFixed(4)+' vs '+G.az_hub_s1.toFixed(4));
 chk('positions validated (0,0 / out of range / NaN / text rejected)',P.validPos(46,14)&&!P.validPos(0,0)&&!P.validPos(91,14)&&!P.validPos(NaN,1)&&!P.validPos('46',14));
 const sp=P.addSource('usb');P.handleLine(sp,FX.hubStatusPos);const sr=P.addSource('usb');P.handleLine(sr,FX.remoteStatusPos);P.render();
 const prow=[...d.querySelectorAll('#posTable tr')].map(r=>[...r.children].map(td=>td.textContent));
 chk('positions table: Hub first, then S1, S2',prow.length===3&&prow[0][0]==='Hub · F009'&&prow[1][0]==='S1 · 200A'&&prow[2][0]==='S2 · 68FE',JSON.stringify(prow.map(r=>r[0])));
 chk('S1 50.0 m @ 030° from Hub, S2 100.0 m @ 030°',prow[1][2]==='50.0 m @ 030°'&&prow[2][2]==='100.0 m @ 030°',prow[1][2]+' | '+prow[2][2]);
 chk('accuracy: direct GPS shows HDOP and averaged fixes; via Hub labelled',prow[1][3].startsWith('HDOP 1.1 · avg 180 fixes')&&prow[2][3]==='via Hub · 7 sats'&&prow[0][3].startsWith('HDOP 0.9 · avg 240'));
 chk('station-to-station distance listed',$('posPairs').textContent==='S1 → S2: 50.0 m @ 030°',$('posPairs').textContent);
 const circ=d.querySelectorAll('#posPlot circle'),labs=[...d.querySelectorAll('#posPlot text')].map(x=>x.textContent);
 chk('offline plot: 3 pins, labels and Hub distances',circ.length===3&&labs.includes('Hub')&&labs.includes('S1')&&labs.includes('S2')&&labs.includes('50.0 m')&&labs.includes('100.0 m'));
 const cx=[...circ].map(c=>+c.getAttribute('cx')),cy=[...circ].map(c=>+c.getAttribute('cy'));
 chk('plot is north-up: stations at 030° are up and to the right of the Hub',cx[1]>cx[0]&&cy[1]<cy[0]&&cx[2]>cx[1]&&cy[2]<cy[1]);
 chk('card shows the position from the Hub',val(card('68FE'),'Position')&&val(card('68FE'),'Position').textContent==='100.0 m @ 030° from Hub');
 P.handleLine(sp,FX.windPos);P.render();P.renderLog(true);
 chk('wind line with a position: summary shows it',$('log').textContent.includes('pos 46.057910, 14.502380'));
 // map: offline first (script error), then with a stand-in Leaflet
 const realAppend=d.head.append.bind(d.head);d.head.append=(...n)=>{n.forEach(x=>{if(x.tagName==='SCRIPT')setTimeout(()=>x.onerror&&x.onerror(),0);});};
 await P.showMap();
 chk('map offline: falls back with a message, plot stays',/Map not available/.test($('posNote').textContent)&&d.querySelectorAll('#posPlot circle').length===3);
 chk('map library pinned by Subresource Integrity',/integrity = LEAFLET\.jsSri/.test(src)&&/sha256-20nQCchB9co0qIjJZRGuk2\/Z9VM\+kNiyxNV1lvTlZBo=/.test(src));
 d.head.append=realAppend;
 const marks=[];let fitted=null;
 w.L={map:()=>({setView(){return this},fitBounds(b){fitted=b;return this},invalidateSize(){}}),tileLayer:()=>({addTo(){return this}}),
   circleMarker:(ll,o)=>{const m={ll,o,tip:null,bindTooltip(t){this.tip=t;return this},addTo(){marks.push(this);return this},setLatLng(x){this.ll=x}};return m;}};
 await P.showMap();
 chk('map: one marker per positioned board, labels as text elements',marks.length===3&&marks.every(m=>m.tip&&m.tip.nodeType===1)&&marks.map(m=>m.tip.textContent).join('|')==='Hub · F009|S1 · 200A|S2 · 68FE');
 chk('map fitted to all boards once',Array.isArray(fitted)&&fitted.length===3);
 delete w.L;}

// ---- S6-0.7.1: settling position, PWR key, slot diagnostics, TX power ----
{const P=w.__poc,sp=P.addSource('usb');P.handleLine(sp,FX.remoteSettling);P.render();
 const prow=[...d.querySelectorAll('#posTable tr')].map(r=>[...r.children].map(td=>td.textContent));
 const r1=prow.find(r=>r[0]==='S1 · 200A');
 chk('unsettled GPS position labelled "settling (12/30)"',r1&&r1[3].startsWith('settling (12/30) · HDOP 3.4'),r1&&r1[3]);
 P.handleLine(sp,FX.remoteStatusPos);P.render();
 const r2=[...d.querySelectorAll('#posTable tr')].map(r=>[...r.children].map(td=>td.textContent)).find(r=>r[0]==='S1 · 200A');
 chk('settled (or pre-0.7.1, no "ok" field) position not labelled settling',r2&&!r2[3].includes('settling'),r2&&r2[3]);
 for(const k of ['txSlot','windRxPps','radio','pkHold','pkCancel','powerOff'])P.handleLine(sp,FX[k]);
 $('fNoisy')&&($('fNoisy').checked=true);P.renderLog(true);const lt=$('log').textContent;
 chk('tx summary shows PPS offset and lateness',lt.includes('PPS+250 ms (late 0)'));
 chk('Hub wind summary shows RX time after its PPS',lt.includes('PPS+301 ms'));
 chk('radio line shows TX power',lt.includes('SF7 · 22 dBm'));
 chk('PWR hold / cancel / power-off summarised',lt.includes('PWR held: powering off unless released')&&lt.includes('PWR released: power-off cancelled')&&lt.includes('POWER OFF (PWR button) at 3.91 V, up 1234 s'));
 chk('power-off line marked as a warning',[...d.querySelectorAll('#log .ln.wrn')].some(x=>x.textContent.includes('POWER OFF')));}

// ---- V1.2.0: relayed data (firmware S8 relay, S9 beacon) ----
{const P=w.__poc,hs=P.addSource('usb'),rs=P.addSource('bt'),T=Date.now();
 P.S.wind.length=0;P.S.timing.clear();P.S.relayCache=null;
 P.handleLine(hs,FX.s9HubStatus,T-100);
 const base=JSON.parse(FX.s8WindDirect),via=JSON.parse(FX.s8WindVia);
 // 30 s of S1: 10 direct, 18 relayed via S2, 2 missing (s 15, 16); S2 all direct
 for(let i=0;i<30;i++){const t=T-30000+i*1000;
   if(i<10){P.handleLine(hs,JSON.stringify({...base,seq:2000+i,hubMs:1000000+i*1000}),t);}
   else if(i!==15&&i!==16){P.handleLine(hs,JSON.stringify({...via,seq:2000+i,hubMs:1000000+i*1000-70,age:60+i}),t);}
   P.handleLine(hs,JSON.stringify({...base,st:2,id:'68FE',seq:5000+i,hubMs:1000150+i*1000,rxPps:334}),t+5);}
 P.handleLine(hs,FX.s9Plan,T-50);
 P.handleLine(rs,FX.s9RemoteStatus,T-40);
 P.handleLine(rs,FX.s9Tx,T-30);
 P.handleLine(hs,FX.s9Recovered,T-20);
 P.render();
 const m=P.relayStats(Date.now()), r1=m.get(1), r2=m.get(2);
 chk('relay stats: S1 10 direct + 18 relayed of 30, carried by S2',r1&&r1.direct===10&&r1.relayed===18&&r1.expected===30&&r1.via.get(2)===18,r1&&JSON.stringify({d:r1.direct,r:r1.relayed,e:r1.expected}));
 chk('relay stats: S1 path now "via S2" (no direct for 20 s), S2 path "direct"',r1&&r1.pathNow==='via S2'&&r2&&r2.pathNow==='direct'&&r2.relayed===0,r1&&r1.pathNow);
 chk('relay delay median from the age field',r1&&r1.medianAge>=60&&r1.medianAge<=90,r1&&r1.medianAge);
 const rows=[...d.querySelectorAll('#relayTable tr')].map(tr=>[...tr.children].map(td=>td.textContent));
 const row1=rows.find(r=>r[0].startsWith('S1'));
 chk('Relay table row S1: via S2 · 33 % direct · 60 % relayed · 93 % total · carried by S2 (18)',row1&&row1[1]==='via S2'&&row1[2]==='33 %'&&row1[3]==='60 %'&&row1[4]==='93 %'&&row1[5]==='S2 (18)',row1&&row1.join(' | '));
 chk('Relay table: since-boot counts from the Hub status',row1&&/direct · \d+ relayed/.test(row1[7]),row1&&row1[7]);
 chk('Relay note: beacon ON with the plan "S1 via S2"',$('relayNote').textContent.includes('Hub beacon ON')&&$('relayNote').textContent.includes('S1 via S2'),$('relayNote').textContent);
 chk('relayed rows coloured as relay',[...d.querySelectorAll('#relayTable td.rel')].length>=3);
 // slot timing ignores relayed copies (they arrive in the carrier's slot)
 const tm=P.S.timing.get(1);
 chk('slot timing for S1 uses only its direct packets',tm&&tm.pts.every(p=>p.seq<2010),tm&&tm.pts.length);
 // log
 $('fNoisy').checked=true;P.renderLog(true);const lt=$('log').textContent;
 chk('log: relayed wind marked "↪ RELAYED via S2 (+N ms)" with how S2 heard it',lt.includes('↪ RELAYED via S2 (+')&&lt.includes('S2 heard it at -105 dBm'));
 chk('log: remote TX shows what it carried',lt.includes('↪ CARRIED S1#529 (+60 ms)'));
 chk('log: relay plan and recovered hole',lt.includes('RELAY PLAN · S1 via S2')&&lt.includes('S1 seq 101 recovered (hole filled via S2)'));
 $('fRelay').checked=true;P.renderLog(true);
 const relRows=[...d.querySelectorAll('#log .ln')];
 chk('"relay only" filter shows only relay lines, all coloured',relRows.length>0&&relRows.every(x=>x.classList.contains('rel')),relRows.length);
 $('fRelay').checked=false;P.renderLog(true);
 // board cards
 const cards=[...d.querySelectorAll('.card')].map(c=>c.textContent);
 chk('Hub card: Beacon on with the plan',cards.some(c=>c.includes('Beaconon · S1 via S2')));
 chk('Remote S2 card: carries S1 (Hub plan)',cards.some(c=>c.includes('Relaycarries S1 (Hub plan) · carried 412')));
 chk('S1 card: path via S2 with relayed share',cards.some(c=>c.includes('Pathvia S2 · 60 % relayed (60 s)')),cards.find(c=>c.startsWith('S1'))?.slice(0,200));
 // plan text helper
 chk('plan text: anyone / nothing',P.planText(8,[0,0,255,0])==='S3 via anyone'&&P.planText(0,[0,0,0,0]).startsWith('nothing to relay'));
 P.handleLine(hs,FX.s9HubStatusNoBeacon,Date.now());P.render();
 chk('Relay note: beacon OFF explained',$('relayNote').textContent.includes('beacon OFF'));
 // CSV columns
 click($('btnSaveCsv'));await sleep(20);const csv=await w.downloads[w.downloads.length-1].text();
 const head=csv.split('\n')[0].split(','),vi=head.indexOf('via'),ai=head.indexOf('relay_age_ms');
 const relLine=csv.split('\n').find(l=>l.split(',')[vi]==='2');
 chk('CSV: via + relay_age_ms columns filled for relayed readings',vi>0&&ai===vi+1&&relLine&&Number(relLine.split(',')[ai])>=60,head.slice(-3).join(','));
}

// ---- V1.3.0: YGC-CSM next to / instead of the Calypso (firmware S10) ----
{const P=w.__poc,hs=P.addSource('usb'),ds=P.addSource('bt'),ys=P.addSource('bt'),T=Date.now();
 P.handleLine(ds,FX.s10Boot,T-60);
 P.handleLine(ds,FX.s10RemoteDual,T-50);
 P.handleLine(ys,FX.s10RemoteYgcOnly,T-45);
 P.handleLine(ds,FX.s10TxDual,T-40);
 P.handleLine(hs,FX.s10HubStatus,T-30);
 P.handleLine(hs,FX.s10WindDual,T-20);
 P.handleLine(hs,FX.s10WindYgcMain,T-10);
 P.render();
 const cs=[...d.querySelectorAll('.card')].map(c=>c.textContent);
 const c4=cs.find(c=>c.startsWith('S4 · 1A2B')),c3=cs.find(c=>c.startsWith('S3 · 3C4D'));
 chk('dual board card: Calypso wind first, YGC second wind under it',c4&&c4.includes('YGC · 3.42 m/s from 264°')&&/Calypso/.test(c4),c4&&c4.slice(0,160));
 chk('dual board card: YGC link health and role "second wind"',c4&&c4.includes('YGClive · second wind')&&c4.includes('ok 4812 · timeouts 3 · CRC 1 · other 0'),c4&&c4.slice(0,400));
 chk('dual board card: air data with station pressure',c4&&c4.includes('Air-19.5 °C · 45.2 %RH · 978.4 hPa station'));
 chk('YGC-only card: main wind labelled YGC, Calypso "none (the YGC is the main wind)"',c3&&c3.includes('YGC · 2.10 m/s from 95°')&&c3.includes('none (the YGC is the main wind)'),c3&&c3.slice(0,200));
 chk('YGC-only card: swapped wires, last error, humidity not fitted shown as —',c3&&c3.includes('TX/RX swapped')&&c3.includes('last error wrong byte count')&&c3.includes('8.7 °C · — · 974.6 hPa station'),c3&&c3.slice(0,500));
 $('fNoisy').checked=true;P.renderLog(true);const lt=$('log').textContent;
 chk('log: Hub wind line shows the YGC second wind and air',lt.includes('YGC 3.42 m/s from 264°')&&lt.includes('air -19.5 °C · 45.2 %RH · 978.4 hPa station'));
 chk('log: YGC-main wind marked',lt.includes('S3 3C4D seq 77')&&lt.includes('· YGC main'));
 chk('log: TX of a dual board: + YGC wind + air, not mistaken for a position',lt.includes('+ YGC wind · + air')&&!/TX seq 305[^\n]*\+ position/.test(lt));
 chk('log: boot line names the YGC',lt.includes('Calypso WDOT-B1F9A6 · YGC'));
 // Hub-only view of the S4 card (no direct status): y2 + air rows from the Hub's station table
 const b4=P.S.boards.get('1A2B');b4.status=null;b4.statusAt=0;P.render();
 const c4h=[...d.querySelectorAll('.card')].map(c=>c.textContent).find(c=>c.startsWith('S4 · 1A2B'));
 chk('S4 from the Hub only: second wind and air rows',c4h&&c4h.includes('YGCsecond wind · live')&&c4h.includes('Air-19.5 °C · 45.2 %RH · 978.4 hPa station · 4 s'),c4h&&c4h.slice(0,400));
 click($('btnSaveCsv'));await sleep(20);const csv=await w.downloads[w.downloads.length-1].text();
 const lines=csv.trim().split('\n'),head=lines[0].split(',');
 const col=n=>head.indexOf(n);
 const l4=lines.find(l=>l.split(',')[col('board_id')]==='1A2B'&&l.split(',')[col('seq')]==='305').split(',');
 const l3=lines.find(l=>l.split(',')[col('board_id')]==='3C4D').split(',');
 chk('CSV: YGC + air columns',['wind_source','ygc_live','ygc_speed_ms','ygc_dir_from_deg','air_temp_c','air_rh_pct','air_station_p_hpa'].every(n=>col(n)>0));
 chk('CSV: dual row = calypso source, YGC 3.42 / 264, air -19.5 / 45.2 / 978.4',l4[col('wind_source')]==='calypso'&&l4[col('ygc_speed_ms')]==='3.42'&&l4[col('ygc_dir_from_deg')]==='264'&&l4[col('air_temp_c')]==='-19.5'&&l4[col('air_rh_pct')]==='45.2'&&l4[col('air_station_p_hpa')]==='978.4',l4.slice(-7).join(','));
 chk('CSV: YGC-main row = ygc source, empty second-wind cells, empty humidity (not fitted)',l3[col('wind_source')]==='ygc'&&l3[col('ygc_speed_ms')]===''&&l3[col('air_rh_pct')]===''&&l3[col('air_temp_c')]==='8.7',l3.slice(-7).join(','));
}

// ---- clear ----
click($('btnClear'));await sleep(10);
chk('clear empties boards, log, timing and positions',w.__poc.S.logs.length===0&&!cards().length&&!d.querySelector('#timing tr')&&!d.querySelector('#posTable tr')&&!d.querySelector('#posPlot circle'));

// ---- safety ----
chk('zero writes to any board (USB writable never touched, no BT writes)',hub.writes===0&&r1.writes===0&&r2.writes===0);
const code=src.slice(src.indexOf('<script>')).replace(BENCH?/\/\*[\s\S]*?\*\//g:/$^/,'');   // Test Bench: the Probe part names innerHTML in a comment
chk('no HTML sinks (innerHTML / outerHTML / insertAdjacentHTML / document.write / eval)',!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(code));
chk('no page errors',w.errs.length===0,w.errs.join(' | '));

// ---- browser without the APIs ----
const b2=mkDom(false);await sleep(50);
chk('no Web Serial / Bluetooth: buttons off, reason shown',b2.d.getElementById(P+'btnUsb').disabled&&b2.d.getElementById(P+'btnBt').disabled&&/Chrome or Edge/.test(b2.d.getElementById(P+'caps').textContent));

// ---- V1.4.0 / Test Bench V2.3.0 (firmware S11): Update firmware over Wi-Fi ----
{
 const t=mkDom(true);await sleep(50);
 const tc=id=>t.d.getElementById(P+id),tcards=()=>[...t.d.querySelectorAll('#boards .card')].map(c=>c.textContent);
 const sent=[],cmd={uuid:DBG_CMD,async writeValueWithResponse(v){sent.push(new TextDecoder().decode(v));}};
 const r=mkBt('SEN-POC-200A'),old=mkBt('SEN-POC-F009');
 const conn=r.gatt.connect.bind(r.gatt);   // the S11 board also serves the command characteristic
 r.gatt.connect=async()=>{const g=await conn();return{getPrimaryService:async u=>{const s=await g.getPrimaryService(u);return{uuid:s.uuid,getCharacteristic:async c=>c===DBG_CMD?cmd:s.getCharacteristic(c)};}};};
 t.bts.push(r,old);
 click(tc('btnBt'));await sleep(30);click(tc('btnBt'));await sleep(30);
 r.send('{"ev":"status","fw":"S11-0.12.0","id":"200A","role":"Remote","station":1,"up":5,"heap":100000,"ble":1}\n');
 old.send('{"ev":"status","fw":"S10-0.11.0","id":"F009","role":"Remote","station":2,"up":5,"heap":100000,"ble":1}\n');
 t.w.__poc.render();
 const btn=[...t.d.querySelectorAll('#boards button')].filter(b=>b.textContent==='Update firmware');
 const c200=tcards().find(c=>c.includes('200A')),c009=tcards().find(c=>c.includes('F009'));
 chk('Update button only on the board that has the command characteristic (S11), not on S10',btn.length===1&&c200.includes('Update firmware')&&!c009.includes('Update firmware'));
 t.w.confirm=()=>false;btn[0].dispatchEvent(new t.w.Event('pointerdown'));await sleep(20);
 chk('cancelled confirm sends nothing',sent.length===0&&old.writes===0&&r.writes===0);
 t.w.confirm=()=>true;btn[0].dispatchEvent(new t.w.Event('pointerdown'));await sleep(20);
 chk('confirmed: exactly "ota" written to the command characteristic, nothing to the S10 board',sent.join('|')==='ota'&&old.writes===0);
 r.send('{"ev":"ota","state":"starting","ssid":"SEN-OTA-200A","pw":"04711234","url":"http://192.168.4.1"}\n');t.w.__poc.render();
 const co=tcards().find(c=>c.includes('200A'));
 chk('card shows update state, hotspot and password',co.includes('restarting into update mode')&&co.includes('SEN-OTA-200A · password 04711234'),co.slice(0,300));
 const lnk=[...t.d.querySelectorAll('#boards a')].find(a=>/Open update page/.test(a.textContent));
 chk('V1.4.1: clickable link to the upload page, new tab, fixed address',lnk&&lnk.getAttribute('href')==='http://192.168.4.1/'&&lnk.target==='_blank'&&lnk.rel==='noopener'&&/join SEN-OTA-200A first/.test(lnk.parentNode.textContent));
 r.send('{"ev":"ota","state":"ready","ssid":"SEN-OTA-200A","pw":"04711234","url":"javascript:alert(1)"}\n');t.w.__poc.render();
 chk('a board-sent url is never used as the link',[...t.d.querySelectorAll('#boards a')].every(a=>a.getAttribute('href')==='http://192.168.4.1/'));
 r.send('{"ev":"ota","state":"done","bytes":1}\n');t.w.__poc.render();
 chk('no link once the update is done',![...t.d.querySelectorAll('#boards a')].some(a=>/Open update page/.test(a.textContent)));
 r.send('{"ev":"ota","state":"ready","ssid":"SEN-OTA-200A","pw":"04711234","url":"http://192.168.4.1"}\n');t.w.__poc.render();
 r.send('{"ev":"ota","state":"failed","msg":"<b>x</b>"}\n');t.w.__poc.render();
 chk('failed upload shown as text, old firmware kept',tcards().find(c=>c.includes('200A')).includes('FAILED: <b>x</b> (old firmware kept)')&&!t.d.querySelector('#boards b'));
 r.send('{"ev":"boot","fw":"S11-0.12.0","id":"200A","role":"Remote","station":1,"reset":3}\n');t.w.__poc.render();
 chk('next boot clears the update rows',!tcards().find(c=>c.includes('200A')).includes('SEN-OTA'));
 tc('fNoisy').checked=false;tc('fNoisy').dispatchEvent(new t.w.Event('input'));
 r.send('{"ev":"ygc_raw","r":[87,452,32767,32767,32767,0,9784,32767,0,32767,32767,342,264,264,32767]}\n');t.w.__poc.render();
 chk('ygc_raw lines count as noisy (hidden when the frames box is unticked)',t.w.__poc.S.logs.some(l=>l.ev==='ygc_raw')&&![...t.d.querySelectorAll('#log .ln')].some(e=>e.textContent.includes('ygc_raw')));
 chk('no page errors (V1.4.0 part)',t.w.errs.length===0,t.w.errs.join(' | '));
}

// ---- POC Console V1.6.0 / Test Bench V2.4.0 (firmware S13): signed update over Bluetooth ----
{
 const OTA_SVC='5e4e0300-0000-4000-8000-5e4e5e4e0000',OTA_CTRL='5e4e0301-0000-4000-8000-5e4e5e4e0000',OTA_DATA='5e4e0302-0000-4000-8000-5e4e5e4e0000';
 const t=mkDom(true);await sleep(50);
 Object.defineProperty(t.w,'crypto',{value:require('crypto').webcrypto,configurable:true});
 const tc=id=>t.d.getElementById(P+id),card=id=>[...t.d.querySelectorAll('#boards .card')].map(c=>c.textContent).find(c=>c.includes(id))||'';
 const btns=(id,txt)=>[...t.d.querySelectorAll('#boards .card')].filter(c=>c.textContent.includes(id)).flatMap(c=>[...c.querySelectorAll('button')]).filter(b=>b.textContent===txt);
 // signed test file: app image + "SENSIG01" trailer (the board model only checks the trailer is there)
 const img=new Uint8Array(60000).map((_,i)=>(i*7+3)&255);img[0]=0xE9;
 const tr=new Uint8Array(96);tr.set(enc.encode('SENSIG01'));const file=new Uint8Array(img.length+96);file.set(img);file.set(tr,img.length);
 const sha=require('crypto').createHash('sha256').update(file).digest('hex');
 // model of the S13 board's update service (bleota.cpp): ready / ack every 4096 / ok | err, needs a paired link
 function mkS13(name){
  const r=mkBt(name);
  // proto 2 = S15-0.15.1 (position + payload, "need" on a gap); proto 1 = S13–S15.0 (raw bytes). The link (like the
  // Mac's) silently drops every dropEvery-th packet; writes longer than MTU-3 are refused like Chrome does.
  const m={paired:true,got:[],begun:0,maxFly:0,cmds:[],failWith:null,mtu:247,dropAt:-1,acked:0,proto:2,dropEvery:0,pk:0,needs:0,sizes:new Set(),nakAt:0};
  const note=s=>{const v=new DataView(enc.encode(s).buffer);setTimeout(()=>ctrl.ls.forEach(f=>f({target:{value:v}})),0);};
  const ctrl={uuid:OTA_CTRL,ls:[],addEventListener(t,f){if(t==='characteristicvaluechanged')this.ls.push(f)},removeEventListener(t,f){this.ls=this.ls.filter(x=>x!==f)},
   async startNotifications(){},async writeValueWithResponse(v){const c=new TextDecoder().decode(v);m.cmds.push(c);
    if(!m.paired)throw new Error('GATT Error: Insufficient Authentication.');
    if(c.startsWith('begin ')){m.total=+c.slice(6);m.got=[];m.acked=0;m.begun++;m.done=false;note(m.proto===2?'ready 2 '+m.mtu:'ready');}}};
  const data={uuid:OTA_DATA,async writeValueWithoutResponse(v){
    if(v.byteLength>m.mtu-3)throw new Error('Value too long');
    if(m.dropAt>=0&&m.got.length>=m.dropAt)throw new Error('GATT Server is disconnected.');
    m.sizes.add(v.byteLength);
    if(m.dropEvery&&++m.pk%m.dropEvery===0)return;                 // lost on the way, no error
    let b=new Uint8Array(v.buffer,v.byteOffset,v.byteLength);
    if(m.proto===2){const at=new DataView(b.buffer,b.byteOffset).getUint32(0,true);
      if(at!==m.got.length){if(Date.now()-m.nakAt>300){m.nakAt=Date.now();m.needs++;note('need '+m.got.length);}return;}
      m.nakAt=0;b=b.subarray(4,4+Math.min(b.length-4,m.total-m.got.length));}
    if(m.done)return;
    for(const x of b)m.got.push(x);
    m.maxFly=Math.max(m.maxFly,m.got.length-m.acked);
    if(m.got.length-m.acked>=4096||m.got.length===m.total){m.acked=m.got.length;note('ack '+m.acked);}
    if(m.got.length===m.total){m.done=true;note(m.failWith||'ok');}}};
  const conn=r.gatt.connect.bind(r.gatt);
  r.gatt.connect=async()=>{const g=await conn();return{getPrimaryService:async u=>{if(u===OTA_SVC)return{uuid:u,getCharacteristic:async c=>c===OTA_CTRL?ctrl:c===OTA_DATA?data:null};
   const s=await g.getPrimaryService(u);return{uuid:s.uuid,getCharacteristic:async c=>c===DBG_CMD?{uuid:DBG_CMD,async writeValueWithResponse(){}}:s.getCharacteristic(c)};}};};
  r.m=m;return r;
 }
 let manifest={station:{version:'S13-0.14.0',file:'SEN-Wind-POC-S13-0.14.0-signed.bin',bytes:file.length,sha256:sha}},binBody=file;const fetched=[];
 t.w.fetch=async u=>{fetched.push(u);if(/manifest\.json$/.test(u))return{ok:true,status:200,json:async()=>JSON.parse(JSON.stringify(manifest))};
  if(/-signed\.bin$/.test(u))return{ok:true,status:200,arrayBuffer:async()=>binBody.slice().buffer};return{ok:false,status:404};};
 const a=mkS13('SEN-POC-3A01'),s11=mkBt('SEN-POC-200A');
 const c11=s11.gatt.connect.bind(s11.gatt);
 s11.gatt.connect=async()=>{const g=await c11();return{getPrimaryService:async u=>{const s=await g.getPrimaryService(u);return{uuid:s.uuid,getCharacteristic:async c=>c===DBG_CMD?{uuid:DBG_CMD,async writeValueWithResponse(){}}:s.getCharacteristic(c)};}};};
 t.bts.push(a,s11);
 click(tc('btnBt'));await sleep(30);click(tc('btnBt'));await sleep(30);
 chk('chooser asks for the update service too',t.opts.every(o=>o.optionalServices.includes(OTA_SVC)));
 a.send('{"ev":"status","fw":"S12-0.13.0","slot":"usb","id":"3A01","role":"Remote","station":1,"up":5,"heap":100000,"ble":1}\n');
 s11.send('{"ev":"status","fw":"S11-0.12.1","id":"200A","role":"Remote","station":2,"up":5,"heap":100000,"ble":1}\n');
 t.w.__poc.render();
 chk('S13 board: Bluetooth Update + From file…; S11/S12 board keeps the Wi-Fi button',btns('3A01','Update firmware').length===1&&btns('3A01','From file…').length===1&&btns('200A','Update firmware').length===1&&btns('200A','From file…').length===0);
 chk('S11/S12 button says it is the Wi-Fi path',/S11\/S12 firmware/.test(btns('200A','Update firmware')[0].title));
 let asked='';t.w.confirm=q=>{asked=q;return false;};
 btns('3A01','Update firmware')[0].dispatchEvent(new t.w.Event('pointerdown'));await sleep(80);
 chk('fetches the list then the signed file from the SEN-Testing site',fetched[0]==='https://sprukk.github.io/SEN-Testing/firmware/manifest.json'&&fetched[1]==='https://sprukk.github.io/SEN-Testing/firmware/SEN-Wind-POC-S13-0.14.0-signed.bin',fetched.join(' '));
 chk('confirm names both versions, the pairing code and the rollback',/Update 3A01 from S12-0\.13\.0 to S13-0\.14\.0\?/.test(asked)&&/6-digit code/.test(asked)&&/goes back to the old one/.test(asked),asked);
 chk('cancel: nothing written to the board',a.m.cmds.length===0&&a.m.got.length===0&&!t.w.__poc.S.boards.get('3A01').upd);
 t.w.confirm=()=>true;
 btns('3A01','Update firmware')[0].dispatchEvent(new t.w.Event('pointerdown'));
 let sawProgress=false;for(let i=0;i<300&&!(t.w.__poc.S.boards.get('3A01').upd||{}).state?.match(/done|failed/);i++){t.w.__poc.render();if(/sending S13-0\.14\.0 · \d+ %/.test(card('3A01')))sawProgress=true;await sleep(10);}
 t.w.__poc.render();
 chk('the board got exactly the signed file, in order',a.m.begun===1&&a.m.cmds[0]==='begin '+file.length&&a.m.got.length===file.length&&a.m.got.every((x,i)=>x===file[i]));
 chk('never more than 8 kB past the last ack (+ one write)',a.m.maxFly<=8192+240,String(a.m.maxFly));
 chk('progress row while sending',sawProgress);
 chk('board said ok: accepted, restarting; buttons back',/S13-0\.14\.0 accepted, board restarting/.test(card('3A01'))&&btns('3A01','Update firmware').length===1,card('3A01').slice(0,400));
 chk('log line for the update',t.w.__poc.S.logs.some(l=>/checked the signature and is restarting on S13-0\.14\.0/.test(l.text)));
 a.send('{"ev":"status","fw":"S13-0.14.0","slot":"trial","id":"3A01","role":"Remote","station":1,"up":5,"heap":100000,"ble":1}\n');t.w.__poc.render();
 chk('status slot "trial": first-minute row',/on trial: kept after 60 s/.test(card('3A01')));
 a.send('{"ev":"status","fw":"S12-0.13.0","slot":"rolled_back","id":"3A01","role":"Remote","station":1,"up":5,"heap":100000,"ble":1}\n');t.w.__poc.render();
 chk('status slot "rolled_back": shown as bad',/last update ROLLED BACK/.test(card('3A01')));
 // same version: asks "send again"
 a.send('{"ev":"status","fw":"S13-0.14.0","slot":"kept","id":"3A01","role":"Remote","station":1,"up":5,"heap":100000,"ble":1}\n');t.w.__poc.render();
 t.w.confirm=q=>{asked=q;return false;};btns('3A01','Update firmware')[0].dispatchEvent(new t.w.Event('pointerdown'));await sleep(80);
 chk('same version: asks to send again',/already runs S13-0\.14\.0\. Send it again\?/.test(asked),asked);
 t.w.confirm=()=>true;
 const run=async()=>{btns('3A01','Update firmware')[0].dispatchEvent(new t.w.Event('pointerdown'));for(let i=0;i<300&&!((t.w.__poc.S.boards.get('3A01').upd||{}).state||'').match(/done|failed/);i++)await sleep(10);t.w.__poc.render();return card('3A01');};
 a.m.failWith='err bad signature';let c=await run();
 chk('board refuses the signature: shown, old firmware kept, no abort sent after its err',/FAILED: signature does not match your key \(old firmware kept\)/.test(c)&&!a.m.cmds.includes('abort'),c.slice(0,300));
 a.m.failWith=null;
 let n0=a.m.cmds.length;binBody=file.slice();binBody[100]^=1;c=await run();
 chk('damaged download: refused before anything is sent',/download damaged/.test(c)&&a.m.cmds.length===n0);
 binBody=file;manifest.station.file='../evil-signed.bin';c=await run();
 chk('odd file name in the list: refused',/firmware list not understood/.test(c)&&a.m.cmds.length===n0);
 manifest.station.file='SEN-Wind-POC-S13-0.14.0-signed.bin';
 a.m.paired=false;c=await run();
 chk('pairing refused or cancelled: tells to type the code from the board',/not paired: type the 6-digit code/.test(c),c.slice(0,300));
 a.m.paired=true;a.m.mtu=185;a.m.sizes=new Set();c=await run();
 chk('MTU 185 (Mac): packets sized from the board\'s ready line, completes',/accepted, board restarting/.test(c)&&a.m.got.length===file.length&&a.m.got.every((x,i)=>x===file[i])&&Math.max(...a.m.sizes)<=182,[...a.m.sizes].join(','));
 a.m.mtu=247;a.m.dropEvery=37;a.m.needs=0;c=await run();
 chk('link drops packets (owner log 2026-12-10): board asks, page resends, exact file',/accepted, board restarting/.test(c)&&a.m.needs>0&&a.m.got.length===file.length&&a.m.got.every((x,i)=>x===file[i]),'needs '+a.m.needs);
 a.m.dropEvery=0;a.m.proto=1;a.m.sizes=new Set();c=await run();
 chk('S13–S15.0 board (no positions): raw 20-byte packets, completes',/accepted, board restarting/.test(c)&&[...a.m.sizes].every(n=>n<=20)&&a.m.got.every((x,i)=>x===file[i]));
 a.m.proto=2;a.m.dropAt=20000;c=await run();
 a.m.dropAt=-1;
 // From file…
 t.w.HTMLInputElement.prototype.click=function(){if(this.type==='file'){Object.defineProperty(this,'files',{value:[{name:'my-signed.bin',arrayBuffer:async()=>file.slice().buffer}]});this.dispatchEvent(new t.w.Event('change'));}};
 n0=a.m.begun;btns('3A01','From file…')[0].dispatchEvent(new t.w.Event('pointerdown'));
 for(let i=0;i<300&&a.m.begun===n0;i++)await sleep(10);for(let i=0;i<300&&!/done|failed/.test((t.w.__poc.S.boards.get('3A01').upd||{}).state);i++)await sleep(10);t.w.__poc.render();
 chk('From file…: sends the chosen file',a.m.begun===n0+1&&/my-signed\.bin accepted/.test(card('3A01'))&&a.m.got.length===file.length);
 a.send('{"ev":"status","fw":"S13-0.14.0","slot":"kept","id":"3A01","role":"<img src=x onerror=alert(1)>","station":1,"up":5,"heap":100000,"ble":1}\n');t.w.__poc.render();
 chk('no HTML from the board in the update rows',!t.d.querySelector('#boards img'));
 chk('no page errors (S13 part)',t.w.errs.length===0,t.w.errs.join(' | '));
}

// ---- POC Console V1.7.0 / Test Bench V2.6.0 (firmware S12+ compass lines): compass panel + guided turn ----
{
 const t=mkDom(true);await sleep(50);
 const tc=id=>t.d.getElementById(P+id);
 const cmpBox=()=>{const c=[...t.d.querySelectorAll('#boards .card')].find(c=>c.textContent.includes('3A02'));return c&&c.querySelector('.cmp');};
 const btn=txt=>cmpBox()&&[...cmpBox().querySelectorAll('button')].find(b=>b.textContent===txt);
 const a=mkBt('SEN-POC-3A02');t.bts.push(a);
 click(tc('btnBt'));await sleep(30);
 a.send('{"ev":"status","fw":"S15-0.15.0","slot":"kept","id":"3A02","role":"Remote","station":2,"up":5,"heap":100000,"ble":1}\n');t.w.__poc.render();
 chk('no compass block for a board that sends no compass lines',!cmpBox());
 a.send('{"ev":"compass","mag":true,"magId":144,"magErr":"","acc":false,"accId":0,"accRst":0,"accErr":"no answer on SPI <img src=x onerror=alert(1)>"}\n');t.w.__poc.render();
 chk('accelerometer missing: red line with the reason and the raw answers',/Accelerometer missing: no answer on SPI .*\(WHO_AM_I 0, reset 0\)/.test(cmpBox().textContent)&&!!cmpBox().querySelector('.cmp-line.bad'));
 chk('compass failure is an error line in the log',t.w.__poc.S.logs.some(l=>l.ev==='compass'&&l.lvl==='err'));
 chk('board text never becomes HTML',!t.d.querySelector('#boards img'));
 chk('Start turn disabled until a reading arrives',btn('Start turn')&&btn('Start turn').disabled);
 // owner's real reading (2026-12-10, F009, S13-0.14.2)
 a.send('{"ev":"mag","m":[84.28,-171.87,-123.03],"b":227.55,"a":null,"n":4,"ovf":0,"err":0}\n');t.w.__poc.render();
 const tiles=()=>[...cmpBox().querySelectorAll('.cmp-t')].map(x=>x.textContent);
 chk('big tiles: X, Y, Z and |B| with values',tiles().join('|')==='X µT84|Y µT-172|Z µT-123||B| µT228',tiles().join('|'));
 chk('|B| far above Earth\'s field is red',cmpBox().querySelector('.cmp-t.bad .cmp-n').textContent==='228');
 // a turn: horizontal X/Z circle of 22.2 µT round the box offset, up = −Y (station board stands on its edge)
 const off=[84,-172,-123],H=22.2,V=-43.1;
 const sample=(deg,k=1,acc=true)=>{const r=deg*Math.PI/180;const m=[off[0]+k*H*Math.cos(r),off[1]+k*V,off[2]+k*H*Math.sin(r)];
   return JSON.stringify({ev:'mag',m:m.map(x=>+x.toFixed(2)),b:+Math.hypot(...m).toFixed(2),a:acc?[0.01,-0.999,0.02]:null,n:5,ovf:0,err:0});};
 a.send(sample(0)+'\n');t.w.__poc.render();
 chk('Up axis and tilt from the accelerometer',/Up = −Y · tilt 1\.3°/.test(cmpBox().textContent),cmpBox().textContent);
 // V2.6.5 / V1.7.5 (firmware S15-0.15.5): digital level per horizontal axis, independent: asin(0.01/0.99925) = 0.57°, asin(0.02/0.99925) = 1.15°
 chk('digital level: each horizontal axis, signed',/level X \+0\.6° · Z \+1\.1°/.test(cmpBox().textContent),cmpBox().textContent);
 // owner's first real accelerometer reading (2026-12-11, bit-banged SPI) in the S15-0.15.5 format with "tilt"; the line stays live
 a.send('{"ev":"mag","m":[84.28,-171.87,-123.03],"b":227.55,"a":[0.865,-0.074,-0.447],"tilt":[62.3,-4.3,-27.2],"n":5,"ovf":0,"err":0}\n');t.w.__poc.render();
 chk('S15-0.15.5 line with tilt: tiles live, up +X, level Y −4.3° · Z −27.2°',tiles()[0]==='X µT84'&&/Up = \+X · tilt 27\.6° · level Y −4\.3° · Z −27\.2°/.test(cmpBox().textContent),cmpBox().textContent);
 a.send(sample(0)+'\n');t.w.__poc.render();
 btn('Start turn').dispatchEvent(new t.w.Event('pointerdown'));t.w.__poc.render();
 chk('Start turn: Stop button + progress row',!!btn('Stop')&&/0° of 360°/.test(cmpBox().textContent));
 for(let d=0;d<=180;d+=15)a.send(sample(d)+'\n');t.w.__poc.render();
 chk('half a turn: progress about half, not done',/(1[5-9]\d|2[0-2]\d)° of 360°/.test(cmpBox().textContent)&&!/Done/.test(cmpBox().textContent),cmpBox().textContent);
 const fill=cmpBox().querySelector('.cmp-fill');
 chk('progress bar width follows the angle',parseInt(fill.style.width)>=40&&parseInt(fill.style.width)<=62,fill.style.width);
 for(let d=195;d<=375;d+=15)a.send(sample(d)+'\n');t.w.__poc.render();
 const txt=cmpBox().textContent;
 chk('full turn: Done',/Done/.test(txt)&&!!btn('Turn again'),txt);
 chk('result: swings ≈ 44 µT on X and Z → scaling OK',/Swing X 44\.\d µT, Z 44\.\d µT \(expect ≈ 44\) → scaling OK/.test(txt),txt);
 chk('result: offset from the box = the circle centre',/Offset from the box: X \+84\.0 · Y −215\.1 · Z −123\.0 µT/.test(txt),txt);
 chk('result: up axis barely moved',/Up axis Y moved 0\.0 µT/.test(txt),txt);
 chk('Copy result button',!!btn('Copy result'));
 let copied='';Object.defineProperty(t.w.navigator,'clipboard',{value:{writeText:async x=>{copied=x;}},configurable:true});
 btn('Copy result').dispatchEvent(new t.w.Event('pointerdown'));await sleep(10);
 chk('Copy result: board, firmware, result lines, min / max',/^Compass turn 3A02 \(S15-0\.15\.0\)\nSwing X/.test(copied)&&/\nmin X 61\.8/.test(copied),copied);
 // a reading 4.7× too big (scaling problem), no accelerometer: plane from the axis that moves least
 btn('Turn again').dispatchEvent(new t.w.Event('pointerdown'));
 for(let d=0;d<=380;d+=10)a.send(sample(d,4.7,false)+'\n');t.w.__poc.render();
 chk('scaling problem named with its factor',/readings look 4\.7× too big: scaling problem/.test(cmpBox().textContent),cmpBox().textContent);
 // owner's real turn 2026-12-10 (F009, S15-0.15.1): swings Y 70.4 / Z 57.4 µT, X barely moved → scaling OK (steel near the chip)
 btn('Turn again').dispatchEvent(new t.w.Event('pointerdown'));
 for(let d=0;d<=380;d+=10){const r=d*Math.PI/180;a.send(JSON.stringify({ev:'mag',m:[83.7+3.3*Math.sin(2*r),-143.7+35.2*Math.cos(r),-97.3+28.7*Math.sin(r)],b:180,a:null,n:5,ovf:0,err:0})+'\n');}
 t.w.__poc.render();
 chk('owner\'s real swings (70 / 57 µT): scaling OK, steel near the chip',/Swing Y 70\.4 µT, Z 57\.4 µT \(expect ≈ 44\) → scaling OK: steel near the chip/.test(cmpBox().textContent),cmpBox().textContent);
 a.send('{"ev":"compass","mag":true,"magId":144,"magErr":"","acc":false,"accId":62,"accRst":-1,"accErr":"unexpected WHO_AM_I","accProbe":"m0@1000:3e/7c m3@1000:3e/7c"}\n');t.w.__poc.render();
 chk('S15-0.15.2 probe results shown with the missing accelerometer',/WHO_AM_I 62, reset -1\) · tried m0@1000:3e\/7c m3@1000:3e\/7c/.test(cmpBox().textContent),cmpBox().textContent);
 // V2.6.3 / V1.7.3: owner couldn't copy the red line (card rebuilt every update) → cards held while text in them is selected
 {const line=[...cmpBox().querySelectorAll('.cmp-line')].find(e=>/tried/.test(e.textContent));const r=t.d.createRange();r.selectNodeContents(line);const sel=t.w.getSelection();sel.removeAllRanges();sel.addRange(r);
  a.send('{"ev":"compass","mag":true,"magId":144,"magErr":"","acc":false,"accId":160,"accRst":-1,"accErr":"unexpected WHO_AM_I","accProbe":"m1@1000:7c/7c"}\n');t.w.__poc.render();
  chk('selected text stays put (card not rebuilt) while selected',line.isConnected&&sel.toString().includes('m0@1000:3e/7c'),sel.toString());
  sel.removeAllRanges();t.w.__poc.render();
  chk('card updates again once the selection is cleared',/WHO_AM_I 160/.test(cmpBox().textContent),cmpBox().textContent);}
 // stop mid-way
 btn('Turn again').dispatchEvent(new t.w.Event('pointerdown'));t.w.__poc.render();btn('Stop').dispatchEvent(new t.w.Event('pointerdown'));t.w.__poc.render();
 chk('Stop clears the turn',!!btn('Start turn')&&!/of 360°/.test(cmpBox().textContent));
 a.send('{"ev":"mag","m":[1,2,3],"b":3.74,"a":[0,0,1],"n":5,"ovf":3,"err":0}\n');t.w.__poc.render();
 chk('overflow: red line',/OVERFLOW/.test(cmpBox().textContent));
 chk('mag lines count as noisy',(()=>{tc('fNoisy').checked=false;tc('fNoisy').dispatchEvent(new t.w.Event('input'));t.w.__poc.renderLog(true);return ![...t.d.querySelectorAll('#log .ln')].some(e=>e.textContent.includes('"ev":"mag"')||/^mag /.test(e.textContent));})());
 chk('no page errors (compass part)',t.w.errs.length===0,t.w.errs.join(' | '));
}

// ---- POC Console V1.7.4 / Test Bench V2.6.4 (firmware S15-0.15.4): calibration from one level turn ----
{
 const OTA_SVC='5e4e0300-0000-4000-8000-5e4e5e4e0000',OTA_CTRL='5e4e0301-0000-4000-8000-5e4e5e4e0000';
 const t=mkDom(true);await sleep(50);
 const tc=id=>t.d.getElementById(P+id);
 const cmpBox=()=>{const c=[...t.d.querySelectorAll('#boards .card')].find(c=>c.textContent.includes('F009'));return c&&c.querySelector('.cmp');};
 const btn=txt=>cmpBox()&&[...cmpBox().querySelectorAll('button')].find(b=>b.textContent===txt);
 // board model (bleota.cpp + compassSetCal): "cal …" only on a paired link, answers "cal ok" / "cal err <why>"
 const r=mkBt('SEN-POC-F009'),m={paired:true,cmds:[],answer:'cal ok'};
 const ctrl={uuid:OTA_CTRL,ls:[],addEventListener(k,f){if(k==='characteristicvaluechanged')this.ls.push(f)},removeEventListener(k,f){this.ls=this.ls.filter(x=>x!==f)},
  async startNotifications(){},async writeValueWithResponse(v){const c=new TextDecoder().decode(v);m.cmds.push(c);
   if(!m.paired)throw new Error('GATT Error: Insufficient Authentication.');
   if(c.startsWith('cal ')){const dv=new DataView(enc.encode(m.answer).buffer);setTimeout(()=>ctrl.ls.forEach(f=>f({target:{value:dv}})),0);}
   if(c.startsWith('trim ')){const dv=new DataView(enc.encode(m.trimAnswer||'trim ok').buffer);setTimeout(()=>ctrl.ls.forEach(f=>f({target:{value:dv}})),0);}}};
 const conn=r.gatt.connect.bind(r.gatt);
 r.gatt.connect=async()=>{const g=await conn();return{getPrimaryService:async u=>{if(u===OTA_SVC)return{uuid:u,getCharacteristic:async c=>c===OTA_CTRL?ctrl:{uuid:c}};
  const s=await g.getPrimaryService(u);return{uuid:s.uuid,getCharacteristic:async c=>c===DBG_CMD?{uuid:DBG_CMD,async writeValueWithResponse(){}}:s.getCharacteristic(c)};}};};
 t.bts.push(r);click(tc('btnBt'));await sleep(30);
 r.send('{"ev":"status","fw":"S15-0.15.4","slot":"kept","id":"F009","role":"Remote","station":2,"up":5,"heap":100000,"ble":1}\n');
 r.send('{"ev":"compass","mag":true,"magId":144,"magErr":"","acc":false,"accId":160,"accRst":-1,"accErr":"unexpected WHO_AM_I","accProbe":"","cal":false}\n');
 r.send('{"ev":"mag","m":[83.7,-143.7,-97.3],"b":190,"a":null,"n":5,"ovf":0,"err":0}\n');t.w.__poc.render();
 chk('not calibrated: says how (level, clockwise turn, Save to board)',/Not calibrated yet: level the box, Start turn \(clockwise\), Save to board/.test(cmpBox().textContent),cmpBox().textContent);
 // nearby steel: rotated, offset ellipse (semi-axes 38 / 26 µT, tilted 25°), board turned clockwise = field turns from Y to Z
 const C=[-143.7,-97.3],A1=38,A2=26,ROT=25*Math.PI/180;
 const field=H=>{const r=H*Math.PI/180,u=A1*Math.cos(r),v=A2*Math.sin(r);return[83.7,C[0]+u*Math.cos(ROT)-v*Math.sin(ROT),C[1]+u*Math.sin(ROT)+v*Math.cos(ROT)];};
 btn('Start turn').dispatchEvent(new t.w.Event('pointerdown'));
 for(let H=0;H<=380;H+=8)r.send(JSON.stringify({ev:'mag',m:field(H),b:190,a:null,n:5,ovf:0,err:0})+'\n');t.w.__poc.render();
 const tr=t.w.__poc.S.boards.get('F009').turn;
 chk('fit: centre found to 0.01 µT',tr.fit&&Math.abs(tr.fit.c[0]-C[0])<0.01&&Math.abs(tr.fit.c[1]-C[1])<0.01,JSON.stringify(tr.fit));
 chk('fit: radius = geometric mean of the semi-axes, perfectly round after W',Math.abs(tr.fit.R-Math.sqrt(A1*A2))<0.01&&tr.fit.pct<0.01,tr.fit.R+' '+tr.fit.pct);
 chk('result line: circle radius and roundness',/Calibration: circle of 31\.4 µT after the fit, round within ±0\.0 %/.test(cmpBox().textContent),cmpBox().textContent);
 // the board's heading() (compass.cpp) applied to the command the page sends gives the turn angle back all round
 btn('Save to board').dispatchEvent(new t.w.Event('pointerdown'));for(let i=0;i<100&&!/Saved/.test(cmpBox().textContent);i++){await sleep(10);t.w.__poc.render();}
 const cmd=m.cmds[m.cmds.length-1],f=cmd.split(' ').slice(1).map(Number);
 chk('Save to board: one "cal A B S cx cy w11 w12 w22" on the paired update link',/^cal 1 2 -1 -143\.70 -97\.30 [\d.-]+ [\d.-]+ [\d.-]+$/.test(cmd),cmd);
 const fwHeading=mm=>{const[a,b,S,cx,cy,w11,w12,w22]=f,u=mm[a]-cx,v=mm[b]-cy,x=w11*u+w12*v,y=w12*u+w22*v;let h=-S*Math.atan2(y,x)*180/Math.PI;return h<0?h+360:h;};
 let h0=fwHeading(field(0)),maxe=0;for(let H=0;H<360;H+=5){const e=Math.abs(((fwHeading(field(H))-h0-H)%360+540)%360-180);maxe=Math.max(maxe,e);}
 chk('board formula on the sent numbers: heading follows the clockwise turn within 0.1° (ellipse + tilt of 25° removed)',maxe<0.1,maxe.toFixed(4));
 chk('saved: green line',/Saved: the board now shows its heading/.test(cmpBox().textContent)&&!!btn('Save again'));
 r.send('{"ev":"compass_cal","cal":true}\n');r.send('{"ev":"mag","m":[83.7,-105.7,-97.3],"b":190,"a":null,"n":5,"ovf":0,"err":0,"h":359.6}\n');t.w.__poc.render();
 chk('heading from the board: big line, whole degrees, 360 → 0',/Heading 0° magnetic/.test(cmpBox().textContent)&&!!cmpBox().querySelector('.cmp-hdg'),cmpBox().textContent);
 chk('calibrated board: no "not calibrated" line',!/Not calibrated/.test(cmpBox().textContent));
 m.answer='cal err values';btn('Save again').dispatchEvent(new t.w.Event('pointerdown'));for(let i=0;i<100&&!/Not saved/.test(cmpBox().textContent);i++){await sleep(10);t.w.__poc.render();}
 chk('board refuses: reason shown',/Not saved: board refused: values/.test(cmpBox().textContent),cmpBox().textContent);
 m.paired=false;btn('Save to board').dispatchEvent(new t.w.Event('pointerdown'));for(let i=0;i<100&&!/not paired/.test(cmpBox().textContent);i++){await sleep(10);t.w.__poc.render();}
 chk('unpaired: tells to type the code from the board',/Not saved: not paired: type the 6-digit code/.test(cmpBox().textContent),cmpBox().textContent);
 r.send('{"ev":"status","fw":"S15-0.15.3","slot":"kept","id":"F009","role":"Remote","station":2,"up":5,"heap":100000,"ble":1}\n');
 btn('Turn again').dispatchEvent(new t.w.Event('pointerdown'));for(let H=0;H<=380;H+=8)r.send(JSON.stringify({ev:'mag',m:field(H),b:190,a:null,n:5,ovf:0,err:0})+'\n');t.w.__poc.render();
 chk('older firmware: no Save button, says what it needs',!btn('Save to board')&&/Saving needs firmware S15-0.15.4/.test(cmpBox().textContent));
 // V2.6.6 / V1.7.6 (firmware S15-0.15.9): with the accelerometer (up = +X) the command gets cz = mean X + R·tan(62.75°)
 r.send('{"ev":"status","fw":"S15-0.15.9","slot":"kept","id":"F009","role":"Remote","station":2,"up":5,"heap":100000,"ble":1}\n');
 m.paired=true;m.answer='cal ok';
 btn('Turn again').dispatchEvent(new t.w.Event('pointerdown'));for(let H=0;H<=380;H+=8)r.send(JSON.stringify({ev:'mag',m:field(H),b:190,a:[0.999,0.01,-0.02],n:5,ovf:0,err:0})+'\n');t.w.__poc.render();
 btn('Save to board').dispatchEvent(new t.w.Event('pointerdown'));for(let i=0;i<100&&!/Saved/.test(cmpBox().textContent);i++){await sleep(10);t.w.__poc.render();}
 const cmd9=m.cmds[m.cmds.length-1],cz9=Number(cmd9.split(' ')[9]),czExp=83.7+Math.sqrt(A1*A2)*Math.tan(62.75*Math.PI/180);
 chk('tilt compensation: 9th value cz = vertical mean + R·tan(dip) (up axis + end up)',cmd9.split(' ').length===10&&Math.abs(cz9-czExp)<0.02,cmd9+' expect '+czExp.toFixed(2));
 r.send('{"ev":"mag","m":[83.7,-105.7,-97.3],"b":190,"a":[0.999,0.01,-0.02],"n":5,"ovf":0,"err":0,"h":12.4}\n');t.w.__poc.render();
 chk('0.15.9 board with an old (level) calibration: says to turn + Save once more',/Level only: turn \+ Save once more/.test(cmpBox().textContent),cmpBox().textContent);
 r.send('{"ev":"mag","m":[83.7,-105.7,-97.3],"b":190,"a":[0.999,0.01,-0.02],"n":5,"ovf":0,"err":0,"h":12.4,"tc":1}\n');t.w.__poc.render();
 chk('tilt-compensated heading: says so',/Heading 12° magnetic/.test(cmpBox().textContent)&&/Tilt-compensated/.test(cmpBox().textContent)&&!/Level only/.test(cmpBox().textContent),cmpBox().textContent);
 chk('0.15.9 board: no tilt trim button (needs 0.15.10)',!btn('Tilt trim'));
 // V2.6.7 / V1.7.7 (firmware S15-0.15.10): tilt trim — "trim start" / "trim end" / "trim abort" on the paired link,
 // state and result from the board's compass_trim lines (format = compass.cpp trimTake)
 r.send('{"ev":"status","fw":"S15-0.15.10","slot":"kept","id":"F009","role":"Remote","station":2,"up":5,"heap":100000,"ble":1}\n');
 r.send('{"ev":"mag","m":[83.7,-105.7,-97.3],"b":190,"a":[0.999,0.01,-0.02],"n":5,"ovf":0,"err":0,"h":192.4}\n');t.w.__poc.render();
 chk('0.15.10 level-only calibration: says to run Tilt trim',/Level only: run Tilt trim/.test(cmpBox().textContent),cmpBox().textContent);
 const waitFor=async re=>{for(let i=0;i<100&&!re.test(cmpBox().textContent);i++){await sleep(10);t.w.__poc.render();}};
 const nCmd=m.cmds.length;btn('Tilt trim').dispatchEvent(new t.w.Event('pointerdown'));await sleep(80);t.w.__poc.render();
 chk('Tilt trim: exactly "trim start" written',m.cmds.length===nCmd+1&&m.cmds[nCmd]==='trim start',JSON.stringify(m.cmds.slice(nCmd)));
 r.send('{"ev":"compass_trim","state":"on"}\n');r.send('{"ev":"mag","m":[83.7,-105.7,-97.3],"b":190,"a":[0.95,0.01,0.3],"n":5,"ovf":0,"err":0,"h":185.0,"trim":1}\n');t.w.__poc.render();
 chk('trim running: Finish + Cancel, says how to tip it',!!btn('Finish trim')&&!!btn('Cancel')&&/tip it about 20° one way/.test(cmpBox().textContent),cmpBox().textContent);
 btn('Finish trim').dispatchEvent(new t.w.Event('pointerdown'));await sleep(80);
 chk('Finish trim: exactly "trim end" written',m.cmds[m.cmds.length-1]==='trim end');
 r.send('{"ev":"compass_trim","state":"done","cz":102.04,"old":138.79,"before":14.3,"after":2.7,"n":171,"tilt":32.8}\n');
 r.send('{"ev":"mag","m":[83.7,-105.7,-97.3],"b":190,"a":[0.999,0.01,-0.02],"n":5,"ovf":0,"err":0,"h":192.4,"tc":1}\n');t.w.__poc.render();
 chk('trim result: wander before → after over the tilt, saved',/Tilt trimmed: heading wander 14\.3° → 2\.7° over 33° of tilt \(saved on the board\)/.test(cmpBox().textContent)&&!!btn('Trim again'),cmpBox().textContent);
 btn('Trim again').dispatchEvent(new t.w.Event('pointerdown'));await sleep(80);r.send('{"ev":"compass_trim","state":"on"}\n');t.w.__poc.render();
 btn('Cancel').dispatchEvent(new t.w.Event('pointerdown'));await sleep(80);
 chk('Cancel: exactly "trim abort" written',m.cmds[m.cmds.length-1]==='trim abort');
 r.send('{"ev":"compass_trim","state":"err","msg":"tilt more (about 20 deg each way)","n":40,"tilt":4.0}\n');t.w.__poc.render();
 chk('board says too little tilt: reason shown as text',/Tilt trim not saved: tilt more \(about 20 deg each way\)/.test(cmpBox().textContent),cmpBox().textContent);
 m.trimAnswer='trim err not calibrated';btn('Trim again').dispatchEvent(new t.w.Event('pointerdown'));await waitFor(/board refused/);
 chk('board refuses the command: reason shown',/Tilt trim: board refused: not calibrated/.test(cmpBox().textContent),cmpBox().textContent);
 m.trimAnswer=null;m.paired=false;btn('Trim again').dispatchEvent(new t.w.Event('pointerdown'));await waitFor(/not paired/);
 chk('unpaired: tells to type the code',/Tilt trim: not paired: type the 6-digit code/.test(cmpBox().textContent),cmpBox().textContent);
 r.send('{"ev":"compass_trim","state":"done","cz":1,"old":null,"before":"<b>x</b>","after":2,"n":9,"tilt":20}\n');t.w.__poc.render();
 chk('hostile trim values: no HTML made',!cmpBox().querySelector('b'));
 chk('no page errors (calibration part)',t.w.errs.length===0,t.w.errs.join(' | '));
}

console.log('\nPASS '+pass+' / FAIL '+fail);
process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
