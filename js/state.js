import { PROMPT, defaultPromptCfg, normalizePromptCfg, buildBasePrompt } from './prompt.js';

export const $=s=>document.querySelector(s),uid=()=>Math.random().toString(36).slice(2,9);
export const h=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
export const todayStr=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
export function save2(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}

export let S;try{S=JSON.parse(localStorage.ankipick)}catch(e){}
if(!S||!S.subs||!S.subs.length)S={subs:[{id:uid(),name:'Subject 1',deck:'Subject 1',files:[],size:25,overlap:3,customBreaks:false,breaks:[],promptCfg:defaultPromptCfg(),cards:[]}]};
S.subs.forEach(s=>{
  if(typeof s.deck!=='string'||!s.deck.trim())s.deck=s.name||'Subject';
  if(!Array.isArray(s.files))s.files=[];
  if(!Array.isArray(s.cards))s.cards=[];
  const sz=parseInt(s.size,10);
  s.size=Number.isFinite(sz)?Math.max(5,Math.min(80,sz)):25;
  const ov=parseInt(s.overlap,10);
  s.overlap=Number.isFinite(ov)&&ov>=0?ov:3;
  if(typeof s.customBreaks!=='boolean')s.customBreaks=false;
  if(!Array.isArray(s.breaks))s.breaks=[];
  s.promptCfg=normalizePromptCfg(s.promptCfg);
});
if(!S.cur||!S.subs.some(s=>s.id===S.cur))S.cur=S.subs[0].id;
if(!S.anki||typeof S.anki!=='object')S.anki={enabled:false,url:'http://127.0.0.1:8765',apiKey:'',model:'',frontField:'',backField:'',skipExisting:true};
if(typeof S.anki.url!=='string'||!S.anki.url.trim())S.anki.url='http://127.0.0.1:8765';
if(typeof S.anki.apiKey!=='string')S.anki.apiKey='';
if(typeof S.anki.skipExisting!=='boolean')S.anki.skipExisting=true;
if(S.prompt&&S.prompt.includes('|||'))S.prompt='';

export const save=()=>{try{localStorage.ankipick=JSON.stringify(S)}catch(e){}};
export const sub=()=>S.subs.find(s=>s.id===S.cur);
export const currentDeck=()=>{const s=sub();return (s.deck||s.name||'Slides Deck').trim()||'Slides Deck'};
export const P=(s=sub())=>S.prompt||buildBasePrompt(s?.promptCfg);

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