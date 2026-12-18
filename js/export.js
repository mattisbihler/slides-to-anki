import { $, uid, sub, currentDeck, markSessionExported, toast, save2 } from './state.js';

import { cardPages, htmlForAnki, stripHtml } from './cards.js';
import { get } from './storage.js';

// Export helpers: preserve safe HTML formatting & append attached screenshots
export function buildCardSides(c){
  let front=htmlForAnki(c.front);
  let back=htmlForAnki(c.back);
  if(c.extra)back+=`<div style="margin-top:1em;padding-top:.7em;border-top:1px solid #ccc;font-size:.85em;color:#777"><b>Extra context:</b> ${htmlForAnki(c.extra)}</div>`;
  (c.imgs||[]).forEach(im=>{
    const tag=`<br><img src="${im.name}" style="max-width:90%;max-height:55vh;width:auto;height:auto;object-fit:contain">`;
    if(im.side==='front')front+=tag;else back+=tag;
  });
  return{front,back};
}
export function selectedCards(){
  const s=sub(),fi={};s.files.forEach((f,i)=>fi[f.id]=i);
  return s.cards.filter(c=>c.on).sort((a,b)=>(fi[a.fid]??999)-(fi[b.fid]??999)||cardPages(a)[0]-cardPages(b)[0]);
}

export function arrayBufferToBase64(buf){
  const bytes=new Uint8Array(buf),chunk=0x8000;
  let bin='';
  for(let i=0;i<bytes.length;i+=chunk){
    bin+=String.fromCharCode(...bytes.subarray(i,i+chunk));
  }
  return btoa(bin);
}

// 1-Click .apkg export (SQLite + JSZip)
let sqlPromise=null;
const getSql=()=>sqlPromise||(sqlPromise=initSqlJs({locateFile:f=>'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/'+f}));

async function sha1Csum(str){
  const buf=await crypto.subtle.digest('SHA-1',new TextEncoder().encode(str));
  const hex=[...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
  return parseInt(hex.slice(0,8),16);
}

// Classic .txt export (or .zip with media files if screenshots are present)
const escPipe=s=>s.replace(/\|/g,'&#124;');
const q=s=>'"'+escPipe(s).replace(/"/g,'""')+'"';

export function initExportListeners({onUpdate}){
  $('#dlapkg').onclick=async()=>{
    const btn=$('#dlapkg'),orig=btn.textContent;
    const sel=selectedCards();if(!sel.length)return;
    btn.textContent='Building .apkg…';btn.disabled=true;
    try{
      const SQL=await getSql(),db=new SQL.Database(),zip=new JSZip();
      const nowSec=Math.floor(Date.now()/1000),nowMs=Date.now();
      const deckId=nowMs,modelId=nowMs+1,deckName=currentDeck();

      db.run(`
        CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
        CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld text not null, csum integer not null, flags integer not null, data text not null);
        CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
        CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
        CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
        CREATE INDEX ix_notes_usn on notes (usn); CREATE INDEX ix_cards_usn on cards (usn); CREATE INDEX ix_revlog_usn on revlog (usn);
        CREATE INDEX ix_cards_nid on cards (nid); CREATE INDEX ix_cards_sched on cards (did, queue, due); CREATE INDEX ix_revlog_cid on revlog (cid); CREATE INDEX ix_notes_csum on notes (csum);
      `);

      const conf={nextPos:1,estTimes:true,activeDecks:[deckId],sortType:'noteFld',timeLim:0,sortBackwards:false,addToCur:true,curDeck:deckId,newBury:true,newSpread:0,dueCounts:true,curModel:String(modelId),collapseTime:1200};
      const models={[modelId]:{
        id:modelId,name:'Basic (Slides Picker)',type:0,mod:nowSec,usn:-1,sortf:0,did:deckId,
        tmpls:[{name:'Card 1',ord:0,qfmt:'{{Front}}',afmt:'{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}',bqfmt:'',bafmt:'',did:null,bfont:'',bsize:0}],
        flds:[{name:'Front',ord:0,sticky:false,rtl:false,font:'Arial',size:20,media:[]},{name:'Back',ord:1,sticky:false,rtl:false,font:'Arial',size:20,media:[]}],
        css:'.card {\n font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;\n font-size: 19px;\n line-height: 1.5;\n text-align: center;\n color: #1c1c1a;\n background-color: #ffffff;\n}\n.nightMode.card { color: #ececea; background-color: #1f1f22; }\nimg { max-width: 90%; max-height: 55vh; width: auto; height: auto; object-fit: contain; border-radius: 8px; margin-top: 10px; }\nul, ol { text-align: left; display: inline-block; margin: 6px auto; }',
        latexPre:'\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n',
        latexPost:'\\end{document}',latexsvg:false,req:[[0,'any',[0]]]
      }};
      const decks={
        1:{id:1,mod:nowSec,name:'Default',usn:-1,lrnToday:[0,0],revToday:[0,0],newToday:[0,0],timeToday:[0,0],collapsed:false,browserCollapsed:false,desc:'',dyn:0,conf:1,extendNew:0,extendRev:0},
        [deckId]:{id:deckId,mod:nowSec,name:deckName,usn:-1,lrnToday:[0,0],revToday:[0,0],newToday:[0,0],timeToday:[0,0],collapsed:false,browserCollapsed:false,desc:'',dyn:0,conf:1,extendNew:0,extendRev:0}
      };
      const dconf={1:{id:1,mod:0,name:'Default',usn:0,maxTaken:60,autoplay:true,timer:0,replayq:true,new:{bury:false,delays:[1,10],initialFactor:2500,ints:[1,4,0],order:1,perDay:20},rev:{bury:false,ease4:1.3,ivlFct:1,maxIvl:36500,perDay:200,hardFactor:1.2},lapse:{delays:[10],leechAction:1,leechFails:8,minInt:1,mult:0}}};

      db.run('INSERT INTO col VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',[1,nowSec,nowMs,nowMs,11,0,0,0,JSON.stringify(conf),JSON.stringify(models),JSON.stringify(decks),JSON.stringify(dconf),'{}']);

      const insNote=db.prepare('INSERT INTO notes VALUES (?,?,?,?,?,?,?,?,?,?,?)');
      const insCard=db.prepare('INSERT INTO cards VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');

      const mediaMap={};let mediaIdx=0;
      for(let i=0;i<sel.length;i++){
        const c=sel[i];
        for(const im of (c.imgs||[])){
          const rec=await get('img_'+im.id);
          if(rec&&rec.buf){
            mediaMap[String(mediaIdx)]=im.name;
            zip.file(String(mediaIdx),new Uint8Array(rec.buf));
            mediaIdx++;
          }
        }
        const {front,back}=buildCardSides(c);
        const sfld=stripHtml(front);
        const csum=await sha1Csum(sfld);
        const nid=nowMs+10+i*2,cid=nid+1;
        const tagStr=c.tag.trim()?(' '+c.tag.trim().replace(/\s+/g,'-')+' '):'';
        insNote.run([nid,uid()+uid().slice(0,3),modelId,nowSec,-1,tagStr,front+'\x1f'+back,sfld,csum,0,'']);
        insCard.run([cid,nid,deckId,0,nowSec,-1,0,0,i+1,0,0,0,0,0,0,0,0,'']);
      }
      insNote.free();insCard.free();

      zip.file('collection.anki2',db.export());
      zip.file('media',JSON.stringify(mediaMap));
      const apkgBlob=await zip.generateAsync({type:'blob'});
      save2(apkgBlob,deckName.replace(/[^\w\-]+/g,'_')+'.apkg');
      markSessionExported('apkg',sel.length);
    }catch(err){
      console.error(err);
      toast('Could not build .apkg — falling back to .txt/.zip export.','warn');
      $('#dltxt').click();
    }finally{
      btn.textContent=orig;onUpdate?.();
    }
  };

  $('#dltxt').onclick=async()=>{
    const sel=selectedCards();if(!sel.length)return;
    const deckName=currentDeck();
    const lines=sel.map(c=>{
      const {front,back}=buildCardSides(c);
      return q(front)+'|'+q(back)+'|'+c.tag.trim().replace(/\s+/g,'-').replace(/\|/g,'');
    });
    const txt='#separator:Pipe\n#html:true\n#deck:'+deckName.replace(/\|/g,'')+'\n#tags column:3\n'+lines.join('\n')+'\n';
    const base=deckName.replace(/[^\w\-]+/g,'_');
    const allImgs=sel.flatMap(c=>c.imgs||[]);
    if(!allImgs.length){
      save2(new Blob([txt],{type:'text/plain'}),base+'-anki.txt');
      markSessionExported('txt',sel.length);
      onUpdate?.();
      return;
    }
    const zip=new JSZip();
    zip.file(base+'-anki.txt',txt);
    for(const im of allImgs){
      const rec=await get('img_'+im.id);
      if(rec&&rec.buf)zip.file('collection.media/'+im.name,new Uint8Array(rec.buf));
    }
    save2(await zip.generateAsync({type:'blob'}),base+'-anki-with-media.zip');
    markSessionExported('txt',sel.length);
    onUpdate?.();
  };
}
