// Line 1: add markSessionExported
import { $, h, S, save, sub, currentDeck, markSessionExported, toast } from './state.js';
import { get } from './storage.js';
import { buildCardSides, selectedCards, arrayBufferToBase64 } from './export.js';

let onUpdate=()=>{};

// AnkiConnect runtime state & helpers (strictly optional)
export const AC={
  connected:false,
  connecting:false,
  error:'',
  decks:[],
  models:[],
  fieldsByModel:{},
  deckCache:{}, // deckName -> { fronts:Set, pairs:Set, count:number, exists:boolean, syncing:boolean, error:string, syncedAt:number }
  panelOpen:false,
};

function escAnkiQuery(s){return String(s).replace(/\\/g,'\\\\').replace(/"/g,'\\"')}

function normText(html){
  if(!html)return '';
  const d=document.createElement('div');
  d.innerHTML=String(html).replace(/<img\b[^>]*>/gi,' ').replace(/<br\s*\/?>/gi,' ');
  return (d.textContent||'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim().toLowerCase();
}

export async function acCall(action,params={},timeoutMs=8000){
  const ctrl=new AbortController();
  const timer=setTimeout(()=>ctrl.abort(),timeoutMs);
  const body={action,version:6,params};
  if(S.anki.apiKey&&S.anki.apiKey.trim())body.key=S.anki.apiKey.trim();
  try{
    const res=await fetch(S.anki.url.trim(),{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body),
      signal:ctrl.signal
    });
    if(!res.ok)throw new Error('HTTP '+res.status);
    const data=await res.json();
    if(data&&data.error)throw new Error(data.error);
    return data?data.result:null;
  }catch(err){
    if(err&&err.name==='AbortError')throw new Error('Timed out reaching AnkiConnect');
    throw err;
  }finally{
    clearTimeout(timer);
  }
}

export function updateDeckDatalist(){
  const dl=$('#anki-deck-list');
  dl.innerHTML=AC.decks.map(d=>`<option value="${h(d)}"></option>`).join('');
}

export function populateFieldSelects(fields){
  const ff=$('#ac-front'),bf=$('#ac-back');
  ff.innerHTML=fields.map(f=>`<option value="${h(f)}">${h(f)}</option>`).join('');
  bf.innerHTML=fields.map(f=>`<option value="${h(f)}">${h(f)}</option>`).join('');
  if(!fields.includes(S.anki.frontField)){
    S.anki.frontField=fields.find(f=>/^(front|vorderseite|text)$/i.test(f))||fields[0]||'';
  }
  if(!fields.includes(S.anki.backField)||S.anki.backField===S.anki.frontField){
    S.anki.backField=fields.find(f=>f!==S.anki.frontField&&/^(back|rückseite|rueckseite|back extra)$/i.test(f))||fields.find(f=>f!==S.anki.frontField)||fields[0]||'';
  }
  ff.value=S.anki.frontField;
  bf.value=S.anki.backField;
  save();
}

export async function ensureModelFields(modelName){
  if(!modelName||!AC.connected)return[];
  if(!AC.fieldsByModel[modelName]){
    AC.fieldsByModel[modelName]=await acCall('modelFieldNames',{modelName})||[];
  }
  populateFieldSelects(AC.fieldsByModel[modelName]);
  return AC.fieldsByModel[modelName];
}

export function renderAnkiUI(){
  const dot=$('#anki-dot'),lbl=$('#anki-btn-lbl'),st=$('#ac-status');
  $('#ac-en').checked=!!S.anki.enabled;
  if(document.activeElement!==$('#ac-url'))$('#ac-url').value=S.anki.url;
  if(document.activeElement!==$('#ac-key'))$('#ac-key').value=S.anki.apiKey;
  $('#ac-skip').checked=!!S.anki.skipExisting;
  $('#anki-menu').open=AC.panelOpen;
  $('#anki-panel').classList.toggle('open',AC.panelOpen);

  if(!S.anki.enabled){
    dot.className='dot';
    lbl.textContent='AnkiConnect: Off';
    st.textContent='Off — .apkg and .txt exports still work normally.';
    $('#ac-map-row').style.display='none';
    $('#ac-sync').disabled=true;
  }else if(AC.connecting){
    dot.className='dot warn';
    lbl.textContent='AnkiConnect: Connecting…';
    st.textContent='Connecting to '+S.anki.url+'…';
    $('#ac-sync').disabled=true;
  }else if(AC.connected){
    dot.className='dot ok';
    lbl.textContent='AnkiConnect: Connected';
    const cur=currentDeck(),cache=AC.deckCache[cur];
    const deckInfo=cache&&cache.syncedAt?(cache.exists?` · "${cur}" has ${cache.count} note${cache.count===1?'':'s'}`:` · "${cur}" will be created on export`):'';
    st.textContent=`Connected · ${AC.decks.length} decks · ${AC.models.length} note types${deckInfo}`;
    $('#ac-map-row').style.display='flex';
    $('#ac-sync').disabled=false;
    const ms=$('#ac-model');
    if(ms.options.length!==AC.models.length||[...ms.options].some((o,i)=>o.value!==AC.models[i])){
      ms.innerHTML=AC.models.map(m=>`<option value="${h(m)}">${h(m)}</option>`).join('');
    }
    ms.value=S.anki.model;
  }else{
    dot.className='dot err';
    lbl.textContent='AnkiConnect: Disconnected';
    st.textContent='Could not connect'+(AC.error?' ('+AC.error+')':'')+'. Is Anki running with AnkiConnect enabled?';
    $('#ac-map-row').style.display='none';
    $('#ac-sync').disabled=true;
  }

  // Toggle optional toolbar buttons cleanly
  const connected=!!(S.anki.enabled&&AC.connected);
  $('#sendanki').style.display=S.anki.enabled?'':'none';
  $('#download-menu').style.display='';
  $('#download-menu').open=!connected;
  $('#download-menu').classList.toggle('download-menu-open',!connected);
  $('#dltxt').style.display='';
  if(connected){
    $('#sendanki').classList.add('p');
    $('#dlapkg').classList.remove('p');
  }else{
    $('#sendanki').classList.remove('p');
    $('#dlapkg').classList.add('p');
  }
  updateDeckMeta();
  onUpdate();
}

export async function connectAnki({silent=false}={}){
  if(!S.anki.enabled){AC.connected=false;AC.error='';renderAnkiUI();return false}
  AC.connecting=true;AC.error='';renderAnkiUI();
  try{
    await acCall('version',{},4500);
    const [decks,models]=await Promise.all([acCall('deckNames'),acCall('modelNames')]);
    AC.decks=(decks||[]).slice().sort((a,b)=>a.localeCompare(b,undefined,{sensitivity:'base'}));
    AC.models=(models||[]).slice();
    AC.fieldsByModel={};
    if(!AC.models.includes(S.anki.model)){
      S.anki.model=AC.models.find(m=>/^(basic|einfach)$/i.test(m))||AC.models[0]||'';
      save();
    }
    AC.connected=true;
    AC.connecting=false;
    updateDeckDatalist();
    if(S.anki.model)await ensureModelFields(S.anki.model);
    renderAnkiUI();
    await syncDeck(currentDeck(),true);
    if(!silent)toast(`Connected to AnkiConnect (${AC.decks.length} decks).`,'ok');
    return true;
  }catch(err){
    AC.connected=false;
    AC.connecting=false;
    AC.error=err&&err.message?err.message:'Connection failed';
    renderAnkiUI();
    refreshAllCardIndicators();
    if(!silent)toast('AnkiConnect connection failed: '+AC.error,'err');
    return false;
  }
}

export async function syncDeck(deckName,force=false){
  if(!S.anki.enabled||!AC.connected||!deckName)return;
  const prev=AC.deckCache[deckName];
  if(prev&&prev.syncing&&!force)return;
  if(!force&&prev&&prev.syncedAt&&Date.now()-prev.syncedAt<15000)return;
  const entry=prev||{fronts:new Set(),pairs:new Set(),count:0,exists:false,syncedAt:0,error:''};
  entry.syncing=true;entry.error='';
  AC.deckCache[deckName]=entry;
  try{
    const qStr=`deck:"${escAnkiQuery(deckName)}" -deck:"${escAnkiQuery(deckName)}::*"`;
    const noteIds=await acCall('findNotes',{query:qStr},10000)||[];
    const fronts=new Set(),pairs=new Set();
    for(let i=0;i<noteIds.length;i+=300){
      const chunk=noteIds.slice(i,i+300);
      const infos=await acCall('notesInfo',{notes:chunk},15000)||[];
      for(const n of infos){
        if(!n||!n.fields)continue;
        const entries=Object.entries(n.fields).sort((a,b)=>(a[1].order??99)-(b[1].order??99));
        if(!entries.length)continue;
        const fVal=(S.anki.frontField&&n.fields[S.anki.frontField]?n.fields[S.anki.frontField].value:entries[0][1].value)||'';
        const bVal=(S.anki.backField&&n.fields[S.anki.backField]?n.fields[S.anki.backField].value:(entries[1]?entries[1][1].value:''))||'';
        const nf=normText(fVal);
        if(nf){
          fronts.add(nf);
          pairs.add(nf+'\x1f'+normText(bVal));
        }
      }
    }
    AC.deckCache[deckName]={
      fronts,pairs,
      count:noteIds.length,
      exists:AC.decks.includes(deckName)||noteIds.length>0,
      syncing:false,error:'',syncedAt:Date.now()
    };
  }catch(err){
    AC.deckCache[deckName]={...entry,syncing:false,error:err&&err.message?err.message:'Sync failed'};
  }
  renderAnkiUI();
  refreshAllCardIndicators();
}

export function cardAnkiStatus(c,deckName=currentDeck()){
  if(!S.anki.enabled||!AC.connected)return null;
  const cache=AC.deckCache[deckName];
  if(!cache||!cache.syncedAt||cache.error)return null;
  // Compare the same rendered fields that are sent to Anki. In particular,
  // the back may include extra context and attached images that are not part
  // of c.back itself. normText removes image tags and harmless HTML formatting.
  const sides=buildCardSides(c);
  const nf=normText(sides.front);
  if(!nf)return null;
  const nb=normText(sides.back);
  if(cache.pairs.has(nf+'\x1f'+nb))return 'exact';
  if(cache.fronts.has(nf))return 'front';
  return 'new';
}

export function updateCardIndicator(cardNode,c){
  const badge=cardNode.querySelector('.anki-ind');
  if(!badge)return;
  const deck=currentDeck();
  const st=cardAnkiStatus(c,deck);
  cardNode.classList.toggle('in-anki',st==='exact');
  cardNode.classList.toggle('in-anki-front',st==='front');
  if(st==='exact'){
    badge.style.display='';
    badge.className='badge anki-ind in';
    badge.textContent='✓ In Anki';
    badge.title=`Already in deck "${deck}"`;
  }else if(st==='front'){
    badge.style.display='';
    badge.className='badge anki-ind in-front';
    badge.textContent='≈ In Anki (front)';
    badge.title=`Same front text already exists in deck "${deck}" (back differs)`;
  }else if(st==='new'){
    badge.style.display='';
    badge.className='badge anki-ind new';
    badge.textContent='New';
    badge.title=`Not currently in deck "${deck}"`;
  }else{
    badge.style.display='none';
  }
}

export function refreshAllCardIndicators(){
  const s=sub(),byId=new Map(s.cards.map(c=>[c.id,c]));
  document.querySelectorAll('#rev .card[data-cid]').forEach(el=>{
    const c=byId.get(el.dataset.cid);
    if(c)updateCardIndicator(el,c);
  });
}

export function updateDeckMeta(){
  const el=$('#deck-meta');if(!el)return;
  const deck=currentDeck();
  const sharing=S.subs.filter(x=>(x.deck||x.name||'').trim()===deck).length;
  const parts=[];
  if(sharing>1)parts.push(`Shared by ${sharing} subjects (same deck)`);
  if(S.anki.enabled&&AC.connected){
    const cache=AC.deckCache[deck];
    if(cache&&cache.syncing)parts.push('Syncing deck…');
    else if(cache&&cache.error)parts.push('Sync error: '+cache.error);
    else if(cache&&cache.syncedAt){
      parts.push(cache.exists?`In Anki: ${cache.count} note${cache.count===1?'':'s'}`:'New Anki deck (created on send)');
    }
  }else{
    parts.push('Use :: for subdecks (e.g. Uni::Math)');
  }
  el.textContent=parts.join(' · ');
}

export function initAnkiListeners({onUpdate:updateFn}){
  onUpdate=updateFn;
  $('#ac-origin').textContent=location.origin&&location.origin!=='null'?location.origin:'*';

  // AnkiConnect panel event listeners
  $('#anki-menu').addEventListener('toggle',e=>{AC.panelOpen=e.currentTarget.open});
  $('#ac-en').onchange=async e=>{
    S.anki.enabled=e.target.checked;
    save();
    if(S.anki.enabled)await connectAnki();
    else{AC.connected=false;AC.error='';renderAnkiUI();refreshAllCardIndicators()}
  };
  $('#ac-url').onchange=e=>{S.anki.url=e.target.value.trim()||'http://127.0.0.1:8765';save()};
  $('#ac-key').onchange=e=>{S.anki.apiKey=e.target.value.trim();save()};
  $('#ac-skip').onchange=e=>{S.anki.skipExisting=e.target.checked;save();onUpdate()};
  $('#ac-connect').onclick=async()=>{
    S.anki.url=$('#ac-url').value.trim()||'http://127.0.0.1:8765';
    S.anki.apiKey=$('#ac-key').value.trim();
    if(!S.anki.enabled)S.anki.enabled=true;
    save();
    await connectAnki();
  };
  $('#ac-sync').onclick=async()=>{await syncDeck(currentDeck(),true);toast(`Synced "${currentDeck()}".`,'ok')};
  $('#ac-model').onchange=async e=>{
    S.anki.model=e.target.value;save();
    await ensureModelFields(S.anki.model);
    await syncDeck(currentDeck(),true);
  };
  $('#ac-front').onchange=async e=>{S.anki.frontField=e.target.value;save();await syncDeck(currentDeck(),true)};
  $('#ac-back').onchange=async e=>{S.anki.backField=e.target.value;save();await syncDeck(currentDeck(),true)};

  // Smooth direct export via AnkiConnect
  $('#sendanki').onclick=async()=>{
    if(!S.anki.enabled||!AC.connected){
      AC.panelOpen=true;renderAnkiUI();
      toast('Connect AnkiConnect first, or use Download .apkg / .txt.','warn');
      return;
    }
    // Inside $('#sendanki').onclick, right before `const sel=selectedCards();`
    const ses=sub();
    const sel=selectedCards();if(!sel.length)return;
    const deckName=currentDeck();
    const modelName=S.anki.model;
    const frontField=S.anki.frontField;
    const backField=S.anki.backField;
    if(!modelName||!frontField||!backField||frontField===backField){
      AC.panelOpen=true;renderAnkiUI();
      toast('Check note type and Front/Back field mapping in AnkiConnect settings.','err');
      return;
    }

    const btn=$('#sendanki');
    btn.dataset.busy='1';btn.disabled=true;btn.textContent='Sending…';
    try{
      await syncDeck(deckName,true);
      const seenBatch=new Set();
      const toAdd=[];
      let skippedExisting=0,skippedEmpty=0;

      for(const c of sel){
        const nf=normText(c.front);
        const hasFrontImg=(c.imgs||[]).some(im=>im.side==='front');
        if(!nf&&!hasFrontImg){skippedEmpty++;continue}
        if(S.anki.skipExisting){
          const st=cardAnkiStatus(c,deckName);
          if(st==='exact'||st==='front'||(nf&&seenBatch.has(nf))){skippedExisting++;continue}
        }
        if(nf)seenBatch.add(nf);
        toAdd.push(c);
      }

      if(!toAdd.length){
        const msg=skippedExisting?`All ${skippedExisting} selected card(s) are already in "${deckName}".`:'No valid cards to send.';
        toast(msg,'warn');
        return;
      }

      await acCall('createDeck',{deck:deckName});
      if(!AC.decks.includes(deckName)){
        AC.decks.push(deckName);
        AC.decks.sort((a,b)=>a.localeCompare(b,undefined,{sensitivity:'base'}));
        updateDeckDatalist();
      }

      // Upload media only for cards being sent
      const uploaded=new Set();
      for(const c of toAdd){
        for(const im of (c.imgs||[])){
          if(uploaded.has(im.name))continue;
          const rec=await get('img_'+im.id);
          if(rec&&rec.buf){
            await acCall('storeMediaFile',{filename:im.name,data:arrayBufferToBase64(rec.buf)},20000);
            uploaded.add(im.name);
          }
        }
      }

      const notes=toAdd.map(c=>{
        const {front,back}=buildCardSides(c);
        const tag=(c.tag||'').trim().replace(/\s+/g,'-');
        return{
          deckName,modelName,
          fields:{[frontField]:front,[backField]:back},
          tags:tag?[tag]:[],
          options:{
            allowDuplicate:!S.anki.skipExisting,
            duplicateScope:'deck',
            duplicateScopeOptions:{deckName,checkChildren:false,checkAllModels:true}
          }
        };
      });

      // Double-check with AnkiConnect's own duplicate checker
      let addable=notes;
      if(S.anki.skipExisting){
        try{
          const flags=await acCall('canAddNotes',{notes},15000);
          if(Array.isArray(flags)&&flags.length===notes.length){
            addable=notes.filter((_,i)=>{
              if(!flags[i]){skippedExisting++;return false}
              return true;
            });
          }
        }catch(e){}
      }

      let added=0,failed=0,lastErr='';
      if(addable.length){
        try{
          const res=await acCall('addNotes',{notes:addable},20000);
          if(Array.isArray(res)){
            res.forEach(id=>{if(id!=null)added++;else failed++});
          }
        }catch(batchErr){
          // Fallback per note so one duplicate/error doesn't abort the batch
          for(const note of addable){
            try{
              const id=await acCall('addNote',{note},10000);
              if(id!=null)added++;else failed++;
            }catch(e){
              const msg=String(e&&e.message||'');
              if(/duplicate/i.test(msg))skippedExisting++;
              else{failed++;lastErr=msg}
            }
          }
        }
      }
      if(added>0)markSessionExported('anki',added,ses);
      await syncDeck(deckName,true);
      const details=[];
      if(skippedExisting)details.push(`${skippedExisting} skipped (already in deck)`);
      if(skippedEmpty)details.push(`${skippedEmpty} empty`);
      if(failed)details.push(`${failed} failed${lastErr?': '+lastErr:''}`);
      toast(`Added ${added} card${added===1?'':'s'} to "${deckName}"`+(details.length?' · '+details.join(', '):'')+'.',failed?'warn':'ok');
    }catch(err){
      toast('Send to Anki failed: '+(err&&err.message?err.message:err),'err');
    }finally{
      btn.dataset.busy='0';
      onUpdate();
    }
  };
}
