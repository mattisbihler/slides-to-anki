import { uid } from './state.js';

// Sanitize safe HTML for cards (keeps <b>, <i>, <ul>, <li>, <br>, <code>, <sub>, <sup>, <u>)
export function sanitizeHtml(raw){
  if(!raw)return '';
  const tpl=document.createElement('template');
  tpl.innerHTML=String(raw).replace(/\r?\n/g,'<br>');
  const ALLOWED=new Set(['B','STRONG','I','EM','U','CODE','BR','UL','OL','LI','SUB','SUP','DIV','P','SPAN']);
  const walk=node=>{
    [...node.childNodes].forEach(ch=>{
      if(ch.nodeType===1){
        if(!ALLOWED.has(ch.tagName)){
          const txt=document.createTextNode(ch.textContent);
          ch.replaceWith(txt);
        }else{
          [...ch.attributes].forEach(a=>ch.removeAttribute(a.name));
          walk(ch);
        }
      }
    });
  };
  walk(tpl.content);
  return tpl.innerHTML.trim();
}

export const totalDeckSlides=s=>(s.files||[]).reduce((sum,f)=>sum+(f.pages||0),0);

export function slideToFilePage(s,globalSlide){
  let offset=0;
  for(const f of (s.files||[])){
    if(globalSlide>=offset+1&&globalSlide<=offset+f.pages){
      return{f,fid:f.id,page:globalSlide-offset,global:globalSlide};
    }
    offset+=f.pages;
  }
  return null;
}

export function filePageToGlobal(s,fid,localPage){
  let offset=0;
  for(const f of (s.files||[])){
    if(f.id===fid)return offset+localPage;
    offset+=f.pages;
  }
  return localPage;
}

export const cardPages=c=>(Array.isArray(c.pages)&&c.pages.length?c.pages:[c.page||1]).map(Number).filter(n=>n>=1);
export function cardGlobalPages(s,c){
  if(Array.isArray(c.globalPages)&&c.globalPages.length)return c.globalPages.map(Number).filter(n=>n>=1);
  return cardPages(c).map(p=>filePageToGlobal(s,c.fid,p));
}

export function formatSlideRange(pages){
  if(pages.length===1)return 'Slide '+pages[0];
  const sorted=[...new Set(pages)].sort((a,b)=>a-b);
  const contig=sorted.every((v,i)=>i===0||v===sorted[i-1]+1);
  return 'Slides '+(contig?sorted[0]+'–'+sorted[sorted.length-1]:sorted.join(', '));
}

export function equalBreaks(total,size){
  const step=Math.max(1,size||25),o=[];
  for(let a=step;a<total;a+=step)o.push(a);
  return o;
}

export function normalizeBreaks(breaks,total){
  return [...new Set((breaks||[]).map(n=>parseInt(n,10)).filter(n=>Number.isFinite(n)&&n>=1&&n<total))].sort((a,b)=>a-b);
}

export function getBatchBreaks(s){
  const total=totalDeckSlides(s);
  if(total<=1)return[];
  if(s.customBreaks)return normalizeBreaks(s.breaks,total);
  return equalBreaks(total,s.size||25);
}

export function batches(s){
  const total=totalDeckSlides(s);
  if(total<=0)return[];
  const overlap=Number.isFinite(s.overlap)?Math.max(0,Math.floor(s.overlap)):3;
  const ends=[...getBatchBreaks(s),total];
  const totalBatches=ends.length;
  let start=1;
  return ends.map((end,idx)=>{
    const exportStart=Math.max(1,start-overlap);
    const exportEnd=Math.min(total,end+overlap);
    const b={
      index:idx+1,
      totalBatches,
      totalSlides:total,
      targetStart:start,
      targetEnd:end,
      from:start,
      to:end,
      exportStart,
      exportEnd,
      overlap,
      hasLeadingOverlap:exportStart<start,
      hasTrailingOverlap:exportEnd>end,
      slicePages:exportEnd-exportStart+1,
      k:'b_'+(idx+1)
    };
    start=end+1;
    return b;
  });
}

export function batchForSlide(bs,globalSlide){
  return bs.find(b=>globalSlide>=b.targetStart&&globalSlide<=b.targetEnd)||null;
}

export function isOverlapCard(s,c,bs){
  if(c.k==='manual')return false;
  const gPages=cardGlobalPages(s,c);
  if(!gPages.length)return false;
  const anchor=gPages[0];
  const b=bs.find(x=>x.k===c.k);
  if(b)return anchor<b.targetStart||anchor>b.targetEnd;
  return !!c.isOverlap;
}

export function cnt(s,b){
  const n=s.cards.filter(c=>{
    if(c.k==='manual')return false;
    const g=cardGlobalPages(s,c)[0];
    return g>=b.targetStart&&g<=b.targetEnd;
  }).length;
  return n?'✓ '+n+' cards':'';
}

export function parseSlideList(raw,max){
  const nums=[];
  const limit=Number.isFinite(Number(max))?Math.max(0,Math.floor(Number(max))):0;
  String(raw).split(/[,;]+/).forEach(part=>{
    const m=part.trim().match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if(m){
      const start=Number(m[1]),end=Number(m[2]);
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end))return;
      const first=Math.max(1,start),last=Math.min(limit,end);
      for(let i=first;i<=last;i++)nums.push(i);
    }
    else if(/^\d+$/.test(part.trim())){
      const n=Number(part.trim());
      if(Number.isSafeInteger(n)&&n>=1&&n<=limit)nums.push(n);
    }
  });
  return [...new Set(nums)].sort((a,b)=>a-b);
}

export function parse(t,b,s){
  const o=[],max=b.totalSlides||totalDeckSlides(s);
  const cleanStr=x=>String(x||'').replace(/\\(["\\])/g,'$1').trim();
  const sessionTag=String(s.name||'Session').trim().toLowerCase().replace(/[^a-z0-9:]+/g,'-').replace(/^-+|-+$/g,'')||'session';
  const normSlides=raw=>Array.isArray(raw)?raw.map(Number).filter(n=>Number.isFinite(n)&&n>=1&&n<=max):(raw!=null?parseSlideList(raw,max):[]);
  const buildCard=(rawSlides,itemFront,itemBack,itemTag,rawImages,itemExtra)=>{
    const globalNums=[...new Set(rawSlides.map(Number))].filter(n=>Number.isFinite(n)&&n>=1&&n<=max).sort((a,c)=>a-c);
    if(!globalNums.length)return;
    const anchorGlobal=globalNums[0];
    const mapped=slideToFilePage(s,anchorGlobal);
    if(!mapped)return;
    const localPages=globalNums.map(g=>slideToFilePage(s,g)).filter(Boolean).map(x=>x.page);
    const f=sanitizeHtml(cleanStr(itemFront)),k=sanitizeHtml(cleanStr(itemBack));
    if(!f||!k)return;
    const extra=sanitizeHtml(cleanStr(itemExtra));
    const isOverlap=anchorGlobal<b.targetStart||anchorGlobal>b.targetEnd;
    const imgGlobal=[...new Set(normSlides(rawImages))].sort((a,c)=>a-c);
    const topicTags=cleanStr(itemTag||'').split(/\s+/).filter(Boolean).slice(0,2);
    const card={id:uid(),k:b.k,fid:mapped.fid,page:mapped.page,pages:localPages,globalPages:globalNums,front:f,back:k,tag:[sessionTag,...topicTags].join(' '),on:false,isOverlap,imgs:[]};
    if(extra)card.extra=extra;
    if(imgGlobal.length)card._pendingSlideImgs=imgGlobal;
    o.push(card);
  };

  // 1) Try strict JSON.parse first (supports "slides": [12, 13] and rich HTML cleanly)
  const start=t.indexOf('['),end=t.lastIndexOf(']');
  if(start!==-1&&end>start){
    const slice=t.slice(start,end+1);
    for(const attempt of [slice,slice.replace(/\\(?!["\\/bfnrtu])/g,'\\\\')]){
      try{
        const arr=JSON.parse(attempt);
        if(Array.isArray(arr)){
          arr.forEach(item=>{
            if(!item||typeof item!=='object')return;
            const rawSlides=Array.isArray(item.slides)?item.slides:(item.slides!=null?parseSlideList(item.slides,max):(item.slide!=null?[item.slide]:[]));
            const rawImages=item.images??item.img_slides??item.image_slides;
            buildCard(rawSlides,item.front,item.back,item.tag,rawImages,item.extra);
          });
          if(o.length)return{o,bad:Math.max(0,arr.length-o.length)};
        }
      }catch(e){}
    }
  }

  // 2) Fallback tolerant scanner for partially malformed JSON
  const re=/"slides?"\s*:\s*(\[[^\]]*\]|"[^"]*"|\d+)\s*,\s*"front"\s*:\s*"([\s\S]*?)"\s*,\s*"back"\s*:\s*"([\s\S]*?)"\s*(?:,\s*"extra"\s*:\s*"([\s\S]*?)"\s*)?(?:,\s*"tag"\s*:\s*"([\s\S]*?)"\s*)?(?:,\s*"(?:images|img_slides|image_slides)"\s*:\s*(\[[^\]]*\]|"[^"]*"|\d+)\s*)?\}/g;
  let m;
  while(m=re.exec(t)){
    buildCard(parseSlideList(m[1].replace(/[\[\]"]/g,''),max),m[2],m[3],m[5],m[6]?m[6].replace(/[\[\]"]/g,''):null,m[4]);
  }
  return{o,bad:Math.max(0,(t.match(/"front"\s*:/g)||[]).length-o.length)};
}

export const htmlForAnki=s=>sanitizeHtml(s).replace(/<(?![a-zA-Z\/!])/g,'&lt;');
export const stripHtml=html=>{const d=document.createElement('div');d.innerHTML=html;return d.textContent||''};
