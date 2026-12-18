import { PROMPT, defaultPromptCfg, normalizePromptCfg, buildBasePrompt } from './prompt.js';

export const $=s=>document.querySelector(s),uid=()=>Math.random().toString(36).slice(2,9);
export const h=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
export const todayStr=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
export function save2(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}


function normalizeExported(raw){
  if(!raw||typeof raw!=='object')return null;
  const at=typeof raw.at==='string'?raw.at:'';
  const via=typeof raw.via==='string'?raw.via:'';
  const count=Number.isFinite(raw.count)?raw.count:null;
  return {at,via,count};
}

export function createSession(name=todayStr(),size=25,overlap=3){
  const sz=parseInt(size,10);
  const ov=parseInt(overlap,10);
  return{
    id:uid(),
    name:String(name||todayStr()).trim()||todayStr(),
    files:[],
    size:Number.isFinite(sz)?Math.max(5,Math.min(80,sz)):25,
    overlap:Number.isFinite(ov)&&ov>=0?ov:3,
    customBreaks:false,
    breaks:[],
    cards:[],
    exported:null
  };
}

function normalizeSession(raw,fallbackName='Day 1'){
  const base=raw&&typeof raw==='object'?raw:{};
  const sz=parseInt(base.size,10);
  const ov=parseInt(base.overlap,10);
  return{
    id:typeof base.id==='string'&&base.id?base.id:uid(),
    name:typeof base.name==='string'&&base.name.trim()?base.name.trim():fallbackName,
    files:Array.isArray(base.files)?base.files:[],
    size:Number.isFinite(sz)?Math.max(5,Math.min(80,sz)):25,
    overlap:Number.isFinite(ov)&&ov>=0?ov:3,
    customBreaks:typeof base.customBreaks==='boolean'?base.customBreaks:false,
    breaks:Array.isArray(base.breaks)?base.breaks:[],
    cards:Array.isArray(base.cards)?base.cards:[],
    exported:normalizeExported(base.exported)
  };
}

export function createSubject(name='',deck='',promptCfg=null,firstSessionName='Day 1'){
  const d=String(deck||name||'Subject 1').trim()||'Subject 1';
  const n=String(name||d).trim()||d;
  const ses=createSession(firstSessionName||'Day 1');
  return{
    id:uid(),
    name:n,
    deck:d,
    promptCfg:normalizePromptCfg(promptCfg),
    curSession:ses.id,
    sessions:[ses]
  };
}

function normalizeSubject(sj){
  const d=(typeof sj.deck==='string'&&sj.deck.trim())?sj.deck.trim():((typeof sj.name==='string'&&sj.name.trim())?sj.name.trim():'Subject');
  const n=(typeof sj.name==='string'&&sj.name.trim())?sj.name.trim():d;
  const sessions=(Array.isArray(sj.sessions)?sj.sessions:[]).map((x,i)=>normalizeSession(x,`Day ${i+1}`));
  if(!sessions.length)sessions.push(createSession('Day 1'));
  const curSession=sj.curSession&&sessions.some(x=>x.id===sj.curSession)?sj.curSession:sessions[0].id;
  return{
    id:typeof sj.id==='string'&&sj.id?sj.id:uid(),
    name:n,
    deck:d,
    promptCfg:normalizePromptCfg(sj.promptCfg),
    curSession,
    sessions
  };
}

function stripPrefixSep(str,prefix){
  if(!prefix||!str.startsWith(prefix))return str;
  return str.slice(prefix.length).replace(/^[\s·\-–:|]+/,'').trim();
}

function uniqueInSet(base,used){
  if(!used.has(base)){used.add(base);return base}
  let i=2;
  while(used.has(`${base} (${i})`))i++;
  const res=`${base} (${i})`;
  used.add(res);
  return res;
}

function migrateState(){
  let migrated=false;
  if(!S||!Array.isArray(S.subs)||!S.subs.length){
    S={subs:[createSubject('Subject 1','Subject 1',defaultPromptCfg(),'Day 1')]};
    S.cur=S.subs[0].id;
    return false;
  }
  const oldCur=S.cur;
  let nextCur=null;
  const modern=[];
  const legacyByDeck=new Map();

  for(const item of S.subs){
    if(item&&Array.isArray(item.sessions)){
      const sj=normalizeSubject(item);
      modern.push(sj);
      if(sj.id===oldCur)nextCur=sj.id;
    }else if(item&&typeof item==='object'){
      migrated=true;
      const key=(typeof item.deck==='string'&&item.deck.trim())
        ?item.deck.trim()
        :((typeof item.name==='string'&&item.name.trim())?item.name.trim():'Subject');
      if(!legacyByDeck.has(key))legacyByDeck.set(key,[]);
      legacyByDeck.get(key).push(item);
    }
  }

  for(const [deck,entries] of legacyByDeck){
    let target=modern.find(sj=>sj.deck===deck);
    const activeEntry=entries.find(e=>e.id===oldCur);
    const exactNameEntry=entries.find(e=>(e.name||'').trim()===deck);
    const fallbackSubjName=(exactNameEntry?.name||entries[0].name||deck).trim()
      .replace(/\s*·\s*\d{4}-\d{2}-\d{2}(?:\s*\(\d+\))?$/,'').trim()||deck;

    if(!target){
      target={
        id:uid(),
        name:entries.length===1?((entries[0].name||deck).trim()||deck):fallbackSubjName,
        deck,
        promptCfg:normalizePromptCfg((activeEntry||entries[0]).promptCfg),
        curSession:'',
        sessions:[]
      };
      modern.push(target);
    }

    const usedNames=new Set(target.sessions.map(x=>x.name));
    entries.forEach((old,i)=>{
      const raw=(old.name||'').trim();
      let sesName;
      if(entries.length===1&&!target.sessions.length){
        sesName='Day 1';
      }else if(!raw||raw===deck||raw===target.name){
        sesName=`Day ${target.sessions.length+1}`;
      }else{
        const strippedDeck=stripPrefixSep(raw,deck);
        const strippedSubj=stripPrefixSep(strippedDeck,target.name);
        sesName=strippedSubj||`Day ${target.sessions.length+1}`;
      }
      sesName=uniqueInSet(sesName,usedNames);
      const ses=normalizeSession({...old,name:sesName},`Day ${i+1}`);
      target.sessions.push(ses);
      if(old.id===oldCur){
        target.curSession=ses.id;
        nextCur=target.id;
      }
    });
    if(!target.curSession||!target.sessions.some(x=>x.id===target.curSession)){
      target.curSession=target.sessions[0].id;
    }
  }

  S.subs=modern.length?modern:[createSubject('Subject 1','Subject 1',defaultPromptCfg(),'Day 1')];
  S.cur=nextCur&&S.subs.some(sj=>sj.id===nextCur)?nextCur:(S.subs.some(sj=>sj.id===oldCur)?oldCur:S.subs[0].id);
  return migrated;
}

export let S;try{S=JSON.parse(localStorage.ankipick)}catch(e){}
const didMigrate=migrateState();
if(!S.anki||typeof S.anki!=='object')S.anki={enabled:false,url:'http://127.0.0.1:8765',apiKey:'',model:'',frontField:'',backField:'',skipExisting:true};
if(typeof S.anki.url!=='string'||!S.anki.url.trim())S.anki.url='http://127.0.0.1:8765';
if(typeof S.anki.apiKey!=='string')S.anki.apiKey='';
if(typeof S.anki.skipExisting!=='boolean')S.anki.skipExisting=true;
if(S.prompt&&S.prompt.includes('|||'))S.prompt='';

export const save=()=>{try{localStorage.ankipick=JSON.stringify(S)}catch(e){}};
if(didMigrate)save();

export const subject=()=>S.subs.find(s=>s.id===S.cur)||S.subs[0];
export const sub=()=>{const sj=subject();return sj.sessions.find(x=>x.id===sj.curSession)||sj.sessions[0]};
export const currentDeck=()=>{const sj=subject();return (sj.deck||sj.name||'Slides Deck').trim()||'Slides Deck'};
export const P=(target=subject())=>{const cfg=target&&'promptCfg' in target?target.promptCfg:subject()?.promptCfg;return S.prompt||buildBasePrompt(cfg)};

export function uniqueSessionName(subj=subject(),base=todayStr()){
  const used=new Set((subj?.sessions||[]).map(x=>x.name));
  if(!used.has(base))return base;
  let i=2;
  while(used.has(`${base} (${i})`))i++;
  return `${base} (${i})`;
}

export function markSessionExported(via='',count=null,ses=sub()){
  if(!ses)return;
  ses.exported={
    at:new Date().toISOString(),
    via:String(via||''),
    count:Number.isFinite(count)?count:(ses.cards||[]).filter(c=>c.on).length
  };
  save();
}

export function clearSessionExported(ses=sub()){
  if(!ses)return;
  ses.exported=null;
  save();
}

let activeCard=null;
export const getActiveCard=()=>activeCard;
export const setActiveCard=c=>{activeCard=c};
// Toast notifications
let toastTimer=null;
export function toast(msg,kind=''){
  const el=$('#toast');
  el.textContent=msg;
  el.className='toast show'+(kind?' '+kind:'');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>el.classList.remove('show'),4800);
}
$('#toast').onclick=()=>$('#toast').classList.remove('show');
