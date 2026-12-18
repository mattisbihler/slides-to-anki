import { PROMPT, PROMPT_CARD_TYPES, PROMPT_FOCUS_LEVELS, PROMPT_LENGTHS, PROMPT_QUANTITIES, PROMPT_FRONT_STYLES, defaultPromptCfg, normalizePromptCfg, buildBasePrompt, buildBatchPrompt } from './prompt.js';
import { $, uid, h, todayStr, S, save, subject, sub, createSubject, createSession, uniqueSessionName, markSessionExported, clearSessionExported, currentDeck, P, getActiveCard, setActiveCard, toast } from './state.js';
import { sanitizeHtml, cardPages, cardGlobalPages, formatSlideRange, totalDeckSlides, slideToFilePage, getBatchBreaks, normalizeBreaks, batches, isOverlapCard, cnt, parse, stripHtml } from './cards.js';
import { docs, put, del, openPdf, renderPageToCanvas, io, thumbIo, imgUrls, getImgUrl, addImageToCard, removeCardImages, pdfPart, extractAndCacheFileTexts, getTabTexts, firstNonEmptyLine, removeFileStorage } from './storage.js';
import { AC, cardAnkiStatus, updateCardIndicator, refreshAllCardIndicators, updateDeckMeta, renderAnkiUI, syncDeck } from './ankiconnect.js';

const BATCH_COLORS=['#2f6fed','#1f7a38','#9a5b00','#8250df','#bf3989','#0969da','#1a7f37','#cf222e'];
const batchColor=idx=>BATCH_COLORS[idx%BATCH_COLORS.length];

// Remembers each PDF's slide aspect ratio so rebuilt canvases keep their height (prevents scroll jumps)
const slideRatios={};

// --- MathJax formula rendering & click-to-edit helpers ---
function decodeMathHtml(raw){
  const tmp=document.createElement('div');
  tmp.innerHTML=String(raw||'').replace(/<br\s*\/?>/gi,'\n');
  return tmp.textContent||'';
}

function htmlWithMathNodes(html){
  const clean=sanitizeHtml(html);
  if(!clean)return '';
  return clean.replace(/(<code\b[^>]*>[\s\S]*?<\/code>)|\\\[([\s\S]*?)\\\]|\\\(([\s\S]*?)\\\)/g,(m,code,disp,inl)=>{
    if(code)return code;
    const isDisp=disp!==undefined;
    const tex=decodeMathHtml(isDisp?disp:inl);
    if(!tex.trim())return m;
    const raw=isDisp?`\\[${tex}\\]`:`\\(${tex}\\)`;
    return `<span class="math-node${isDisp?' math-display':''}" contenteditable="false" data-display="${isDisp?1:0}" data-tex="${h(tex)}" title="Click to edit formula">${h(raw)}</span>`;
  });
}

function serializeCardField(el){
  const clone=el.cloneNode(true);
  clone.querySelectorAll('.math-node').forEach(node=>{
    const inp=node.querySelector('input.math-edit,textarea.math-edit');
    let raw;
    if(inp){
      raw=inp.value;
    }else{
      const tex=node.dataset.tex||'';
      raw=node.dataset.display==='1'?`\\[${tex}\\]`:`\\(${tex}\\)`;
    }
    node.replaceWith(document.createTextNode(raw));
  });
  return sanitizeHtml(clone.innerHTML);
}

function hasUnrenderedMath(el){
  const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  let n;
  while(n=w.nextNode()){
    const p=n.parentElement;
    if(p&&p.closest('.math-node,code'))continue;
    if(/\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/.test(n.nodeValue))return true;
  }
  return false;
}

let mjxHooked=false;
function typesetMath(root){
  if(!root)return;
  const run=()=>{
    const nodes=[...root.querySelectorAll('.math-node:not([data-editing="1"]):not(.mjx-done)')];
    if(!nodes.length)return true;
    const mjx=window.MathJax;
    if(mjx&&mjx.startup&&mjx.startup.promise&&mjx.typesetPromise){
      mjx.startup.promise.then(()=>{
        const pending=nodes.filter(n=>n.isConnected&&n.dataset.editing!=='1'&&!n.classList.contains('mjx-done'));
        if(!pending.length)return null;
        return mjx.typesetPromise(pending).then(()=>{
          pending.forEach(n=>n.classList.add('mjx-done'));
        });
      }).catch(()=>{});
      return true;
    }
    return false;
  };
  if(run())return;
  if(!mjxHooked){
    mjxHooked=true;
    const sc=document.getElementById('mathjax-script');
    if(sc){
      sc.addEventListener('load',()=>{
        const rev=$('#rev');
        if(rev)typesetMath(rev);
      },{once:true});
    }
  }
}

function openMathEditor(node,onSync,onDone){
  if(node.dataset.editing==='1')return;
  node.dataset.editing='1';
  node.classList.remove('mjx-done');
  const tex=node.dataset.tex||'';
  const isDisp=node.dataset.display==='1';
  const origRaw=isDisp?`\\[${tex}\\]`:`\\(${tex}\\)`;
  const useArea=isDisp||origRaw.includes('\n')||origRaw.length>60;
  const inp=document.createElement(useArea?'textarea':'input');
  if(!useArea){
    inp.type='text';
    inp.className='math-edit';
  }else{
    inp.className='math-edit math-edit-area';
  }
  inp.value=origRaw;
  const resize=()=>{
    if(!useArea){
      inp.style.width=Math.max(8,inp.value.length+2)+'ch';
    }else{
      inp.style.height='auto';
      inp.style.height=Math.max(44,inp.scrollHeight)+'px';
    }
  };
  node.innerHTML='';
  node.append(inp);
  resize();
  inp.focus();

  let canceled=false;
  inp.addEventListener('click',e=>e.stopPropagation());
  inp.addEventListener('mousedown',e=>e.stopPropagation());
  inp.addEventListener('input',()=>{resize();onSync()});
  inp.addEventListener('keydown',e=>{
    e.stopPropagation();
    if(e.key==='Enter'&&(!useArea||e.ctrlKey||e.metaKey)){
      e.preventDefault();
      inp.blur();
    }else if(e.key==='Escape'){
      e.preventDefault();
      canceled=true;
      inp.value=origRaw;
      onSync();
      inp.blur();
    }
  });
  inp.addEventListener('blur',()=>{
    if(!canceled)onSync();
    onDone();
  });
}

function formatExportTip(exp){
  if(!exp)return '';
  const via=exp.via==='apkg'?'.apkg':exp.via==='txt'?'.txt':exp.via==='anki'?'AnkiConnect':'marked complete';
  const count=Number.isFinite(exp.count)&&exp.count>0?` · ${exp.count} card${exp.count===1?'':'s'}`:'';
  const when=exp.at?` · ${new Date(exp.at).toLocaleString([],{dateStyle:'medium',timeStyle:'short'})}`:'';
  return `Exported (${via}${count}${when})`;
}

function updateTabs(){
  const el=$('#tabs');
  if(!el)return;
  const html=S.subs.map(sj=>{
    const d=(sj.deck||sj.name||'').trim();
    const total=sj.sessions.length;
    const done=sj.sessions.filter(x=>x.exported).length;
    const allDone=total>0&&done===total;
    const tip=`Anki deck: ${d} · ${total} session${total===1?'':'s'}${done?` (${done} exported)`:''}`;
    const badge=total>1||done?` <span class="tab-sub${allDone?' all-done':''}">${done?`${done}/${total} ✓`:total}</span>`:'';
    return `<button class="tab${sj.id===S.cur?' on':''}" data-t="${sj.id}" title="${h(tip)}">${h(sj.name)}${badge}</button>`;
  }).join('');
  if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html}
}

function updateSessionTabs(){
  const el=$('#session-tabs');
  if(!el)return;
  const sj=subject();
  const html=sj.sessions.map(ses=>{
    const isOn=ses.id===sj.curSession;
    const isDone=Boolean(ses.exported);
    const cardCount=ses.cards.length;
    const tipParts=[ses.name];
    if(cardCount)tipParts.push(`${cardCount} card${cardCount===1?'':'s'}`);
    if(isDone)tipParts.push(formatExportTip(ses.exported));
    const chk=isDone?'<span class="ses-chk" aria-hidden="true">✓</span>':'';
    const cntBadge=cardCount?`<span class="stab-cnt">${cardCount}</span>`:'';
    return `<button type="button" class="stab${isOn?' on':''}${isDone?' done':''}" data-s="${ses.id}" title="${h(tipParts.join(' · '))}">${chk}<span class="stab-lbl">${h(ses.name)}</span>${cntBadge}</button>`;
  }).join('');
  if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html}
}

function updateSessionExpBar(){
  const s=sub(),btn=$('#toggle-exp'),info=$('#ses-exp-info');
  if(btn){
    btn.classList.toggle('exp-done-btn',Boolean(s.exported));
    btn.textContent=s.exported?'✓ Exported':'Mark exported';
    btn.title=s.exported?formatExportTip(s.exported)+' — click to unmark':'Manually mark this session as exported/complete';
  }
  if(info){
    info.textContent=s.exported?formatExportTip(s.exported):'';
    info.style.display=s.exported?'':'none';
  }
}


function openModal(el,caption=''){
  const body=$('#modal-body');body.innerHTML='';body.append(el);
  $('#modal-cap').textContent=caption;
  $('#modal').classList.add('open');
}

// New subject modal (if deck already exists, adds a session inside that subject instead of a duplicate tab)
function updateNewSubHint(){
  const deck=$('#ns-deck').value.trim();
  const existing=deck?S.subs.find(x=>(x.deck||x.name||'').trim()===deck):null;
  const hint=$('#ns-shared-hint');
  const nameLbl=$('#ns-name-lbl');
  const createBtn=$('#ns-create');
  if(existing){
    hint.style.display='block';
    hint.textContent=`"${deck}" already has a subject tab ("${existing.name}", ${existing.sessions.length} session${existing.sessions.length===1?'':'s'}). Submitting adds a new session inside it instead of creating a duplicate tab.`;
    if(nameLbl)nameLbl.innerHTML='Session name <span class="mut">(optional — defaults to today’s date)</span>';
    $('#ns-name').placeholder=uniqueSessionName(existing);
    if(createBtn)createBtn.textContent='Add session';
  }else{
    hint.style.display='none';
    if(nameLbl)nameLbl.innerHTML='Subject name <span class="mut">(optional — defaults to deck name)</span>';
    $('#ns-name').placeholder=deck||'Defaults to deck name';
    if(createBtn)createBtn.textContent='Create';
  }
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
  const existing=S.subs.find(x=>(x.deck||x.name||'').trim()===deck);
  if(existing){
    const curSes=existing.sessions.find(x=>x.id===existing.curSession)||existing.sessions[0];
    const sesName=rawName||uniqueSessionName(existing);
    const ses=createSession(sesName,curSes?.size??25,curSes?.overlap??3);
    existing.sessions.push(ses);
    existing.curSession=ses.id;
    S.cur=existing.id;
    setActiveCard(null);
    save();
    $('#ns-modal').classList.remove('open');
    render();
    toast(`Added session "${ses.name}" to ${existing.name}.`,'ok');
    if(S.anki.enabled&&AC.connected)syncDeck(deck);
    return;
  }
  const name=rawName||deck;
  const sj=createSubject(name,deck,defaultPromptCfg(),'Day 1');
  S.subs.push(sj);
  S.cur=sj.id;
  setActiveCard(null);
  save();
  $('#ns-modal').classList.remove('open');
  render();
  if(S.anki.enabled&&AC.connected)syncDeck(deck);
};


function uniqueTabName(base){
  const used=new Set(S.subs.map(s=>s.name));
  if(!used.has(base))return base;
  let candidate=`${base} · ${todayStr()}`;
  if(!used.has(candidate))return candidate;
  let i=2;
  while(used.has(`${candidate} (${i})`))i++;
  return `${candidate} (${i})`;
}

function renderSlideNavHtml(s,bs){
  const total=totalDeckSlides(s);
  if(!total)return '';
  const multiFile=s.files.length>1;
  const parts=[];
  bs.forEach((b,bi)=>{
    const col=batchColor(bi);
    const targetCount=b.targetEnd-b.targetStart+1;
    const winTxt=b.exportStart===b.targetStart&&b.exportEnd===b.targetEnd
      ?`Slides ${b.targetStart}–${b.targetEnd}`
      :`Export: Slides ${b.exportStart}–${b.exportEnd}`;
    if(bi===0){
      parts.push(`<div class="batch-hdr locked" style="--bc:${col}">
        <span class="b-dot"></span>
        <div class="b-info">
          <b>Batch ${b.index} of ${b.totalBatches}</b> · Slides ${b.targetStart}–${b.targetEnd} (${targetCount})
          <span class="mut"> · ${winTxt}</span>
        </div>
      </div>`);
    }else{
      const prev=bs[bi-1];
      const brkIdx=bi-1;
      const canUp=prev.targetEnd>prev.targetStart;
      const canDown=b.targetEnd>b.targetStart;
      parts.push(`<div class="batch-div" draggable="true" data-bi="${brkIdx}" style="--bc:${col}" title="Drag border to move between slides">
        <span class="drag-hdl" title="Drag to move border">⋮⋮</span>
        <span class="b-dot"></span>
        <div class="b-info">
          <b>Batch ${b.index} of ${b.totalBatches}</b> · Slides ${b.targetStart}–${b.targetEnd} (${targetCount})
          <span class="mut"> · ${winTxt}</span>
        </div>
        <div class="b-ctrls">
          <button type="button" data-nudge="-1" data-bi="${brkIdx}" ${canUp?'':'disabled'} title="Move border up 1 slide (Batch ${prev.index} ends at ${prev.targetEnd-1})">▲</button>
          <button type="button" data-nudge="1" data-bi="${brkIdx}" ${canDown?'':'disabled'} title="Move border down 1 slide (Batch ${prev.index} ends at ${prev.targetEnd+1})">▼</button>
          <button type="button" data-merge="${brkIdx}" title="Merge Batch ${prev.index} and Batch ${b.index}">Merge</button>
        </div>
      </div>`);
    }
    for(let g=b.targetStart;g<=b.targetEnd;g++){
      const mapped=slideToFilePage(s,g);
      if(!mapped)continue;
      const ovBatches=bs.filter(ob=>ob.index!==b.index&&g>=ob.exportStart&&g<=ob.exportEnd);
      const ovNeighbors=ovBatches.map(ob=>'B'+ob.index);
      const ovLines=ovBatches.length?`<div class="s-ov-lines" aria-hidden="true">${ovBatches.map(ob=>`<span class="s-ov-line" style="--ovc:${batchColor(ob.index-1)}"></span>`).join('')}</div>`:'';
      parts.push(`<div class="s-item" data-g="${g}" data-f="${mapped.fid}" data-p="${mapped.page}" style="--bc:${col}">
        ${ovLines}
        <div class="s-thumb" data-f="${mapped.fid}" data-p="${mapped.page}" title="Click to preview Slide ${g}"><canvas></canvas></div>
        <div class="s-meta">
          <div class="s-top">
            <span class="s-num">#${g}</span>
            ${multiFile?`<span class="s-pdf">${h(mapped.f.name)}</span>`:''}
          </div>
          <div class="s-snip mut" data-snip-g="${g}">Loading text…</div>
        </div>
      </div>`);
      if(g<b.targetEnd){
        parts.push(`<div class="s-split" data-split="${g}" title="Insert batch break after Slide ${g}"><span>+ Split after Slide ${g}</span></div>`);
      }
    }
  });
  return parts.join('');
}

async function loadAndPopulateTexts(s){
  if(!s.files.length)return;
  const tabId=s.id;
  const texts=await getTabTexts(s);
  if(sub().id!==tabId)return;
  document.querySelectorAll('#slide-nav .s-snip[data-snip-g]').forEach(el=>{
    const g=+el.dataset.snipG;
    const line=firstNonEmptyLine(texts[g-1]);
    if(line){el.textContent=line;el.classList.remove('is-empty')}
    else{el.textContent='[Image-only / no extractable text]';el.classList.add('is-empty')}
  });
  const statsEl=$('#deck-txt-stats');
  if(statsEl){
    const chars=texts.reduce((sum,t)=>sum+(t?t.length:0),0);
    const tokens=Math.round(chars/4);
    const warn=tokens>80000?` <span class="warn-pill">⚠ Very large context — check your LLM’s context window</span>`:'';
    statsEl.innerHTML=`Full-deck context: <b>${chars.toLocaleString()}</b> chars (~<b>${tokens.toLocaleString()}</b> tokens)${warn}`;
  }
}

const PROMPT_PRESETS=[
  {label:'No formulas (given in exam)',text:'No formulas to learn because formulas are given in the exam.'},
  {label:'Focus on exam mechanisms',text:'Focus on underlying mechanisms, cause-and-effect, and exam-relevant distinctions.'},
  {label:'Skip code syntax',text:'Skip exact code syntax and boilerplate; focus on concepts, architecture, and trade-offs.'},
  {label:'Clinical / real-world focus',text:'Emphasize clinical presentations, practical applications, and real-world examples.'}
];

function renderPromptSummaryHtml(subj=subject()){
  if(S.prompt)return '<span class="pcfg-pill warn">Raw template active</span>';
  const cfg=normalizePromptCfg(subj.promptCfg);
  const len=PROMPT_LENGTHS.find(x=>x.id===cfg.length)?.label||'Concise';
  const foc=PROMPT_FOCUS_LEVELS.find(x=>x.id===cfg.focus)?.label||'Mostly concepts';
  const qty=PROMPT_QUANTITIES.find(x=>x.id===cfg.quantity)?.label||'Standard';
  const typeCount=PROMPT_CARD_TYPES.filter(t=>cfg.types[t.id]).length;
  const pills=[
    `<span class="pcfg-pill">${h(len)}</span>`,
    `<span class="pcfg-pill">${h(foc)}</span>`,
    `<span class="pcfg-pill">${h(qty)}</span>`,
    `<span class="pcfg-pill">${typeCount}/${PROMPT_CARD_TYPES.length} types</span>`
  ];
  if(cfg.recallOnly)pills.push('<span class="pcfg-pill on">Must-know recall</span>');
  if(cfg.extra)pills.push('<span class="pcfg-pill on">Extra context</span>');
  if(cfg.custom.trim())pills.push('<span class="pcfg-pill on">Custom note</span>');
  return pills.join('');
}

function renderPromptCfgHtml(subj=subject()){
  const cfg=normalizePromptCfg(subj.promptCfg);
  const rawActive=Boolean(S.prompt);
  const seg=(group,items,cur)=>`<div class="seg" role="group" data-pcg="${group}">${items.map(it=>`<button type="button" class="seg-btn${it.id===cur?' on':''}" data-pcg="${group}" data-pcv="${it.id}">${h(it.label)}</button>`).join('')}</div>`;
  return `
  <details open id="pcfg-box" class="pcfg-box">
    <summary><span>Prompt &amp; card style</span><span class="pcfg-shared">Shared across all sessions</span><span id="pcfg-sum" class="pcfg-sum">${renderPromptSummaryHtml(subj)}</span></summary>
    <div class="pcfg-body${rawActive?' is-paused':''}">
      ${rawActive?`<div class="pcfg-raw-banner"><span>Custom raw prompt template is active — guided settings below are paused.</span><button type="button" id="rp-top">Use guided settings</button></div>`:''}
      <div class="pcfg-custom">
        <label class="pcfg-lbl" for="pc-custom">Custom instructions for this subject <span class="mut">(shared across all sessions · highest priority)</span></label>
        <textarea id="pc-custom" rows="2" placeholder='e.g. "No formulas to learn because formulas are given in the exam. Focus on clinical applications."'>${h(cfg.custom)}</textarea>
        <div class="preset-row">
          <span class="mut">Quick add:</span>
          ${PROMPT_PRESETS.map((p,i)=>{
            const active=cfg.custom.includes(p.text);
            return `<button type="button" class="preset-chip${active?' on':''}" data-preset="${i}">${active?'✓ ':'+ '}${h(p.label)}</button>`;
          }).join('')}
        </div>
      </div>
      <div class="pcfg-grid">
        <div class="pcfg-field pcfg-wide">
          <span class="pcfg-lbl">Scope <span class="mut">(singular facts ↔ overall concepts)</span></span>
          ${seg('focus',PROMPT_FOCUS_LEVELS,cfg.focus)}
        </div>
        <div class="pcfg-field">
          <span class="pcfg-lbl">Card length</span>
          ${seg('length',PROMPT_LENGTHS,cfg.length)}
        </div>
        <div class="pcfg-field">
          <span class="pcfg-lbl">Card quantity</span>
          ${seg('quantity',PROMPT_QUANTITIES,cfg.quantity)}
        </div>
        <div class="pcfg-field">
          <span class="pcfg-lbl">Front style</span>
          ${seg('frontStyle',PROMPT_FRONT_STYLES,cfg.frontStyle)}
        </div>
      </div>
      <div class="pcfg-row">
        <label class="recall-toggle${cfg.recallOnly?' on':''}" title="Skip background fluff, trivia, and lookup details — only generate cards for facts/concepts you must know from the top of your head">
          <input type="checkbox" id="pc-recall"${cfg.recallOnly?' checked':''}>
          <span><b>Top-of-head recall only</b> <span class="mut">— skip trivia, fluff &amp; lookup details</span></span>
        </label>
        <label class="recall-toggle${cfg.extra?' on':''}" title="Add a separate optional context field, shown with the answer after reveal">
          <input type="checkbox" id="pc-extra"${cfg.extra?' checked':''}>
          <span><b>Extra context</b> <span class="mut">— optional intuition or caveat after the concise answer</span></span>
        </label>
      </div>
      <div class="pcfg-field">
        <span class="pcfg-lbl">Card types to generate</span>
        <div class="type-pills">
          ${PROMPT_CARD_TYPES.map(t=>{
            const on=Boolean(cfg.types[t.id]);
            return `<button type="button" class="type-pill${on?' on':''}" data-ptype="${t.id}" title="${h(t.desc)}" aria-pressed="${on}">${on?'✓ ':''}${h(t.label)}</button>`;
          }).join('')}
        </div>
      </div>
      <div class="pcfg-foot">
        <button type="button" id="pc-reset">Reset settings</button>
        <details class="raw-pr"><summary class="mut">Advanced: Raw prompt template (editable)</summary>
          <textarea id="pr" style="width:100%;height:190px;font-size:12px;margin-top:8px">${h(P(subj))}</textarea>
          <button type="button" id="rp" style="margin-top:6px">Reset raw template</button>
        </details>
      </div>
    </div>
  </details>`;
}

function syncPromptCfgUI(subj=subject()){
  const cfg=normalizePromptCfg(subj.promptCfg);
  const sum=$('#pcfg-sum');
  if(sum)sum.innerHTML=renderPromptSummaryHtml(subj);
  ['focus','length','quantity','frontStyle'].forEach(g=>{
    document.querySelectorAll(`.seg-btn[data-pcg="${g}"]`).forEach(btn=>{
      btn.classList.toggle('on',btn.dataset.pcv===cfg[g]);
    });
  });
  document.querySelectorAll('.type-pill[data-ptype]').forEach(btn=>{
    const id=btn.dataset.ptype,on=Boolean(cfg.types[id]);
    const meta=PROMPT_CARD_TYPES.find(t=>t.id===id);
    btn.classList.toggle('on',on);
    btn.setAttribute('aria-pressed',String(on));
    btn.textContent=(on?'✓ ':'')+(meta?meta.label:id);
  });
  const rec=$('#pc-recall');
  if(rec){
    rec.checked=cfg.recallOnly;
    rec.closest('.recall-toggle')?.classList.toggle('on',cfg.recallOnly);
  }
  document.querySelectorAll('.preset-chip[data-preset]').forEach(btn=>{
    const p=PROMPT_PRESETS[+btn.dataset.preset];
    if(!p)return;
    const on=cfg.custom.includes(p.text);
    btn.classList.toggle('on',on);
    btn.textContent=(on?'✓ ':'+ ')+p.label;
  });
  const pr=$('#pr');
  if(pr&&!S.prompt)pr.value=buildBasePrompt(cfg);
}

export function render(){
  const prevNavScroll=$('#slide-nav')?.scrollTop||0;
  const pcfgOpen=$('#pcfg-box')?$('#pcfg-box').open:true;
  updateTabs();
  updateSessionTabs();
  const sj=subject(),s=sub(),bs=batches(s);
  $('#subject-settings').innerHTML=renderPromptCfgHtml(sj);
  $('#setup').innerHTML=`
  <div class="bar">
    <label class="fld-lbl"><span class="mut">Subject</span> <input type="text" id="subj-nm" value="${h(sj.name)}" title="Subject name shown in top tabs"></label>
    <label class="fld-lbl"><span class="mut">Anki deck</span> <input type="text" id="dk" list="anki-deck-list" value="${h(sj.deck)}" placeholder="e.g. Uni::Math" title="Target Anki deck for all sessions in this subject (use :: for subdecks)"></label>
    <button type="button" id="delsub" title="Delete this subject and all of its sessions">Delete subject</button>
    <span id="deck-meta" class="mut"></span>
  </div>
  <div class="bar ses-meta-bar">
    <label class="fld-lbl"><span class="mut">Session</span> <input type="text" id="nm" value="${h(s.name)}" title="Label for the currently selected session (e.g. date or lecture)"></label>
    <button type="button" id="toggle-exp" class="${s.exported?'exp-done-btn':''}" title="${s.exported?h(formatExportTip(s.exported)+' — click to unmark'):'Manually mark this session as exported/complete'}">${s.exported?'✓ Exported':'Mark exported'}</button>
    <button type="button" id="delsess" title="${sj.sessions.length>1?'Delete only this session':'Clear this session and start fresh'}">${sj.sessions.length>1?'Delete session':'Clear session'}</button>
    <span id="ses-exp-info" class="mut ses-exp-info" style="${s.exported?'':'display:none'}">${s.exported?h(formatExportTip(s.exported)):''}</span>
  </div>
  <details open><summary>1 · Upload slides</summary>
    <p><label class="btn p" for="up">Add PDF(s)</label><input id="up" type="file" accept="application/pdf" multiple hidden> <span id="ups" class="mut"></span></p>
    ${s.files.map(f=>`<div class="fl">${h(f.name)} <span class="mut">· ${f.pages} slides</span> <button data-rm="${f.id}">✕</button></div>`).join('')}
    <div class="batch-cfg mut">
      <label>Slides per batch <input type="number" id="sz" min="5" max="80" value="${s.size}" style="width:68px"></label>
      <label>Overlap slides <input type="number" id="ov" min="0" max="20" value="${s.overlap}" style="width:62px"></label>
      <span>${s.customBreaks?'(Custom chapter borders active — changing batch size preserves them)':'(25 slides + 3 overlap works well)'}</span>
    </div>
  </details>
  <details open><summary>2 · Batches &amp; chapter borders</summary>
    <div class="batch-bar">
      <span id="deck-txt-stats" class="mut">${s.files.length?'Extracting slide text…':'Add a PDF to extract full-deck text.'}</span>
      <button type="button" id="reset-borders" ${s.files.length?'':'disabled'} title="Reset all batch boundaries to equal chunks of ${s.size} slides">Reset borders to equal batches</button>
    </div>
    ${bs.length?`
    <div class="batch-layout">
      <div id="slide-nav" class="slide-nav">${renderSlideNavHtml(s,bs)}</div>
      <div class="batch-list">
        <p class="mut" style="margin:0 0 8px">For each batch: copy its individualized prompt, download its PDF slice (with overlap), give both to your LLM, then paste the JSON answer.</p>
        ${bs.map((b,i)=>`<div class="bt" data-i="${i}" style="--bc:${batchColor(i)}">
          <div class="bt-hdr">
            <b>Batch ${b.index} of ${b.totalBatches} · Slides ${b.targetStart}–${b.targetEnd}</b>
            <span class="mut bt-win">PDF slice: Slides ${b.exportStart}–${b.exportEnd} (${b.slicePages}p)</span>
          </div>
          <div class="bt-acts">
            <button class="p" data-a="both">Prompt + PDF</button>
            <button data-a="preview">Preview prompt</button>
            <button data-a="cp">Prompt</button>
            <button data-a="pdf">PDF</button>
            <span class="st">${cnt(s,b)}</span>
          </div>
          <textarea placeholder="Paste JSON answer here"></textarea>
        </div>`).join('')}
      </div>
    </div>`:'<p class="mut">Add a PDF first.</p>'}
  </details>`;

  const pcfgEl=$('#pcfg-box');
  if(pcfgEl)pcfgEl.open=pcfgOpen;
  const nav=$('#slide-nav');
  if(nav){
    nav.scrollTop=prevNavScroll;
    nav.querySelectorAll('.s-thumb').forEach(th=>thumbIo.observe(th));
  }
  renderAnkiUI();
  review();
  loadAndPopulateTexts(s);
  if(S.anki.enabled&&AC.connected)syncDeck(currentDeck());
}


function cardEl(c,s=sub(),bs=batches(s)){
  const gPages=cardGlobalPages(s,c),isMulti=gPages.length>1;
  const overlap=isOverlapCard(s,c,bs);
  const thumbItems=gPages.map(g=>{
    const m=slideToFilePage(s,g);
    return m?`<div class="ms-thumb" data-f="${m.fid}" data-p="${m.page}" data-g="${g}" title="View slide ${g}"><canvas></canvas><span>${g}</span></div>`:'';
  }).join('');
  const d=document.createElement('div');d.className='card'+(c.on?' on':'')+(overlap?' is-overlap':'');d.tabIndex=0;d.dataset.cid=c.id;
  d.innerHTML=`
    <input type="checkbox">
    <div class="tx">
      <div class="ctop">
        <span class="badge${isMulti?' multi':''}">${formatSlideRange(gPages)}</span>
        ${overlap?'<span class="badge overlap" title="Returned from an overlap context slide — unchecked by default">Overlap</span>':''}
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
      ${c.extra?'<div class="x-label">Extra context</div><div class="x" contenteditable="true" data-ph="Extra context"></div>':''}
      <div class="imgs"></div>
      ${isMulti&&thumbItems?`<div class="ms-strip">${thumbItems}</div>`:''}
      <div class="t"></div>
    </div>`;

  const k=d.querySelector('input[type=checkbox]'),f=d.querySelector('.f'),b=d.querySelector('.b'),x=d.querySelector('.x'),imgsBox=d.querySelector('.imgs');
  d.querySelector('.t').textContent=c.tag||'';
  k.checked=!!c.on;
  updateCardIndicator(d,c);

  // "Soft selection": the clicked/focused card is the target for pasted screenshots and the slide buttons.
  // Hovering only changes the background (CSS) and never changes the soft selection.
  if(getActiveCard()===c)d.classList.add('active');
  const setActive=()=>{
    setActiveCard(c);
    document.querySelectorAll('#rev .card.active').forEach(el=>{if(el!==d)el.classList.remove('active')});
    d.classList.add('active');
  };
  d.addEventListener('focusin',setActive);
  d.addEventListener('click',setActive);

  k.onchange=()=>{c.on=k.checked;d.classList.toggle('on',c.on);save();upd()};

  const bindField=(el,getVal,setVal)=>{
    const sync=()=>{setVal(serializeCardField(el));save();updateCardIndicator(d,c);upd()};
    const renderAndTypeset=(doTypeset=true)=>{
      el.innerHTML=htmlWithMathNodes(getVal());
      if(doTypeset)typesetMath(el);
    };
    renderAndTypeset(false);
    el.addEventListener('input',sync);
    el.addEventListener('click',e=>{
      const mn=e.target.closest('.math-node');
      if(!mn||!el.contains(mn))return;
      e.preventDefault();
      e.stopPropagation();
      openMathEditor(mn,sync,()=>renderAndTypeset(true));
    });
    el.addEventListener('focusout',e=>{
      if(el.contains(e.relatedTarget))return;
      if(el.querySelector('.math-edit'))return;
      if(hasUnrenderedMath(el))renderAndTypeset(true);
    });
  };
  bindField(f,()=>c.front,v=>{c.front=v});
  bindField(b,()=>c.back,v=>{c.back=v});
  if(x)bindField(x,()=>c.extra,v=>{c.extra=v});

  d.querySelectorAll('[data-fmt]').forEach(btn=>{
    btn.onmousedown=e=>{e.preventDefault();document.execCommand(btn.dataset.fmt,false,null);c.front=serializeCardField(f);c.back=serializeCardField(b);save();updateCardIndicator(d,c);upd()};
  });

  d.querySelector('[data-delcard]').onclick=()=>{
    removeCardImages(c);
    if(getActiveCard()===c)setActiveCard(null);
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
  s.cards.push(c);setActiveCard(c);save();review();
}

async function renderSlideBlob(fid,page,targetW=1100){
  const cv=document.createElement('canvas');
  await renderPageToCanvas(fid,page,cv,targetW);
  return new Promise(res=>cv.toBlob(res,'image/png'));
}

async function addWholeSlideToCard(fid,page,btn){
  const orig=btn.textContent;
  btn.disabled=true;btn.textContent='…';
  try{
    const blob=await renderSlideBlob(fid,page);
    if(!blob)return;
    const s=sub();
    const active=getActiveCard();
    let target=(active&&s.cards.includes(active))?active:s.cards.find(c=>c.fid===fid&&cardPages(c)[0]===page);
    if(!target){
      target={id:uid(),k:'manual',fid,page,pages:[page],front:'<b>Visual / Diagram</b>',back:'Explanation',tag:currentDeck().toLowerCase().replace(/[^a-z0-9:]+/g,'-'),on:true,imgs:[]};
      s.cards.push(target);
      setActiveCard(target);
    }
    await addImageToCard(target,blob,'back');
    review();
    toast('Slide image added to card.','ok');
  }finally{
    btn.disabled=false;btn.textContent=orig;
  }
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
    // Goes to the soft-selected card (any slide); falls back to a card on this slide, then a new one
    let target=(activeCard&&s.cards.includes(activeCard))?activeCard:s.cards.find(c=>c.fid===fid&&cardPages(c)[0]===page);
    if(!target){
      target={id:uid(),k:'manual',fid,page,pages:[page],front:'<b>Visual / Diagram</b>',back:'Explanation',tag:currentDeck().toLowerCase().replace(/[^a-z0-9:]+/g,'-'),on:true,imgs:[]};
      s.cards.push(target);
      setActiveCard(target);
    }
    await addImageToCard(target,blob,'back');
    review();
  };
  cv.addEventListener('mousedown',onDown);window.addEventListener('mousemove',onMove);window.addEventListener('mouseup',onUp);
}

function jumpToCard(c){
  const el=document.querySelector(`#rev .card[data-cid="${CSS.escape(c.id)}"]`);
  if(!el)return;
  setActiveCard(c);
  document.querySelectorAll('#rev .card.active').forEach(x=>{if(x!==el)x.classList.remove('active')});
  el.classList.add('active');
  el.scrollIntoView({behavior:'smooth',block:'center'});
  el.classList.remove('jump-flash');
  void el.offsetWidth;
  el.classList.add('jump-flash');
}

function refCardsEl(refCards,s,hasOwnCards){
  const wrap=document.createElement('div');
  wrap.className='ref-cards'+(hasOwnCards?' has-cards':'');
  const lbl=document.createElement('div');
  lbl.className='ref-lbl mut';
  lbl.textContent=hasOwnCards
    ?`Also referenced by ${refCards.length===1?'another card':'other cards'}:`
    :`${refCards.length===1?'A card referencing this slide is':'Cards referencing this slide are'} shown on ${refCards.length===1?'another slide':'other slides'}:`;
  wrap.append(lbl);
  const list=document.createElement('div');
  list.className='ref-list';
  refCards.forEach(rc=>{
    const gPages=cardGlobalPages(s,rc);
    const anchorG=gPages[0];
    const snippet=stripHtml(rc.front).replace(/\s+/g,' ').trim();
    const short=snippet.length>48?snippet.slice(0,47)+'…':snippet;
    const btn=document.createElement('button');
    btn.type='button';
    btn.className='ref-jump';
    btn.title=`Jump to card on Slide ${anchorG}${snippet?': '+snippet:''}`;
    btn.innerHTML=`<span class="ref-slide">↗ Slide ${anchorG}</span>${short?`<span class="ref-snip">${h(short)}</span>`:''}`;
    btn.onclick=()=>jumpToCard(rc);
    list.append(btn);
  });
  wrap.append(list);
  return wrap;
}

function review(){
  const s=sub(),bs=batches(s),box=$('#rev'),only=$('#only').checked,m={},refs={};

  // Keep the page from jumping: remember scroll + slide ratios and lock the container height while rebuilding
  const prevScrollY=window.scrollY;
  box.querySelectorAll('.row').forEach(r=>{
    const cv=r.querySelector('.sl canvas');
    if(cv&&cv.style.aspectRatio)slideRatios[r.dataset.f]=cv.style.aspectRatio;
  });
  const prevH=box.offsetHeight;
  if(prevH)box.style.minHeight=prevH+'px';

  box.innerHTML='';
  s.cards.forEach(c=>{
    const anchor=cardPages(c)[0];
    (m[c.fid+':'+anchor]=m[c.fid+':'+anchor]||[]).push(c);
    const gPages=cardGlobalPages(s,c);
    const anchorG=gPages[0];
    gPages.forEach(g=>{
      if(g!==anchorG)(refs[g]=refs[g]||[]).push(c);
    });
  });
  if(!s.files.length){
    box.innerHTML='<p class="mut">Upload a PDF above to start.</p>';
  }else if(!s.cards.length&&only){
    box.innerHTML='<p class="mut">Paste your chatbot’s JSON answer above (or uncheck "only slides with cards" to add manual cards & screenshots).</p>';
  }else{
    let offset=0;
    const multiFile=s.files.length>1;
    s.files.forEach(f=>{
      const hd=document.createElement('h3');hd.textContent=f.name;box.append(hd);
      for(let p=1;p<=f.pages;p++){
        const g=offset+p;
        const cs=m[f.id+':'+p]||[];if(only&&!cs.length){continue}
        const refCards=(refs[g]||[]).filter(rc=>!cs.includes(rc));
        const r=document.createElement('section');r.className='row';r.dataset.f=f.id;r.dataset.p=p;
        const pnLabel=multiFile?`#${g} (p.${p})`:String(p);
        r.innerHTML=`<div class="sl"><canvas></canvas><span class="pn">${pnLabel}</span><div class="sl-tools"><button type="button" data-addslide="1" title="Add whole slide image to selected card">+ Slide</button><button type="button" data-crop="1" title="Drag on slide to snip screenshot onto card">✂️ Snip</button><button type="button" data-addc="1" title="Add custom card for this slide">+ Card</button></div><div class="crop-box"></div></div><div class="cs"></div>`;
        if(slideRatios[f.id])r.querySelector('.sl canvas').style.aspectRatio=slideRatios[f.id];
        const sl=r.querySelector('.sl'),col=r.querySelector('.cs');
        sl.querySelector('[data-addslide]').onclick=e=>addWholeSlideToCard(f.id,p,e.currentTarget);
        sl.querySelector('[data-crop]').onclick=()=>startSlideCrop(sl,f.id,p);
        sl.querySelector('[data-addc]').onclick=()=>addManualCard(f.id,p);
        cs.forEach(c=>col.append(cardEl(c,s,bs)));
        if(refCards.length)col.append(refCardsEl(refCards,s,cs.length>0));
        else if(!cs.length)col.innerHTML='<span class="mut"><i>No cards for this slide</i></span>';
        box.append(r);io.observe(r);
      }
      offset+=f.pages;
    });
  }

  // Restore scroll, then release the height lock on the next frame
  window.scrollTo(0,prevScrollY);
  requestAnimationFrame(()=>{
    box.style.minHeight='';
    window.scrollTo(0,prevScrollY);
  });

  upd();
  typesetMath(box);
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
  $('#delete-selected').disabled=!n;
  $('#all').disabled=$('#none').disabled=!s.cards.length;
  updateTabs();
  updateSessionTabs();
  updateSessionExpBar();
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

  const setupEl=$('main');
  let deckSyncTimer=null;
  let dragBreakIdx=null;

  const hasPastedInRange=(s,start,end)=>s.cards.some(c=>{
    if(c.k==='manual')return false;
    const g=cardGlobalPages(s,c)[0];
    return g>=start&&g<=end;
  });

  const applyCustomBreaks=(s,newBreaks)=>{
    const total=totalDeckSlides(s);
    s.breaks=normalizeBreaks(newBreaks,total);
    s.customBreaks=true;
    save();render();
  };

  setupEl.addEventListener('click',async e=>{
    const t=e.target,sj=subject(),s=sub();
    const thumbEl=t.closest('.s-thumb');
    const splitEl=t.closest('[data-split]');
    if(t.dataset.rm){
      const f=s.files.find(x=>x.id===t.dataset.rm);if(!f||!confirm('Remove "'+f.name+'" and its cards?'))return;
      s.cards.filter(c=>c.fid===f.id).forEach(removeCardImages);
      s.files=s.files.filter(x=>x!==f);s.cards=s.cards.filter(c=>c.fid!==f.id);
      removeFileStorage(f.id);
      s.breaks=normalizeBreaks(s.breaks,totalDeckSlides(s));
      save();render();
    }
    else if(t.id==='rp'||t.id==='rp-top'){S.prompt='';save();render()}
    else if(t.id==='pc-reset'){sj.promptCfg=defaultPromptCfg();save();syncPromptCfgUI(sj);const ta=$('#pc-custom');if(ta)ta.value='';toast('Prompt settings reset to defaults.','ok')}
    else if(t.closest('.seg-btn[data-pcg]')){
      const btn=t.closest('.seg-btn[data-pcg]');
      const g=btn.dataset.pcg,v=btn.dataset.pcv;
      sj.promptCfg=normalizePromptCfg(sj.promptCfg);
      sj.promptCfg[g]=v;
      save();syncPromptCfgUI(sj);
    }
    else if(t.closest('.type-pill[data-ptype]')){
      const btn=t.closest('.type-pill[data-ptype]');
      const id=btn.dataset.ptype;
      sj.promptCfg=normalizePromptCfg(sj.promptCfg);
      const cur=Boolean(sj.promptCfg.types[id]);
      if(cur&&Object.values(sj.promptCfg.types).filter(Boolean).length<=1){
        toast('Keep at least one card type enabled.','warn');
        return;
      }
      sj.promptCfg.types[id]=!cur;
      save();syncPromptCfgUI(sj);
    }
    else if(t.closest('.preset-chip[data-preset]')){
      const btn=t.closest('.preset-chip[data-preset]');
      const p=PROMPT_PRESETS[+btn.dataset.preset];
      if(!p)return;
      sj.promptCfg=normalizePromptCfg(sj.promptCfg);
      let txt=sj.promptCfg.custom||'';
      if(txt.includes(p.text)){
        txt=txt.split('\n').map(l=>l.trim()).filter(l=>l&&l!==p.text).join('\n');
        if(txt.includes(p.text))txt=txt.replace(p.text,'').trim();
      }else{
        txt=txt.trim()?txt.trim()+'\n'+p.text:p.text;
      }
      sj.promptCfg.custom=txt;
      const ta=$('#pc-custom');if(ta)ta.value=txt;
      save();syncPromptCfgUI(sj);
    }
    else if(t.id==='toggle-exp'){
      if(s.exported)clearSessionExported(s);
      else markSessionExported('manual',null,s);
      updateTabs();updateSessionTabs();updateSessionExpBar();
    }
    else if(t.id==='delsess'){
      const onlyOne=sj.sessions.length<=1;
      const msg=onlyOne
        ?`Clear session "${s.name}"? It is the only session in "${sj.name}", so it will be replaced with an empty Day 1 session.`
        :`Delete session "${s.name}" with its PDFs and cards? (Your Anki deck and other sessions are untouched.)`;
      if(!confirm(msg))return;
      s.cards.forEach(removeCardImages);
      s.files.forEach(f=>removeFileStorage(f.id));
      sj.sessions=sj.sessions.filter(x=>x!==s);
      if(!sj.sessions.length)sj.sessions.push(createSession('Day 1',s.size,s.overlap));
      sj.curSession=sj.sessions[0].id;
      setActiveCard(null);
      save();render();
    }
    else if(t.id==='delsub'){
      if(!confirm(`Delete subject "${sj.name}" and all ${sj.sessions.length} session(s) with their PDFs and cards? (Your Anki deck is untouched.)`))return;
      sj.sessions.forEach(ses=>{
        ses.cards.forEach(removeCardImages);
        ses.files.forEach(f=>removeFileStorage(f.id));
      });
      S.subs=S.subs.filter(x=>x!==sj);
      if(!S.subs.length)S.subs.push(createSubject('Subject 1','Subject 1',defaultPromptCfg(),'Day 1'));
      S.cur=S.subs[0].id;
      setActiveCard(null);
      save();render();
    }
    else if(t.id==='reset-borders'){
      const hasPasted=s.cards.some(c=>c.k!=='manual');
      if((s.customBreaks||hasPasted)&&!confirm('Reset all batch borders to equal batches of '+s.size+' slides?'+(hasPasted?' Existing pasted cards will remain attached to their original slides.':'')))return;
      s.customBreaks=false;s.breaks=[];save();render();
      toast('Batch borders reset to equal batches of '+s.size+' slides.','ok');
    }
    else if(t.dataset.nudge){
      const bi=+t.dataset.bi,delta=+t.dataset.nudge;
      const total=totalDeckSlides(s);
      const brks=getBatchBreaks(s).slice();
      const prevEnd=bi>0?brks[bi-1]:0;
      const nextEnd=bi+1<brks.length?brks[bi+1]:total;
      const nextVal=brks[bi]+delta;
      if(nextVal<=prevEnd||nextVal>=nextEnd)return;
      brks[bi]=nextVal;
      applyCustomBreaks(s,brks);
    }
    else if(t.dataset.merge!=null){
      const bi=+t.dataset.merge;
      const bs=batches(s),b1=bs[bi],b2=bs[bi+1];
      if(!b1||!b2)return;
      if((hasPastedInRange(s,b1.targetStart,b1.targetEnd)||hasPastedInRange(s,b2.targetStart,b2.targetEnd))&&!confirm(`Batch ${b1.index} or Batch ${b2.index} already has pasted cards. Merging will keep existing cards attached to their original slides. Continue?`))return;
      const brks=getBatchBreaks(s).slice();
      brks.splice(bi,1);
      applyCustomBreaks(s,brks);
    }
    else if(splitEl){
      const g=+splitEl.dataset.split;
      const bs=batches(s);
      const b=bs.find(x=>g>=x.targetStart&&g<x.targetEnd);
      if(!b)return;
      if(hasPastedInRange(s,b.targetStart,b.targetEnd)&&!confirm(`Batch ${b.index} already has pasted cards. Splitting it after Slide ${g} will keep existing cards attached to their original slides. Continue?`))return;
      const brks=getBatchBreaks(s).slice();
      brks.push(g);
      applyCustomBreaks(s,brks);
    }
    else if(thumbEl){
      const cv=document.createElement('canvas');
      await renderPageToCanvas(thumbEl.dataset.f,+thumbEl.dataset.p,cv,1100);
      const item=thumbEl.closest('.s-item');
      openModal(cv,'Slide '+(item?item.dataset.g:thumbEl.dataset.p));
    }
    else if(t.dataset.a){
      const b=batches(s)[+t.closest('.bt').dataset.i];
      const a=t.dataset.a;
      if(a==='pdf'){pdfPart(b,s,t);return}
      const orig=t.textContent;
      if(a!=='preview')t.textContent='Preparing…';
      try{
        const texts=await getTabTexts(s);
        const fullPrompt=buildBatchPrompt(b,texts,P(sj));
        if(a==='preview'){
          const wrap=document.createElement('div');wrap.className='pr-prev';
          const tok=Math.round(fullPrompt.length/4);
          wrap.innerHTML=`<div class="pr-prev-bar"><b>Batch ${b.index} of ${b.totalBatches} · Slides ${b.targetStart}–${b.targetEnd}</b> <span class="mut">${fullPrompt.length.toLocaleString()} chars (~${tok.toLocaleString()} tokens)</span> <button type="button" class="p">Copy prompt</button></div><textarea readonly></textarea>`;
          wrap.querySelector('textarea').value=fullPrompt;
          const cpBtn=wrap.querySelector('button');
          cpBtn.onclick=()=>copyText(fullPrompt,cpBtn);
          openModal(wrap,`Batch ${b.index} Prompt Preview`);
        }else{
          t.textContent=orig;
          await copyText(fullPrompt,t);
          if(a==='both')pdfPart(b,s,{});
        }
      }catch(err){
        t.textContent=orig;
        toast('Could not prepare prompt: '+(err&&err.message?err.message:err),'err');
      }
    }
  });

  const resolveDropSplit=(e,brks,total)=>{
    const minBreak=(dragBreakIdx>0?brks[dragBreakIdx-1]:0)+1;
    const maxBreak=(dragBreakIdx+1<brks.length?brks[dragBreakIdx+1]:total)-1;
    const splitEl=e.target.closest('.s-split[data-split]');
    if(splitEl){
      const g=+splitEl.dataset.split;
      if(g>=minBreak&&g<=maxBreak)return{g,targetEl:splitEl};
      return null;
    }
    const item=e.target.closest('.s-item');
    if(!item)return null;
    const r=item.getBoundingClientRect();
    const g=(e.clientY<r.top+r.height/2)?(+item.dataset.g-1):(+item.dataset.g);
    if(g<minBreak||g>maxBreak)return null;
    const targetEl=setupEl.querySelector(`.s-split[data-split="${g}"]`);
    return targetEl?{g,targetEl}:null;
  };

  setupEl.addEventListener('dragstart',e=>{
    const div=e.target.closest('.batch-div');
    if(!div)return;
    dragBreakIdx=+div.dataset.bi;
    div.classList.add('dragging');
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('text/plain',String(dragBreakIdx));
  });
  setupEl.addEventListener('dragend',()=>{
    dragBreakIdx=null;
    setupEl.querySelectorAll('.dragging,.drop-target').forEach(el=>el.classList.remove('dragging','drop-target'));
  });
  setupEl.addEventListener('dragover',e=>{
    if(dragBreakIdx===null)return;
    const s=sub(),total=totalDeckSlides(s),brks=getBatchBreaks(s);
    const hit=resolveDropSplit(e,brks,total);
    if(!hit)return;
    e.preventDefault();
    setupEl.querySelectorAll('.drop-target').forEach(el=>{if(el!==hit.targetEl)el.classList.remove('drop-target')});
    hit.targetEl.classList.add('drop-target');
  });
  setupEl.addEventListener('drop',e=>{
    if(dragBreakIdx===null)return;
    const s=sub(),total=totalDeckSlides(s),brks=getBatchBreaks(s).slice();
    const hit=resolveDropSplit(e,brks,total);
    setupEl.querySelectorAll('.drop-target').forEach(el=>el.classList.remove('drop-target'));
    if(!hit)return;
    e.preventDefault();
    const bi=+e.dataTransfer.getData('text/plain');
    dragBreakIdx=null;
    if(Number.isFinite(bi)&&bi>=0&&bi<brks.length&&brks[bi]!==hit.g){
      brks[bi]=hit.g;applyCustomBreaks(s,brks);
    }
  });

  setupEl.addEventListener('change',async e=>{
    const t=e.target,sj=subject(),s=sub();
    if(t.id==='pr'){
      const def=buildBasePrompt(sj.promptCfg);
      S.prompt=t.value.trim()===def.trim()?'':t.value;
      save();render();
    }
    else if(t.id==='pc-recall'){
      sj.promptCfg=normalizePromptCfg(sj.promptCfg);
      sj.promptCfg.recallOnly=t.checked;
      save();syncPromptCfgUI(sj);
    }
    else if(t.id==='pc-extra'){
      sj.promptCfg=normalizePromptCfg(sj.promptCfg);
      sj.promptCfg.extra=t.checked;
      save();syncPromptCfgUI(sj);
    }
    else if(t.id==='subj-nm'){sj.name=t.value.trim()||'Subject';save();updateTabs()}
    else if(t.id==='nm'){s.name=t.value.trim()||'Session';save();updateSessionTabs()}
    else if(t.id==='dk'){
      clearTimeout(deckSyncTimer);
      sj.deck=t.value.trim()||sj.name||'Slides Deck';
      save();updateTabs();updateDeckMeta();refreshAllCardIndicators();upd();
      if(S.anki.enabled&&AC.connected)syncDeck(currentDeck());
    }
    else if(t.id==='sz'){
      s.size=Math.max(5,Math.min(80,parseInt(t.value,10)||25));
      save();render();
      if(s.customBreaks)toast('Default batch size updated; custom chapter borders preserved.');
    }
    else if(t.id==='ov'){
      const v=parseInt(t.value,10);
      s.overlap=Number.isFinite(v)&&v>=0?Math.min(20,v):3;
      save();render();
    }
    else if(t.id==='up'){
      $('#ups').textContent='Loading PDFs & extracting text…';
      let added=0;const failed=[];
      for(const f of t.files){
        try{
          const b=await f.arrayBuffer(),id=uid(),d=await openPdf(b);
          await put(id,b);
          await extractAndCacheFileTexts(id,d);
          s.files.push({id,name:f.name.replace(/\.pdf$/i,''),pages:d.numPages});
          added++;
        }catch(x){failed.push(f.name)}
      }
      if(added){save();render()}
      $('#ups').textContent=failed.length
        ?`${added} PDF${added===1?'':'s'} loaded; could not read: ${failed.join(', ')}`
        :`${added} PDF${added===1?'':'s'} loaded.`;
    }
  });
  setupEl.addEventListener('input',e=>{
    const t=e.target;
    if(t.id==='pc-custom'){
      const sj=subject();
      sj.promptCfg=normalizePromptCfg(sj.promptCfg);
      sj.promptCfg.custom=t.value;
      save();syncPromptCfgUI(sj);
      return;
    }
    if(t.id==='dk'){
      const sj=subject();sj.deck=t.value.trim()||sj.name||'Slides Deck';
      save();updateTabs();updateDeckMeta();refreshAllCardIndicators();upd();
      clearTimeout(deckSyncTimer);
      if(S.anki.enabled&&AC.connected)deckSyncTimer=setTimeout(()=>syncDeck(currentDeck()),450);
      return;
    }
    if(t.tagName!=='TEXTAREA'||!t.closest('.bt')||t.value.length<10)return;
    const s=sub(),btEl=t.closest('.bt'),b=batches(s)[+btEl.dataset.i],stEl=btEl.querySelector('.st'),{o,bad}=parse(t.value,b,s);
    if(!o.length){stEl.textContent='No valid cards found (expected a JSON array)';return}
    const pendingImgs=o.map(c=>{
      const slides=c._pendingSlideImgs;
      delete c._pendingSlideImgs;
      return slides&&slides.length?{c,slides}:null;
    }).filter(Boolean);
    s.cards.filter(c=>c.k===b.k).forEach(removeCardImages);
    s.cards=s.cards.filter(c=>c.k!==b.k).concat(o);save();
    t.value='';stEl.textContent='✓ '+o.length+' cards'+(bad?' ('+bad+' skipped)':'');
    review();
    if(pendingImgs.length){
      (async()=>{
        let attached=0;
        for(const item of pendingImgs){
          for(const g of item.slides){
            const mapped=slideToFilePage(s,g);
            if(!mapped)continue;
            const blob=await renderSlideBlob(mapped.fid,mapped.page);
            if(blob){await addImageToCard(item.c,blob,'back');attached++}
          }
        }
        if(attached&&sub()===s)review();
      })();
    }
  });

  $('#tabs').onclick=e=>{
    const btn=e.target.closest('[data-t]');
    if(btn&&btn.dataset.t!==S.cur){S.cur=btn.dataset.t;setActiveCard(null);save();render()}
  };
  $('#session-tabs').onclick=e=>{
    const btn=e.target.closest('[data-s]');
    if(!btn)return;
    const sj=subject();
    if(btn.dataset.s!==sj.curSession){sj.curSession=btn.dataset.s;setActiveCard(null);save();render()}
  };
  $('#dupday').onclick=()=>{
    const sj=subject(),cur=sub();
    const ses=createSession(uniqueSessionName(sj),cur.size,cur.overlap);
    sj.sessions.push(ses);
    sj.curSession=ses.id;
    setActiveCard(null);
    save();render();
    toast(`Added session "${ses.name}" to ${sj.name}.`,'ok');
  };
  $('#addsub').onclick=()=>openNewSubModal('','');
  $('#only').onchange=review;
  const setAll=v=>{sub().cards.forEach(c=>c.on=v);save();review()};
  $('#all').onclick=()=>setAll(true);
  $('#none').onclick=()=>setAll(false);
  $('#delete-selected').onclick=()=>{
    const s=sub(),selected=s.cards.filter(c=>c.on);
    if(!selected.length)return;
    const noun=selected.length===1?'card':'cards';
    if(!confirm(`Delete ${selected.length} selected ${noun}? This also removes their attached screenshots.`))return;
    const ids=new Set(selected.map(c=>c.id));
    selected.forEach(removeCardImages);
    if(ids.has(getActiveCard()?.id))setActiveCard(null);
    s.cards=s.cards.filter(c=>!ids.has(c.id));
    save();review();
  };
  $('#selnew').onclick=()=>{
    const deck=currentDeck();
    sub().cards.forEach(c=>{const st=cardAnkiStatus(c,deck);c.on=st!=='exact'&&st!=='front'});
    save();review();
  };
}
