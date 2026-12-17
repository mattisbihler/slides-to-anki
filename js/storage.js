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
export async function addImageToCard(c,blob,side='back'){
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

export async function pdfPart(b,btn){
  const o=btn.textContent;btn.textContent='Working…';
  try{
    const {PDFDocument}=PDFLib,src=await PDFDocument.load(await get(b.f.id),{ignoreEncryption:true}),out=await PDFDocument.create();
    const pgs=await out.copyPages(src,Array.from({length:b.to-b.from+1},(_,i)=>b.from-1+i));
    pgs.forEach(p=>out.addPage(p));
    save2(new Blob([await out.save()],{type:'application/pdf'}),`${b.f.name}_${b.from}-${b.to}.pdf`);
    btn.textContent=o;
  }catch(e){btn.textContent='Failed (re-add PDF?)';setTimeout(()=>btn.textContent=o,2500)}
}