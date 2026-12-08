// SEN Test Bench Flash tab (V2.2.0). Runs the built-in esptool-js against simulated ESP32 boards in jsdom.
// The simulated board is written from the serial protocol spec (esptool docs: SLIP framing, command / response
// packets, checksums), not from esptool-js:
//  - a Web Serial port with real WHATWG streams, open/close rules like Chrome (close refused while a stream is
//    locked, nothing readable while closed), signals, and the baud rate the chip actually talks at;
//  - USB-Serial-JTAG reset model: RTS on with DTR off = chip held in reset; it boots into the ROM downloader if
//    the last RTS-off state before that had DTR on (IO0 low), otherwise into the firmware;
//  - ROM: SYNC (8 replies), GET_SECURITY_INFO (chip id), READ_REG / WRITE_REG (eFuse MAC), MEM_BEGIN/DATA/END
//    (stub upload, then "OHAI"), unknown commands answered with the ROM's invalid-command status;
//  - stub: CHANGE_BAUDRATE, SPI_ATTACH, FLASH_DEFL_BEGIN/DATA/END with sequence + checksum checks, data inflated
//    with Node's zlib and written into an 8 MB flash (sectors erased first), SPI_FLASH_MD5 with Node's crypto;
//  - firmware: prints a JSON boot line on USB, as the SEN boards do.
// Checks: app update at 0x10000 keeps the settings (NVS) and the bootloader, the full image at 0x0 needs the
// tick and replaces everything, chip mismatch refused before anything is written, a board that never enters the
// downloader fails alone, a corrupted write is caught by the MD5 check, the board open in Boards is released
// first and opened again afterwards, restart into the new firmware, not an image / no USB serial handled.
// Usage: node flashtest.js <index.html> <firmware dir with the S10 .bin files>   (needs jsdom)
const _log=console.log;console.log=(...a)=>{if(!/^TRACE /.test(String(a[0])))_log(...a);};   // esptool-js transport traces
const {JSDOM}=require('jsdom'),fs=require('fs'),path=require('path'),zlib=require('zlib'),crypto=require('crypto');
const {ReadableStream,WritableStream}=require('stream/web');
const FILE=process.argv[2]||'../index.html';
const FW=process.argv[3]||'../../sen-backup/firmware/S10-0.11.0';
const UPD=fs.readFileSync(path.join(FW,'SEN-Wind-POC-S10-0.11.0-update@0x10000.bin'));
const FULL=fs.readFileSync(path.join(FW,'SEN-Wind-POC-S10-0.11.0.bin'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let pass=0,fail=0;
const chk=(n,ok,extra)=>{console.log((ok?'  PASS  ':'  FAIL  ')+n+(extra?'   '+extra:''));ok?pass++:fail++;};
const md5=b=>crypto.createHash('md5').update(b).digest('hex');
const u32=(b,o)=>(b[o]|b[o+1]<<8|b[o+2]<<16|b[o+3]<<24)>>>0;

// ---------------- simulated board ----------------
function mkBoard(opts={}){
  const FLASH=8*1024*1024,flash=new Uint8Array(FLASH);
  for(let i=0;i<FLASH;i++)flash[i]=(i*2654435761>>>24)&0xff;            // "old firmware"
  const nvs=Buffer.from('SEN-SETTINGS role=Remote station=2 calypso=WDOT-B1F9A6 ');
  for(let i=0x9000;i<0xF000;i++)flash[i]=nvs[i%nvs.length];             // settings partition
  const boardId=opts.id||'F009';
  const B={flash,state:'app',stub:false,baud:115200,resets:0,cmds:[],deflBegins:0,dtr:false,rts:false,lastDtrWhenRtsOff:false,
    chipId:opts.chipId??9,mute:!!opts.mute,corrupt:!!opts.corrupt,port:null,bootText:'{"ev":"boot","id":"'+boardId+'","role":"Remote","fw":"OLD"}\n'};
  // ---- SLIP ----
  const slip=p=>{const o=[0xC0];for(const x of p){if(x===0xC0)o.push(0xDB,0xDC);else if(x===0xDB)o.push(0xDB,0xDD);else o.push(x);}o.push(0xC0);return Uint8Array.from(o);};
  let inFrame=false,esc=false,cur=[];
  B.send=bytes=>{if(B.port)B.port._out(bytes);};
  const reply=(op,val,data,status)=>{
    const st=status||(B.stub?[0,0]:[0,0,0,0]),d=[...(data||[]),...st];
    const p=[1,op,d.length&0xff,d.length>>8,val&0xff,val>>>8&0xff,val>>>16&0xff,val>>>24&0xff,...d];
    setTimeout(()=>B.send(slip(p)),1);
  };
  const regs=new Map([[0x60007044,0x43faf009>>>0],[0x60007048,0x0000f412]]);   // eFuse MAC f4:12:43:fa:f0:09
  let defl=null;
  function deflFlush(){
    if(!defl||!defl.chunks.length)return;
    const out=zlib.inflateSync(Buffer.concat(defl.chunks));
    if(B.corrupt)out[out.length>>1]^=0x40;                               // one bit flipped on the way
    flash.set(out,defl.offset);defl.written=out.length;defl.chunks=[];
  }
  function onPacket(p){
    if(p.length<8||p[0]!==0)return;
    const op=p[1],len=p[2]|p[3]<<8,chkv=u32(p,4),data=p.slice(8,8+len);
    B.cmds.push(op);
    if(op!==0x11)deflFlush();
    if(B.state!=='rom')return;                                         // firmware running: protocol ignored
    switch(op){
      case 0x08:if(B.stub)reply(op,0,[]);else for(let i=0;i<8;i++)reply(op,0x20120707,[]);break;   // SYNC
      case 0x14:{const d=new Uint8Array(20);d[12]=B.chipId&0xff;reply(op,0,[...d]);break;}       // GET_SECURITY_INFO
      case 0x0a:{const a=u32(data,0);let v=regs.get(a)||0;                // READ_REG
        if(a===0x60002000)v&=~(1<<18);                                    // SPI_CMD: the USR bit clears when the SPI command is done
        if(a===0x60002058)v=0x001740ef;                                   // SPI_W0 after RDID: Winbond 8 MB JEDEC id
        reply(op,v,[]);break;}
      case 0x09:regs.set(u32(data,0),u32(data,4));reply(op,0,[]);break;   // WRITE_REG
      case 0x05:case 0x07:reply(op,0,[]);break;                          // MEM_BEGIN / MEM_DATA
      case 0x06:reply(op,0,[]);if(u32(data,4)!==0){B.stub=true;setTimeout(()=>B.send(slip([...Buffer.from('OHAI')])),3);}break;   // MEM_END → stub
      case 0x0f:reply(op,0,[]);setTimeout(()=>{B.baud=u32(data,0);},2);break;   // CHANGE_BAUDRATE (after the ack)
      case 0x0d:case 0x0b:reply(op,0,[]);break;                          // SPI_ATTACH / SPI_SET_PARAMS
      case 0x10:{                                                         // FLASH_DEFL_BEGIN
        if(!B.stub){reply(op,0,[],[1,0x05,0,0]);break;}
        const size=u32(data,0),blocks=u32(data,4),bs=u32(data,8),off=u32(data,12);
        B.deflBegins++;defl={size,blocks,bs,offset:off,seq:0,chunks:[],written:0};
        const end=Math.min(FLASH,Math.ceil((off+size)/4096)*4096);flash.fill(0xFF,off-off%4096,end);   // erase sectors
        reply(op,0,[]);break;}
      case 0x11:{                                                         // FLASH_DEFL_DATA
        const n=u32(data,0),seq=u32(data,4),body=data.slice(16);
        let x=0xEF;for(const v of body)x^=v;
        if(!defl||seq!==defl.seq||n!==body.length||x!==chkv){reply(op,0,[],[1,0xC1]);break;}
        defl.chunks.push(Buffer.from(body));defl.seq++;reply(op,0,[]);break;}
      case 0x12:reply(op,0,[]);break;                                    // FLASH_DEFL_END
      case 0x13:{const a=u32(data,0),n=u32(data,4);const h=crypto.createHash('md5').update(flash.subarray(a,a+n)).digest();reply(op,0,B.stub?[...h]:[...Buffer.from(h.toString('hex'))]);break;}
      default:reply(op,0,[],[1,0x05,0,0]);
    }
  }
  B.rx=bytes=>{                                                         // bytes the host wrote
    if(B.port&&B.port.baud!==B.baud)return;                               // wrong baud: garbage, ignored
    for(const c of bytes){
      if(c===0xC0){if(inFrame&&cur.length)onPacket(Uint8Array.from(cur));inFrame=true;cur=[];esc=false;continue;}
      if(!inFrame)continue;
      if(esc){cur.push(c===0xDC?0xC0:c===0xDD?0xDB:c);esc=false;}else if(c===0xDB)esc=true;else cur.push(c);
    }
  };
  B.signals=s=>{                                                        // USB-Serial-JTAG reset model
    if('dataTerminalReady' in s&&s.dataTerminalReady!==undefined)B.dtr=!!s.dataTerminalReady;
    if('requestToSend' in s&&s.requestToSend!==undefined)B.rts=!!s.requestToSend;
    if(!B.rts){B.lastDtrWhenRtsOff=B.dtr;if(B.inReset){B.inReset=false;B.resets++;B.stub=false;B.baud=115200;defl=null;
      B.state=B.bootDownload&&!B.mute?'rom':'app';if(B.state==='app')setTimeout(()=>B.send(Buffer.from(B.bootText)),20);}}
    else if(!B.dtr&&!B.inReset){B.inReset=true;B.bootDownload=B.lastDtrWhenRtsOff;}
  };
  return B;
}
function mkPort(B,pid=0x1001){   // Web Serial SerialPort with real streams
  let ctl=null;
  const port={opened:0,closedWhileLocked:0,baud:null,readable:null,writable:null,
    getInfo:()=>({usbVendorId:0x303a,usbProductId:pid}),
    async open(o){if(this.readable)throw new Error('InvalidStateError: The port is already open.');this.opened++;this.baud=o.baudRate;
      this.readable=new ReadableStream({start(c){ctl=c;}});
      this.writable=new WritableStream({write(chunk){B.rx(Uint8Array.from(chunk));}});
      B.port=this;if(B.state==='app')setTimeout(()=>this._out(Buffer.from(B.bootText)),10);},
    async close(){if(!this.readable)throw new Error('InvalidStateError: The port is already closed.');
      if(this.readable.locked||this.writable.locked){this.closedWhileLocked++;throw new Error('InvalidStateError: Cannot close a port with locked streams.');}
      try{ctl.close();}catch(e){}this.readable=null;this.writable=null;B.port=null;},
    async setSignals(s){B.signals(s);},
    _out(bytes){if(!ctl||!this.readable)return;if(this.baud!==B.baud)return;try{ctl.enqueue(Uint8Array.from(bytes));}catch(e){}}};
  return port;
}

function mkPage(withSerial,ports){
  const dom=new JSDOM(fs.readFileSync(FILE,'utf8'),{runScripts:'dangerously',pretendToBeVisual:true,url:'https://sprukk.github.io/SEN-Testing/',beforeParse(w){
    if(withSerial)w.navigator.serial={requestPort:async()=>{const p=ports.queue.shift();if(!p)throw new Error('cancelled');return p;},getPorts:async()=>ports.all.slice(),addEventListener(){}};
    w.navigator.bluetooth={requestDevice:async()=>{throw new Error('x')},getAvailability:async()=>true,getDevices:async()=>[]};
    w.alert=()=>{};w.confirm=()=>true;w.errs=[];w.addEventListener('error',e=>w.errs.push(e.message));
    w.addEventListener('unhandledrejection',e=>w.errs.push('unhandled: '+(e.reason&&e.reason.message||e.reason)));}});
  return {w:dom.window,d:dom.window.document};
}
async function pickFile(w,d,name,buf){
  const f=new w.File([buf],name,{type:'application/octet-stream'});
  Object.defineProperty(d.getElementById('flFile'),'files',{value:[f],configurable:true});
  d.getElementById('flFile').dispatchEvent(new w.Event('change'));await sleep(300);
}
const until=async(f,ms)=>{const t0=Date.now();while(!f()&&Date.now()-t0<ms)await sleep(50);return f();};

(async()=>{
console.log('=== SEN TEST BENCH FLASH TEST: '+FILE+' ===');
const ports={queue:[],all:[]};
const {w,d}=mkPage(true,ports);
const $=id=>d.getElementById(id),click=e=>e.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
await sleep(200);
chk('flasher library built in (no network)',typeof w.SenEsptool==='object'&&typeof w.SenEsptool.ESPLoader==='function'&&!/src="http/.test(fs.readFileSync(FILE,'utf8').slice(-400000)));
chk('Flash tab present, nothing chosen → Flash disabled',!!$('tb-flash')&&$('flGo').disabled&&$('flCaps').textContent==='');

// ---- two S3 boards; board 1 open in the Boards tab first ----
const B1=mkBoard({id:'F009'}),B2=mkBoard({id:'68FE'});
const P1=mkPort(B1),P2=mkPort(B2);ports.all.push(P1,P2);
ports.queue.push(P1);click($('pc-btnUsb'));await sleep(300);
chk('board 1 is open in the Boards tab (its boot line arrived)',w.__poc.S.sources.some(s=>s.port===P1&&s.connected)&&w.__poc.S.boards.has('F009'));
const nvsBefore=Buffer.from(B1.flash.subarray(0x9000,0xF000)),bootBefore=Buffer.from(B1.flash.subarray(0,0x8000));
click($('tb-flash'));
await pickFile(w,d,'SEN-Wind-POC-S10-0.11.0-update@0x10000.bin',UPD);
chk('file read: size, ESP32-S3 image, MD5 shown',$('flInfo').textContent.includes(UPD.length.toLocaleString('en'))&&/image for ESP32-S3/.test($('flInfo').textContent)&&$('flInfo').textContent.includes(md5(UPD)));
chk('…@0x10000.bin → app update at 0x10000, no erase tick asked',/App update at 0x10000: settings kept/.test($('flWhere').textContent)&&$('flEraseWrap').hidden);
ports.queue.push(P1);click($('flAdd'));await sleep(50);ports.queue.push(P2);click($('flAdd'));await sleep(50);
ports.queue.push(P1);click($('flAdd'));await sleep(50);
chk('two boards listed (the same board twice is refused)',d.querySelectorAll('#flBoards .flb').length===2);
chk('Flash button: 2 boards at 0x10000, enabled',!$('flGo').disabled&&$('flGo').textContent==='Flash 2 boards at 0x10000');
const t0=Date.now();click($('flGo'));
await until(()=>!/Flashing/.test($('flGo').textContent)&&B2.resets>=2,90000);
const secs=((Date.now()-t0)/1000).toFixed(1);
const log=$('flLog').textContent;
chk('board 1 released from the Boards tab before flashing (no close on a locked port)',/Board 1 .*releasing USB\d+ from the Boards tab/.test(log)&&P1.closedWhileLocked===0,'closedWhileLocked='+P1.closedWhileLocked);
for(const [n,B,P] of [[1,B1,P1],[2,B2,P2]]){
  chk('board '+n+': flash at 0x10000 = the file, byte for byte',Buffer.from(B.flash.subarray(0x10000,0x10000+UPD.length)).equals(UPD));
  chk('board '+n+': settings (NVS 0x9000–0xDFFF) and bootloader untouched, boot-slot record 0xE000–0xFFFF blank (V2.3.0)',Buffer.from(B.flash.subarray(0x9000,0xE000)).equals(nvsBefore.subarray(0,0x5000))&&B.flash.subarray(0xE000,0x10000).every(x=>x===0xFF)&&Buffer.from(B.flash.subarray(0,0x8000)).equals(bootBefore));
  chk('board '+n+': stub ran, baud raised to 921600, compressed write',B.cmds.includes(0x06)&&P.baud===921600&&B.cmds.includes(0x10)&&B.cmds.includes(0x11),'port baud '+P.baud);
  chk('board '+n+': MD5 checked on the chip and restarted into the new firmware',B.cmds.includes(0x13)&&B.state==='app'&&B.resets===2);
}
chk('log: chip, MAC, file and flash MD5 equal, OK for both',/ESP32-S3/.test(log)&&/f4:12:43:fa:f0:09/i.test(log)&&(log.match(/File\s+md5: /g)||[]).length===4&&(log.match(new RegExp('Flash md5: '+md5(UPD),'g'))||[]).length===2&&/2 of 2 flashed/.test(log),secs+' s');
chk('shared Log has the summary',/\[Flash\] === 2 of 2 flashed ===/.test($('log').textContent));
await until(()=>w.__poc.S.sources.filter(s=>s.connected&&(s.port===P1||s.port===P2)).length===2,12000);
chk('both boards opened in the Boards tab after flashing',w.__poc.S.sources.filter(s=>s.connected&&(s.port===P1||s.port===P2)).length===2);
chk('board rows show done + MAC, Flash button back',[...d.querySelectorAll('#flBoards .flb')].every(r=>/· done/.test(r.textContent)&&/f4:12:43:fa:f0:09/i.test(r.textContent))&&!$('flGo').disabled);

// ---- full image at 0x0 ----
const B3=mkBoard({id:'A1B2'}),P3=mkPort(B3);ports.all.push(P3);
for(const b of [...d.querySelectorAll('#flBoards .flb button')])click(b);
await pickFile(w,d,'SEN-Wind-POC-S10-0.11.0.bin',FULL);
ports.queue.push(P3);click($('flAdd'));await sleep(50);
chk('full image → 0x0, warning shown, Flash locked until the erase tick',/Full image at 0x0/.test($('flWhere').textContent)&&!$('flEraseWrap').hidden&&$('flGo').disabled);
click($('flGo'));await sleep(200);
chk('clicking the locked button does nothing',B3.cmds.length===0);
$('flErase').checked=true;$('flErase').dispatchEvent(new w.Event('change'));
chk('tick → Flash 1 board at 0x0',!$('flGo').disabled&&$('flGo').textContent==='Flash 1 board at 0x0');
$('flOpen').checked=false;click($('flGo'));
await until(()=>!/Flashing/.test($('flGo').textContent)&&B3.resets>=2,240000);
chk('full image: all 8 MB equal the file (settings replaced)',Buffer.from(B3.flash).equals(FULL));
chk('full image: restarted, not opened in Boards (option off)',B3.state==='app'&&!w.__poc.S.sources.some(s=>s.port===P3&&s.connected));
$('flOpen').checked=true;

// ---- switching the address by hand, chip mismatch, dead board, corrupted write ----
$('flAddr').value='65536';$('flAddr').dispatchEvent(new w.Event('change'));
chk('address chosen by hand overrides the file name; erase tick cleared',/App update at 0x10000/.test($('flWhere').textContent)&&$('flEraseWrap').hidden&&!$('flErase').checked);
$('flAddr').value='auto';$('flAddr').dispatchEvent(new w.Event('change'));
await pickFile(w,d,'SEN-Wind-POC-S10-0.11.0-update@0x10000.bin',UPD);
for(const b of [...d.querySelectorAll('#flBoards .flb button')])click(b);
const C3=mkBoard({id:'C3C3',chipId:5}),DEAD=mkBoard({id:'DEAD',mute:true}),BAD=mkBoard({id:'BAD1',corrupt:true}),OK4=mkBoard({id:'0K04'});
const PC3=mkPort(C3),PD=mkPort(DEAD),PB=mkPort(BAD),P4=mkPort(OK4);ports.all.push(PC3,PD,PB,P4);
for(const p of [PC3,PD,PB,P4]){ports.queue.push(p);click($('flAdd'));await sleep(30);}
const c3Before=Buffer.from(C3.flash),t1=Date.now();
click($('flGo'));
await until(()=>/of 4 flashed/.test($('flLog').textContent),180000);
const rows=[...d.querySelectorAll('#flBoards .flb')].map(r=>r.textContent);
chk('ESP32-C3 board refused before anything is written',/FAILED: board is ESP32-C3, the image is for ESP32-S3/.test(rows[0])&&C3.deflBegins===0&&Buffer.from(C3.flash).equals(c3Before),rows[0]);
chk('board that never enters the downloader fails on its own',/FAILED/.test(rows[1])&&DEAD.deflBegins===0,rows[1].slice(0,120));
chk('corrupted write caught by the MD5 check',/FAILED: MD5 of file does not match/.test(rows[2]),rows[2].slice(0,140));
chk('the good board after them is still flashed',/· done/.test(rows[3])&&Buffer.from(OK4.flash.subarray(0x10000,0x10000+UPD.length)).equals(UPD));
chk('summary 1 of 4, failures in the shared Log with the BOOT/RST hint',/1 of 4 flashed/.test($('flLog').textContent)&&/\[Flash\] Board \d+ .*FAILED.*hold BOOT/.test($('log').textContent),((Date.now()-t1)/1000).toFixed(1)+' s');

// ---- not an image ----
await pickFile(w,d,'notes.bin',Buffer.from('hello world, not firmware at all'));
chk('not an ESP image → explained, Flash disabled',/not an ESP32 firmware image/.test($('flInfo').textContent)&&$('flGo').disabled);
chk('Flash log saves as .txt',(()=>{let n=null;w.URL.createObjectURL=()=>'blob:x';w.HTMLAnchorElement.prototype.click=function(){n=this.download;};click($('flSave'));return /^sen-flash-.*\.txt$/.test(n||'');})());
chk('ZERO uncaught errors',w.errs.length===0,w.errs.join(' | '));

// ---- phone / browser without USB serial ----
const p2=mkPage(false,{queue:[],all:[]});await sleep(200);
chk('no USB serial (phone): reason shown, Add board disabled',/Flashing needs Chrome or Edge on a computer/.test(p2.d.getElementById('flCaps').textContent)&&p2.d.getElementById('flAdd').disabled);
console.log(`\nPASS ${pass} / FAIL ${fail}`);process.exit(fail?1:0);
})().catch(e=>{console.error('TEST CRASH:',e);process.exit(1);});
