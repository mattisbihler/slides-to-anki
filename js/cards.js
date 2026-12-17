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

export const cardPages=c=>(Array.isArray(c.pages)&&c.pages.length?c.pages:[c.page||1]).map(Number).filter(n=>n>=1);
export function formatSlideRange(pages){
  if(pages.length===1)return 'Slide '+pages[0];
  const sorted=[...new Set(pages)].sort((a,b)=>a-b);
  const contig=sorted.every((v,i)=>i===0||v===sorted[i-1]+1);
  return 'Slides '+(contig?sorted[0]+'–'+sorted[sorted.length-1]:sorted.join(', '));
}

export function batches(s){const o=[];s.files.forEach(f=>{for(let a=1;a<=f.pages;a+=s.size)o.push({f,from:a,to:Math.min(f.pages,a+s.size-1),k:f.id+':'+a})});return o}
export const cnt=(s,k)=>{const n=s.cards.filter(c=>c.k===k).length;return n?'✓ '+n+' cards':''};

export function parseSlideList(raw,max){
  const nums=[];
  String(raw).split(/[,;]+/).forEach(part=>{
    const m=part.trim().match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if(m){for(let i=+m[1];i<=+m[2];i++)nums.push(i)}
    else if(/^\d+$/.test(part.trim()))nums.push(+part.trim());
  });
  return [...new Set(nums)].filter(n=>n>=1&&n<=max).sort((a,b)=>a-b);
}

export function parse(t,b){
  const o=[],max=b.to-b.from+1;
  const cleanStr=x=>String(x||'').replace(/\\(["\\])/g,'$1').trim();
  const mapPages=arr=>{
    const valid=[...new Set(arr.map(Number))].filter(n=>n>=1&&n<=max).sort((a,c)=>a-c);
    return valid.map(n=>b.from+n-1);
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
            const pages=mapPages(rawSlides);
            const f=sanitizeHtml(cleanStr(item.front)),k=sanitizeHtml(cleanStr(item.back));
            if(pages.length&&f&&k)o.push({id:uid(),k:b.k,fid:b.f.id,page:pages[0],pages,front:f,back:k,tag:cleanStr(item.tag||''),on:false,imgs:[]});
          });
          if(o.length)return{o,bad:Math.max(0,arr.length-o.length)};
        }
      }catch(e){}
    }
  }

  // 2) Fallback tolerant scanner for partially malformed JSON
  const re=/"slides?"\s*:\s*(\[[^\]]*\]|"[^"]*"|\d+)\s*,\s*"front"\s*:\s*"([\s\S]*?)"\s*,\s*"back"\s*:\s*"([\s\S]*?)"\s*(?:,\s*"tag"\s*:\s*"([\s\S]*?)"\s*)?\}/g;
  let m;
  while(m=re.exec(t)){
    const pages=mapPages(parseSlideList(m[1].replace(/[\[\]"]/g,''),max));
    const f=sanitizeHtml(cleanStr(m[2])),k=sanitizeHtml(cleanStr(m[3]));
    if(pages.length&&f&&k)o.push({id:uid(),k:b.k,fid:b.f.id,page:pages[0],pages,front:f,back:k,tag:cleanStr(m[4]||''),on:false,imgs:[]});
  }
  return{o,bad:Math.max(0,(t.match(/"front"\s*:/g)||[]).length-o.length)};
}

export const htmlForAnki=s=>sanitizeHtml(s).replace(/<(?![a-zA-Z\/!])/g,'&lt;');
export const stripHtml=html=>{const d=document.createElement('div');d.innerHTML=html;return d.textContent||''};