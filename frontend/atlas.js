'use strict';
const q=s=>document.querySelector(s), canvas=q('#canvas'), status=q('#status');
const invoke=window.__TAURI__.core.invoke;
const previews=new Map();
let model={spaces:[],assets:[],placements:[]}, board=1, gesture=null, pending=false;
const boardName=id=>model.spaces.find(s=>s.id===id)?.title;
const toast=q('#toast');
let toastTimer;
function show(message,temporary=false){
 clearTimeout(toastTimer);
 if(!temporary){
  toast.classList.remove('visible');status.textContent=message;return;
 }
 toast.textContent=message;toast.classList.add('visible');
 toastTimer=setTimeout(()=>toast.classList.remove('visible'),1900);
}
// Limit simultaneous full-size decodes and skip rows already scrolled away.
const queue=[];
let active=0;
function pump(){
 while(active<4 && queue.length){
  const {id,images}=queue.shift();
  if(!images.size)continue;
  active++;
  invoke('preview',{id}).then(src=>{
   for(const image of images)image.src=src;
  },e=>{if(images.size)show(tr('Не удалось показать файл: ')+tr(String(e)));})
  .finally(()=>{active--;pump();});
 }
}
// Share one request while at least one visible image needs this asset.
const observer=new IntersectionObserver(entries=>{
 for(const {target:im,isIntersecting} of entries){
  if(!im.isConnected)continue;
  const id=Number(im.dataset.id);
  if(!isIntersecting){releaseImage(im);continue;}
  requestImage(im,id);
 }
});
function requestImage(im,id){
 let images=previews.get(id);
 if(!images){
  images=new Set([im]);previews.set(id,images);
  queue.push({id,images});pump();
 }
 const existing=images.values().next().value;
 if(existing?.src)im.src=existing.src;
 images.add(im);
}
function releaseImage(im){
 const id=Number(im.dataset.id), images=previews.get(id);
 if(images?.delete(im)&&!images.size)previews.delete(id);
 im.removeAttribute('src');
}
function clearImages(container){
 for(const im of container.querySelectorAll('img')){
  observer.unobserve(im);
  releaseImage(im);
 }
 container.replaceChildren();
}
function imageFor(a,onBoard=false){
 const im=document.createElement('img');
 im.alt='';im.draggable=false;im.dataset.id=a.id;
 if(onBoard)requestImage(im,a.id);else observer.observe(im);
 return im;
}
function button(text){const b=document.createElement('button');b.type='button';b.textContent=text;return b;}
const lib=q('#library'), search=q('#search');
const editor=q('#editor'), fields=['name','tags','description'];
let filtered=[], selected;
let assetIndex,usageIndex,spaceIndex,assetsSource,placementSource,spacesSource;
function libraryId(p){return p.asset>0&&p.body?Number(p.body):p.asset;}
function indexModel(){
 if(model.assets!==assetsSource){
  assetsSource=model.assets;
  assetIndex=new Map(assetsSource.map(a=>[a.id,a]));
 }
 if(model.spaces!==spacesSource){
  spacesSource=model.spaces;
  spaceIndex=new Map(spacesSource.map(s=>[s.id,s]));
 }
 if(model.placements!==placementSource){
  placementSource=model.placements;usageIndex=new Map();
  for(const p of placementSource){
   const id=libraryId(p);
   if(!usageIndex.has(id))usageIndex.set(id,new Set());
   usageIndex.get(id).add(p.board);
  }
 }
}
function decide(question,action,detail='',options=[]){
 const dialog=q('#decision'),copies=q('#copies');
 if(dialog.open)return Promise.resolve(false);
 q('#question').textContent=tr(question);q('#accept').textContent=tr(action);
 q('#detail').textContent=detail;
 copies.hidden=!options.length;copies.replaceChildren(...options);
 dialog.returnValue='';dialog.showModal();
 return new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='ok'&&(copies.value||true)),{once:true}));
}
let editorInitial;
function editorChanged(){return editor.open&&fields.some((k,i)=>editorInitial[i]!==q('#'+k).value);}
async function closeEditor(){
 if(!pending&&(!editorChanged()||await decide('Отменить изменения?','Не сохранять')))editor.close();
}
function usage(a){
 indexModel();
 const boards=[...(usageIndex.get(a.id)||[])].map(id=>spaceIndex.get(id)?.title);
 return boards.length?tr('На досках: ')+boards.join(', '):tr('Пока без размещений');
}
function edit(a,fromCanvas=false){
 q("#tagField").hidden=fromCanvas;
 selected=a.id;
 for(const key of fields)q('#'+key).value=a[key];
 q('#usage').textContent=usage(a);
 q('#error').textContent='';
 const picture=q('#picture');
 clearImages(picture);
 const preview=imageFor(a,true);
 preview.alt=a.name;
 preview.decoding='async';
 const current=()=>editor.open&&picture.contains(preview);
 const frame=document.createElement('div'),tools=document.createElement('div');
 frame.className='assetPreview';tools.className='assetColors';
 const expand=button(''),pick=button(''),value=document.createElement('output');
 expand.className='assetExpand';expand.dataset.icon='expand';labelAction(expand,'Развернуть изображение');
 initPicker(pick);
 frame.append(preview,expand);tools.append(pick,value);
 expand.onclick=()=>{
  const ids=new Set(model.placements.filter(p=>p.board===board).map(libraryId));
  const list=fromCanvas?model.assets.filter(item=>ids.has(item.id)):filtered;
  openViewer(a,preview,list.includes(a)?list:[a]);
 };
 const picker=setupPicker(a,frame,preview,pick,value,current);
 editorInitial=fields.map(k=>q('#'+k).value);
 editor.oncancel=e=>{e.preventDefault();if(!picker.cancel())closeEditor();};
 editor.onclose=()=>{
  picker.dispose();
  if(!editor.open){editor.onclose=editor.oncancel=null;clearImages(picture);}
 };
 // The library may have supplied an already decoded preview.
 const renderColors=()=>{
  if(current()&&preview.naturalWidth&&!tools.querySelector('.palette'))tools.append(makePalette(preview));
 };
 preview.onload=renderColors;
 picture.append(frame,tools);
 editor.showModal();
 if(preview.complete)renderColors();
}
q('#close').onclick=closeEditor;

q('#metadata').onsubmit=async e=>{
 e.preventDefault();
 if(pending)return;
 const data={asset:selected};
 for(const key of fields)data[key]=q('#'+key).value;
 if(q('#tagField').hidden)data.tags=null;
 else data.tags=[...new Set(data.tags.split(',').map(t=>t.trim()).filter(Boolean))].join(', ');
 if(await act('edit',data,tr('Изменения сохранены на всех досках.')))editor.close();
};
search.oninput=()=>{lib.scrollTop=0;updateLibrary();};
const rows=new Map();
function libraryLayout(width){
 const columns=width<416?1:Math.floor(width/208);
 return {columns,rowHeight:columns===1?150:242};
}
let layoutColumns=1,layoutHeight=150;
function renderRows(){
 if(!filtered.length||!lib.clientWidth)return;
 const {columns,rowHeight}=libraryLayout(lib.clientWidth);
 const anchor=Math.floor(lib.scrollTop/layoutHeight)*layoutColumns;
 const spacer=lib.querySelector('.librarySpace');
 if(!spacer)return;
 spacer.style.height=Math.ceil(filtered.length/columns)*rowHeight+'px';
 if(columns!==layoutColumns){
  layoutColumns=columns;layoutHeight=rowHeight;
  lib.classList.toggle('tiles',columns>1);
  lib.scrollTop=Math.floor(anchor/columns)*rowHeight;
 }
 const first=Math.max(0,Math.floor(lib.scrollTop/rowHeight)-1)*columns;
 const end=Math.min(filtered.length,(Math.ceil((lib.scrollTop+lib.clientHeight)/rowHeight)+1)*columns);
 for(const [i,el] of rows){
  if((i<first||i>=end)&&!el.contains(document.activeElement)){
   clearImages(el);el.remove();rows.delete(i);
  }
 }
 for(let i=first;i<end;i++){
   if(rows.has(i))continue;
   const a=filtered[i];
   const el=document.createElement('article');el.className='asset';el.dataset.asset=a.id;
   const details=button('');details.className='details';
   const info=document.createElement('span');
   for(const [tag,text] of [['strong',a.name],['small',a.tags||tr('Без тегов')],['small',usage(a)]]){
    const line=document.createElement(tag);line.textContent=text;line.title=text;info.append(line);
   }
   const frame=document.createElement('div');frame.className='thumb';
   frame.append(imageFor(a));details.append(frame,info);el.append(details);
   details.onclick=e=>{
    const overThumb=frame.contains(document.elementFromPoint(e.clientX,e.clientY));
    if(!e.detail||!overThumb){edit(a);return;}
    if(e.detail===2){openViewer(a,frame.querySelector('img'),filtered);return;}
    if(e.detail===1)editTimer=setTimeout(()=>{
     if(details.isConnected&&!drawer.inert&&!pending&&!q('dialog[open]'))edit(a);
    },300);
   };
   const actions=document.createElement('div');actions.className='buttons';
   const added=usageIndex.get(a.id)?.has(board);
   if(canvas.hidden){
    const ref=button(tr('В бриф'));ref.dataset.icon='reference';
    ref.onclick=()=>setReference(a.id);
    actions.append(ref);
   }else if(added){
    const locate=button(tr('Найти на мудборде'));locate.dataset.icon='locate';
    locate.onclick=()=>{
     const hit=model.placements.find(p=>p.board===board&&libraryId(p)===a.id);
     if(hit&&!gesture&&!pending){select(hit.asset);fit(hit.asset,true);}
    };
    actions.append(locate);
   }else{
    makeDraggable(details,a.id);details.classList.add('draggable');
    const hint=document.createElement('small');hint.textContent=tr('Перетащить на холст');
    actions.append(hint);
   }
   el.append(actions);

   rows.set(i,el);
   lib.insertBefore(el,Array.from(lib.children).find(child=>Number(child.dataset.index)>i)??null);
   el.dataset.index=i;
 }
 for(const [i,el] of rows){
  el.style.top=Math.floor(i/columns)*rowHeight+'px';
  el.style.left=(i%columns)*100/columns+'%';
  el.style.width=100/columns+'%';
 }
}
lib.addEventListener('scroll',renderRows);
new ResizeObserver(renderRows).observe(lib);
const searchText=new WeakMap(),tagFilter=q('#tagFilter');
let taggedAssets,tagIndex;
function tagsOf(asset){
 return asset.tags.split(',').map(t=>t.trim()).filter(Boolean);
}
function indexTags(){
 if(taggedAssets===model.assets)return;
 taggedAssets=model.assets;tagIndex=new Map();
 for(const a of model.assets){
  for(const name of tagsOf(a)){
   const key=name.toLowerCase();
   if(!tagIndex.has(key))tagIndex.set(key,{name,ids:new Set()});
   tagIndex.get(key).ids.add(a.id);
  }
 }
 const old=tagFilter.value,options=document.createDocumentFragment();
 options.append(new Option(tr('Все теги'),''));
 for(const [key,{name,ids}] of [...tagIndex].sort(([a],[b])=>a.localeCompare(b)))
  options.append(new Option(name+' · '+ids.size,key));
 tagFilter.replaceChildren(options);
 tagFilter.value=tagIndex.has(old)?old:'';
 q('#tagBar').hidden=!tagIndex.size;
}
tagFilter.onchange=()=>{lib.scrollTop=0;updateLibrary();};
q('#tagReset').onclick=()=>{tagFilter.value='';tagFilter.onchange();};
function batchTags(items){
 const dialog=q('#batchTags'),field=q('#batchValue'),error=q('#batchError');
 const add=q('#batchAdd'),remove=q('#batchRemove'),close=q('#batchClose');
 const unique=new Set(items.filter(p=>p.asset>0).map(libraryId));
 const shared=new Set(model.spaces.filter(s=>s.id!==board).map(s=>s.reference));
 for(const p of model.placements)if(p.board!==board)shared.add(libraryId(p));
 const ids=[...unique].filter(id=>!shared.has(id));
 const names=new Set(ids.flatMap(id=>tagsOf(assetIndex.get(id))));
 q('#batchOptions').replaceChildren(...[...names].map(name=>new Option(name,name)));
 q('#batchInfo').textContent=tr('Оригиналов для правки')+' · '+ids.length+' / '+unique.size+
  (unique.size>ids.length?' — '+tr('Общие с другими пространствами пропущены')+' · '+(unique.size-ids.length):'');
 field.value='';error.textContent='';
 add.disabled=remove.disabled=field.disabled=!ids.length;
 close.onclick=()=>dialog.close();
 dialog.oncancel=e=>{if(pending)e.preventDefault();};
 async function apply(drop){
  if(pending||!ids.length)return;
  const tag=field.value.trim();
  if(!tag||tag.includes(',')){error.textContent=tr('Введите один тег без запятых.');field.focus();return;}
  pending=close.disabled=field.disabled=add.disabled=remove.disabled=true;
  try{
   const changes=await invoke('change_tags',{board,ids,tag,remove:drop});
   for(const [id,tags] of changes){
    const a=assetIndex.get(id);a.tags=tags;searchText.delete(a);
   }
   taggedAssets=null;updateLibrary();dialog.close();
   show(tr('Изменено оригиналов')+' · '+changes.length,true);
  }catch(e){error.textContent=tr(String(e));}
  finally{pending=close.disabled=field.disabled=add.disabled=remove.disabled=false;}
 }
 add.onclick=()=>apply(false);remove.onclick=()=>apply(true);
 dialog.showModal();
}
function updateLibrary(){
 indexModel();
 indexTags();
 const tagged=tagIndex.get(tagFilter.value)?.ids;
 q('#tagReset').disabled=!tagged;
 const terms=search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
 filtered=model.assets.filter(a=>{
  if(tagged&&!tagged.has(a.id))return false;
  if(!terms.length)return true;
  if(!searchText.has(a))searchText.set(a,fields.map(k=>a[k]).join(' ').toLowerCase());
  const text=searchText.get(a);
  return terms.every(t=>text.includes(t));
 });
 q('#count').textContent=tr('Найдено ')+filtered.length+tr(' из ')+model.assets.length+' · PNG, JPEG, WebP';
 const scroll=lib.scrollTop;
 clearImages(lib);rows.clear();
 if(filtered.length){
  const space=document.createElement('div');
  space.className='librarySpace';
  space.style.height=Math.ceil(filtered.length/layoutColumns)*layoutHeight+'px';
  lib.append(space);
 }else{
  const empty=document.createElement('p');
  empty.textContent=model.assets.length?tr('Нет совпадений. Измени запрос.'):tr('Выбери одно или несколько изображений через «Импорт…».');
  const panel=document.createElement('div'),action=button(tr(model.assets.length?'Очистить поиск':'Импортировать'));
  panel.className='libraryEmpty';
  if(!model.assets.length){
   const heading=document.createElement('strong');heading.textContent=tr('Добавьте первые изображения');panel.append(heading);
  }
  action.onclick=()=>{
   if(model.assets.length){search.value='';tagFilter.value='';updateLibrary();search.focus();}
   else q('#import').click();
  };
  panel.append(empty,action);lib.append(panel);
 }
 lib.scrollTop=scroll;renderRows();
}
function update(animate=false){
 updateLibrary();if(canvas.hidden)paintReference();else paintBoard(animate);
}
async function act(command,args,message){
 if(pending||gesture)return;
 pending=true;q('#import').disabled=true;
 try { const result=await invoke(command,args);if(command==='import_images'){
    if(!result){show(tr('Импорт отменён.'));return;}
    message=tr('Добавлено: ')+result.added+'.';
    if(result.reused)message+=' · '+tr('Уже в библиотеке: ')+result.reused;
    if(result.errors.length)message+=tr(' Пропущено: ')+result.errors.length+'. '+result.errors.slice(0,2).map(s=>s.replace(/[^—]+$/,v=>' '+tr(v.trim()))).join(' · ');
   }model=await invoke('snapshot');update();

   show(message,!result?.errors?.length);return true;
 }catch(e){if(command==='edit')q('#error').textContent=tr(String(e));show(tr('Ошибка: ')+tr(String(e)));}
 finally{pending=false;q('#import').disabled=false;}
}
q('#import').addEventListener('click',()=>act('import_images',{english:root.lang==='en'},''));

function dominantColors(data,limit=6){
 const bins=new Map();
 for(let i=0;i<data.length;i+=4){
  const r=data[i],g=data[i+1],b=data[i+2],a=data[i+3];
  if(a<32)continue;
  const key=(r>>5)*64+(g>>5)*8+(b>>5);
  const bin=bins.get(key)||[0,0,0,0];
  bin[0]+=r*a;bin[1]+=g*a;bin[2]+=b*a;bin[3]+=a;
  bins.set(key,bin);
 }
 const colors=[],ranked=[...bins.values()].sort((a,b)=>b[3]-a[3])
  .map(bin=>bin.slice(0,3).map(n=>Math.round(n/bin[3])));
 for(const distance of (limit>6?[48,24,1]:[48])){
  for(const rgb of ranked){
   if(colors.some(c=>Math.hypot(...rgb.map((v,i)=>v-c[i]))<distance))continue;
   colors.push(rgb);
   if(colors.length===limit)break;
  }
  if(colors.length===limit)break;
 }
 return colors.map(rgb=>'#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('').toUpperCase());
}
function sampleColors(img,limit=6){
 const sample=document.createElement('canvas');
 sample.width=sample.height=80;
 const ctx=sample.getContext('2d');
 if(!ctx)return [];
 ctx.drawImage(img,0,0,80,80);
 const light=hex=>.2126*parseInt(hex.slice(1,3),16)+.7152*parseInt(hex.slice(3,5),16)+.0722*parseInt(hex.slice(5),16);
 return dominantColors(ctx.getImageData(0,0,80,80).data,limit).sort((a,b)=>light(b)-light(a));
}
async function copySwatch(swatch){
 const hex=swatch.title;
 try{
  await navigator.clipboard.writeText(hex);
  swatch.classList.add('copied');
  clearTimeout(swatch.feedback);
  swatch.feedback=setTimeout(()=>swatch.classList.remove('copied'),950);
 }catch{window.prompt(tr('Скопируйте HEX'),hex);}
}
function swatchRow(colors){
 const row=document.createElement('div');row.className='palette';
 for(const hex of colors){
  const swatch=button('');swatch.type='button';
  swatch.style.backgroundColor=hex;swatch.title=hex;
  swatch.setAttribute('aria-label',tr('Скопировать цвет ')+hex);
  swatch.onclick=()=>copySwatch(swatch);
  row.append(swatch);
 }
 return row;
}
function makePalette(img){
 return swatchRow(sampleColors(img));
}

function initPicker(pick){
 pick.className='assetPicker';pick.innerHTML='<svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M9 6l9 9M11 8l5-5a3 3 0 0 1 4 4l-5 5M10 8L3 15v4l-1 3 3-1h4l7-7"/></svg>';labelAction(pick,'Пипетка');
 pick.setAttribute('aria-pressed','false');
}
function lensPosition(x,y,w,h){
 const offset=(v,size,length)=>Math.max(4,Math.min(size-length-4,v+length+22<=size?v+18:v-length-18));
 return [offset(x,w,132),offset(y,h,166)];
}
function pixelPoint(rect,x,y,w,h){
 return [Math.max(0,Math.min(w-1,Math.floor((x-rect.left)*w/rect.width))),
         Math.max(0,Math.min(h-1,Math.floor((y-rect.top)*h/rect.height)))];
}
function setupPicker(asset,frame,preview,pick,value,current,original=null,onPick=null){
 let active=false,timer,raf=0,point;
 const lens=document.createElement('div'),code=document.createElement('span');
 lens.className='pixelLens';lens.popover='manual';lens.setAttribute('aria-hidden','true');
 const sample=document.createElement('canvas');
 sample.width=sample.height=11;
 lens.append(sample,code);
 function hide(){
  cancelAnimationFrame(raf);raf=0;
  if(lens.matches(':popover-open'))lens.hidePopover();
  lens.remove();
 }
 const ctx=sample.getContext('2d',{willReadFrequently:true});
 function mode(on){
  active=on;
  if(!on)hide();
  frame.classList.toggle('picking',on);
  pick.setAttribute('aria-pressed',String(on));
  clearTimeout(timer);
  value.textContent=on?tr('Выберите точку'):'';
 }
 pick.onclick=async()=>{
  if(active){mode(false);return;}
  if(!original){
   pick.disabled=true;value.textContent=tr('Загрузка…');
   let url;
   try{
    url=await originalURL(asset.id);
    if(!current())return;
    const image=new Image();image.src=url;await image.decode();
    if(!current())return;
    original=image;
   }catch(error){
    if(current()){value.textContent='';(onPick?value:q('#error')).textContent=tr('Не удалось показать файл: ')+tr(String(error));}
    return;
   }finally{if(url)URL.revokeObjectURL(url);pick.disabled=false;}
  }
  mode(true);
 };
 function read(e){
  const [x,y]=pixelPoint(preview.getBoundingClientRect(),e.clientX,e.clientY,original.naturalWidth,original.naturalHeight);
  ctx.clearRect(0,0,11,11);
  ctx.drawImage(original,x-5,y-5,11,11,0,0,11,11);
  const bytes=ctx.getImageData(5,5,1,1).data;
  const hex='#'+Array.from(bytes.slice(0,3),v=>v.toString(16).padStart(2,'0')).join('').toUpperCase();
  if(onPick&&!bytes[3]){code.textContent=tr('Прозрачный пиксель');return null;}
  pick.style.setProperty('--sample',hex);
  code.textContent=hex;
  return hex;
 }
 function move(e){
  if(!active)return;
  point=e;
  if(raf)return;
  raf=requestAnimationFrame(()=>{
   raf=0;
   if(!active||!current())return;
   read(point);
   const [left,top]=lensPosition(point.clientX,point.clientY,innerWidth,innerHeight);
   lens.style.left=left+'px';lens.style.top=top+'px';
   if(!lens.isConnected){
    preview.closest('dialog').append(lens);
    lens.showPopover();
   }
  });
 }
 preview.onpointermove=move;
 preview.onpointerleave=hide;
 preview.onclick=async e=>{
  if(!active)return;
  const hex=read(e);
  if(!hex)return;
  mode(false);
  if(onPick){onPick(hex);return;}
  value.textContent=hex;
  timer=setTimeout(()=>value.textContent='',1500);
  try{await navigator.clipboard.writeText(hex);}
  catch{if(current())window.prompt(tr('Скопируйте HEX'),hex);}
 };
 return {
  move,
  cancel(){if(!active)return false;mode(false);return true;},
  dispose(){mode(false);original=null;pick.onclick=null;pick.style.removeProperty('--sample');preview.onpointermove=preview.onpointerleave=preview.onclick=null;}
 };
}
