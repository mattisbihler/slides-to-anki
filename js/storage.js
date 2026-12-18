import { uid, save, save2 } from './state.js';

// IndexedDB for PDFs and screenshots
export const idb=new Promise(r=>{try{const q=indexedDB.open('ankipick',1);q.onupgradeneeded=()=>q.result.createObjectStore('f');q.onsuccess=()=>r(q.result);q.onerror=()=>r(null)}catch(e){r(null)}});
export const tx=async(m,f)=>{const d=await idb;if(!d)return;return new Promise(r=>{const q=f(d.transaction('f',m).objectStore('f'));q.onsuccess=()=>r(q.result);q.onerror=()=>r()})};
export const put=(k,v)=>tx('readwrite',s=>s.put(v,k)),get=k=>tx('readonly',s=>s.get(k)),del=k=>tx('readwrite',s=>s.delete(k));

const WURL='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const wk=fetch(WURL).then(r=>r.text()).then(t=>{pdfjsLib.GlobalWorkerOptions.workerSrc=URL.createObjectURL(new Blob([t],{type:'text/javascript'}))}).catch(()=>{pdfjsLib.GlobalWorkerOptions.workerSrc=WURL});
export const openPdf=async b=>{await wk;return pdfjsLib.getDocument({data:new Uint8Array(b.slice(0))}).promise};
export const docs={};
export const getDoc=id=>docs[id]||(docs[id]=get(id).then(b=>b?openPdf(b):null));

export const NO_TEXT_PLACEHOLDER='[No extractable text / image-only slide]';
export const textCache={};

export function normalizeSlideText(raw){
  if(!raw)return NO_TEXT_PLACEHOLDER;
  const lines=String(raw).replace(/\u00a0/g,' ').split(/\r?\n/).map(l=>l.replace(/[ \t]+/g,' ').trim());
  const cleaned=[];
  let blankRun=0;
  for(const l of lines){
    if(!l){blankRun++;if(cleaned.length&&blankRun<=1)cleaned.push('')}
    else{blankRun=0;cleaned.push(l)}
  }
  while(cleaned.length&&!cleaned[cleaned.length-1])cleaned.pop();
  const res=cleaned.join('\n').trim();
  return res||NO_TEXT_PLACEHOLDER;
}

export async function extractPageText(pg){
  const tc=await pg.getTextContent();
  let out='',lastY=null;
  for(const it of (tc.items||[])){
    const str=it.str||'';
    const y=it.transform?it.transform[5]:null;
    if(lastY!==null&&y!==null&&Math.abs(y-lastY)>2){
      out+='\n';
    }else if(out&&!out.endsWith('\n')&&!out.endsWith(' ')&&str&&!str.startsWith(' ')){
      out+=' ';
    }
    out+=str;
    if(it.hasEOL)out+='\n';
    if(y!==null)lastY=y;
  }
  return normalizeSlideText(out);
}

export async function extractAndCacheFileTexts(fid,pdfDoc){
  const texts=[];
  for(let p=1;p<=pdfDoc.numPages;p++){
    try{
      const pg=await pdfDoc.getPage(p);
      texts.push(await extractPageText(pg));
    }catch(e){
      texts.push(NO_TEXT_PLACEHOLDER);
    }
  }
  await put('txt_'+fid,texts);
  textCache[fid]=Promise.resolve(texts);
  return texts;
}

export function getFileTexts(fid,expectedPages){
  if(textCache[fid])return textCache[fid];
  textCache[fid]=(async()=>{
    const cached=await get('txt_'+fid);
    if(Array.isArray(cached)&&(!expectedPages||cached.length===expectedPages))return cached;
    const d=await getDoc(fid);
    if(!d)return[];
    return extractAndCacheFileTexts(fid,d);
  })();
  return textCache[fid];
}

export async function getTabTexts(s){
  const perFile=await Promise.all((s.files||[]).map(f=>getFileTexts(f.id,f.pages)));
  return perFile.flat();
}

export function firstNonEmptyLine(text){
  if(!text||text===NO_TEXT_PLACEHOLDER)return '';
  const line=String(text).split('\n').map(l=>l.trim()).find(Boolean);
  return line||'';
}

export function removeFileStorage(fid){
  delete docs[fid];
  delete textCache[fid];
  del(fid);
  del('txt_'+fid);
}

export async function renderPageToCanvas(fid,p,cv,targetW){
  const d=await getDoc(fid);if(!d)return;
  const pg=await d.getPage(p);
  const v0=pg.getViewport({scale:1}),dpr=Math.min(devicePixelRatio||1,2);
  const w=targetW||cv.clientWidth||600;
  const v=pg.getViewport({scale:w/v0.width*dpr});
  cv.width=v.width;cv.height=v.height;cv.style.aspectRatio=v.width+'/'+v.height;
  await pg.render({canvasContext:cv.getContext('2d'),viewport:v}).promise;
}

export const io=new IntersectionObserver(es=>es.forEach(async e=>{
  if(!e.isIntersecting)return;io.unobserve(e.target);
  try{
    const cv=e.target.querySelector('canvas');
    await renderPageToCanvas(e.target.dataset.f,+e.target.dataset.p,cv);
  }catch(x){}
}),{rootMargin:'700px'});

export const thumbIo=new IntersectionObserver(es=>es.forEach(async e=>{
  if(!e.isIntersecting)return;thumbIo.unobserve(e.target);
  try{
    const cv=e.target.querySelector('canvas');
    await renderPageToCanvas(e.target.dataset.f,+e.target.dataset.p,cv,160);
  }catch(x){}
}),{rootMargin:'400px'});

// Screenshot helper: store blob in IndexedDB & attach to card
export const imgUrls={};
export async function getImgUrl(imgId){
  if(imgUrls[imgId])return imgUrls[imgId];
  const rec=await get('img_'+imgId);
  if(!rec||!rec.buf)return '';
  const url=URL.createObjectURL(new Blob([rec.buf],{type:rec.mime||'image/png'}));
  imgUrls[imgId]=url;
  return url;
}

// Keep attached raster images readable while shrinking oversized PNG/PDF captures.
async function compactImage(blob){
  if(!['image/png','image/jpeg'].includes(blob.type)||typeof createImageBitmap!=='function')return blob;
  let bitmap;
  try{bitmap=await createImageBitmap(blob)}catch(e){return blob}
  try{
    const maxSide=1600,scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));
    if(scale===1&&blob.type==='image/jpeg')return blob;
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);

    // Keep transparent PNGs as PNG; opaque captures compress much better as JPEG.
    let transparent=false;
    if(blob.type==='image/png'){
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      for(let i=3;i<pixels.length;i+=4){if(pixels[i]!==255){transparent=true;break}}
    }
    const out=await new Promise(resolve=>canvas.toBlob(resolve,transparent?'image/png':'image/jpeg',0.88));
    return out&&out.size<blob.size?out:blob;
  }catch(e){return blob}
  finally{bitmap.close()}
}

export async function addImageToCard(c,blob,side='back'){
  blob=await compactImage(blob);
  const id=uid();
  const ext=(blob.type&&blob.type.split('/')[1])||'png';
  const buf=await blob.arrayBuffer();
  await put('img_'+id,{buf,mime:blob.type||'image/png',ext});
  c.imgs=c.imgs||[];
  c.imgs.push({id,name:`ankipick_${id}.${ext==='jpeg'?'jpg':ext}`,side});
  save();
}
export function removeCardImages(c){
  (c.imgs||[]).forEach(im=>{
    del('img_'+im.id);
    if(imgUrls[im.id]){URL.revokeObjectURL(imgUrls[im.id]);delete imgUrls[im.id]}
  });
}

export async function pdfPart(b,s,btn){
  const o=btn.textContent;btn.textContent='Working…';
  try{
    const {PDFDocument}=PDFLib,out=await PDFDocument.create();
    let offset=0;
    for(const f of (s.files||[])){
      const fStart=offset+1,fEnd=offset+f.pages;
      const segStart=Math.max(b.exportStart,fStart),segEnd=Math.min(b.exportEnd,fEnd);
      if(segStart<=segEnd){
        const buf=await get(f.id);
        if(!buf)throw new Error('Missing PDF');
        const src=await PDFDocument.load(buf,{ignoreEncryption:true});
        const idxs=Array.from({length:segEnd-segStart+1},(_,i)=>(segStart-offset-1)+i);
        const pgs=await out.copyPages(src,idxs);
        pgs.forEach(p=>out.addPage(p));
      }
      offset=fEnd;
    }
    const baseName=s.files.length===1?s.files[0].name:((s.name||'deck').replace(/[^\w\-]+/g,'_')+'_batch'+b.index);
    save2(new Blob([await out.save()],{type:'application/pdf'}),`${baseName}_slides_${b.exportStart}-${b.exportEnd}.pdf`);
    btn.textContent=o;
  }catch(e){btn.textContent='Failed (re-add PDF?)';setTimeout(()=>btn.textContent=o,2500)}
}
