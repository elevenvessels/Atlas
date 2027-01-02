'use strict';
(()=>{
 const main=q('main'),split=q('#split'),aside=q('aside');
 const key='atlas.library.width';
 let preferred=0,start;
 try{preferred=Number(localStorage.getItem(key))||0;}catch{}
 function layout(){
  if(!main.clientWidth)return;
  const available=main.clientWidth-2*parseFloat(getComputedStyle(main).paddingLeft)-16;
  const max=available-310;
  const width=Math.round(clamp(preferred||available*.345,212,max));
  main.style.setProperty('--library-width',width+'px');
  split.setAttribute('aria-valuemin',212);split.setAttribute('aria-valuemax',max);
  split.setAttribute('aria-valuenow',width);
 }
 function saveWidth(){
  try{localStorage.setItem(key,String(preferred));}catch{}
 }
 split.onpointerdown=e=>{
  if(e.button||start)return;
  start={id:e.pointerId,x:e.clientX,width:aside.offsetWidth};
  split.setPointerCapture(e.pointerId);
 };
 split.onpointermove=e=>{
  if(start?.id!==e.pointerId)return;
  preferred=clamp(start.width+e.clientX-start.x,212,Number(split.getAttribute('aria-valuemax')));
  layout();
 };
 split.onlostpointercapture=()=>{start=null;saveWidth();};
 split.ondblclick=()=>{preferred=0;layout();saveWidth();};
 split.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  const max=Number(split.getAttribute('aria-valuemax'));
  preferred=e.key==='Home'?212:e.key==='End'?max:clamp(aside.offsetWidth+(e.key==='ArrowLeft'?-16:16),212,max);
  layout();saveWidth();
 };
 new ResizeObserver(layout).observe(main);
})();

let editTimer;
document.addEventListener('pointerdown',()=>clearTimeout(editTimer),true);
document.addEventListener('keydown',()=>clearTimeout(editTimer),true);

// A gesture starting inside a dialog (e.g. selecting text) must not dismiss it.
const viewer=q('#viewer');
for(const dialog of document.querySelectorAll('dialog')){
 let outside=false;
 function backdrop(e){
  if(e.target!==dialog)return false;
  if(dialog===viewer)return true;
  const r=dialog.getBoundingClientRect();
  return e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom;
 }
 dialog.addEventListener('pointerdown',e=>{outside=e.button===0&&backdrop(e);});
 dialog.addEventListener('click',e=>{
  if(outside&&backdrop(e)&&dialog.dataset.recovery!=='busy'){
   if(dialog.id==='exportDialog'&&dialog.dataset.phase==='saving'){outside=false;return;}
   if(dialog===viewer)closeViewer();
   else if(dialog===noteDialog&&noteBody.value.trim())q('#noteForm').requestSubmit();
   else if(dialog===labelDialog)q('#labelForm').requestSubmit();
   else if(dialog===paletteDialog||dialog===noteDialog)dismissBoardEditor(dialog);
   else if(dialog===editor)closeEditor();
   else dialog.close();
  }
  outside=false;
 });
}
let viewing=null;
const viewerPick=button(''),viewerColor=document.createElement('output');
initPicker(viewerPick);
viewerPick.hidden=true;
viewerColor.className='viewerColor';
viewer.append(viewerPick,viewerColor);
const previousSlide=q('#viewerPrev'),nextSlide=q('#viewerNext');
const inspectToggle=q('#inspectToggle'),inspectPanel=q('#inspectPanel'),locateReference=q('#locateReference');
const copyStatus=q('#copyRefStatus');
q('#copyRefName').onclick=async()=>{
 const s=viewing,asset=s?.displayed;
 if(!asset||s.closing||s.loading)return;
 let message;
 try{
  await navigator.clipboard.writeText(asset.name);
  message='Название скопировано';
 }catch{
  const range=document.createRange();
  range.selectNodeContents(q('#inspectName'));
  if(viewing!==s||s.displayed!==asset||inspectPanel.hidden)return;
  const selection=window.getSelection();
  selection.removeAllRanges();selection.addRange(range);
  message='Нажмите Ctrl+C для копирования';
 }
 if(viewing===s&&s.displayed===asset&&!inspectPanel.hidden)copyStatus.textContent=tr(message);
};
function renderDetails(){
 copyStatus.textContent='';
 const s=viewing;
 if(inspectPanel.hidden||!s?.image)return;
 const a=s.displayed;
 q('#inspectName').textContent=a.name;
 q('#inspectSize').textContent=s.image.naturalWidth+' × '+s.image.naturalHeight+' px';
 q('#inspectTags').textContent=a.tags?.trim()||tr('Без тегов');
 q('#inspectDescription').textContent=a.description?.trim()||tr('Без описания');
 q('#inspectUsage').textContent=usage(a);
 locateReference.hidden=!s.fromBoard;
 inspectPanel.scrollTop=0;
}
function setDetails(open){
 inspectPanel.hidden=!open;
 inspectToggle.setAttribute('aria-expanded',String(open));
 if(open)renderDetails();
 revealControls();
}
inspectToggle.onclick=()=>setDetails(inspectPanel.hidden);
locateReference.onclick=async()=>{
 const s=viewing;
 if(!s?.fromBoard||s.closing||s.loading||s.pan)return;
 const entries=[...cards.values()].filter(({p})=>p.asset>0&&libraryId(p)===s.displayed.id);
 if(!entries.length)return;
 await closeViewer();
 setPicked(entries.map(({p})=>p.asset));
 canvas.focus({preventScroll:true});
 camera().touched=true;
 fit(entries,true);
};
let idleTimer;
function revealControls(){
 if(!viewing||viewing.closing)return;
 viewer.classList.remove('idle');
 clearTimeout(idleTimer);
 if(!inspectPanel.hidden)return;
 idleTimer=setTimeout(()=>viewer.classList.add('idle'),2000);
}
for(const type of ['pointermove','pointerdown','wheel','keydown','focusin'])
 viewer.addEventListener(type,revealControls);
previousSlide.onclick=()=>stepSlide(-1);
nextSlide.onclick=()=>stepSlide(1);
const reducedViewerMotion=matchMedia('(prefers-reduced-motion: reduce)');
function openViewer(asset,source,items){
 const fromEditor=editor.open&&editor.contains(source);
 if(viewing||pending||gesture||libraryDrag||(!fromEditor&&q('dialog[open]')))return;
 const index=items.findIndex(a=>a.id===asset.id);
 if(index<0)return;
 viewing={items,index,fromBoard:canvas.contains(source),origin:source.getBoundingClientRect(),image:null,closing:false};
 previousSlide.hidden=nextSlide.hidden=items.length<2;
 q('#slideInfo').hidden=true;
 viewer.showModal();
 revealControls();
 loadSlide(viewing);
}
function discardSlide(image){
 if(!image)return;
 image.remove();
 if(image.src)URL.revokeObjectURL(image.src);
}
// Decode only one original at a time, skipping superseded arrow presses.
async function loadSlide(s){
 if(s.loading)return;
 s.loading=true;
 try{
  while(viewing===s&&!s.closing){
   const index=s.index,asset=s.items[index],image=new Image();
   image.alt=asset.name;image.draggable=false;
   try{
    image.src=await originalURL(asset.id);
    if(viewing===s&&!s.closing&&s.index===index)await image.decode();
   }catch(error){
    discardSlide(image);
    if(s.index!==index)continue;
    if(viewing===s&&!s.closing){
     show(tr('Не удалось показать файл: ')+tr(String(error)));
     closeViewer();
    }
    return;
   }
   if(viewing!==s||s.closing||s.index!==index){discardSlide(image);continue;}
   const previous=s.image;
   s.picker?.dispose();
   discardSlide(previous);
   Object.assign(s,{image,z:1,x:0,y:0,pan:null});
   image.style.width='min(96vw, '+(94*image.naturalWidth/image.naturalHeight)+'dvh)';
   viewer.append(image);
   viewerPick.hidden=false;
   labelAction(viewerPick,'Пипетка');
   s.picker=setupPicker(asset,viewer,image,viewerPick,viewerColor,()=>viewing===s&&s.image===image&&!s.closing,image);
   s.displayed=asset;
   inspectToggle.hidden=false;
   renderDetails();
   q('#slideName').textContent=asset.name;
   q('#slideCount').textContent=(index+1)+tr(' из ')+s.items.length;
   q('#slideInfo').hidden=false;
   revealControls();
   if(!reducedViewerMotion.matches){
    const target=image.getBoundingClientRect(),r=s.origin;
    const dx=r.x+r.width/2-target.x-target.width/2;
    const dy=r.y+r.height/2-target.y-target.height/2;
    const scale=clamp(Math.min(r.width/target.width,r.height/target.height),.04,1);
    const start=previous?'translateX('+s.direction*24+'px)':'translate('+dx+'px,'+dy+'px) scale('+scale+')';
    image.animate([{transform:start,opacity:.25},{transform:'none',opacity:1}],
     {duration:previous?175:300,easing:'cubic-bezier(.18,.8,.24,1)'});
   }
   return;
  }
 }finally{s.loading=false;}
}
viewer.addEventListener('keydown',e=>{
 const s=viewing;
 if(!s||s.closing||e.altKey||e.ctrlKey||e.metaKey)return;
 if(e.code==='KeyI'&&!e.isComposing&&!e.repeat&&!inspectToggle.hidden&&!viewer.classList.contains('picking')){
  e.preventDefault();setDetails(inspectPanel.hidden);return;
 }
 if(inspectPanel.contains(e.target)&&['ArrowUp','ArrowDown'].includes(e.key))return;
 const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-1,ArrowDown:1}[e.key];
 if(!step)return;
 e.preventDefault();
 stepSlide(step);
});
function stepSlide(step){
 const s=viewing;
 if(!s||s.closing||s.pan||s.items.length<2)return;
 s.direction=step;
 s.index=(s.index+step+s.items.length)%s.items.length;
 loadSlide(s);
}
function drawSlide(){
 const s=viewing;
 if(!s?.image||s.closing)return;
 const limitX=Math.max(0,(s.image.offsetWidth*s.z-viewer.clientWidth)/2);
 const limitY=Math.max(0,(s.image.offsetHeight*s.z-viewer.clientHeight)/2);
 s.x=clamp(s.x,-limitX,limitX);s.y=clamp(s.y,-limitY,limitY);
 s.image.classList.toggle('zoomed',s.z>1);
 s.image.style.transform='translate('+s.x+'px,'+s.y+'px) scale('+s.z+')';
}
window.addEventListener('resize',drawSlide);
viewer.addEventListener('wheel',e=>{
 if(inspectPanel.contains(e.target))return;
 e.preventDefault();
 const s=viewing;
 if(!s?.image||s.closing||s.pan)return;
 s.image.getAnimations().forEach(a=>a.cancel());
 const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?viewer.clientHeight:1);
 const z=clamp(s.z*Math.exp(-clamp(delta,-400,400)*.002),1,16);
 const x=e.clientX-viewer.clientWidth/2,y=e.clientY-viewer.clientHeight/2;
 s.x=x-(x-s.x)*z/s.z;s.y=y-(y-s.y)*z/s.z;s.z=z;
 drawSlide();
 if(e.target===s.image)s.picker?.move(e);
},{passive:false});
viewer.addEventListener('pointerdown',e=>{
 const s=viewing;
 if(viewer.classList.contains("picking")||!s||s.closing||s.pan||s.z<=1||e.button!==0||e.target!==s.image)return;
 s.pan={id:e.pointerId,x:e.clientX-s.x,y:e.clientY-s.y};
 s.image.setPointerCapture(e.pointerId);
});
viewer.addEventListener('pointermove',e=>{
 const s=viewing;
 if(s?.pan?.id!==e.pointerId)return;
 s.x=e.clientX-s.pan.x;s.y=e.clientY-s.pan.y;drawSlide();
});
for(const type of ['pointerup','pointercancel','lostpointercapture']){
 viewer.addEventListener(type,e=>{if(viewing?.pan?.id===e.pointerId)viewing.pan=null;});
}
async function closeViewer(){
 const session=viewing;
 if(!session||session.closing)return;
 session.closing=true;
 inspectToggle.hidden=true;
 setDetails(false);
 session.picker?.dispose();
 viewerPick.hidden=true;
 clearTimeout(idleTimer);
 if(session.image&&!reducedViewerMotion.matches){
  await viewer.animate([{opacity:1},{opacity:0}],{duration:160,easing:'ease-in',fill:'forwards'}).finished;
 }
 viewer.close();
 viewer.getAnimations().forEach(animation=>animation.cancel());
 discardSlide(session.image);
 viewing=null;
}
viewer.oncancel=e=>{e.preventDefault();if(!viewing?.picker?.cancel())closeViewer();};
q('#viewerClose').onclick=closeViewer;
