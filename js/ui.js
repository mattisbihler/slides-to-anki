import { PROMPT } from './prompt.js';
import { $, uid, h, todayStr, S, save, sub, currentDeck, P, getActiveCard, setActiveCard } from './state.js';
import { sanitizeHtml, cardPages, formatSlideRange, batches, cnt, parse } from './cards.js';
import { docs, put, del, openPdf, renderPageToCanvas, io, thumbIo, imgUrls, getImgUrl, addImageToCard, removeCardImages, pdfPart } from './storage.js';
import { AC, cardAnkiStatus, updateCardIndicator, refreshAllCardIndicators, updateDeckMeta, renderAnkiUI, syncDeck } from './ankiconnect.js';

function updateTabs(){
  const deckCounts={};
  S.subs.forEach(s=>{const d=(s.deck||s.name||'').trim();deckCounts[d]=(deckCounts[d]||0)+1});
  $('#tabs').innerHTML=S.subs.map(s=>{
    const d=(s.deck||s.name||'').trim();
    const shared=deckCounts[d]>1;
    const tip=`Anki deck: ${d}${shared?` (${deckCounts[d]} tabs share this deck)`:''}`;
    const showDeck=d&&d!==s.name;
    return `<button class="tab${s.id===S.cur?' on':''}" data-t="${s.id}" title="${h(tip)}">${h(s.name)}${showDeck?` <span class="tab-sub">(${h(d.split('::').pop())})</span>`:(shared?` <span class="tab-sub">•</span>`:'')}</button>`;
  }).join('');
}

function openModal(el,caption=''){
  const body=$('#modal-body');body.innerHTML='';body.append(el);
  $('#modal-cap').textContent=caption;
  $('#modal').classList.add('open');
}

// New subject / session modal (supports choosing an existing Anki deck and duplicating for another day)
function updateNewSubHint(){
  const deck=$('#ns-deck').value.trim();
  const existing=deck?S.subs.filter(x=>(x.deck||x.name||'').trim()===deck):[];
  const hint=$('#ns-shared-hint');
  if(existing.length){
    hint.style.display='block';
    hint.textContent=`"${deck}" is already used by ${existing.map(x=>'"'+x.name+'"').join(', ')}. Creating this adds a separate tab for the same deck so you can add cards on another day without duplicating them in Anki.`;
    $('#ns-name').placeholder=`${deck} · ${todayStr()}`;
  }else{
    hint.style.display='none';
    $('#ns-name').placeholder=deck||'Defaults to deck name';
  }
}

function uniqueTabName(base){
  const used=new Set(S.subs.map(s=>s.name));
  if(!used.has(base))return base;
  let candidate=`${base} · ${todayStr()}`;
  if(!used.has(candidate))return candidate;
  let i=2;
  while(used.has(`${candidate} (${i})`))i++;
  return `${candidate} (${i})`;
}

function openNewSubModal(prefillDeck='',prefillName=''){
  const pick=$('#ns-deck-pick'),deckIn=$('#ns-deck'),nameIn=$('#ns-name'),hint=$('#ns-deck-hint');
  if(S.anki.enabled&&AC.connected&&AC.decks.length){
    pick.style.display='';
    pick.innerHTML=`<option value="__new__">+ Create / type new deck name…</option>`+AC.decks.map(d=>`<option value="${h(d)}">${h(d)}</option>`).join('');
    hint.textContent='(pick from Anki or type a new one)';
    const initial=prefillDeck||'';
    pick.value=AC.decks.includes(initial)?initial:'__new__';
    deckIn.value=initial;
  }else{
    pick.style.display='none';
    hint.textContent=S.anki.enabled?'(connect AnkiConnect for dropdown)':'(optional: enable AnkiConnect in top bar to pick existing decks)';
    deckIn.value=prefillDeck;
  }
  nameIn.value=prefillName;
  updateNewSubHint();
  $('#ns-modal').classList.add('open');
  setTimeout(()=>{if(prefillDeck&&!prefillName)nameIn.focus();else deckIn.focus();deckIn.select&&!prefillDeck&&deckIn.select()},20);
}

const submitNewSub=()=>{
  const rawDeck=$('#ns-deck').value.trim();
  const rawName=$('#ns-name').value.trim();
  const deck=rawDeck||rawName||('Subject '+(S.subs.length+1));
  const name=rawName||uniqueTabName(deck);
  const s={id:uid(),name,deck,files:[],size:25,cards:[]};
  S.subs.push(s);S.cur=s.id;save();
  $('#ns-modal').classList.remove('open');
  render();
  if(S.anki.enabled&&AC.connected)syncDeck(deck);
};

export function render(){
  updateTabs();
  const s=sub(),bs=batches(s);
  $('#setup').innerHTML=`
  <div class="bar">
    <label class="fld-lbl"><span class="mut">Tab</span> <input type="text" id="nm" value="${h(s.name)}" title="Tab label for this session"></label>
    <label class="fld-lbl"><span class="mut">Anki deck</span> <input type="text" id="dk" list="anki-deck-list" value="${h(s.deck)}" placeholder="e.g. Uni::Math" title="Target Anki deck (use :: for subdecks)"></label>
    <button type="button" id="dupday" title="Add another session tab for this same Anki deck (e.g. another day)">+ New day</button>
    <button type="button" id="delsub">Delete tab</button>
    <span id="deck-meta" class="mut"></span>
  </div>
  <details open><summary>1 · Upload slides</summary>
    <p><label class="btn p" for="up">Add PDF(s)</label><input id="up" type="file" accept="application/pdf" multiple hidden> <span id="ups" class="mut"></span></p>
    ${s.files.map(f=>`<div class="fl">${h(f.name)} <span class="mut">· ${f.pages} slides</span> <button data-rm="${f.id}">✕</button></div>`).join('')}
    <p class="mut">Slides per batch <input type="number" id="sz" min="5" max="80" value="${s.size}" style="width:70px"> (20–30 works well)</p>
  </details>
  <details open><summary>2 · Batches</summary>
    <p class="mut">For each batch: copy the prompt, download the PDF, give both to your chatbot, then paste its answer into the box.</p>
    <details><summary>Prompt (editable)</summary><textarea id="pr" style="width:100%;height:190px;font-size:12px;margin-top:8px">${h(P())}</textarea> <button id="rp">Reset prompt</button></details>
    ${bs.map((b,i)=>`<div class="bt" data-i="${i}"><b>${h(b.f.name)} · ${b.from}–${b.to}</b><button class="p" data-a="both">Prompt + PDF</button><button data-a="cp">Prompt</button><button data-a="pdf">PDF</button><textarea placeholder="Paste JSON answer here"></textarea><span class="st">${cnt(s,b.k)}</span></div>`).join('')||'<p class="mut">Add a PDF first.</p>'}
  </details>`;
  renderAnkiUI();
  review();
  if(S.anki.enabled&&AC.connected)syncDeck(currentDeck());
}

function cardEl(c){
  const pages=cardPages(c),isMulti=pages.length>1;
  const d=document.createElement('div');d.className='card'+(c.on?' on':'');d.tabIndex=0;d.dataset.cid=c.id;
  d.innerHTML=`
    <input type="checkbox">
    <div class="tx">
      <div class="ctop">
        <span class="badge${isMulti?' multi':''}">${formatSlideRange(pages)}</span>
        <span class="badge anki-ind" style="display:none"></span>
        <div class="ctools">
          <button type="button" data-fmt="bold" title="Bold (Ctrl+B)"><b>B</b></button>
          <button type="button" data-fmt="italic" title="Italic (Ctrl+I)"><i>I</i></button>
          <button type="button" data-fmt="insertUnorderedList" title="Bullet list">• List</button>
          <label class="btn" title="Attach screenshot image">📷 Img<input type="file" accept="image/*" multiple hidden></label>
          <button type="button" data-delcard="1" title="Delete card">✕</button>
        </div>
      </div>
      <div class="f" contenteditable="true" data-ph="Front"></div>
      <div class="b" contenteditable="true" data-ph="Back"></div>
      <div class="imgs"></div>
      ${isMulti?`<div class="ms-strip">${pages.map(p=>`<div class="ms-thumb" data-f="${c.fid}" data-p="${p}" title="View slide ${p}"><canvas></canvas><span>${p}</span></div>`).join('')}</div>`:''}
      <div class="t"></div>
    </div>`;

  const k=d.querySelector('input[type=checkbox]'),f=d.querySelector('.f'),b=d.querySelector('.b'),imgsBox=d.querySelector('.imgs');
  f.innerHTML=sanitizeHtml(c.front);
  b.innerHTML=sanitizeHtml(c.back);
  d.querySelector('.t').textContent=c.tag||'';
  k.checked=!!c.on;
  updateCardIndicator(d,c);

  const setActive=()=>{setActiveCard(c)};
  d.addEventListener('focusin',setActive);
  d.addEventListener('mouseenter',setActive);

  k.onchange=()=>{c.on=k.checked;d.classList.toggle('on',c.on);save();upd()};
  f.oninput=()=>{c.front=sanitizeHtml(f.innerHTML);save();updateCardIndicator(d,c);upd()};
  b.oninput=()=>{c.back=sanitizeHtml(b.innerHTML);save();updateCardIndicator(d,c);upd()};

  d.querySelectorAll('[data-fmt]').forEach(btn=>{
    btn.onmousedown=e=>{e.preventDefault();document.execCommand(btn.dataset.fmt,false,null);c.front=sanitizeHtml(f.innerHTML);c.back=sanitizeHtml(b.innerHTML);save();updateCardIndicator(d,c);upd()};
  });

  d.querySelector('[data-delcard]').onclick=()=>{
    removeCardImages(c);
    const s=sub();s.cards=s.cards.filter(x=>x.id!==c.id);
    save();review();
  };

  // File upload & drag/drop for screenshots
  d.querySelector('input[type=file]').onchange=async e=>{
    for(const file of e.target.files){if(file.type.startsWith('image/'))await addImageToCard(c,file,'back')}
    review();
  };
  d.ondragover=e=>{if([...e.dataTransfer.types].includes('Files')){e.preventDefault();d.classList.add('drag')}};
  d.ondragleave=()=>d.classList.remove('drag');
  d.ondrop=async e=>{
    d.classList.remove('drag');
    const files=[...(e.dataTransfer?.files||[])].filter(x=>x.type.startsWith('image/'));
    if(!files.length)return;
    e.preventDefault();
    for(const file of files)await addImageToCard(c,file,'back');
    review();
  };

  // Render attached screenshots
  (c.imgs||[]).forEach(async im=>{
    const url=await getImgUrl(im.id);if(!url)return;
    const item=document.createElement('div');item.className='img-item';
    item.innerHTML=`<img src="${url}" alt="Screenshot"><div class="img-bar"><button type="button" data-side="1" title="Switch Front / Back">${im.side==='front'?'Front':'Back'}</button><button type="button" data-rmimg="1" title="Remove image">✕</button></div>`;
    item.querySelector('img').onclick=()=>{const big=document.createElement('img');big.src=url;openModal(big,im.side==='front'?'Attached to Front':'Attached to Back')};
    item.querySelector('[data-side]').onclick=()=>{im.side=im.side==='front'?'back':'front';save();review()};
    item.querySelector('[data-rmimg]').onclick=()=>{
      del('img_'+im.id);if(imgUrls[im.id]){URL.revokeObjectURL(imgUrls[im.id]);delete imgUrls[im.id]}
      c.imgs=c.imgs.filter(x=>x.id!==im.id);save();review();
    };
    imgsBox.append(item);
  });

  // Multi-slide mini previews + lightbox zoom
  d.querySelectorAll('.ms-thumb').forEach(th=>{
    thumbIo.observe(th);
    th.onclick=async()=>{
      const cv=document.createElement('canvas');
      await renderPageToCanvas(th.dataset.f,+th.dataset.p,cv,1100);
      openModal(cv,'Slide '+th.dataset.p);
    };
  });

  return d;
}

function addManualCard(fid,page){
  const s=sub();
  const c={id:uid(),k:'manual',fid,page,pages:[page],front:'<b>Question</b>',back:'Answer',tag:currentDeck().toLowerCase().replace(/[^a-z0-9:]+/g,'-'),on:true,imgs:[]};
  s.cards.push(c);save();review();
}

function startSlideCrop(slEl,fid,page){
  const cv=slEl.querySelector('canvas'),box=slEl.querySelector('.crop-box');
  slEl.classList.add('cropping');
  let sx=0,sy=0,dragging=false;
  const onDown=e=>{
    if(e.button!==0)return;
    const r=cv.getBoundingClientRect();
    sx=Math.max(0,Math.min(e.clientX-r.left,r.width));
    sy=Math.max(0,Math.min(e.clientY-r.top,r.height));
    dragging=true;
    box.style.display='block';box.style.left=sx+'px';box.style.top=sy+'px';box.style.width='0px';box.style.height='0px';
  };
  const onMove=e=>{
    if(!dragging)return;
    const r=cv.getBoundingClientRect();
    const cx=Math.max(0,Math.min(e.clientX-r.left,r.width));
    const cy=Math.max(0,Math.min(e.clientY-r.top,r.height));
    box.style.left=Math.min(sx,cx)+'px';box.style.top=Math.min(sy,cy)+'px';
    box.style.width=Math.abs(cx-sx)+'px';box.style.height=Math.abs(cy-sy)+'px';
  };
  const cleanup=()=>{
    slEl.classList.remove('cropping');box.style.display='none';
    cv.removeEventListener('mousedown',onDown);window.removeEventListener('mousemove',onMove);window.removeEventListener('mouseup',onUp);
  };
  const onUp=async e=>{
    if(!dragging){cleanup();return}
    dragging=false;
    const r=cv.getBoundingClientRect();
    const cx=Math.max(0,Math.min(e.clientX-r.left,r.width));
    const cy=Math.max(0,Math.min(e.clientY-r.top,r.height));
    const x=Math.min(sx,cx),y=Math.min(sy,cy),w=Math.abs(cx-sx),h2=Math.abs(cy-sy);
    cleanup();
    if(w<12||h2<12)return;
    const scaleX=cv.width/r.width,scaleY=cv.height/r.height;
    const out=document.createElement('canvas');
    out.width=Math.round(w*scaleX);out.height=Math.round(h2*scaleY);
    out.getContext('2d').drawImage(cv,x*scaleX,y*scaleY,out.width,out.height,0,0,out.width,out.height);
    const blob=await new Promise(res=>out.toBlob(res,'image/png'));
    if(!blob)return;
    const s=sub();
    const activeCard=getActiveCard();
    let target=(activeCard&&activeCard.fid===fid)?activeCard:s.cards.find(c=>c.fid===fid&&cardPages(c)[0]===page);
    if(!target){
      target={id:uid(),k:'manual',fid,page,pages:[page],front:'<b>Visual / Diagram</b>',back:'Explanation',tag:currentDeck().toLowerCase().replace(/[^a-z0-9:]+/g,'-'),on:true,imgs:[]};
      s.cards.push(target);
    }
    await addImageToCard(target,blob,'back');
    review();
  };
  cv.addEventListener('mousedown',onDown);window.addEventListener('mousemove',onMove);window.addEventListener('mouseup',onUp);
}

function review(){
  const s=sub(),box=$('#rev'),only=$('#only').checked,m={};box.innerHTML='';
  s.cards.forEach(c=>{
    const anchor=cardPages(c)[0];
    (m[c.fid+':'+anchor]=m[c.fid+':'+anchor]||[]).push(c);
  });
  if(!s.files.length){
    box.innerHTML='<p class="mut">Upload a PDF above to start.</p>';
  }else if(!s.cards.length&&only){
    box.innerHTML='<p class="mut">Paste your chatbot’s JSON answer above (or uncheck "only slides with cards" to add manual cards & screenshots).</p>';
  }else{
    s.files.forEach(f=>{
      const hd=document.createElement('h3');hd.textContent=f.name;box.append(hd);
      for(let p=1;p<=f.pages;p++){
        const cs=m[f.id+':'+p]||[];if(only&&!cs.length)continue;
        const r=document.createElement('section');r.className='row';r.dataset.f=f.id;r.dataset.p=p;
        r.innerHTML=`<div class="sl"><canvas></canvas><span class="pn">${p}</span><div class="sl-tools"><button type="button" data-crop="1" title="Drag on slide to snip screenshot onto card">✂️ Snip</button><button type="button" data-addc="1" title="Add custom card for this slide">+ Card</button></div><div class="crop-box"></div></div><div class="cs"></div>`;
        const sl=r.querySelector('.sl'),col=r.querySelector('.cs');
        sl.querySelector('[data-crop]').onclick=()=>startSlideCrop(sl,f.id,p);
        sl.querySelector('[data-addc]').onclick=()=>addManualCard(f.id,p);
        cs.forEach(c=>col.append(cardEl(c)));
        if(!cs.length)col.innerHTML='<span class="mut"><i>No cards for this slide</i></span>';
        box.append(r);io.observe(r);
      }
    });
  }
  upd();
}

export function upd(){
  const s=sub(),sel=s.cards.filter(c=>c.on),n=sel.length;
  const deck=currentDeck();
  const cache=AC.deckCache[deck];
  let cntText=n+' of '+s.cards.length+' selected';
  let newSelCount=n;
  if(S.anki.enabled&&AC.connected&&cache&&cache.syncedAt&&!cache.error){
    const inDeckAll=s.cards.filter(c=>{const st=cardAnkiStatus(c,deck);return st==='exact'||st==='front'}).length;
    const inDeckSel=sel.filter(c=>{const st=cardAnkiStatus(c,deck);return st==='exact'||st==='front'}).length;
    if(inDeckAll)cntText+=` · ${inDeckAll} in Anki`;
    newSelCount=n-inDeckSel;
    const sendBtn=$('#sendanki');
    if(sendBtn.dataset.busy!=='1'){
      sendBtn.textContent=S.anki.skipExisting&&inDeckSel>0?`Send to Anki (${newSelCount} new)`:(n?`Send to Anki (${n})`:'Send to Anki');
      sendBtn.disabled=!n||(S.anki.skipExisting&&newSelCount===0);
    }
    $('#selnew').disabled=s.cards.length===0||inDeckAll===s.cards.length;
  }else{
    const sendBtn=$('#sendanki');
    if(sendBtn.dataset.busy!=='1'){
      sendBtn.textContent='Send to Anki';
      sendBtn.disabled=!S.anki.enabled||!AC.connected||!n;
    }
    $('#selnew').disabled=true;
  }
  $('#cnt').textContent=cntText;
  $('#dlapkg').disabled=$('#dltxt').disabled=!n;
  $('#all').disabled=$('#none').disabled=!s.cards.length;
}

async function copyText(t,btn){
  let ok=false;try{await navigator.clipboard.writeText(t);ok=true}catch(e){}
  if(!ok){const a=document.createElement('textarea');a.value=t;document.body.append(a);a.select();try{ok=document.execCommand('copy')}catch(e){}a.remove()}
  const o=btn.textContent;btn.textContent=ok?'Copied ✓':'Copy failed';setTimeout(()=>btn.textContent=o,1500);
}

export function initUIListeners(){
  document.addEventListener('paste',async e=>{
    const activeCard=getActiveCard();
    if(!activeCard)return;
    const items=[...(e.clipboardData?.items||[])];
    const imgItem=items.find(it=>it.type&&it.type.startsWith('image/'));
    if(!imgItem)return;
    e.preventDefault();
    const blob=imgItem.getAsFile();
    if(!blob)return;
    const inFront=document.activeElement&&document.activeElement.classList.contains('f');
    await addImageToCard(activeCard,blob,inFront?'front':'back');
    review();
  });

  $('#modal-close').onclick=()=>$('#modal').classList.remove('open');
  $('#modal').onclick=e=>{if(e.target.id==='modal')$('#modal').classList.remove('open')};

  $('#ns-deck-pick').onchange=e=>{
    const v=e.target.value;
    if(v!=='__new__')$('#ns-deck').value=v;
    else $('#ns-deck').focus();
    updateNewSubHint();
  };
  $('#ns-deck').oninput=()=>{
    const v=$('#ns-deck').value.trim();
    const pick=$('#ns-deck-pick');
    if(pick.style.display!=='none')pick.value=AC.decks.includes(v)?v:'__new__';
    updateNewSubHint();
  };
  $('#ns-cancel').onclick=()=>$('#ns-modal').classList.remove('open');
  $('#ns-modal').onclick=e=>{if(e.target.id==='ns-modal')$('#ns-modal').classList.remove('open')};
  $('#ns-create').onclick=submitNewSub;
  $('#ns-deck').onkeydown=$('#ns-name').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();submitNewSub()}};
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){
      $('#modal').classList.remove('open');
      $('#ns-modal').classList.remove('open');
    }
  });

  const setupEl=$('#setup');
  let deckSyncTimer=null;
  setupEl.addEventListener('click',async e=>{
    const t=e.target,s=sub();
    if(t.dataset.rm){const f=s.files.find(x=>x.id===t.dataset.rm);if(!f||!confirm('Remove "'+f.name+'" and its cards?'))return;
      s.cards.filter(c=>c.fid===f.id).forEach(removeCardImages);
      s.files=s.files.filter(x=>x!==f);s.cards=s.cards.filter(c=>c.fid!==f.id);delete docs[f.id];del(f.id);save();render()}
    else if(t.id==='rp'){S.prompt='';save();render()}
    else if(t.id==='dupday'){openNewSubModal(currentDeck(),uniqueTabName(currentDeck()))}
    else if(t.id==='delsub'){if(!confirm('Delete tab "'+s.name+'" with its PDFs and cards? (Your Anki deck is untouched.)'))return;
      s.cards.forEach(removeCardImages);
      s.files.forEach(f=>del(f.id));S.subs=S.subs.filter(x=>x!==s);
      if(!S.subs.length)S.subs.push({id:uid(),name:'Subject 1',deck:'Subject 1',files:[],size:25,cards:[]});
      S.cur=S.subs[0].id;save();render()}
    else if(t.dataset.a){const b=batches(s)[+t.closest('.bt').dataset.i];
      const a=t.dataset.a;if(a!=='pdf')copyText(P(),t);if(a!=='cp')pdfPart(b,a==='pdf'?t:{})}
  });
  setupEl.addEventListener('change',async e=>{
    const t=e.target,s=sub();
    if(t.id==='pr'){S.prompt=t.value.trim()===PROMPT.trim()?'':t.value;save()}
    else if(t.id==='nm'){s.name=t.value.trim()||'Subject';save();updateTabs()}
    else if(t.id==='dk'){
      clearTimeout(deckSyncTimer);
      s.deck=t.value.trim()||s.name||'Slides Deck';
      save();updateTabs();updateDeckMeta();refreshAllCardIndicators();upd();
      if(S.anki.enabled&&AC.connected)syncDeck(currentDeck());
    }
    else if(t.id==='sz'){s.size=Math.max(5,Math.min(80,parseInt(t.value)||25));save();render()}
    else if(t.id==='up'){
      $('#ups').textContent='Loading…';
      try{for(const f of t.files){
        const b=await f.arrayBuffer(),id=uid(),d=await openPdf(b);
        await put(id,b);s.files.push({id,name:f.name.replace(/\.pdf$/i,''),pages:d.numPages});
      }}catch(x){$('#ups').textContent='Could not read a PDF.';return}
      save();render();
    }
  });
  setupEl.addEventListener('input',e=>{
    const t=e.target;
    if(t.id==='dk'){
      const s=sub();s.deck=t.value.trim()||s.name||'Slides Deck';
      save();updateTabs();updateDeckMeta();refreshAllCardIndicators();upd();
      clearTimeout(deckSyncTimer);
      if(S.anki.enabled&&AC.connected)deckSyncTimer=setTimeout(()=>syncDeck(currentDeck()),450);
      return;
    }
    if(t.tagName!=='TEXTAREA'||!t.closest('.bt')||t.value.length<10)return;
    const s=sub(),b=batches(s)[+t.closest('.bt').dataset.i],{o,bad}=parse(t.value,b);
    if(!o.length){t.nextElementSibling.textContent='No valid cards found (expected a JSON array)';return}
    s.cards.filter(c=>c.k===b.k).forEach(removeCardImages);
    s.cards=s.cards.filter(c=>c.k!==b.k).concat(o);save();
    t.value='';t.nextElementSibling.textContent='✓ '+o.length+' cards'+(bad?' ('+bad+' skipped)':'');
    review();
  });

  $('#tabs').onclick=e=>{
    const btn=e.target.closest('[data-t]');
    if(btn){S.cur=btn.dataset.t;save();render()}
  };
  $('#addsub').onclick=()=>openNewSubModal('','');
  $('#only').onchange=review;
  const setAll=v=>{sub().cards.forEach(c=>c.on=v);save();review()};
  $('#all').onclick=()=>setAll(true);
  $('#none').onclick=()=>setAll(false);
  $('#selnew').onclick=()=>{
    const deck=currentDeck();
    sub().cards.forEach(c=>{const st=cardAnkiStatus(c,deck);c.on=st!=='exact'&&st!=='front'});
    save();review();
  };
}