// SEN Test Bench V2.2.0 — Boards tab "Sensors": statistics per wind sensor, also with a Calypso and a YGC on the
// same board. Real-DOM (jsdom); lines built from firmware S10-0.11.0's own JSON formats (status with "cal" and
// "ygc", Calypso "wu", Hub "wind" with "src" / "y2"); the clock is driven by the test.
// Checks: one row per sensor (S1 Calypso + S1 YGC from one board, S2 YGC as main via the Hub); statistics equal an
// independent calculation (vector mean speed + direction, scalar mean, lull / gust, SD n−1, steadiness, rate);
// YGC readings counted only when its ok counter rises; no double counting when a board is heard direct AND via
// the Hub (direct wins while live, falls back to the Hub when direct goes quiet); gaps > 3 s; health per sensor
// (Calypso battery / RSSI / :NA, YGC ok % and error counters, "needs USB / BT" via the Hub); Calypso-vs-YGC
// comparison; window 1 / 5 / 15 min; Reset; Clear; no uncaught errors.
// Usage: node sensortest.js <index.html>   (needs jsdom)
const {JSDOM}=require('jsdom'),fs=require('fs');
const FILE=process.argv[2]||'../index.html';
let pass=0,fail=0;
const chk=(n,ok,extra)=>{console.log((ok?'  PASS  ':'  FAIL  ')+n+(extra?'   '+extra:''));ok?pass++:fail++;};
const near=(a,b,e=0.006)=>Math.abs(a-b)<=e;

// independent reference (written separately from the app's code)
function ref(xs){
  const n=xs.length,spd=xs.map(x=>x[0]);
  const E=xs.reduce((a,[s,d])=>a+s*Math.sin(d*Math.PI/180),0)/n, N=xs.reduce((a,[s,d])=>a+s*Math.cos(d*Math.PI/180),0)/n;
  const mean=spd.reduce((a,b)=>a+b,0)/n, sd=Math.sqrt(spd.reduce((a,b)=>a+(b-mean)**2,0)/(n-1));
  let dir=Math.atan2(E,N)*180/Math.PI; if(dir<0)dir+=360;
  return {n,mean,vec:Math.hypot(E,N),dir,lo:Math.min(...spd),hi:Math.max(...spd),sd,steady:Math.hypot(E,N)/mean};
}

(async()=>{
console.log('=== SEN TEST BENCH SENSOR STATS TEST: '+FILE+' ===');
let T=Date.UTC(2026,11,6,9,0,0);
const dom=new JSDOM(fs.readFileSync(FILE,'utf8'),{runScripts:'dangerously',pretendToBeVisual:true,url:'https://sprukk.github.io/SEN-Testing/',beforeParse(w){
  w.Date.now=()=>T;w.errs=[];w.addEventListener('error',e=>w.errs.push(e.message));}});
const w=dom.window,d=w.document,P=w.__poc,$=id=>d.getElementById('pc-'+id),click=e=>e.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
await new Promise(r=>setTimeout(r,100));
const S1=P.addSource('usb'),HUB=P.addSource('usb');
const line=(src,o)=>P.handleLine(src,JSON.stringify(o));
const status1=(ygcOk,ygc,extra={})=>({ev:'status',fw:'S10-0.11.0',id:'200A',role:'Remote',station:1,up:100,heap:150000,ble:0,
  pwr:{pmu:true,bat:true,mv:3920,pct:71,usb:false,chg:false,low:false,cfg:true},gps:{fix:true,sats:9,pps:true,ppsAge:200},
  cal:{unit:'WDOT-B1F9A6',state:'streaming',batt:88,rssi:-58,frames:500,na:0,fw:'1.2',age:300},
  lora:{err:0,tx:100,fail:0,duty:5.6,slot:true,foreign:0,relay:true,relSent:0,heard:0,testDrop:0,copies:0,beacon:false,bcn:0,need:0,plan:[],allow:0},
  stations:[],ygc:{mode:1,has:true,live:true,spd:ygc[0],dir:ygc[1],t:21.4,rh:55.0,p:974.8,ok:ygcOk,to:3,crc:1,err:0,last:'ok',age:250,role:'second'},...extra});
line(HUB,{ev:'status',fw:'S10-0.11.0',id:'F009',role:'Hub',station:0,up:100,heap:150000,ble:0,pwr:{pmu:true,bat:true,mv:4050,pct:92,usb:true,chg:false,low:false,cfg:true},gps:{fix:true,sats:15,pps:true,ppsAge:100},cal:{unit:'',state:'idle',batt:-1,rssi:0,frames:0,na:0,fw:'',age:-1},lora:{err:0,tx:0,fail:0,duty:4.6,slot:false,foreign:0,relay:false,relSent:0,heard:0,testDrop:0,copies:0,beacon:true,bcn:10,need:0,plan:[],allow:0},stations:[]});

line(S1,status1(1000,[0,0]));   // board connected: its first status line names it and sets the YGC ok baseline
// 60 s at 1 Hz. S1: Calypso (main) direct + YGC (second) direct; the Hub also hears S1 (main + y2) and S2 (YGC main).
const calRef=[],ygcRef=[],s2Ref=[];
let ok=1000;
for(let i=0;i<60;i++){
  T+=1000;
  const cs=+(1+0.5*Math.sin(i/5)).toFixed(1), cd=(350+i*0.7)%360;                 // Calypso: wraps through north
  const ys=+(1.1+0.45*Math.sin(i/5+0.3)).toFixed(2), yd=Math.round((358+i*0.6)%360); // YGC on the same board
  const s2=+(2+0.3*Math.cos(i/4)).toFixed(2), s2d=Math.round(200+10*Math.sin(i/7));
  line(S1,{ev:'wu',inst:cs,dir:+cd.toFixed(0)}); calRef.push([cs,+cd.toFixed(0)]);
  if(!(i>=30&&i<35)){ok++;ygcRef.push([ys,yd]);}                                   // YGC: 5 s without new readings (gap)
  line(S1,status1(ok,[ys,yd]));                                                    // status every second; ok rises only with a reading
  line(HUB,{ev:'wind',st:1,id:'200A',seq:100+i,rssi:-60,snr:8,live:true,spd:cs,dir:+cd.toFixed(0),cal:'streaming',batt:88,gps:true,slot:true,lost:0,v:3,bv:3920,sats:9,usb:false,chg:false,hubMs:i*1000,y2:{live:true,spd:ys,dir:yd}});
  line(HUB,{ev:'wind',st:2,id:'68FE',seq:200+i,rssi:-70,snr:5,live:true,spd:s2,dir:s2d,cal:'idle',batt:-1,gps:true,slot:true,lost:0,v:3,bv:3800,sats:7,usb:false,chg:false,hubMs:i*1000+150,src:'ygc',air:{t:20.1,rh:60.2,p:973.9}});
  s2Ref.push([s2,s2d]);
}
P.render();
const rows=()=>[...d.querySelectorAll('#pc-sensTable tr')].map(r=>[...r.children].map(td=>td.textContent));
const row=name=>rows().find(r=>r[0].startsWith(name));
let R=rows();
chk('one row per sensor: S1 Calypso, S1 YGC, S2 YGC (no S2 Calypso, no Hub sensor)',R.length===3&&!!row('S1 200A · Calypso B1F9A6')&&!!row('S1 200A · YGC')&&!!row('S2 68FE · YGC'),R.map(r=>r[0]).join(' | '));
chk('roles: S1 Calypso main, S1 YGC second, S2 YGC main',row('S1 200A · Calypso')[1]==='main'&&row('S1 200A · YGC')[1]==='second'&&row('S2 68FE · YGC')[1]==='main');
chk('sources: S1 direct (heard direct AND via Hub), S2 via Hub',row('S1 200A · Calypso')[2]==='direct'&&row('S1 200A · YGC')[2]==='direct'&&row('S2 68FE · YGC')[2]==='via Hub');

const rows3=P.sensRows(T),get=(id,k)=>rows3.find(r=>r.se.id===id&&r.se.kind===k).st;
const checkStats=(label,st,xs)=>{const e=ref(xs);
  chk(label+': n, vector mean speed + direction, scalar mean, lull/gust, SD, steadiness = independent calc',
    st.n===e.n&&near(st.vec,e.vec)&&near(st.vdir,e.dir,0.05)&&near(st.mean,e.mean)&&near(st.lo,e.lo)&&near(st.hi,e.hi)&&near(st.sd,e.sd)&&near(st.steady,e.steady),
    `n ${st.n}/${e.n} vec ${st.vec.toFixed(4)}/${e.vec.toFixed(4)} dir ${st.vdir.toFixed(2)}/${e.dir.toFixed(2)} sd ${st.sd.toFixed(4)}/${e.sd.toFixed(4)}`);};
checkStats('S1 Calypso (direction wraps through north)',get('200A','cal'),calRef);
checkStats('S1 YGC',get('200A','ygc'),ygcRef);
checkStats('S2 YGC via Hub',get('68FE','ygc'),s2Ref);
chk('no double counting: S1 Calypso 60 readings, not 120 (direct + Hub)',get('200A','cal').n===60);
chk('YGC counted only when its ok counter rises (55 of 60 status lines)',get('200A','ygc').n===55);
chk('YGC 5 s without readings → 1 gap; Calypso none',get('200A','ygc').gaps===1&&get('200A','cal').gaps===0&&/1 gap/.test(row('S1 200A · YGC')[3])&&row('S1 200A · YGC')[3].length>0);
chk('rate about 1 Hz',near(get('200A','cal').rate,1,0.03),get('200A','cal').rate.toFixed(3));
const vs=get('200A','cal');
chk('table cells show the same numbers',row('S1 200A · Calypso')[5]===vs.vec.toFixed(2)+' m/s from '+Math.round(vs.vdir)+'°'&&row('S1 200A · Calypso')[6]===vs.lo.toFixed(2)+' – '+vs.hi.toFixed(2)&&row('S1 200A · Calypso')[7]===vs.sd.toFixed(2));
chk('Calypso health: battery, RSSI, :NA, frames',row('S1 200A · Calypso')[9]==='batt 88 % · -58 dBm · :NA 0 · frames 500');
chk('YGC health: ok / total and %, timeouts, CRC, air data',/^ok 1055 \/ 1059 \(99\.6 %\) · timeouts 3 · CRC 1 · other 0 · 21\.4 °C · 55\.0 %RH · 974\.8 hPa station$/.test(row('S1 200A · YGC')[9]),row('S1 200A · YGC')[9]);
chk('S2 via Hub: air shown, error counters need USB / BT',/20\.1 °C.*need the board on USB \/ BT/.test(row('S2 68FE · YGC')[9]),row('S2 68FE · YGC')[9]);
const ce=ref(calRef),ye=ref(ygcRef),dd=((ye.dir-ce.dir+540)%360)-180,dsp=ye.mean-ce.mean;
const cmp=$('sensCmp').textContent;
chk('Calypso vs YGC on S1: speed difference (m/s, %) and direction difference',cmp.includes('S1 200A: YGC − Calypso mean speed '+(dsp>=0?'+':'')+dsp.toFixed(2)+' m/s ('+(dsp>=0?'+':'')+(dsp*100/ce.mean).toFixed(1)+' %), direction '+(dd>=0?'+':'')+Math.round(dd)+'° · 60 / 55 readings'),cmp);
chk('no comparison for S2 (YGC only)',!cmp.includes('S2 68FE'));

// direct goes quiet → Hub takes over for S1
for(let i=0;i<7;i++){T+=1000;line(HUB,{ev:'wind',st:1,id:'200A',seq:160+i,rssi:-60,snr:8,live:true,spd:1.5,dir:10,cal:'streaming',batt:88,gps:true,slot:true,lost:0,v:3,bv:3920,sats:9,usb:false,chg:false,hubMs:0,y2:{live:true,spd:1.6,dir:12}});}
P.render();
chk('S1 direct quiet > 5 s → its rows switch to "via Hub"',row('S1 200A · Calypso')[2]==='via Hub'&&row('S1 200A · YGC')[2]==='via Hub');
chk('…and the Hub copy is complete (54 + 7 readings in the 1-min window)',P.sensRows(T).find(r=>r.se.id==='200A'&&r.se.kind==='cal').st.n===61);   // the oldest 6 fell out

// window 1 / 5 min, Reset, Clear
$('sensWin').value='300';$('sensWin').dispatchEvent(new w.Event('change'));
chk('5 min window includes all 67 Hub readings of S1',P.sensRows(T).find(r=>r.se.id==='200A'&&r.se.kind==='cal').st.n===67);
click($('sensReset'));T+=1000;P.render();
chk('Reset: every sensor 0 in the window',rows().every(r=>r[3]==='0 in window'),JSON.stringify(rows().map(r=>r.slice(0,4))));
T+=1000;line(HUB,{ev:'wind',st:2,id:'68FE',seq:300,rssi:-70,snr:5,live:true,spd:3.25,dir:90,cal:'idle',batt:-1,gps:true,slot:true,lost:0,v:3,bv:3800,sats:7,usb:false,chg:false,hubMs:0,src:'ygc'});P.render();
chk('after Reset only new readings count',/^1 · /.test(row('S2 68FE · YGC')[3])&&row('S2 68FE · YGC')[4]==='3.25 m/s 90°');
click($('btnClear'));P.render();
chk('Clear empties the table and the comparison',rows().length===0&&$('sensCmp').textContent==='');
chk('no HTML sinks in the page',!/\.innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=|document\.write/.test(fs.readFileSync(FILE,'utf8')));
chk('ZERO uncaught errors',w.errs.length===0,w.errs.join(' | '));
console.log(`\nPASS ${pass} / FAIL ${fail}`);process.exit(fail?1:0);
})().catch(e=>{console.error('TEST CRASH:',e);process.exit(1);});
