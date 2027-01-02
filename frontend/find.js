'use strict';
(()=>{
 const dialog=q('#findDialog'),input=q('#findInput'),list=q('#findList'),status=q('#findStatus');
 const lower=s=>s.toLowerCase();
 function matches(term){
  const needle=lower(term),hits=[],names=new Map();
  function add(kind,name,value,target){
   const start=lower(value).indexOf(needle);
   if(start<0)return;
   hits.push({kind,name,value,start,end:start+term.length,...target});
  }
  for(const s of model.spaces){
   const current=dirty&&board===s.id;
   const name=current?title.value:s.title;
   names.set(s.id,name);
   add('Пространство','',name,{id:s.id});
   add('Бриф',name,current?brief.value:s.brief,{id:s.id});
  }
  for(const n of model.notes){
   if(n.style!==128&&names.has(n.board))add('Заметка',names.get(n.board),n.body,{id:n.board,note:n.asset});
  }
  for(const asset of model.assets)if(asset.tags)add('Теги',asset.name,asset.tags,{asset});
  return hits;
 }
 async function go(hit){
  if(pending||closing||!dialog.open)return;
  if(hit.asset){dialog.close();edit(hit.asset);return;}
  pending=true;input.disabled=true;
  try{
   await save();
   if(!dialog.open)return;
   dialog.close();
   spaceMap.hide();enter(hit.id);
   if(hit.quick){brief.focus({preventScroll:true});return;}
   if(hit.note!=null){
    tab(false);select(hit.note);focusSelection();
   }else{
    const field=hit.kind==='Бриф'?brief:title;
    field.focus();field.setSelectionRange(hit.start,hit.end);
   }
  }catch(error){status.textContent=tr('Ошибка: ')+tr(String(error));}
  finally{pending=false;input.disabled=false;}
 }
 function render(){
  const archived=new Set(model.spaces.filter(s=>s.archived).map(s=>s.id));
  const term=input.value.trim(),hits=term?matches(term):spaceShortcuts.hits();
  list.replaceChildren();list.scrollTop=0;
  status.textContent=!term?tr('Пространства, брифы, заметки и теги'):hits.length?tr('Найдено ')+hits.length:tr('Нет совпадений');
  let offset=0;
  function more(){
   const end=Math.min(offset+50,hits.length);
   for(;offset<end;offset++){
    const hit=hits[offset],row=document.createElement('button');
    const meta=document.createElement('small'),line=document.createElement('span'),mark=document.createElement('mark');
    meta.textContent=(archived.has(hit.id)?tr('Архив')+' · ':'')+tr(hit.kind)+(hit.name?' · '+hit.name:'');
    if(hit.quick)line.textContent=hit.value;
    else{
     mark.textContent=hit.value.slice(hit.start,hit.end);
     line.append((hit.start>24?'…':'')+hit.value.slice(Math.max(0,hit.start-24),hit.start),mark,hit.value.slice(hit.end,hit.end+90));
    }
    row.append(meta,line);row.onclick=()=>go(hit);list.append(row);
   }
   if(offset<hits.length){
    const next=document.createElement('button');next.textContent=tr('Показать ещё');
    next.onclick=()=>{next.remove();const i=offset;more();list.children[i].focus();};
    list.append(next);
   }
  }
  more();
 }
 input.oninput=render;
 dialog.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Enter'&&e.target===input){e.preventDefault();list.firstElementChild?.click();}
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();
  const down=e.key==='ArrowDown';
  const next=e.target===input?(down?list.firstElementChild:list.lastElementChild):
   (down?e.target.nextElementSibling:e.target.previousElementSibling);
  (next||input).focus();
 };
 function open(){
  if(!model.version||pending||closing||gesture||libraryDrag||q('dialog[open]'))return;
  input.value='';render();dialog.showModal();input.focus();
 }
 q('#findAll').onclick=open;
 q('#findClose').onclick=()=>dialog.close();
 document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.code==='KeyK'){
   e.preventDefault();if(!e.repeat)open();
  }
 });
})();
