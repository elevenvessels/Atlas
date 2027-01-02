'use strict';

// Only this function and the allowlisted scene below travel with the file.
function atlasPresentation(data){
 const $=id=>document.getElementById(id);
 const en=document.documentElement.lang==='en',t=(ru,eng)=>en?eng:ru;
 const board=$('board'),world=$('world'),lightbox=$('lightbox'),detail=$('detail');
 const px=v=>v+'px',clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
 const root=document.documentElement;
 for(const [name,value] of Object.entries(data.theme))root.style.setProperty('--'+name,value);
 document.title=data.title+' · Atlas';
 $('name').textContent=$('heading').textContent=data.title;
 $('briefTab').textContent=$('eyebrow').textContent=t('Бриф','Brief');
 $('boardTab').textContent=t('Мудборд','Moodboard');
 $('briefTab').hidden=data.includeBrief===false;
 $('boardTab').hidden=data.includeBoard===false;
 $('fit').textContent=t('Показать всё','Fit all');
 $('minus').ariaLabel=t('Отдалить','Zoom out');
 $('plus').ariaLabel=t('Приблизить','Zoom in');
 $('close').ariaLabel=t('Закрыть','Close');
 $('empty').textContent=t('На доске пока нет материалов','This board is empty');
 $('empty').hidden=!!(data.items.length||data.groups.length);
 $('hint').textContent=t('Перетащите для перемещения · Колесо для масштаба · Клик по изображению для просмотра','Drag to pan · Scroll to zoom · Click an image to enlarge');
 const copy=$('copy');
 // Text stays literal, including markup. No destination is requested on load.
 for(const part of data.brief.split(/(https?:\/\/[^\s<>"']+)/i)){
  if(!/^https?:\/\//i.test(part)){copy.append(part);continue;}
  let url;
  try{url=new URL(part);}catch{copy.append(part);continue;}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password){copy.append(part);continue;}
  const link=document.createElement('a');
  link.textContent=part;link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';
  copy.append(link);
 }
 function picture(index){
  const button=document.createElement('button'),img=document.createElement('img');
  button.className='picture';button.ariaLabel=t('Увеличить изображение','Enlarge image')+' '+(index+1);
  img.alt='';img.draggable=false;img.src=data.images[index];
  button.append(img);
  button.onclick=()=>{
   detail.src=img.src;detail.alt=button.ariaLabel;
   lightbox.showModal();
  };
  return button;
 }
 lightbox.onclick=e=>{if(e.target!==detail)lightbox.close();};
 lightbox.onclose=()=>detail.removeAttribute('src');
 if(data.cover!==null)$('brief').prepend(picture(data.cover));
 else $('brief').className='textOnly';
 function place(node,item){
  Object.assign(node.style,{left:px(item.x),top:px(item.y),width:px(item.w),height:px(item.h)});
  world.append(node);return node;
 }
 const labels=[];
 for(const g of data.groups){
  const frame=place(document.createElement('div'),g);
  frame.className='frame';frame.style.color=g.color;
  const label=document.createElement('strong');
  label.textContent=g.label;label.title=g.label;label.style.color=g.color;
  labels.push({frame,label,g});
 }
 for(const item of data.items){
  if(item.image!==undefined){place(picture(item.image),item);continue;}
  const card=place(document.createElement('div'),item);
  if(item.colors){
   card.className='colors';card.style.borderRadius=px(item.h*item.radius/100);
   for(const color of item.colors){
    const swatch=document.createElement('div');
    swatch.style.backgroundColor=color;swatch.title=color;card.append(swatch);
   }
  }else{
   const text=document.createElement('div');
   text.className='note';text.textContent=item.text;
   Object.assign(text.style,item.style,{transform:'scale('+item.w/240+')'});
   card.append(text);
  }
 }
 for(const {label} of labels)world.append(label);
 let x=0,y=0,z=1,minZoom=.04,drag=null,auto=true;
 function draw(){
  world.style.transform='translate('+px(x)+','+px(y)+') scale('+z+')';
  const step=z*24,f=clamp((step-6)/12,0,1);
  board.style.setProperty('--dots',data.grid*f*f*(3-2*f)+'%');
  board.style.backgroundSize=px(step)+' '+px(step);
  board.style.backgroundPosition=px(x)+' '+px(y);
  $('percent').textContent=Number((100*z).toFixed(z<.1?2:0))+'%';
  for(const {frame,label,g} of labels){
   frame.style.borderRadius=px(g.radius/z);frame.style.borderWidth=px(1/z);
   Object.assign(label.style,{left:px(g.x-5/z),top:px(g.y-28/z),maxWidth:px(clamp(g.w*z,80,340)),transform:'scale('+1/z+')'});
  }
 }
 function fit(){
  auto=true;
  const w=board.clientWidth,h=board.clientHeight;
  const box=data.bounds;
  z=Math.max(.000001,Math.min(2,Math.max(1,w-62)/box.w,Math.max(1,h-148)/box.h));
  minZoom=Math.min(.04,z);
  x=w/2-(box.x+box.w/2)*z;y=h/2-18-(box.y+box.h/2)*z;draw();
 }
 function zoom(by,cx=board.clientWidth/2,cy=board.clientHeight/2){
  auto=false;
  const next=clamp(z*by,minZoom,6);
  x=cx-(cx-x)*next/z;y=cy-(cy-y)*next/z;z=next;draw();
 }
 function tab(show){
  $('overview').hidden=show;board.hidden=!show;
  $('briefTab').setAttribute('aria-pressed',String(!show));
  $('boardTab').setAttribute('aria-pressed',String(show));
  if(show){if(auto)fit();board.focus({preventScroll:true});}
 }
 $('briefTab').onclick=()=>tab(false);$('boardTab').onclick=()=>tab(true);
 $('fit').onclick=fit;$('minus').onclick=()=>zoom(.8);$('plus').onclick=()=>zoom(1.25);
 board.addEventListener('wheel',e=>{
  e.preventDefault();
  const r=board.getBoundingClientRect();
  zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode?16:1),-300,300)*.0018),e.clientX-r.left,e.clientY-r.top);
 },{passive:false});
 board.onpointerdown=e=>{
  if(e.button!==0||drag||e.target.closest('#tools'))return;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:x,top:y};
 };
 board.onpointermove=e=>{
  if(e.pointerId!==drag?.id)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!drag.moved){
   if(Math.hypot(dx,dy)<4)return;
   drag.moved=true;board.setPointerCapture(e.pointerId);board.classList.add('moving');
  }
  auto=false;x=drag.left+dx;y=drag.top+dy;draw();
 };
 function stop(e){
  if(e.pointerId!==drag?.id)return;
  drag=null;board.classList.remove('moving');
 }
 window.addEventListener('pointerup',stop);window.addEventListener('pointercancel',stop);
 board.onlostpointercapture=stop;
 board.addEventListener('pointerleave',e=>{if(!drag?.moved)stop(e);});
 window.addEventListener('blur',()=>{drag=null;board.classList.remove('moving');});
 window.addEventListener('resize',()=>{if(auto&&!board.hidden)fit();});
 board.onkeydown=e=>{
  if(e.key==='+'||e.key==='=')zoom(1.25);
  else if(e.key==='-')zoom(.8);
  else if(e.key==='0')fit();
  else if(['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)){
   auto=false;x+=({ArrowRight:-48,ArrowLeft:48}[e.key]||0);
   y+=({ArrowDown:-48,ArrowUp:48}[e.key]||0);draw();
  }else return;
  e.preventDefault();
 };
 tab(data.includeBrief===false);
}

const presentationCSS=`
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;height:100vh;height:100dvh;display:flex;flex-direction:column;overflow:hidden;background:var(--bg);color:var(--ink);font:15px/1.45 "Segoe UI",sans-serif}
button{color:inherit;font:inherit;background:transparent;border:none;cursor:pointer;padding:8px 15px;border-radius:10px;transition:background .16s ease,color .16s ease}
button:hover,button[aria-pressed=true]{color:var(--accent);background:color-mix(in srgb,var(--accent) 14%,transparent)}
button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
header,nav,#tools,.brand{display:flex;align-items:center}
header{gap:20px;padding:13px clamp(14px,3vw,54px);border-bottom:1px solid var(--line);background:linear-gradient(112deg,var(--wash),var(--panel) 55%);z-index:2}
.brand{font-size:15px;font-weight:800;letter-spacing:1.6px;gap:8px}
#name{font-size:14px;border-left:1px solid var(--line);padding-left:20px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
nav,#tools{gap:4px;padding:4px;background:var(--panel);border:1px solid var(--line);border-radius:14px;font-weight:600;font-size:14px}
nav{margin-left:auto}
#overview,#board{position:relative;flex:1;min-height:0}
#overview{overflow:auto;background:radial-gradient(ellipse at 10% 0%,var(--wash),transparent 55%)}
#brief{width:min(1220px,91vw);min-height:100%;margin:auto;padding:6vh 0;display:grid;grid-template-columns:minmax(0,1.12fr) minmax(0,1fr);gap:clamp(28px,5vw,86px);align-items:center}
#brief.textOnly{grid-template-columns:1fr;max-width:760px}
#brief .picture{justify-self:center;max-width:100%;min-width:0;border-radius:22px;overflow:hidden;box-shadow:0 20px 60px #0002}
#brief img{max-width:100%;max-height:72vh;display:block}
article{min-width:0;overflow-wrap:anywhere}
#eyebrow{color:var(--accent);font-weight:700;text-transform:uppercase;letter-spacing:2.5px;font-size:12px}
h1{font-size:clamp(32px,4.4vw,70px);letter-spacing:-.04em;line-height:1.06;margin:14px 0 26px}
#copy{white-space:pre-wrap;tab-size:4;font-size:clamp(16px,1.3vw,20px);line-height:1.62;color:var(--muted)}
a{color:var(--accent)}
.picture{display:block;cursor:zoom-in;padding:0;background:none!important;border-radius:0}
#board{outline:none;overflow:hidden;touch-action:none;user-select:none;cursor:grab;background-color:var(--canvas);background-image:radial-gradient(circle,color-mix(in srgb,var(--ink) var(--dots),transparent) 1px,transparent 1.4px)}
#world,#world>*{position:absolute;transform-origin:0 0}
#world{inset:0 auto auto 0}
#world img{display:block;width:100%;height:100%;pointer-events:none}
#world strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:600;pointer-events:none}
.frame{border:solid color-mix(in srgb,currentColor 40%,transparent);background:color-mix(in srgb,currentColor 7%,transparent)}
.note{transform-origin:0 0;white-space:pre-wrap;overflow-wrap:anywhere;width:240px;padding:12px 18px;min-height:74px;border:2px solid;border-radius:20px;line-height:1.42}
.colors{display:flex;overflow:hidden}.colors div{flex:1}
#board.moving,#board.moving *{cursor:grabbing}
#tools,#hint,#empty{position:absolute;left:50%;transform:translateX(-50%);white-space:nowrap}
#tools{bottom:24px;box-shadow:0 5px 22px #0002;cursor:default}
#tools button{font-size:20px;line-height:1.2;padding:6px 12px}
#tools #fit{font-size:14px;border-left:1px solid var(--line);border-radius:5px}
#percent{font-weight:400;min-width:56px;text-align:center;font-variant-numeric:tabular-nums}
#hint,#empty{color:var(--muted);pointer-events:none}
#hint{top:12px;font-size:12px;background:var(--panel);padding:5px 14px;border-radius:20px}
#empty{top:42%}
dialog{background:transparent;border:none;padding:0;overflow:visible;max-width:96vw;max-height:94vh}
dialog::backdrop{background:#08090bef}
#detail{display:block;max-height:92vh;max-width:94vw}
#close{position:fixed;right:16px;top:16px;background:#19191be6;color:white;font-size:25px;line-height:1;width:44px;padding:8px}
@media(max-width:720px){
 #brief{grid-template-columns:1fr;padding:26px 0;align-content:center}
 #brief img{max-height:45vh}
 #hint,#name{display:none}
 header{gap:8px;padding:10px}.brand{font-size:12px;gap:4px}nav button{padding:7px 8px;font-size:13px}
}
@media(prefers-reduced-motion:reduce){button{transition:none}}
`;

const htmlPresentation=(()=>{
 const limit=64*1024*1024;
 function documentBytes(scene,lang){
  // A fresh nonce allows only our viewer. User strings cannot terminate the script.
  const nonce=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
  const json=JSON.stringify(scene).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026');
  const html=`<!doctype html>
<html lang="${lang==='en'?'en':'ru'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Atlas</title><style>${presentationCSS}</style></head>
<body><header><div class="brand"><svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
<defs><linearGradient id="tone" x2="1" y2="1"><stop stop-color="var(--from)"/><stop offset="1" stop-color="var(--to)"/></linearGradient></defs>
<path fill="url(#tone)" d="M0 30 L14 2 H18 L32 30 H24 L16 14 L13 20 H16 L18 24 H11 L8 30 Z"/></svg>ATLAS</div>
<span id="name"></span><nav><button id="briefTab"></button><button id="boardTab"></button></nav></header>
<main id="overview"><section id="brief"><article><div id="eyebrow"></div><h1 id="heading"></h1><div id="copy"></div></article></section></main>
<section id="board" tabindex="0" aria-labelledby="boardTab" hidden><div id="world"></div><div id="empty"></div>
<div id="hint"></div><div id="tools"><button id="minus">−</button><output id="percent"></output><button id="plus">+</button><button id="fit"></button></div></section>
<dialog id="lightbox"><img id="detail" alt=""><button id="close" autofocus>×</button></dialog>
<script nonce="${nonce}">(${atlasPresentation.toString()})(${json});</script></body></html>`;
  const bytes=new TextEncoder().encode(html);
  if(bytes.length>limit)throw Error('limit');
  return bytes.buffer;
 }

 // Re-encode pixels, never original file bytes, filenames or embedded photo metadata.
 async function picture(id,remaining){
  const original=await invoke('original',{id,boardDetail:true});
  const bitmap=await createImageBitmap(new Blob([original]));
  const surface=document.createElement('canvas');
  try{
   const scale=Math.min(1,4096/Math.max(bitmap.width,bitmap.height));
   surface.width=Math.max(1,Math.round(bitmap.width*scale));
   surface.height=Math.max(1,Math.round(bitmap.height*scale));
   surface.getContext('2d').drawImage(bitmap,0,0,surface.width,surface.height);
   const blob=await new Promise(resolve=>surface.toBlob(resolve,'image/webp',.94));
   if(!blob||!['image/webp','image/png'].includes(blob.type))throw Error('encode');
   if(4*Math.ceil(blob.size/3)+32>remaining)throw Error('limit');
   return await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('read'));
    reader.readAsDataURL(blob);
   });
  }finally{bitmap.close();surface.width=0;}
 }
 function theme(){
  const css=getComputedStyle(canvas),colors={};
  for(const key of ['bg','ink','muted','panel','line','accent','wash','from','to']){
   colors[key]=css.getPropertyValue('--'+key).trim();
  }
  colors.canvas=css.backgroundColor;
  return {theme:colors,grid:parseFloat(css.getPropertyValue('--grid-opacity')||'12')};
 }

 // The brief view intentionally unmounts cards. Measure its note replicas with
 // the same fixed-width styles, without switching tabs or loading the library.
 function fromBrief(){
  const entries=[],holder=document.createElement('div');
  holder.className='boardNote';
  Object.assign(holder.style,{position:'fixed',visibility:'hidden',pointerEvents:'none'});
  try{
   for(const p of boardLayout()){
    if(!p.asset)continue;
    const entry={p};
    if(p.style===128)entry.ratio=stripData(p).height/100;
    else if(p.asset<0){
     const text=document.createElement('div');
     text.className='noteText';styleNote(text,p.style||0);text.textContent=p.body;
     holder.append(text);entry.text=text;
    }
    entries.push(entry);
   }
   document.body.append(holder);
   for(const entry of entries)if(entry.text)entry.ratio=entry.text.offsetHeight/240;
   return entries;
  }finally{holder.remove();}
 }
 function card({p,ratio},index){
  const rect={x:p.x,y:p.y,w:p.width,h:p.width*ratio};
  if(p.asset>0)return {...rect,image:index.get(libraryId(p))};
  if(p.style===128){
   const {colors,radius}=stripData(p);
   return {...rect,colors,radius};
  }
  const el=document.createElement('div');styleNote(el,p.style||0);
  const css=k=>el.style.getPropertyValue('--'+k);
  return {...rect,text:p.body,style:{backgroundColor:css('paper'),color:css('pen'),
   borderColor:css('stroke'),textAlign:css('align'),fontWeight:css('weight'),fontSize:css('type')}};
 }
 async function create(entries,plan,progress,options={}){
  const {includeBrief=true,includeCover=true,includeBoard=true}=options;
  const reference=includeBrief&&includeCover?model.spaces.find(s=>s.id===board).reference:null;
  const ids=new Set();
  if(reference)ids.add(reference);
  for(const {p} of entries)if(p.asset>0)ids.add(libraryId(p));
  const images=[],index=new Map();
  let remaining=limit;
  progress(0,ids.size);
  for(const id of ids){
   const src=await picture(id,remaining);
   index.set(id,images.length);images.push(src);remaining-=src.length;
   progress(images.length,ids.size);
  }
  const groups=(plan?.frames||[]).map(({p,x,y,w,h})=>({
   x,y,w,h,label:p.label||tr('Группа')+' '+p.cluster,radius:p.frame?.[5]??19,
   color:(p.frame?.[0]??-1)<0?'var(--accent)':frameHex(p.frame[0])
  }));
  const bounds=plan?{x:-plan.x,y:-plan.y,w:plan.worldWidth,h:plan.worldHeight}:{x:0,y:0,w:640,h:360};
  return documentBytes({...theme(),title:title.value,includeBrief,includeBoard,brief:includeBrief?brief.value:'',cover:reference?index.get(reference):null,
   images,groups,bounds,items:entries.map(entry=>card(entry,index))},document.documentElement.lang);
 }
 return {fromBrief,create};
})();
