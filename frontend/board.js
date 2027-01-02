'use strict';
const spaces=q('#spaces'),title=q('#title'),brief=q('#brief'),creator=q('#creator');
const cameras=new Map(), cards=new Map();
let chosen=null,dirty=false;
const camera=()=>cameras.get(board);
const clamp=(value,lo,hi)=>Math.max(lo,Math.min(hi,value));
const controls=[spaces,title,brief,q('#save'),q('#backup'),q('#restore'),q('#new')];
function listSpaces(){
 spaces.replaceChildren(...model.spaces.map(s=>new Option([s.archived?tr('Архив')+' · ':'',spaceEmoji(s.id),s.title].filter(Boolean).join(' '),s.id)));
 spaces.value=board;
}
function enter(id){
 board=id;chosen=null;
 const space=model.spaces.find(s=>s.id===board);
 title.value=space.title;brief.value=space.brief;
 dirty=false;q('#dirty').textContent='';
 try{
  const draft=JSON.parse(localStorage.getItem(draftKey(id)));
  if(typeof draft?.title==='string'&&typeof draft.brief==='string'){
   title.value=draft.title;brief.value=draft.brief;dirty=true;
   q('#dirty').textContent=tr('Черновик восстановлен');
  }
 }catch{}
 listSpaces();tab(true);spaceShortcuts.visit(id);
}
const mainPane=q('main'),drawer=q('#drawer'),cover=q('#cover');
let referenceImage=null;
const referenceArea=q('.reference'),frame=q('#coverFrame');
function referenceSize(w,h,ratio){
 const width=Math.min(w,h*ratio);
 return {width,height:width/ratio};
}
function fitReference(){
 const image=cover.querySelector('img');
 if(!image){frame.style.width=frame.style.height='100%';return;}
 const size=referenceSize(referenceArea.clientWidth,referenceArea.clientHeight,image.naturalWidth/image.naturalHeight);
 frame.style.width=size.width+'px';frame.style.height=size.height+'px';
}
new ResizeObserver(fitReference).observe(referenceArea);
function library(open){
 if(!open&&libraryDrag)stopLibraryDrag();
 mainPane.classList.toggle('expanded',open);
 drawer.inert=q('#split').inert=!open;
 for(const id of ['#briefLibrary','#openLibrary'])q(id).setAttribute('aria-expanded',String(open));
 if(open){renderRows();search.focus({preventScroll:true});}
}
function toggleLibrary(){library(drawer.inert);}
q('#openLibrary').onclick=q('#briefLibrary').onclick=toggleLibrary;
cover.onclick=()=>library(true);
q('#closeLibrary').onclick=()=>{
 library(false);q(canvas.hidden?'#briefLibrary':'#openLibrary').focus();
};
function paintReference(){
 const id=model.spaces.find(s=>s.id===board)?.reference;
 const asset=model.assets.find(a=>a.id===id);
 referenceImage?.remove();referenceImage=null;fitReference();
 q('#clearCover').hidden=!asset;q('#coverEmpty').hidden=false;
 if(!asset)return;
 const image=new Image();referenceImage=image;image.alt=asset.name;image.draggable=false;
 image.onload=()=>{
  if(referenceImage!==image)return;
  q('#coverEmpty').hidden=true;cover.append(image);fitReference();
 };
 invoke('preview',{id,large:true}).then(src=>{
  if(referenceImage===image)image.src=src;
 },e=>{if(referenceImage===image)show(tr('Не удалось показать файл: ')+tr(String(e)));});
}
async function setReference(asset){
 if(pending||gesture)return;
 pending=true;
 try{
  await invoke('set_reference',{board,asset});
  model.spaces.find(s=>s.id===board).reference=asset;
  paintReference();library(false);updateLibrary();
  show(tr('Референс обновлён.'),true);
 }catch(e){show(tr('Ошибка: ')+tr(String(e)));}
 finally{pending=false;}
}
q('#clearCover').onclick=()=>setReference(null);
function tab(isBrief){
 library(false);
 mainPane.classList.toggle('overview',isBrief);
 q('#briefPane').hidden=!isBrief;
 for(const el of [canvas,q('.tools'),q('#hint')])el.hidden=isBrief;
 updateLibrary();
 if(isBrief){
  clearBoard();chosen=null;
  paintReference();
 }else{
  paintBoard();canvas.focus({preventScroll:true});
 }
}
const draftKey=id=>'atlas.draft.'+model.profile+'.'+id;
let saving=Promise.resolve(),saveTimer,closing=false;
function journal(){
 try{
  localStorage.setItem(draftKey(board),JSON.stringify({title:title.value,brief:brief.value}));
  return true;
 }catch{return false;}
}
title.oninput=brief.oninput=()=>{
 dirty=true;q('#dirty').textContent=tr(journal()?'Есть несохранённые изменения':'Не удалось записать черновик');
 clearTimeout(saveTimer);
 if(title.value.trim())saveTimer=setTimeout(()=>save(true).catch(e=>show(tr('Ошибка: ')+tr(String(e)))),500);
};
function save(auto=false){
 clearTimeout(saveTimer);
 saving=saving.catch(()=>{}).then(async()=>{
  if(!dirty)return;
  const raw=title.value,data={board,title:raw.trim(),brief:brief.value};
  await invoke('save_workspace',{...data,automatic:auto});
  Object.assign(model.spaces.find(s=>s.id===data.board),{title:data.title,brief:data.brief});
  if(board===data.board&&title.value===raw&&brief.value===data.brief){
   if(!auto)title.value=data.title;
   dirty=false;q('#dirty').textContent=tr('Сохранено');
   try{localStorage.removeItem(draftKey(board));}catch{}
  }
  listSpaces();if(!drawer.inert)updateLibrary();
 });
 return saving;
}
window.atlasClose=async()=>{
 if(closing||q('#decision').open)return;
 closing=true;
 try{
  while(pending)await new Promise(resolve=>setTimeout(resolve,50));
  if(!await confirmDiscard())return;
  title.disabled=brief.disabled=true;
  try{await save();await mapWrites;}
  catch(e){
   if(!await decide(dirty&&journal()?'Закрыть с черновиком?':'Закрыть без сохранения?','Закрыть Atlas',tr(String(e))))return;
  }
  await automaticCopies.finish();
  await invoke('finish_close');
 }catch(e){show(tr('Ошибка: ')+tr(String(e)));}
 finally{closing=false;title.disabled=brief.disabled=false;}
};
async function recover(){
 await automaticCopies.finish();
 const ids=await invoke('backups');
 if(!ids.length)return show(tr('Нет резервных копий'));
 const options=ids.map(id=>new Option(backupLabel(id),id));
 const dialog=q('#decision'),copies=q('#copies'),detail=q('#detail');
 const form=dialog.querySelector('form'),accept=q('#accept'),older=q('#olderCopy');
 const cancel=form.querySelector('button[value=cancel]');
 const hint=tr('Atlas восстановит копию в отдельную папку. Текущие данные сохранятся.');
 const listeners=new AbortController(),events={signal:listeners.signal};
 let path=null;
 function paint(state,reason=''){
  const busy=state==='busy',failed=state==='failed';
  dialog.dataset.recovery=state;
  copies.disabled=accept.disabled=cancel.disabled=busy;
  older.hidden=!failed||copies.selectedIndex+1>=ids.length;
  accept.textContent=failed?tr('Повторить попытку'):tr('Восстановить');
  detail.textContent=busy?tr('Проверяю файлы и восстанавливаю копию…'):
   failed?tr('Не удалось восстановить копию.')+' '+reason:hint;
 }
 // Only a successful, verified restore should dismiss the chooser with OK.
 form.addEventListener('submit',async e=>{
  if(dialog.dataset.recovery==='busy'){e.preventDefault();return;}
  if(e.submitter!==accept)return;
  e.preventDefault();
  const choice=copies.value;
  paint('busy');
  try{
   path=await invoke('archive',{restore:true,choice});
   dialog.close('ok');
  }catch(error){
   paint('failed',tr(String(error)));
   copies.focus();
  }
 },events);
 dialog.addEventListener('cancel',e=>{
  if(dialog.dataset.recovery==='busy')e.preventDefault();
 },events);
 copies.addEventListener('change',()=>paint('ready'),events);
 older.addEventListener('click',()=>{
  if(older.hidden)return;
  copies.selectedIndex++;
  paint('ready');copies.focus();
 },events);
 try{
  dialog.dataset.recovery='ready';
  const decision=decide('Восстановить копию','Восстановить',hint,options);
  copies.focus();
  await decision;
 }finally{
  listeners.abort();
  delete dialog.dataset.recovery;
  copies.disabled=accept.disabled=cancel.disabled=false;
  older.hidden=true;
 }
 if(!path)return;
 show(tr('Восстановлено отдельно: ')+path);
 if(await decide('Открыть копию?','Открыть',path))await invoke('open_recovered',{name:path.split(/[\\/]/).pop()});
}
async function transferSpace(id,duplicate=false){
 const dialog=q('#transfer'),message=q('#transferError'),done=q('#transferDone'),meter=dialog.querySelector('progress');
 const heading=q('#transferTitle');
 heading.textContent=tr(duplicate?'Копирование пространства и оригиналов…':id?'Подготовка и экспорт пространства…':'Проверка и импорт пространства…');
 message.hidden=done.hidden=true;
 meter.hidden=false;
 dialog.oncancel=e=>{if(done.hidden)e.preventDefault();};
 done.onclick=()=>dialog.close();
 dialog.showModal();
 try{
  const result=await invoke(duplicate?'duplicate_space':'transfer_space',{board:id,english:document.documentElement.lang==='en'});
  dialog.close();
  if(!result)show(tr('Операция отменена.'),true);
  return result;
 }catch(error){
  heading.textContent=tr(duplicate?'Не удалось создать копию':id?'Экспорт не выполнен':'Импорт не выполнен');
  meter.hidden=true;
  message.textContent=tr(String(error));
  message.hidden=done.hidden=false;
  done.focus();
  return null;
 }
}
q('#saveAtlas').onclick=()=>workspace('pack');
q('#loadAtlas').onclick=()=>workspace('unpack');
async function workspace(action,source){
 const next=Number(spaces.value);
 spaces.value=board;
 if(pending||gesture||libraryDrag)return;
 pending=true;controls.forEach(el=>el.disabled=true);
 try{
  await save();
  if(action==='pack'){
   q('#exportDialog').close();
   if(await transferSpace(board))show(tr('Пространство экспортировано.'),true);
  }
  if(action==='unpack'||action==='duplicate'){
   const duplicate=action==='duplicate';
   if(duplicate){
    if(!await decide('Дублировать пространство?','Дублировать',source.title+' · '+tr('Бриф, доска и оригиналы займут дополнительное место.')))return;
   }else creator.close();
   const id=await transferSpace(duplicate?source.id:null,duplicate);
   if(id){
    try{model=await invoke('snapshot');}
    catch{throw tr(duplicate?'Копия создана. Перезапусти Atlas, чтобы увидеть её.':'Импорт завершён. Открой карту заново.');}
    rememberEmoji(id,model.map_state.find(m=>m.board===id)?.emoji??'');
    await spaceMap.transition(()=>{spaceMap.hide();enter(id);});
    show(tr('Пространство · ')+boardName(id));
   }
  }
  if(action==='map')await spaceMap.transition(()=>{
   library(false);clearBoard();clearImages(lib);rows.clear();
   referenceImage?.remove();referenceImage=null;
   spaceMap.show();
  });
  if(action==='switch')enter(next);
  if(action==='board')await spaceMap.transition(()=>tab(false),q('#boardTab'));
  if(action==='create'){
   const emoji=q('#emojiGrid [aria-pressed=true]')?.textContent??'';
   const name=q('#newTitle').value.trim();
   const initialBrief=q('#templatePreview').textContent;
   const id=await invoke('create_space',{emoji,title:name,initialBrief});
   // The new space and map entry are committed together. A second read could
   // fail after creation and leave the user looking at a stale map.
   model.spaces=model.spaces.concat({id,title:name,brief:initialBrief,reference:null});
   model.map_state=model.map_state.concat({board:id,emoji,x:null,y:null});
   creator.close();
   rememberEmoji(id,emoji);
   await spaceMap.transition(()=>{spaceMap.hide();enter(id);});
   if(initialBrief){
    const start=initialBrief.indexOf('\n')+1;
    brief.setSelectionRange(start,start);brief.scrollTop=0;
   }
  }
  if(action==='save')show(tr('Бриф сохранён.'),true);
  if(action==='restore')await recover();
  if(action==='backup'){
   await automaticCopies.finish();
   await persistMap(model.spaces.map(s=>s.id));
   show(tr('Копия сохранена: ')+await invoke('archive',{restore:false}));
  }
  if(action==='switch'||action==='create')show(tr('Пространство · ')+boardName(board));
 }catch(e){show(tr('Ошибка: ')+tr(String(e)));if(creator.open)creator.close();}
 finally{pending=false;controls.forEach(el=>el.disabled=false);if(action==='create'&&!brief.hidden)brief.focus();}
}
spaces.onchange=()=>workspace('switch');
// Fixed prompts only. The preview is the exact text inserted at creation.
const briefTemplates={
 brand:[
  ['Что предлагает бренд и чем отличается от конкурентов?','What does the brand offer and how does it stand out?'],
  ['Для кого он создан и в какой ситуации его выбирают?','Who chooses it and in what situation?'],
  ['Какие три качества должна передавать айдентика?','Which three qualities should the identity convey?'],
  ['Что сохранить из прежнего стиля? Чего избегать?','What should stay from the current identity? What should we avoid?'],
  ['Где будет использоваться айдентика и какие версии нужны?','Where will the identity appear and which variants are needed?'],
  ['Какие файлы передаём, кому и к какой дате?','Which files are due, who receives them and when?']
 ],
 poster:[
  ['Как называется событие и что в нём главное?','What is the event called and what makes it worth attending?'],
  ['Когда и где оно пройдёт? Укажите часовой пояс и адрес.','When and where will it take place? Include the time zone and address.'],
  ['Кто увидит афишу и что должен заметить первым?','Who will see the poster and what should they notice first?'],
  ['Какой текст, логотипы и отметки обязательны?','Which copy, logos and credits are required?'],
  ['Как купить билет или зарегистрироваться?','How do people buy tickets or register?'],
  ['Какие размеры, вылеты для печати и сроки нужны?','Which dimensions, print bleeds and deadlines apply?']
 ],
 web:[
  ['Какую задачу посетитель должен решить?','Which task should visitors complete?'],
  ['Откуда он приходит и какое действие будет целевым?','Where do visitors come from and what action counts as success?'],
  ['Какие экраны и переходы нужны для основного сценария?','Which screens and transitions form the main flow?'],
  ['Что показывать при загрузке, ошибке и отсутствии данных?','What should appear while loading, on error and when there is no data?'],
  ['Какие устройства, языки и требования доступности учесть?','Which devices, languages and accessibility requirements matter?'],
  ['Кто готовит контент, принимает макеты и когда нужен результат?','Who supplies content, who approves designs and when is delivery due?']
 ]
};
const templateChoice=q('#briefTemplate'),templatePreview=q('#templatePreview');
function previewTemplate(){
 const prompts=briefTemplates[templateChoice.value]||[];
 const language=document.documentElement.lang==='en'?1:0;
 templatePreview.textContent=prompts.map((pair,i)=>(i+1)+'. '+pair[language]+'\n').join('\n\n');
 templatePreview.hidden=!prompts.length;
 templatePreview.scrollTop=0;
}
templateChoice.onchange=previewTemplate;
q('#new').onclick=()=>{
 q('#newTitle').value='';templateChoice.value='';previewTemplate();resetEmoji();creator.showModal();
};
q('#cancel').onclick=()=>creator.close();
q('#create').onsubmit=e=>{e.preventDefault();workspace('create');};
for(const id of ['save','backup','restore'])q('#'+id).onclick=()=>workspace(id);
q('#briefTab').onclick=()=>{if(!pending&&!gesture&&!libraryDrag)tab(true);};
q('#boardTab').onclick=()=>workspace('board');

function copyRows(rows,selected,offset){
 let nextImage=2**40,nextNote=-1,nextGroup=1;
 const partial=new Set(),groups=new Map(),ids=new Map();
 for(const p of rows){
  nextImage=Math.max(nextImage,p.asset+1);
  nextNote=Math.min(nextNote,p.asset-1);
  nextGroup=Math.max(nextGroup,p.cluster+1);
  if(p.cluster&&!selected.has(itemKey(p)))partial.add(p.cluster);
 }
 const source=rows.filter(p=>selected.has(itemKey(p)));
 for(const p of source)if(p.asset)ids.set(p.asset,p.asset>0?nextImage++:nextNote--);
 return source.map(p=>{
  const whole=p.cluster&&!partial.has(p.cluster);
  if(whole&&!groups.has(p.cluster))groups.set(p.cluster,nextGroup++);
  const frame=whole&&p.frame?[...p.frame]:null;
  if(frame?.[3]){frame[1]+=offset;frame[2]+=offset;}
  let body=p.asset>0?String(libraryId(p)):p.body;
  if(p.style===128){
   const data=stripData(p);
   if(ids.has(data.source))body=stripBody({...data,source:ids.get(data.source)});
  }
  return {...p,body,locked:false,asset:ids.get(p.asset)||0,x:p.asset?p.x+offset:0,y:p.asset?p.y+offset:0,
   label:whole?p.label:'',cluster:whole?groups.get(p.cluster):0,frame};
 });
}
let selectedEmpty=0;
function selectEmpty(cluster){
 select(null);selectedEmpty=cluster;draw();
}
async function duplicateSelection(keys=selectedEmpty?new Set(['frame-'+selectedEmpty]):new Set(pickedIds)){
 if(!keys.size||pending||gesture||libraryDrag)return;
 const before=boardLayout(),copies=copyRows(before,keys,32/camera().z);
 if(!copies.length)return;
 if(await commitLayout(before,before.concat(copies),false,'Копия создана')){
  setPicked(copies.map(p=>p.asset).filter(Boolean));draw();
  if(!pickedIds.size)selectEmpty(copies[0].cluster);
 }
}
// Keep the selection's top-left corner and use cached world sizes only.
function arrangeCards(before,rows,mode,views){
 const gap=24;
 const columns=mode==='row'?rows.length:mode==='column'?1:Math.ceil(Math.sqrt(rows.length));
 const order=rows.slice().sort(mode==='row'
  ?(a,b)=>a.x-b.x||a.y-b.y||a.asset-b.asset
  :(a,b)=>a.y-b.y||a.x-b.x||a.asset-b.asset);
 const widths=Array(columns).fill(0),heights=Array(Math.ceil(rows.length/columns)).fill(0);
 let left=Infinity,top=Infinity;
 for(const [i,p] of order.entries()){
  left=Math.min(left,p.x);top=Math.min(top,p.y);
  const col=i%columns,row=Math.floor(i/columns);
  widths[col]=Math.max(widths[col],p.width);
  if(columns===rows.length)continue;
  const view=views.get(p.asset);
  if(!view||(p.asset>0&&!view.measured)||!Number.isFinite(view.ratio)||view.ratio<=0)return null;
  heights[row]=Math.max(heights[row],Math.ceil(p.width*view.ratio));
 }
 function offsets(sizes,start){
  return sizes.map(size=>{const pos=start;start+=size+gap;return pos;});
 }
 const xs=offsets(widths,left),ys=offsets(heights,top);
 const positions=new Map(order.map((p,i)=>[p.asset,{...p,x:xs[i%columns],y:ys[Math.floor(i/columns)]}]));
 return before.map(p=>positions.get(p.asset)??p);
}
function focusSelection(){
 const list=pickedItems().filter(Boolean);
 const group=selectedEmpty||(groupAction.classList.contains('splitGroup')&&list[0]?.p.cluster);
 const rect=group?clusterFrames.get(group)?.world:null;
 if(rect)list.push({p:{x:rect.x,y:rect.y,width:rect.w},ratio:rect.h/rect.w});
 if(!list.length)return;
 camera().touched=true;fit(list);
}
const helpDialog=q('#helpDialog'),boardMenu=q('#boardMenu');
function showKeys(){
 const keys=q('#keyList');keys.replaceChildren();
 for(const [name,shortcut] of [
  ['Поиск по всему Atlas','Ctrl + K'],['Показать всё','Ctrl + 0'],['Приблизить выделение','F'],['Дублировать','Ctrl + D'],
  ['Перемещение по доске','H / '+tr('Удерживать пробел')],['Без привязки','Alt + '+tr('Перетаскивание')],
  ['Выделить несколько','Shift + '+tr('Клик')],['Сгруппировать','Ctrl + G'],['Разгруппировать','Ctrl + Shift + G'],
  ['Отменить действие','Ctrl + Z'],['Повторить действие','Ctrl + Shift + Z'],['Удалить с доски','Del'],
  ['Сохранить бриф','Ctrl + S'],['Снять выделение','Esc'],['Горячие клавиши','?']
 ]){
  const row=document.createElement('div'),kbd=document.createElement('kbd');
  kbd.textContent=shortcut;row.append(tr(name),kbd);keys.append(row);
 }
 helpDialog.showModal();
}
q('#shortcuts').onclick=showKeys;
q('#closeHelp').onclick=()=>helpDialog.close();
document.addEventListener('keydown',e=>{
 if(e.key==='?'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!gesture&&!libraryDrag&&!q('dialog[open]')&&
    !e.target.closest?.('input,textarea,select,[contenteditable=true]')){
  e.preventDefault();showKeys();
 }
});
canvas.oncontextmenu=e=>{
 e.preventDefault();
 if(pending||gesture||libraryDrag)return;
 if(paletteTarget!==null)paletteMode(null);
 if(groupTool)toggleGroupTool(false);
 const item=e.target.closest('.card'),frame=e.target.closest('.clusterName,.clusterFrame');
 const cluster=Number(frame?.dataset.cluster),before=boardLayout();
 if(cluster&&clusterFrames.get(cluster)?.empty)selectEmpty(cluster);
 else if(cluster)setPicked(before.filter(p=>p.cluster===cluster&&p.asset).map(p=>p.asset));
 else if(item){
  const id=Number(item.dataset.asset);
  if(!pickedIds.has(id))setPicked([id]);
 }else if(!e.target.closest('.groupBox'))setPicked([]);
 draw();
 const keys=new Set(pickedIds);
 if(cluster&&!keys.size)keys.add('frame-'+cluster);
 const rows=before.filter(p=>keys.has(itemKey(p))),one=rows[0],locked=rows.some(p=>p.locked);
 const whole=cluster||groupAction.classList.contains('splitGroup')&&one?.cluster;
 boardMenu.replaceChildren();
 function action(label,fn,shortcut='',danger=false){
  const b=button(tr(label));b.type='button';
  if(danger)b.className='remove';
  if(shortcut){const key=document.createElement('kbd');key.textContent=shortcut;b.append(key);}
  b.onclick=()=>{boardMenu.close();fn();};
  boardMenu.append(b);
 }
 if(!rows.length){
  action('Добавить заметку',()=>openNote(null,e));
  action('Сгруппировать',()=>toggleGroupTool(true));
  action('Палитра',()=>paletteMode(0));
  action('Показать всё',()=>q('#fit').click(),'Ctrl + 0');
  action('Экспорт доски',()=>q('#exportButton').click());
  action('Горячие клавиши',showKeys,'?');
 }else{
  if(!cluster&&rows.length===1){
   if(one.asset>0){
    action('Открыть изображение',()=>openBoardViewer(item));
    action('Править данные',()=>edit(assetIndex.get(libraryId(one)),true));
    action('Палитра',()=>bindStrip(one.asset));
   }else if(!locked){
    if(one.style===128)action('Параметры палитры',()=>openStrip(one.asset));
    else action('Править заметку',()=>openNote(one));
   }
  }
  if(rows.some(p=>p.asset>0))action('Теги выделения',()=>batchTags(rows));
  if(whole&&!locked)action('Изменить группу',()=>renameGroup(whole));
  action('Приблизить выделение',focusSelection,'F');
  action('Дублировать',()=>duplicateSelection(keys),'Ctrl + D');
  if(!locked&&rows.length>1&&rows.every(p=>p.asset&&!p.cluster)){
   function arrange(mode){
    const after=arrangeCards(before,rows,mode,cards);
    if(!after)return show(tr('Не удалось определить размеры. Проверьте загрузку карточек.'),true);
    commitLayout(before,after,false,'Карточки выровнены');
   }
   action('Выровнять в ряд',()=>arrange('row'));
   action('Выровнять в столбец',()=>arrange('column'));
   if(rows.length>2)action('Разложить по сетке',()=>arrange('grid'));
  }
  if(!locked&&one.asset&&(whole||rows.length>1)){
   action(whole?'Разгруппировать':'Сгруппировать',()=>changeGroup(!!whole),whole?'Ctrl + Shift + G':'Ctrl + G');
  }
  action(locked?'Разблокировать':'Заблокировать',()=>commitLayout(before,before.map(p=>keys.has(itemKey(p))?{...p,locked:!locked}:p)));
  if(!locked){
   if(whole)action(one.asset?'Удалить группу с содержимым':'Удалить пустую группу',()=>commitLayout(before,before.filter(p=>!keys.has(itemKey(p))).map(p=>withoutSource(p,keys))),'',true);
   else action('Удалить с доски',()=>removeBoardItems([...keys]),'Del',true);
  }
 }
 boardMenu.showModal();
 boardMenu.style.left=clamp(e.clientX,6,innerWidth-boardMenu.offsetWidth-6)+'px';
 boardMenu.style.top=clamp(e.clientY,6,innerHeight-boardMenu.offsetHeight-6)+'px';
};

const boardHistory=new Map();
function boardLayout(){
 return [...model.placements,...model.notes,...(model.empty_groups||[])].filter(p=>p.board===board).sort(layoutOrder);
}
function layoutOrder(a,b){return a.asset-b.asset||a.cluster-b.cluster;}
function itemKey(p){return p.asset||'frame-'+p.cluster;}
function emptyRow(board,cluster,label,frame){
 return {board,cluster,label,frame,asset:0,x:0,y:0,width:0,body:null,style:0};
}
function reconcileFrames(before,rows,preserve){
 const occupied=new Set(rows.filter(p=>p.asset).map(p=>p.cluster));
 const result=rows.filter(p=>p.asset||!occupied.has(p.cluster));
 if(preserve)for(const p of before){
  if(!p.asset||!p.cluster||occupied.has(p.cluster))continue;
  const world=preserve.get(p.cluster)?.world;
  const frame=world?[p.frame?.[0]??-1,world.x,world.y,world.w,world.h,p.frame?.[5]??19]:p.frame;
  if(frame?.[3])result.push(emptyRow(p.board,p.cluster,p.label||'',frame));
  occupied.add(p.cluster);
 }
 return result;
}
function changesBetween(before,after){
 const left=new Map(before.map(p=>[itemKey(p),p])),right=new Map(after.map(p=>[itemKey(p),p]));
 const changes=[];
 for(const id of new Set([...left.keys(),...right.keys()])){
  const a=left.get(id),b=right.get(id);
  if(!a||!b||!!a.locked!==!!b.locked||a.x!==b.x||a.y!==b.y||a.width!==b.width||a.cluster!==b.cluster||a.body!==b.body||(a.style||0)!==(b.style||0)||(a.label||"")!==(b.label||"")||String(a.frame??"")!==String(b.frame??""))
   changes.push({id,old:a&&{...a},next:b&&{...b}});
 }
 return changes;
}
function replayChanges(layout,changes,redo){
 const rows=new Map(layout.map(p=>[itemKey(p),p]));
 for(const change of changes){
  const expected=redo?change.old:change.next,p=redo?change.next:change.old;
  const found=rows.get(change.id);
  if(!!expected!==!!found||(found&&changesBetween([expected],[found]).length))return null;
  if(p)rows.set(change.id,{...p});else rows.delete(change.id);
 }
 return [...rows.values()].sort(layoutOrder);
}
function historyForBoard(){
 if(!boardHistory.has(board))boardHistory.set(board,{undo:[],redo:[]});
 return boardHistory.get(board);
}
function rememberChange(before,after,changes=changesBetween(before,after)){
 if(!changes.length)return;
 const h=historyForBoard();
 h.undo.push(changes);h.redo.length=0;
 if(h.undo.length>100)h.undo.shift();
}
async function commitLayout(before,rows,history=false,message='Доска изменена',preserve=null){
 if(pending||gesture||libraryDrag)return false;
 const after=reconcileFrames(before,rows,preserve).sort(layoutOrder);
 const changes=changesBetween(before,after);
 if(!changes.length)return false;
 if(!history&&changes.some(c=>c.old?.locked&&c.next?.locked!==false)){
  show(tr('Выделение заблокировано'));return false;
 }
 pending=true;
 try{
  await invoke('save_layout',{board,delta:true,before:changes.map(c=>c.old).filter(Boolean),after:changes.map(c=>c.next).filter(Boolean)});
  if(!history)rememberChange(before,after,changes);
  const libraryChanged=before.filter(p=>p.asset>0).length!==after.filter(p=>p.asset>0).length;
  model.empty_groups=(model.empty_groups||[]).filter(p=>p.board!==board).concat(after.filter(p=>p.asset===0));
  model.placements=model.placements.filter(p=>p.board!==board).concat(after.filter(p=>p.asset>0));
  model.notes=model.notes.filter(p=>p.board!==board).concat(after.filter(p=>p.asset<0));
  paintBoard(libraryChanged);
  if(libraryChanged)updateLibrary();
  if(message!=='Положение и размер сохранены.'&&message!=='Доска изменена')show(tr(message),true);
  else show(tr(message));
  return true;
 }catch(error){show(tr('Ошибка: ')+tr(String(error)));return false;}
 finally{pending=false;}
}
async function undoBoard(redo){
 const h=historyForBoard(),from=redo?h.redo:h.undo,to=redo?h.undo:h.redo;
 const changes=from.at(-1);if(!changes)return;
 const before=boardLayout(),after=replayChanges(before,changes,redo);
 if(!after){show(tr('Доска изменилась. Откройте её заново.'));return;}
 if(await commitLayout(before,after,true,redo?'Действие повторено':'Действие отменено')){
  to.push(from.pop());setPicked(changes.map(c=>c.id).filter(id=>cards.has(id)));draw();
 }
}
function removeBoardItems(ids){
 const before=boardLayout(),removed=new Set(ids);
 return commitLayout(before,before.filter(p=>!removed.has(p.asset)).map(p=>p.style===128?withoutSource(p,removed):p),false,'Доска изменена',clusterFrames);
}
function changeGroup(split){
 if(!pickedIds.size||(!split&&pickedIds.size<2))return;
 const existing=cards.get(pickedIds.values().next().value)?.p.cluster;
 if(!split&&existing&&[...pickedIds].every(key=>cards.get(key)?.p.cluster===existing)
    &&[...cards.values()].every(({p})=>p.cluster!==existing||pickedIds.has(p.asset)))return;
 const before=boardLayout(),cluster=split?0:before.reduce((n,p)=>Math.max(n,p.cluster+1),1);
 return commitLayout(before,before.map(p=>pickedIds.has(p.asset)?{...p,cluster,label:"",frame:null}:p));
}
const groupAction=q('#groupAction');
function refreshGroupButton(){
 if(groupTool)return;
 const id=cards.get(chosen)?.p.cluster;
 const grouped=!!id&&[...pickedIds].every(key=>cards.get(key)?.p.cluster===id)
  &&[...cards.values()].every(({p})=>p.cluster!==id||pickedIds.has(p.asset));
 groupAction.classList.toggle('splitGroup',grouped);
 labelAction(groupAction,grouped?'Разгруппировать':'Сгруппировать');
}
let groupTool=false;
const clusterFrames=new Map(),labelDialog=q('#labelDialog'),groupName=q('#groupName');
let editingGroup,frameDraft=null;
function boardEmpties(){
 return (model.empty_groups||[]).filter(p=>p.board===board);
}
function draftGroup(rect,c){
 const cluster=boardLayout().reduce((n,p)=>Math.max(n,p.cluster+1),1);
 frameDraft=emptyRow(board,cluster,'',[-1,(rect.x-c.x)/c.z,(rect.y-c.y)/c.z,rect.w/c.z,rect.h/c.z,19]);
 draw();renameGroup(cluster);
}
labelDialog.addEventListener('close',()=>{frameDraft=null;draw();});
q('#deleteFrame').onclick=async()=>{
 const before=boardLayout();
 if(await commitLayout(before,before.filter(p=>p.asset||p.cluster!==editingGroup)))labelDialog.close();
};
const handTool=q('#handTool');
let handLocked=false,spaceHeld=false;
function refreshHand(){
 const on=handLocked||spaceHeld||!!gesture?.hand;
 canvas.classList.toggle('handMode',on);
 handTool.setAttribute('aria-pressed',String(on));
}
function toggleHand(){
 if(paletteTarget!==null)paletteMode(null);
 if(gesture||libraryDrag)return;
 if(groupTool)toggleGroupTool(false);
 handLocked=!handLocked;refreshHand();
 canvas.focus({preventScroll:true});
}
handTool.onclick=toggleHand;
function releaseSpace(){spaceHeld=false;refreshHand();}
window.addEventListener('keyup',e=>{if(e.code==='Space')releaseSpace();});
window.addEventListener('blur',()=>{
 if(gesture?.hand)cancel();
 releaseSpace();
});
function toggleGroupTool(on){
 if(on&&paletteTarget!==null)paletteMode(null);
 if(on){handLocked=false;releaseSpace();}
 groupTool=on;canvas.classList.toggle('groupTool',on);
 groupAction.setAttribute('aria-pressed',String(on));
 if(on){
  select(null);groupAction.classList.remove('splitGroup');
  labelAction(groupAction,'Растяните рамку на свободном месте или обведите элементы');
  show(tr('Растяните рамку на свободном месте или обведите элементы'));
 }else refreshGroupButton();
}
groupAction.onclick=()=>{
 if(pending||gesture)return;
 if(groupTool||(pickedIds.size<2&&!groupAction.classList.contains("splitGroup")))toggleGroupTool(!groupTool);
 else changeGroup(groupAction.classList.contains('splitGroup'));
};
const frameColors=q('#frameColors'),customColor=q('#customFrameColor'),autoFrame=q('#autoFrame');
let colorDraft=-1,originalName='',initialGroup;
function frameHex(value){return '#'+value.toString(16).padStart(6,'0');}
function chooseColor(value){
 colorDraft=value;
 if(value>=0)customColor.value=frameHex(value);
 for(const btn of frameColors.querySelectorAll('button'))
  btn.setAttribute('aria-pressed',String(Number(btn.value)===value));
}
for(const value of [-1,0xf5a867,0xf47782,0xdf88cf,0xab92ff,0x71aff8,0x51c4ad,0x9ac56b]){
 const btn=button('');btn.value=value;
 btn.style.backgroundColor=value<0?'var(--accent)':frameHex(value);
 btn.title=value<0?tr('Цвет темы'):frameHex(value);
 btn.setAttribute('aria-label',btn.title);
 btn.onclick=()=>chooseColor(value);frameColors.insertBefore(btn,customColor);
}
customColor.oninput=()=>chooseColor(parseInt(customColor.value.slice(1),16));
autoFrame.onclick=()=>autoFrame.setAttribute('aria-pressed',String(autoFrame.getAttribute('aria-pressed')!=='true'));
const frameRadius=q('#frameRadius');
frameRadius.oninput=()=>{
 q('#radiusValue').textContent=frameRadius.value+' px';
 const f=clusterFrames.get(editingGroup);
 if(f)f.box.style.borderRadius=frameRadius.value+'px';
};
function renameGroup(id){
 if(clusterFrames.get(id)?.locked)return show(tr("Выделение заблокировано"));
 const frame=clusterFrames.get(id);
 if(!frame||pending||gesture)return;
 editingGroup=id;
 const rect=frame.tag.getBoundingClientRect();
 originalName=groupName.value=frame.tag.textContent;
 chooseColor(frame.rect.frame?.[0]??-1);
 frameRadius.value=frame.rect.frame?.[5]??19;
 frameRadius.oninput();
 autoFrame.setAttribute('aria-pressed',String(!frame.rect.frame?.[3]));
 autoFrame.disabled=!frame.rect.frame?.[3];
 autoFrame.hidden=frame.empty;
 q('#deleteFrame').hidden=!frame.empty||!!frameDraft;
 initialGroup=groupEditorState();
 labelDialog.showModal();
 labelDialog.style.left=clamp(rect.left,8,innerWidth-labelDialog.offsetWidth-8)+'px';
 labelDialog.style.top=clamp(rect.top,8,innerHeight-labelDialog.offsetHeight-8)+'px';
 groupName.select();
}
q('#labelForm').onsubmit=async e=>{
 e.preventDefault();
 const before=boardLayout(),label=groupName.value.trim();
 const auto=autoFrame.getAttribute('aria-pressed')==='true';
 const after=(frameDraft?before.concat(frameDraft):before).map(p=>{
  if(p.cluster!==editingGroup)return p;
  const radius=Number(frameRadius.value);
  const frame=auto?(colorDraft<0&&radius===19?null:[colorDraft,0,0,0,0,radius]):[colorDraft,...p.frame.slice(1,5),radius];
  return {...p,label:label===originalName?p.label:label,frame};
 });
 if(!changesBetween(before,after).length||await commitLayout(before,after))labelDialog.close();
};
function frameBounds(b,frame,pad){
 const x=b.x-pad,y=b.y-pad,r=b.x+b.w+pad,d=b.y+b.h+pad;
 if(!frame?.[3])return {x,y,w:r-x,h:d-y};
 const left=Math.min(frame[1],x),top=Math.min(frame[2],y);
 return {x:left,y:top,w:Math.max(frame[1]+frame[3],r)-left,h:Math.max(frame[2]+frame[4],d)-top};
}
function stretchFrame(start,limit,edge,dx,dy){
 const left=edge.includes('w')?Math.min(start.x+dx,limit.x):start.x;
 const top=edge.includes('n')?Math.min(start.y+dy,limit.y):start.y;
 const right=start.x+start.w,bottom=start.y+start.h;
 return {x:left,y:top,w:(edge.includes('e')?Math.max(right+dx,limit.x+limit.w):right)-left,
  h:(edge.includes('s')?Math.max(bottom+dy,limit.y+limit.h):bottom)-top};
}
function paintGroups(c,viewportWidth,viewportHeight){

 const groups=new Map(),empties=new Map(boardEmpties().map(p=>[p.cluster,p]));
 if(frameDraft)empties.set(frameDraft.cluster,frameDraft);
 for(const id of empties.keys())groups.set(id,[]);
 for(const entry of cards.values()){
  const id=entry.p.cluster;if(!id)continue;
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push(entry);
 }
 for(const [id,f] of clusterFrames)if(!groups.has(id)){
  f.box.remove();f.tag.remove();clusterFrames.delete(id);
 }
 for(const [id,entries] of groups){
  let f=clusterFrames.get(id);
  if(!f){
   const box=document.createElement('div'),tag=button('');
   box.className='clusterFrame';tag.className='clusterName';
   tag.dataset.cluster=id;
   for(const side of ['n','e','s','w','ne','nw','se','sw']){
    const edge=document.createElement('span');
    edge.className='frameEdge '+side;edge.dataset.side=side;edge.dataset.cluster=id;
    box.append(edge);
   }
   tag.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();renameGroup(id);}};
   canvas.prepend(box);canvas.append(tag);
   f={box,tag};clusterFrames.set(id,f);
  }
  f.empty=!entries.length;
  f.locked=f.empty?!!empties.get(id)?.locked:entries.some(e=>e.p.locked);
  f.tag.classList.toggle('locked',f.locked);f.box.classList.toggle('locked',f.locked);
  const b=bounds(entries),p=entries[0]?.p??empties.get(id),color=p.frame?.[0]??-1;
  const pad=p.frame?.[3]?6:clamp(16*c.z,7,22)/c.z;
  if(f.empty){
   const [,x,y,w,h]=p.frame;
   f.limit=null;
   f.world=gesture?.edgeId===id?gesture.preview:{x,y,w,h};
  }else{
   f.limit=frameBounds(b,null,6);
   f.world=gesture?.edgeId===id?gesture.preview:frameBounds(b,p.frame,pad);
  }
  const {x,y,w,h}=f.world;
  if(!gesture?.dropFrames||!f.rect)f.rect={x:x*c.z+c.x,y:y*c.z+c.y,w:w*c.z,h:h*c.z,cluster:id,label:p.label||'',frame:p.frame};
  if(f.color!==color){
   f.color=color;
   for(const el of [f.box,f.tag])el.style.setProperty('--group-color',color<0?'var(--accent)':frameHex(color));
  }
  const rect=f.rect;
  const far=rect.x>viewportWidth+80||rect.y>viewportHeight+80||
   rect.x+Math.max(90,rect.w)< -80||rect.y+rect.h< -80;
  if(f.far!==far){
   f.far=far;f.tag.style.visibility=f.box.style.visibility=far?'hidden':'';
  }
  const name=p.label||tr('Группа')+' '+id;
  if(f.tag.textContent!==name)f.tag.textContent=name;
  if(far)continue;
  boxStyle(f.box,rect.x,rect.y,rect.w,rect.h);
  const radius=labelDialog.open&&editingGroup===id?Number(frameRadius.value):p.frame?.[5]??19;
  f.box.style.borderRadius=radius+'px';
  f.box.classList.toggle('selected',selectedEmpty===id||entries.some(({p})=>pickedIds.has(p.asset)));
  f.box.classList.toggle('accepting',gesture?.destination?.cluster===id);
  f.tag.classList.toggle('accepting',gesture?.destination?.cluster===id);
  f.tag.dataset.member=p.asset;f.box.dataset.cluster=id;
  f.tag.title=name+' · '+tr('Название и цвет группы');
  Object.assign(f.tag.style,{left:(rect.x-5)+'px',top:(rect.y-30)+'px',maxWidth:Math.min(340,Math.max(80,rect.w))+'px'});
 }
}
const noteDialog=q('#noteDialog'),noteBody=q('#noteBody'),noteColors=q('#noteColors');
let noteDraft,noteAnchor,noteStyle;
const fills=[['#ffffff','#28282a'],['#ffedb5','#41321c'],['#ffdaca','#49281d'],['#f5d6e7','#462337'],
 ['#e1ddff','#302851'],['#cde8ff','#17324c'],['#cef0de','#153b2a'],['#303139','#f6f5f2']];
function styleNote(el,style){
 const [fill,ink]=fills[style&7];
 el.style.setProperty('--paper',fill);el.style.setProperty('--pen',ink);
 el.style.setProperty('--stroke',style&8?'transparent':ink);
 el.style.setProperty('--weight',style&16?'700':'400');
 el.style.setProperty('--align',style&32?'center':'left');
 el.style.setProperty('--type',style&64?'21px':'16px');
}
const noteOptions=[['#noteBorder',8],['#noteBold',16],['#noteAlign',32],['#noteSize',64]];
function positionNote(){
 const r=noteAnchor;
 noteBody.style.height='auto';
 noteBody.style.height=Math.min(innerHeight*.58,Math.max(74,noteBody.scrollHeight+4))+'px';
 noteDialog.style.left=clamp(r.left+(r.width-noteDialog.offsetWidth)/2,6,innerWidth-noteDialog.offsetWidth-6)+'px';
 noteDialog.style.top=clamp(r.top-noteBody.offsetTop,6,innerHeight-noteDialog.offsetHeight-6)+'px';
}
function renderDraft(){
 styleNote(noteDialog,noteStyle);
 const scale=clamp(noteAnchor.width,240,480)/240;
 noteBody.style.fontSize=((noteStyle&64?21:16)*scale)+'px';
 noteBody.style.padding=12*scale+'px '+18*scale+'px';
 noteBody.style.borderRadius=20*scale+'px';
 noteBody.style.minHeight=74*scale+'px';
 for(const [selector,bit] of noteOptions)q(selector).setAttribute('aria-pressed',String(!!(noteStyle&bit)!==(bit===8)));
 for(const [i,el] of [...noteColors.children].entries())el.setAttribute('aria-pressed',String(i===(noteStyle&7)));
 positionNote();
}
for(const [selector,bit] of noteOptions)q(selector).onclick=()=>{noteStyle^=bit;renderDraft();};
fills.forEach(([fill],i)=>{
 const swatch=button('');swatch.style.backgroundColor=fill;swatch.title=fill;swatch.setAttribute('aria-label',fill);
 swatch.onclick=()=>{noteStyle=(noteStyle&~7)|i;noteColors.hidden=true;renderDraft();};
 noteColors.append(swatch);
});
q('#noteFill').onclick=()=>{noteColors.hidden=!noteColors.hidden;positionNote();};
noteBody.oninput=positionNote;
noteDialog.onclose=()=>{
 canvas.classList.remove('writingNote');
 canvas.querySelector('.draftSource')?.classList.remove('draftSource');
};
function openNote(existing,event){
 if(existing?.locked)return show(tr("Выделение заблокировано"));
 if(pending||gesture||libraryDrag||noteDialog.open)return;
 const c=camera(),r=canvas.getBoundingClientRect();
 const x=event?event.clientX-r.left:r.width/2,y=event?event.clientY-r.top:r.height/2;
 const width=clamp(312/c.z,32,8192);
 noteDraft=existing||{board,asset:boardLayout().reduce((n,p)=>Math.min(n,p.asset-1),-1),
  x:(x-c.x)/c.z-width/2,y:(y-c.y)/c.z-width/6,width,body:'',cluster:0};
 if(!existing&&event){
  const dest=libraryDestination(event);
  if(dest)transferMembers([{p:noteDraft}],dest);
 }
 noteBody.value=noteDraft.body;q('#noteRemove').hidden=!existing;
 noteStyle=noteDraft.style||0;noteColors.hidden=true;
 const source=existing&&cards.get(existing.asset).item;
 noteAnchor=source?source.getBoundingClientRect():{left:r.left+x-width*c.z/2,top:r.top+y-width*c.z/6,width:width*c.z};
 noteDialog.style.width=clamp(noteAnchor.width,312,660)+'px';
 if(source)source.classList.add('draftSource');
 canvas.classList.add('writingNote');
 noteDialog.showModal();renderDraft();noteBody.focus();
}
q('#newNote').onclick=()=>{paletteMode(null);handLocked=false;releaseSpace();if(groupTool)toggleGroupTool(false);openNote();};
q('#noteRemove').onclick=async()=>{if(await removeBoardItems([noteDraft.asset]))noteDialog.close();};
noteBody.onkeydown=e=>{
 if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();q('#noteForm').requestSubmit();}
};
q('#noteForm').onsubmit=async e=>{
 e.preventDefault();
 const body=noteBody.value.trim();if(!body||pending)return;
 const before=boardLayout(),note={...noteDraft,body,style:noteStyle};
 if(note.body===noteDraft.body&&noteStyle===(noteDraft.style||0)){noteDialog.close();return;}
 const after=before.filter(p=>p.asset!==note.asset).concat(note);
 if(await commitLayout(before,after)){
  noteDialog.close();select(note.asset);canvas.focus({preventScroll:true});
 }
};
// A palette uses a negative board ID and a dedicated style outside the note bitmask.
function stripData(p){
 const [source,radius,height,...colors]=p.body.split(':');
 return {source:Number(source),radius:Number(radius),height:Number(height),colors};
}
function stripBody({source,radius,height,colors}){
 return [source,radius,height,...colors].join(':');
}
function linkedStrips(items,entries){
 const moving=new Map(items.map(item=>[item.p.asset,item])),links=[];
 for(const {p} of entries){
  if(p.locked||p.style!==128||moving.has(p.asset))continue;
  const parent=moving.get(stripData(p).source);
  if(parent)links.push({p,start:{...p},parent});
 }
 return links;
}
function followStrip({p,start,parent}){
 const k=parent.p.width/parent.start.width;
 p.x=parent.p.x+(start.x-parent.start.x)*k;
 p.y=parent.p.y+(start.y-parent.start.y)*k;
 p.width=Math.min(8192,Math.max(32,start.width*k));
}
function withoutSource(p,ids){
 if(p.style!==128)return p;
 const data=stripData(p);
 return ids.has(data.source)?{...p,body:stripBody({...data,source:0})}:p;
}
const paletteTool=q('#paletteTool'),paletteDialog=q('#paletteDialog'),radiusInput=q('#paletteRadius'),heightInput=q('#paletteHeight');
let paletteTarget=null,editingStrip=null;
function paletteMode(target){
 paletteTarget=target;
 const on=target!==null;
 paletteTool.setAttribute('aria-pressed',String(on));
 canvas.classList.toggle('paletteMode',on);
 if(on){
  handLocked=false;releaseSpace();if(groupTool)toggleGroupTool(false);
  select(null);canvas.focus({preventScroll:true});
  show(tr('Выберите изображение на доске'));
 }else show('');
}
paletteTool.onclick=()=>{
 if(!pending&&!gesture&&!libraryDrag)paletteMode(paletteTarget===null?0:null);
};
async function bindStrip(id){
 const entry=cards.get(id);
 if(!entry||id<=0)return;
 const target=paletteTarget;
 paletteMode(null);pending=true;
 let colors;
 try{
  if(!entry.img.naturalWidth)await entry.img.decode();
  colors=sampleColors(entry.img,target?stripData(cards.get(target).p).colors.length:6);
  if(!colors.length){show(tr('Нет непрозрачных цветов'));return;}
 }catch(e){show(tr('Не удалось показать файл: ')+String(e));return;}
 finally{pending=false;}
 const before=boardLayout(),src=entry.p;
 const existing=target?cards.get(target)?.p:null;
 if(target&&existing?.style!==128)return;
 const data=existing?stripData(existing):{radius:15,height:14};
 if(existing){
  resizeSwatches(colors,data.colors.length,sampleColors(entry.img,12),[]);
  if(colors.join()!==data.colors.join()&&!await decide('Заменить цвета палитры?','Заменить',colors.join(' · ')))return;
 }
 const asset=target||before.reduce((n,p)=>Math.min(n,p.asset-1),-1);
 const strip={...(existing||{board,asset,x:src.x,y:src.y+src.width*entry.img.naturalHeight/entry.img.naturalWidth+12/camera().z,
  width:src.width,cluster:0,label:'',frame:null}),style:128,body:stripBody({...data,source:id,colors})};
 const after=existing?before.map(p=>p.asset===asset?strip:p):before.concat(strip);
 if(await commitLayout(before,after,false,'Палитра добавлена'))select(asset);
}
function stripLabels(entry){
 const {source}=stripData(entry.p);
 entry.name.textContent=source?assetIndex.get(libraryId(cards.get(source)?.p||{asset:source}))?.name||tr('Палитра'):tr('Палитра без привязки');
 entry.name.title=entry.name.textContent;
 labelAction(entry.edit,'Параметры палитры');labelAction(entry.remove,'Снять с доски');
 for(const b of entry.row.children)b.setAttribute('aria-label',tr('Скопировать цвет ')+b.title);
}
function refreshPaletteLabels(){
 for(const entry of cards.values())if(entry.p.style===128)stripLabels(entry);
}
function paintStrip(p){
 let entry=cards.get(p.asset);
 if(entry&&entry.p.style!==128){entry.item.remove();cards.delete(p.asset);entry=null;}
 const data=stripData(p);
 if(!entry){
  const item=document.createElement('div'),caption=document.createElement('div'),handle=document.createElement('span');
  const name=document.createElement('strong'),edit=button(''),remove=button('');
  item.className='card colorStrip';item.dataset.asset=p.asset;caption.className='caption';handle.className='handle';
  handle.title=tr('Изменить размер');edit.dataset.icon='edit';remove.dataset.icon='remove';remove.className='remove';
  edit.onclick=()=>openStrip(p.asset);remove.onclick=()=>removeBoardItems([p.asset]);
  caption.append(name,edit,remove);item.append(handle,caption);canvas.append(item);
  entry={item,caption,name,edit,remove};cards.set(p.asset,entry);
 }
 if(entry.p?.body!==p.body){
  entry.row?.remove();entry.row=swatchRow(data.colors);entry.item.prepend(entry.row);
  entry.ratio=data.height/100;entry.radius=data.radius;
 }
 entry.p=p;stripLabels(entry);
}
function resizeSwatches(colors,count,candidates,reserve){
 while(colors.length>count)reserve.push(colors.pop());
 while(colors.length<count){
  const next=reserve.pop()||candidates.find(hex=>!colors.includes(hex));
  colors.push(next||colors.at(-1));
 }
}
function moveSwatch(colors,from,to){
 if(from!==to)colors.splice(to,0,colors.splice(from,1)[0]);
}
const stripCount=q('#stripCount'),stripSample=q('#paletteSample'),stripSource=q('#stripSource'),stripPicker=q('#stripPicker');
let stripColors,stripOptions,stripReserve,stripIndex,stripSession,stripDrag;
function stripDraft(){
 return {...stripData(editingStrip),colors:stripColors,radius:+radiusInput.value,height:+heightInput.value};
}
function previewStrip(){
 const data=stripDraft(),sample=stripSample;
 const h=Math.max(32,sample.clientWidth*data.height/100);
 sample.style.height=h+'px';
 sample.firstChild.style.borderRadius=h*data.radius/100+'px';
}
const paletteCode=q('#paletteCode'),paletteFormat=q('#paletteFormat'),paletteResult=q('#paletteResult');
function refreshPaletteCode(){
 const css=paletteFormat.value==='css';
 paletteCode.value=css?':root {\n'+stripColors.map((hex,i)=>'  --atlas-'+(i+1)+': '+hex+';').join('\n')+'\n}\n':stripColors.join('\n')+'\n';
 paletteResult.textContent='';
}
paletteFormat.onchange=refreshPaletteCode;
q('#paletteCopy').onclick=async()=>{
 const code=paletteCode.value,session=stripSession;
 try{
  await navigator.clipboard.writeText(code);
  if(session===stripSession&&code===paletteCode.value)paletteResult.textContent=tr('Палитра скопирована');
 }catch{
  if(session!==stripSession||!paletteDialog.open)return;
  paletteCode.focus();paletteCode.select();
  paletteResult.textContent=tr('Нажмите Ctrl+C, чтобы скопировать код');
 }
};
q('#paletteFile').onclick=async()=>{
 const session=stripSession,button=q('#paletteFile'),ext=paletteFormat.value;
 const name=boardName(board)+' - '+tr('Палитра');
 const headers={'x-format':ext,'x-name':btoa(String.fromCharCode(...new TextEncoder().encode(name)))};
 const bytes=new TextEncoder().encode(stripColors.join('\n')+'\n');
 button.disabled=true;paletteResult.textContent='';
 try{
  const saved=await invoke('save_export',bytes,{headers});
  if(session===stripSession)paletteResult.textContent=tr(saved?'Палитра экспортирована':'Операция отменена.');
 }catch(error){
  if(session===stripSession)paletteResult.textContent=tr('Ошибка: ')+tr(String(error));
 }finally{button.disabled=false;}
};
function paintSwatches(){
 refreshPaletteCode();
 const row=stripSample.firstChild;
 for(let i=0;i<stripColors.length;i++){
  const b=row.children[i],hex=stripColors[i];
  b.style.backgroundColor=hex;b.title=hex;b.setAttribute('aria-label',hex);
  b.setAttribute('aria-pressed',String(i===stripIndex));
 }
 q('#stripHex').textContent=stripColors[stripIndex];
 stripCount.value=stripColors.length;q('#stripTotal').textContent=stripColors.length;
}
function renderSwatches(){
 const row=swatchRow(stripColors);
 stripSample.replaceChildren(row);
 Array.from(row.children).forEach((b,i)=>{
  b.onclick=e=>{if(!e.detail){stripIndex=i;paintSwatches();}};
  b.onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
   e.preventDefault();
   const next=clamp(i+(e.key==='ArrowRight'?1:-1),0,stripColors.length-1);
   if(e.shiftKey)moveSwatch(stripColors,i,next);
   stripIndex=next;paintSwatches();row.children[next].focus();
  };
 });
 paintSwatches();previewStrip();
}
stripSample.onpointerdown=e=>{
 if(e.button||stripDrag||!e.target.matches('button'))return;
 e.preventDefault();
 stripIndex=Array.from(stripSample.firstChild.children).indexOf(e.target);
 stripDrag={id:e.pointerId,colors:[...stripColors],index:stripIndex};
 stripSample.setPointerCapture(e.pointerId);
 stripSample.firstChild.classList.add('sorting');paintSwatches();
};
stripSample.onpointermove=e=>{
 if(stripDrag?.id!==e.pointerId)return;
 const r=stripSample.getBoundingClientRect();
 const next=clamp(Math.floor((e.clientX-r.left)*stripColors.length/r.width),0,stripColors.length-1);
 if(next===stripIndex)return;
 moveSwatch(stripColors,stripIndex,next);stripIndex=next;paintSwatches();
};
stripSample.onpointerup=stripSample.onlostpointercapture=stripSample.onpointercancel=e=>{
 if(stripDrag?.id!==e.pointerId)return;
 if(e.type==='pointerup')stripSample.onpointermove(e);
 else{stripColors=stripDrag.colors;stripIndex=stripDrag.index;paintSwatches();}
 stripDrag=null;stripSample.firstChild.classList.remove('sorting');
};
stripCount.oninput=()=>{
 resizeSwatches(stripColors,+stripCount.value,stripOptions,stripReserve);
 stripIndex=Math.min(stripIndex,stripColors.length-1);
 renderSwatches();
};
function disposeStrip(){
 stripSession?.picker?.dispose();stripSession=null;stripDrag=null;
 stripSource.replaceChildren();stripSource.classList.remove('picking');
}
paletteDialog.addEventListener('close',()=>{if(!paletteDialog.open)disposeStrip();});
function openStrip(id){
 if(cards.get(id)?.p.locked)return show(tr("Выделение заблокировано"));
 if(pending||gesture)return;
 disposeStrip();
 editingStrip=cards.get(id).p;
 const data=stripData(editingStrip),entry=cards.get(data.source);
 stripColors=data.colors;stripReserve=[];stripIndex=0;
 stripOptions=entry?.img?.naturalWidth?sampleColors(entry.img,12):[];
 radiusInput.value=data.radius;heightInput.value=data.height;
 q('#paletteDetach').hidden=!data.source;
 stripSource.hidden=stripPicker.hidden=!entry;
 const session=stripSession={};
 const current=()=>paletteDialog.open&&stripSession===session;
 if(entry){
  const img=new Image();img.draggable=false;img.alt=entry.img.alt;
  stripSource.append(img);initPicker(stripPicker);stripPicker.disabled=true;
  const status=q('#stripPicked');
  status.textContent=tr('Загрузка…');
  session.picker=setupPicker({id:libraryId(entry.p)},stripSource,img,stripPicker,status,current,null,hex=>{
   stripColors[stripIndex]=hex;paintSwatches();
  });
  img.onload=()=>{
   if(!current())return;
   stripPicker.disabled=false;status.textContent='';
   stripOptions=sampleColors(img,12);
  };
  img.onerror=()=>{if(current())status.textContent=tr('Не удалось показать файл: ')+img.alt;};
  invoke('preview',{id:libraryId(entry.p),large:true}).then(url=>{
   if(current())img.src=url;
  },()=>{if(current())img.src=entry.img.src;});
 }else q('#stripPicked').textContent=tr('Палитра без привязки');
 q('#paletteExport').open=false;
 paletteDialog.showModal();renderSwatches();
}
radiusInput.oninput=heightInput.oninput=previewStrip;
async function saveStrip(unlink){
 const before=boardLayout(),data=stripDraft();
 if(unlink)data.source=0;
 const body=stripBody(data);
 if(body===editingStrip.body||await commitLayout(before,before.map(p=>p.asset===editingStrip.asset?{...p,body}:p))){
  paletteDialog.close();return true;
 }
 return false;
}
q('#paletteBind').onclick=async()=>{if(await saveStrip(false))paletteMode(editingStrip.asset);};
q('#paletteDetach').onclick=()=>saveStrip(true);
q('#paletteForm').onsubmit=e=>{e.preventDefault();saveStrip(false);};

function groupEditorState(){
 return JSON.stringify([groupName.value,colorDraft,frameRadius.value,autoFrame.getAttribute('aria-pressed')]);
}
function confirmDiscard(){
 let question;
 if(noteDialog.open&&(noteBody.value!==noteDraft.body||noteStyle!==(noteDraft.style||0)))question='Отменить изменения заметки?';
 else if(labelDialog.open&&(frameDraft||initialGroup!==groupEditorState()))question='Отменить изменения группы?';
 else if(paletteDialog.open&&stripBody(stripDraft())!==editingStrip.body)question='Отменить изменения палитры?';
 else if(editorChanged())question='Отменить изменения?';
 return question?decide(question,'Не сохранять'):true;
}
async function dismissBoardEditor(dialog){
 if(!pending&&!closing&&dialog.open&&await confirmDiscard())dialog.close();
}
for(const dialog of [noteDialog,labelDialog,paletteDialog])dialog.oncancel=e=>{
 e.preventDefault();
 if(dialog===paletteDialog&&stripSession?.picker?.cancel())return;
 return dismissBoardEditor(dialog);
};
q('#noteClose').onclick=()=>dismissBoardEditor(noteDialog);
q('#paletteCancel').onclick=()=>dismissBoardEditor(paletteDialog);

function paintNote(p){
 let entry=cards.get(p.asset);
 if(!entry){
  const item=document.createElement('div'),text=document.createElement('div');
  item.className='card boardNote';item.dataset.asset=p.asset;text.className='noteText';
  const handle=document.createElement('span');handle.className='handle';handle.title=tr('Изменить размер');
  item.append(text,handle);canvas.append(item);
  entry={item,text,p,ratio:1};cards.set(p.asset,entry);
 }
 entry.p=p;
 if(entry.text.textContent!==p.body||entry.style!==p.style){
  entry.style=p.style;styleNote(entry.text,p.style||0);
  entry.text.textContent=p.body;
  entry.ratio=entry.text.offsetHeight/240;
 }
}
// Keep layout and note metrics for selection, snapping and export even offscreen.
// Images load once for measurement, then only inside the padded viewport.
const imageRatios=new Map();
function updateVisibility(view,x,y,width,w,h){
 const far=x>w+200||y>h+200||x+width< -200||y+width*view.ratio< -200;
 if(view.far===far)return !far;
 view.far=far;
 const {item,img}=view;
 item.style.visibility=far?'hidden':'';
 if(img){
  if(far&&view.measured){
   nearby.delete(item);releaseOriginal(item);releaseImage(img);
  }else{
   if(far)nearby.delete(item);else nearby.add(item);
   if(!previews.get(view.asset.id)?.has(img))requestImage(img,view.asset.id);
  }
 }
 return !far;
}
function draw(){
 const c=camera();
 if(!c||canvas.hidden)return;
 const w=canvas.clientWidth,h=canvas.clientHeight;
 scheduleQuality();
 const percent=q('#percent'),value=Math.round(100*c.z)+'%';
 if(percent.textContent!==value)percent.textContent=value;
 const step=24*c.z;
 // Fade dense dots below 18 CSS pixels and leave a clean canvas at 6 or less.
 const fade=clamp((step-6)/12,0,1);
 canvas.style.setProperty('--grid-fade',String(fade*fade*(3-2*fade)));
 canvas.style.backgroundSize=step+'px '+step+'px';
 canvas.style.backgroundPosition=c.x+'px '+c.y+'px';
 let selectedCard;
 for(const [id,view] of cards){
  const {item,p}=view;
  const x=p.x*c.z+c.x,top=p.y*c.z+c.y,width=p.width*c.z;
  if(!updateVisibility(view,x,top,width,w,h))continue;
  // Translate independently of the entry animation's transform.
  if(view.left!==x||view.top!==top){
   view.left=x;view.top=top;
   item.style.translate=x+'px '+top+'px';
  }
  const resized=view.width!==width||view.height!==width*view.ratio;
  if(view.width!==width){view.width=width;item.style.width=width+'px';}
  if(resized){
   view.height=width*view.ratio;
   item.style.height=view.height+'px';
   if(id<0&&p.style!==128)view.text.style.transform='scale('+(width/240)+')';
  }
  if(p.style===128&&(resized||view.paintedRow!==view.row||view.paintedRadius!==view.radius)){
   view.row.style.borderRadius=view.height*view.radius/100+'px';
   view.paintedRow=view.row;view.paintedRadius=view.radius;
  }
  const picked=pickedIds.has(id),multi=picked&&pickedIds.size>1;
  if(view.locked!==!!p.locked)item.classList.toggle('locked',view.locked=!!p.locked);
  if(view.picked!==picked)item.classList.toggle('chosen',view.picked=picked);
  if(view.multi!==multi)item.classList.toggle('multi',view.multi=multi);
  if(chosen===id&&!multi&&view.caption)selectedCard=view;
 }
 if(selectedCard){
  const {left:x,top:y,width,height,caption,linked}=selectedCard;
  caption.hidden=x+width<0||x>w||y+height<0||y>h;
  if(!caption.hidden){
   const cw=caption.offsetWidth,ch=caption.offsetHeight;
   const bottom=y+height+13;
   const top=(linked&&y>ch+80)||bottom+ch>h-12?y-ch-12:bottom;
   caption.style.left=(clamp(x,6,w-cw-6)-x)+'px';
   caption.style.top=(clamp(top,64,h-ch-8)-y)+'px';
  }
 }
 paintGroups(c,w,h);
 if(pickedIds.size>1){
  const b=bounds(pickedItems());
  canvas.classList.toggle('wholeGroup',groupAction.classList.contains('splitGroup'));
  boxStyle(groupBox,c.x+b.x*c.z,c.y+b.y*c.z,b.w*c.z,b.h*c.z);
 }else{canvas.classList.remove('wholeGroup');groupBox.remove();}
}
const pickedIds=new Set(),groupBox=document.createElement('div'),marquee=document.createElement('div');
groupBox.className='groupBox';marquee.className='marquee';
groupBox.innerHTML='<span class="handle"></span>';
function boxStyle(el,x,y,w,h){
 if(!el.isConnected)canvas.append(el);
 Object.assign(el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
}
function setPicked(ids){
 selectedEmpty=0;pickedIds.clear();chosen=null;
 const groups=new Set();
 for(const id of ids){
  const group=cards.get(id)?.p.cluster;
  if(group&&groupTool)groups.add(group);
  pickedIds.add(id);chosen=id;
 }
 if(groups.size)for(const [id,{p}] of cards)if(groups.has(p.cluster))pickedIds.add(id);
 refreshGroupButton();
}
function select(id){setPicked(id===null?[]:[id]);draw();}
function pickedItems(){return Array.from(pickedIds,id=>cards.get(id));}
function bounds(entries){
 let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity,lo=0,hi=Infinity;
 for(const {p,ratio} of entries){
  x=Math.min(x,p.x);y=Math.min(y,p.y);
  right=Math.max(right,p.x+p.width);bottom=Math.max(bottom,p.y+p.width*ratio);
  lo=Math.max(lo,32/p.width);hi=Math.min(hi,8192/p.width);
 }
 return {x,y,w:right-x,h:bottom-y,lo,hi};
}
function resizeScale(b,dx,dy){
 return clamp(1+(dx*b.w+dy*b.h)/(b.w*b.w+b.h*b.h),b.lo,b.hi);
}
function transformGroup(items,b,dx,dy,resize,k=resize?resizeScale(b,dx,dy):1){
 for(const {p,start:s} of items){
  p.x=resize?s.x+(s.x-b.x)*(k-1):s.x+dx;
  p.y=resize?s.y+(s.y-b.y)*(k-1):s.y+dy;
  p.width=clamp(s.width*k,32,8192);
 }
}
function zoom(factor,x=canvas.clientWidth/2,y=canvas.clientHeight/2){
 const c=camera();if(!c||gesture)return;
 stopFlight(c);
 c.touched=true;
 const z=clamp(c.z*factor,.04,6);
 c.x=x-(x-c.x)*z/c.z;c.y=y-(y-c.y)*z/c.z;c.z=z;draw();
}
function stopFlight(c){
 if(c?.flight){cancelAnimationFrame(c.flight);c.flight=0;}
}
function flightStep(start,end,t){
 const k=1-(1-t)**3;
 const z=start.z*(end.z/start.z)**k;
 // Keep the destination point on a straight path even for large scale changes.
 const mix=Math.abs(start.z-end.z)<1e-8?k:(z-start.z)/(end.z-start.z);
 return {x:start.x+(end.x-start.x)*mix,y:start.y+(end.y-start.y)*mix,z};
}
function flyTo(c,end){
 c.touched=true;
 const start={x:c.x,y:c.y,z:c.z},time=performance.now();
 function step(now){
  c.flight=0;
  if(camera()!==c||canvas.hidden||gesture||libraryDrag||document.body.classList.contains('home'))return;
  const t=clamp((now-time)/340,0,1);
  Object.assign(c,t===1?end:flightStep(start,end,t));draw();
  if(t<1)c.flight=requestAnimationFrame(step);
 }
 c.flight=requestAnimationFrame(step);
}
function fit(only=null,smooth=false){
 const c=camera();if(!c||canvas.hidden)return;
 stopFlight(c);
 const list=Array.isArray(only)?only:only?[cards.get(only)]:[...cards.values()];
 if(!only)for(const p of boardEmpties()){
  const [,x,y,width,height]=p.frame;
  list.push({p:{x,y,width},ratio:height/width});
 }
 if(!list.length){Object.assign(c,{x:0,y:0,z:1});draw();return;}
 if(!only)for(const {p} of [...list])if(p.frame?.[3]){
  const [,x,y,width,height]=p.frame;
  list.push({p:{x,y,width},ratio:height/width});
 }
 const {x,y,w,h}=bounds(list);
 const room=Math.max(40,canvas.clientHeight-(only?105:0));
 const z=Math.min(Array.isArray(only)?6:only?1:1.5,Math.max(1,canvas.clientWidth-64)/w,Math.max(1,room-64)/h);
 const end={x:(canvas.clientWidth-w*z)/2-x*z,y:(room-h*z)/2-y*z,z};
 if(smooth){
  c.touched=true;
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)return flyTo(c,end);
 }
 Object.assign(c,end);draw();
}
q('#fit').onclick=()=>{select(null);fit();};
document.addEventListener('pointerdown',()=>stopFlight(camera()),true);
document.addEventListener('keydown',()=>stopFlight(camera()),true);
q('#minus').onclick=()=>zoom(1/1.2);
q('#plus').onclick=()=>zoom(1.2);
canvas.onwheel=e=>{
 e.preventDefault();
 const r=canvas.getBoundingClientRect();
 zoom(Math.exp(-clamp(e.deltaY,-240,240)*.002),e.clientX-r.left,e.clientY-r.top);
};
function centerOnResize(render=true){
 const c=camera(),w=canvas.clientWidth,h=canvas.clientHeight;
 if(!c||!w||!h||canvas.hidden)return;
 if(c.viewport){
  if(c.viewport.w!==w||c.viewport.h!==h)stopFlight(c);
  c.x+=(w-c.viewport.w)/2;
  c.y+=(h-c.viewport.h)/2;
 }
 c.viewport={w,h};if(render)draw();
}
new ResizeObserver(centerOnResize).observe(canvas);
// Keep the low-resolution image for layout. Decode originals only near the viewport.
const originals=new Map(),originalQueue=new Set(),nearby=new Set();
let qualityFrame=0,fitFrame=0;
// The base preview is 288 px. Reserve two original slots and up to 64 MiB of 1024px RGBA previews.
function qualityPlan(candidates){
 const plan=new Map();
 let full=2,medium=16;
 candidates.sort((a,b)=>a.distance-b.distance);
 for(const {item,edge} of candidates){
  if(edge>1024&&full>0){plan.set(item,'full');full--;}
  else if(edge>288&&medium>0){plan.set(item,'medium');medium--;}
 }
 return plan;
}
function scheduleQuality(){
 if(qualityFrame)return;
 qualityFrame=requestAnimationFrame(()=>{
  qualityFrame=0;
  const c=camera();
  if(!c||canvas.hidden)return;
  const candidates=[],cx=canvas.clientWidth/2,cy=canvas.clientHeight/2;
  for(const item of nearby){
   const entry=cards.get(Number(item.dataset.asset));
   if(entry?.item!==item||!item.isConnected)continue;
   const {p,ratio}=entry,w=p.width*c.z,h=w*ratio;
   const x=p.x*c.z+c.x,y=p.y*c.z+c.y;
   const edge=Math.max(w,h)*devicePixelRatio;
   if(edge<=288)continue;
   const distance=Math.hypot(Math.max(x-cx,cx-x-w,0),Math.max(y-cy,cy-y-h,0));
   candidates.push({item,distance,edge});
  }
  const plan=qualityPlan(candidates);
  originalQueue.clear();
  for(const [item,img] of originals)if(plan.get(item)!==img.level)releaseOriginal(item);
  for(const [item,level] of plan)if(!originals.has(item)){
   item.dataset.level=level;originalQueue.add(item);
  }
  pumpOriginals();
 });
}
let decoding=0;
function releaseOriginal(item){
 originalQueue.delete(item);
 const image=originals.get(item);
 if(!image)return;
 originals.delete(item);
 image.remove();
 if(image.src)URL.revokeObjectURL(image.src);
 image.removeAttribute('src');
 item.classList.remove('sharp');
}
async function originalURL(id,boardDetail=false){
 const data=await invoke('original',{id,boardDetail});
 const type=data instanceof ArrayBuffer?new Uint8Array(data,0,1)[0]:data[0];
 const mime=type===137?'image/png':type===255?'image/jpeg':'image/webp';
 return URL.createObjectURL(new Blob([data],{type:mime}));
}
async function loadOriginal(item){
 const image=new Image();
 originals.set(item,image);
 try{
  image.level=item.dataset.level;
  const id=libraryId(cards.get(Number(item.dataset.asset)).p);
  const url=image.level==='full'?await originalURL(id,true):await invoke('preview',{id,large:true});
  if(originals.get(item)!==image){URL.revokeObjectURL(url);return;}
  image.src=url;
  image.className='original';image.alt='';image.draggable=false;
  await image.decode();
  if(originals.get(item)!==image)return;
  const entry=cards.get(Number(item.dataset.asset));
  const firstMeasurement=!entry.measured;
  entry.measured=true;
  entry.ratio=image.naturalHeight/image.naturalWidth;
  imageRatios.set(id,entry.ratio);
  item.append(image);item.classList.add('sharp');
  if(firstMeasurement&&!gesture&&!camera().touched)fit();else draw();
 }catch(error){
  if(originals.get(item)===image){releaseOriginal(item);show(tr('Не удалось показать файл: ')+tr(String(error)));}
 }
}
function pumpOriginals(){
 while(decoding<2&&originalQueue.size){
  const item=originalQueue.values().next().value;
  originalQueue.delete(item);
  if(!item.isConnected||originals.has(item))continue;
  decoding++;
  loadOriginal(item).finally(()=>{decoding--;pumpOriginals();});
 }
}
function clearBoard(){
 if(paletteTarget!==null)paletteMode(null);
 handLocked=false;releaseSpace();
 clusterFrames.clear();toggleGroupTool(false);
 pickedIds.clear();chosen=null;
 selectedEmpty=0;nearby.clear();cancelAnimationFrame(fitFrame);fitFrame=0;
 for(const {item} of cards.values())releaseOriginal(item);
 clearImages(canvas);cards.clear();
}
function paintBoard(animate=false){
 // Reuse already decoded originals when a new asset or edit refreshes the snapshot.
 indexModel();
 const placements=boardLayout().filter(p=>p.asset);
 const present=new Set(placements.map(p=>p.asset));
 for(const [id,entry] of cards){
  if(present.has(id)&&entry.p.board===board)continue;
  nearby.delete(entry.item);releaseOriginal(entry.item);
  clearImages(entry.item);entry.item.remove();cards.delete(id);
 }
 setPicked([...pickedIds].filter(id=>cards.has(id)));
 canvas.querySelector('.empty')?.remove();
 const linkedImages=new Set(placements.filter(p=>p.style===128).map(p=>stripData(p).source));
 const initial=!camera();
 if(initial)cameras.set(board,{x:0,y:0,z:1});
 const current=camera();
 centerOnResize(false);
 for(const p of placements){
  if(p.style===128){paintStrip(p);continue;}
  if(p.asset<0){
   const old=cards.get(p.asset);
   if(old?.p.style===128){old.item.remove();cards.delete(p.asset);}
   paintNote(p);continue;
  }
  const a=assetIndex.get(libraryId(p));
  const old=cards.get(p.asset);
  if(old){
   old.linked=linkedImages.has(p.asset);old.p=p;if(old.asset===a)continue;
   old.asset=a;old.change.onclick=()=>edit(a,true);
   old.description.textContent=a.description.trim();
   old.name.title=old.name.textContent=old.img.alt=a.name;
   continue;
  }
  const item=document.createElement('div');item.className='card';item.dataset.image='';item.dataset.asset=p.asset;
  const img=new Image();img.alt=a.name;img.draggable=false;img.dataset.id=a.id;
  const known=imageRatios.get(a.id);
  const caption=document.createElement('div');caption.className='caption';
  const name=document.createElement('strong');name.textContent=a.name;name.title=a.name;
  const copy=document.createElement('div');copy.className='captionCopy';
  const description=document.createElement('small');description.textContent=a.description.trim();
  copy.append(name,description);
  const change=button('');labelAction(change,'Править данные');change.dataset.icon='edit';change.onclick=()=>edit(a,true);
  const remove=button('');labelAction(remove,'Снять с доски');remove.dataset.icon='remove';remove.className='remove';
  remove.onclick=()=>removeBoardItems([p.asset]);
  caption.append(copy,change,remove);
  const handle=document.createElement('span');handle.className='handle';handle.title=tr('Изменить размер');
  const entry={linked:linkedImages.has(p.asset),asset:a,item,p,caption,ratio:known||1,measured:!!known,change,name,description,img};
  cards.set(p.asset,entry);
  let entering=animate;
  img.onload=()=>{
   if(cards.get(p.asset)!==entry||!img.naturalWidth)return;
   if(entering&&item.isConnected){
    entering=false;
    item.classList.add('justAdded');
    setTimeout(()=>item.classList.remove('justAdded'),260);
   }
   if(entry.measured)return;
   entry.measured=true;
   entry.ratio=img.naturalHeight/img.naturalWidth;
   imageRatios.set(a.id,entry.ratio);
   if(entry.far)entry.far=undefined;
   if(!fitFrame)fitFrame=requestAnimationFrame(()=>{
    fitFrame=0;
    if(current!==camera()||canvas.hidden)return;
    if(initial&&!gesture&&!current.touched)fit();
    else draw();
   });
  };
  item.append(img,handle,caption);canvas.append(item);
 }
 setPicked([...pickedIds].filter(id=>cards.has(id)));
 refreshPaletteLabels();
 if(initial&&(placements.length||boardEmpties().length))return fit();
 if(!cards.size&&!boardEmpties().length){
  const empty=document.createElement('p');empty.className='empty';empty.textContent=tr('Перетащите файл из проводника, вставьте через Ctrl + V или откройте библиотеку');canvas.append(empty);
 }
 draw();
}
function dropGeometry(clientX,clientY,rect,c,ratio){
 const width=clamp(210/c.z,32,8192);
 return {width,x:(clientX-rect.left-c.x)/c.z-width/2,y:(clientY-rect.top-c.y)/c.z-width*ratio/2};
}
async function dropAsset(id,e,ratio){
 if(pending||gesture||canvas.hidden||cards.has(id))return;
 const rect=canvas.getBoundingClientRect();
 if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)return;
 const c=camera();c.touched=true;
 const position=dropGeometry(e.clientX,e.clientY,rect,c,ratio);
 const before=boardLayout();
 const dest=libraryDestination(e);
 if(await commitLayout(before,before.concat({asset:id,board,...position,body:null,cluster:dest?.cluster||0,label:dest?.label||'',frame:dest?.frame??null})))select(id);
}
let libraryDrag=null;
function swingPreview(d){
 let angle=0,velocity=0,lastX=d.x,time=performance.now();
 function frame(now){
  if(libraryDrag!==d)return;
  const dt=clamp((now-time)/1000,.004,.033);time=now;
  const target=clamp((d.pointerX-lastX)/dt*.012,-16,16);
  lastX=d.pointerX;
  velocity+=((target-angle)*175-velocity*15)*dt;
  angle+=velocity*dt;
  d.ghost.style.transform='translate(-50%,-20%) rotate('+angle+'deg)';
  d.frame=requestAnimationFrame(frame);
 }
 d.frame=requestAnimationFrame(frame);
}
function libraryDestination(e){
 const r=canvas.getBoundingClientRect();
 return frameAt([...clusterFrames.values()].filter(f=>!f.locked).map(f=>f.rect),e.clientX-r.left-canvas.clientLeft,e.clientY-r.top-canvas.clientTop);
}
function highlightLibraryTarget(dest){
 for(const [id,f] of clusterFrames){
  f.box.classList.toggle('accepting',id===dest?.cluster);
  f.tag.classList.toggle('accepting',id===dest?.cluster);
 }
}
function stopLibraryDrag(){
 highlightLibraryTarget(null);
 if(libraryDrag?.frame)cancelAnimationFrame(libraryDrag.frame);
 libraryDrag?.ghost?.remove();libraryDrag=null;canvas.classList.remove('receiving');
}
function makeDraggable(details,id){
 let suppress=false;
 details.addEventListener('click',e=>{
  if(suppress){e.stopImmediatePropagation();e.preventDefault();}
 },true);
 details.onpointerdown=e=>{
  if(e.button||pending||gesture||libraryDrag||canvas.hidden||cards.has(id))return;
  details.setPointerCapture(e.pointerId);
  libraryDrag={id:e.pointerId,x:e.clientX,y:e.clientY};
 };
 details.onpointermove=e=>{
  const d=libraryDrag;
  if(!d||d.id!==e.pointerId)return;
  d.pointerX=e.clientX;
  if(!d.ghost){
   if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<6)return;
   suppress=true;
   const source=details.querySelector('img');
   d.ratio=source.naturalHeight/source.naturalWidth||1;
   d.ghost=source.cloneNode();d.ghost.className='dragPreview';document.body.append(d.ghost);
   if(!matchMedia('(prefers-reduced-motion: reduce)').matches)swingPreview(d);
  }
  d.ghost.style.left=e.clientX+'px';d.ghost.style.top=e.clientY+'px';
  const over=canvas.contains(document.elementFromPoint(e.clientX,e.clientY));
  canvas.classList.toggle('receiving',over);
  highlightLibraryTarget(over?libraryDestination(e):null);
 };
 details.onpointerup=e=>{
  const d=libraryDrag;if(d?.id!==e.pointerId)return;
  stopLibraryDrag();
  if(d.ghost)dropAsset(id,e,d.ratio);
 };
 details.onlostpointercapture=details.onpointercancel=()=>{
  stopLibraryDrag();setTimeout(()=>{suppress=false;},0);
 };
}
canvas.ondblclick=e=>{
 if(handLocked||spaceHeld||gesture?.hand)return;
 const hit=document.elementFromPoint(e.clientX,e.clientY);
 if(!hit||hit.closest('.handle,.caption,.frameEdge'))return;
 const label=hit.closest('.clusterName');
 if(label){renameGroup(Number(label.dataset.cluster));return;}
 const item=hit.closest('.card');
 if(!item){if(hit===canvas||hit.closest('.empty'))openNote(null,e);return;}
 if(!canvas.contains(item))return;
 if(item.classList.contains('colorStrip')){openStrip(Number(item.dataset.asset));return;}
 if(item.classList.contains('boardNote')){openNote(cards.get(Number(item.dataset.asset)).p);return;}
 openBoardViewer(item);
};
function openBoardViewer(item){
 const asset=assetIndex.get(libraryId(cards.get(Number(item.dataset.asset)).p));
 if(asset){
  const assets=new Map(model.assets.map(a=>[a.id,a]));
  openViewer(asset,item,[...new Set(model.placements.filter(p=>p.board===board).map(p=>assets.get(libraryId(p))))]);
 }
};
// Work in viewport pixels so the snap distance stays constant at any zoom.
function snapAxis(pos,size,cross,span,targets,previous){
 let best=null;
 for(const t of targets){
  const gap=Math.max(0,cross-t.end,t.start-cross-span);
  for(let i=0;i<3;i++){
   const edge=pos+i*size/2;
   for(let j=i===1?1:0;j<3;j+=2){
    const line=t.pos+j*t.size/2,delta=line-edge;
    const held=previous?.target===t&&previous.i===i&&previous.j===j;
    if(Math.abs(delta)>(held?8:5))continue;
    const score=held?-1:Math.abs(delta)+Math.min(1,gap/500);
    if(!best||score<best.score||score===best.score&&gap<best.gap)
     best={target:t,i,j,line,delta,score,gap};
   }
  }
 }
 return best;
}
// Compare actual gaps between edges, even when the cards have different sizes.
function snapSpacing(pos,size,cross,span,targets,previous){
 let best=snapAxis(pos,size,cross,span,targets,previous);
 let left,right,before,after;
 const end=t=>t.pos+t.size;
 for(const t of targets){
  if(t.start>=cross+span||t.end<=cross)continue;
  if(end(t)<=pos+8){
   if(!left||end(t)>end(left)){before=left;left=t;}
   else if(!before||end(t)>end(before))before=t;
  }else if(t.pos>=pos+size-8){
   if(!right||t.pos<right.pos){after=right;right=t;}
   else if(!after||t.pos<after.pos)after=t;
  }else return best;
 }
 function offer(a,b,kind,gap,start,first,second){
  if(gap<1||Math.min(a.end,b.end,cross+span)<=Math.max(a.start,b.start,cross))return;
  if((left&&start<end(left))||(right&&start+size>right.pos))return;
  const delta=start-pos;
  const held=previous?.kind===kind&&previous.a===a&&previous.b===b;
  if(Math.abs(delta)>(held?8:5))return;
  const score=held?-1:Math.abs(delta);
  if(!best||score<best.score||score===best.score&&!best.kind)
   best={kind,a,b,delta,score,gap,first,second};
 }
 if(left&&right){
  const gap=(right.pos-end(left)-size)/2;
  offer(left,right,'between',gap,end(left)+gap,end(left),right.pos-gap);
 }
 if(before&&left){
  const gap=left.pos-end(before);
  offer(before,left,'following',gap,end(left)+gap,end(before),end(left));
 }
 if(right&&after){
  const gap=after.pos-end(right);
  offer(right,after,'preceding',gap,right.pos-gap-size,right.pos-gap,end(right));
 }
 return best;
}
// Distances are measured between the visible frame and the selection bounds.
function frameInsets(rect,x,y,w,h){
 return [
  {gap:x-rect.x,pos:rect.x,mid:y+h/2,across:true},
  {gap:rect.x+rect.w-x-w,pos:x+w,mid:y+h/2,across:true},
  {gap:y-rect.y,pos:rect.y,mid:x+w/2,across:false},
  {gap:rect.y+rect.h-y-h,pos:y+h,mid:x+w/2,across:false}
 ];
}
function matchInsets(rect,x,y,w,h,peers,min,priorX,priorY){
 const edges=frameInsets(rect,x,y,w,h),hits=[null,null];
 function offer(axis,delta,key,indices,reference=null){
  const old=axis?priorY:priorX,held=old?.key===key;
  if(Math.abs(delta)>(held?8:5))return;
  const i=axis*2;
  if(edges[i].gap+delta<min-.001||edges[i+1].gap-delta<min-.001)return;
  const score=held?-1:Math.abs(delta);
  if(!hits[axis]||hits[axis].score>score)
   hits[axis]={delta,score,key,indices,reference,kind:'inset'};
 }
 for(let axis=0;axis<2;axis++){
  const i=axis*2;
  offer(axis,(edges[i+1].gap-edges[i].gap)/2,'center'+axis,[i,i+1]);
 }
 for(let i=0;i<4;i++){
  const sign=i%2?-1:1,axis=i>>1;
  for(const ref of peers){
   if(ref.gap<min-.001||ref.gap>Math.min(rect.w,rect.h)/2)continue;
   offer(axis,sign*(ref.gap-edges[i].gap),'peer'+i+':'+ref.gap,[i],ref);
  }
  offer(axis,sign*(min-edges[i].gap),'edge'+i,[i]);
 }
 // Keep one axis fixed when matching a corner, so the two margins never swap.
 const ix=edges[0].gap<=edges[1].gap?0:1,iy=edges[2].gap<=edges[3].gap?2:3;
 const gapX=edges[ix].gap,gapY=edges[iy].gap;
 if(Math.min(gapX,gapY)>=min-.001&&Math.max(gapX,gapY)<=Math.min(rect.w,rect.h)/2){
  if(hits[0]&&!hits[1])offer(1,(iy===2?1:-1)*(gapX+(ix?-1:1)*hits[0].delta-gapY),'cornerY',[iy,ix]);
  else if(!hits[0])
   offer(0,(ix?-1:1)*(gapY+(iy===2?1:-1)*(hits[1]?.delta||0)-gapX),'cornerX',[ix,iy]);
 }
 return hits;
}
function frameTargets(frames,exclude,w,h){
 const xs=[],ys=[];
 for(const [id,{rect}] of frames){
  if(id===exclude||!rect)continue;
  const {x,y,w:width,h:height}=rect;
  if(x+width<0||y+height<0||x>w||y>h)continue;
  xs.push({pos:x,size:width,start:y,end:y+height});
  ys.push({pos:y,size:height,start:x,end:x+width});
 }
 return {xs,ys};
}
function snapFrameEdge(pos,targets,previous){
 let best=null;
 for(const target of targets)for(const line of [target.pos,target.pos+target.size]){
  const delta=line-pos,held=previous?.target===target&&previous.line===line;
  if(Math.abs(delta)>(held?8:5))continue;
  if(held)return {target,line,delta};
  if(!best||Math.abs(delta)<Math.abs(best.delta))best={target,line,delta};
 }
 return best;
}
function guideTargets(entries,excluded,c,w,h){
 const xs=[],ys=[];
 for(const [id,{p,ratio}] of entries){
  if(excluded.has(id))continue;
  const x=c.x+c.z*p.x,y=c.y+c.z*p.y,width=p.width*c.z,height=width*ratio;
  if(x+width<0||y+height<0||x>w||y>h)continue;
  xs.push({pos:x,size:width,start:y,end:y+height});
  ys.push({pos:y,size:height,start:x,end:x+width});
 }
 return {xs,ys};
}
// A proportional resize has one degree of freedom. Compare corrections
// by distance travelled by the corner, not by the shorter edge alone.
function snapResize(b,c,raw,targets,previous){
 const x=c.x+b.x*c.z,y=c.y+b.y*c.z,w=b.w*c.z,h=b.h*c.z;
 const longest=Math.max(w,h);
 let best=null,vertical=null,horizontal=null;
 function scan(list,origin,length,cross,span){
  let hit=null;
  for(const target of list){
   for(const line of [target.pos,target.pos+target.size]){
    const k=(line-origin)/length;
    if(k<b.lo||k>b.hi)continue;
    const distance=Math.abs(k-raw)*longest;
    const held=previous?.target===target&&previous.line===line;
    if(distance>(held?8:5))continue;
    const gap=Math.max(0,cross-target.end,target.start-cross-span*k);
    const score=held?-1:distance+Math.min(1,gap/500);
    if(!hit||score<hit.score)hit={target,line,k,score};
   }
  }
  return hit;
 }
 vertical=scan(targets.xs,x,w,y,h);
 horizontal=scan(targets.ys,y,h,x,w);
 best=!horizontal||vertical&&vertical.score<=horizontal.score?vertical:horizontal;
 const k=best?.k??raw;
 return {k,best,vertical:vertical&&Math.abs(vertical.k-k)*w<.01?vertical:null,
  horizontal:horizontal&&Math.abs(horizontal.k-k)*h<.01?horizontal:null};
}
const verticalGuide=document.createElement('div'),horizontalGuide=document.createElement('div');
verticalGuide.className=horizontalGuide.className='snapGuide';
const gapMarkers=Array.from({length:4},(_,i)=>{
 const el=document.createElement('div');
 el.className='gapMarker '+(i<2?'across':'down');
 return el;
});
function paintInsets(hit,edges,offset){
 const marks=hit.indices.map(i=>edges[i]);
 if(hit.reference)marks.push(hit.reference);
 for(let i=0;i<2;i++){
  const el=gapMarkers[offset+i],m=marks[i];
  if(!m||m.gap<1){el.remove();continue;}
  el.className='gapMarker '+(m.across?'across':'down');
  if(m.across)boxStyle(el,m.pos,Math.round(m.mid),m.gap,1);
  else boxStyle(el,Math.round(m.mid),m.pos,1,m.gap);
 }
}
function snapInside(g,c,x,y,w,h){
 const frame=g.destination;
 if(!frame)return;
 if(g.insetFrame!==frame){
  g.insetFrame=frame;g.peers=[];
  for(const [id,{p,ratio}] of cards){
   if(p.cluster!==frame.cluster||pickedIds.has(id))continue;
   const width=p.width*c.z;
   g.peers.push(...frameInsets(frame,c.x+p.x*c.z,c.y+p.y*c.z,width,width*ratio));
  }
 }
 const [hx,hy]=matchInsets(frame,x,y,w,h,g.peers,6*c.z,g.prevX,g.prevY);
 if(hx&&(!g.snapX||hx.score<=g.snapX.score))g.snapX=hx;
 if(hy&&(!g.snapY||hy.score<=g.snapY.score))g.snapY=hy;
}
function paintGaps(hit,start,end,across){
 const offset=across?0:2;
 if(!hit?.kind){
  gapMarkers[offset].remove();gapMarkers[offset+1].remove();return;
 }
 const low=Math.max(start,hit.a.start,hit.b.start),high=Math.min(end,hit.a.end,hit.b.end);
 const middle=Math.round((low+high)/2);
 for(let i=0;i<2;i++){
  const el=gapMarkers[offset+i],pos=i?hit.second:hit.first;
  el.className='gapMarker '+(across?'across':'down');
  if(across)boxStyle(el,pos,middle,hit.gap,1);
  else boxStyle(el,middle,pos,1,hit.gap);
 }
}
function clearGuides(){
 for(const el of gapMarkers)el.remove();
 verticalGuide.remove();horizontalGuide.remove();canvas.classList.remove('aligning');
}
function paintGuide(el,hit,start,end){
 if(!hit||hit.kind){el.remove();return;}
 const from=Math.round(Math.min(start,hit.target.start))-7;
 const length=Math.round(Math.max(end,hit.target.end))-from+7;
 const line=Math.round(hit.line);
 if(el===verticalGuide)boxStyle(el,line,from,1,length);
 else boxStyle(el,from,line,length,1);
}
function resizeAligned(g,c,dx,dy){
 if(!g.moved&&Math.hypot(dx,dy)<2)return;
 g.moved=true;
 g.targets??=guideTargets(cards,pickedIds,c,canvas.clientWidth,canvas.clientHeight);
 const b=g.b,raw=resizeScale(b,dx/c.z,dy/c.z);
 const hit=snapResize(b,c,raw,g.targets,g.resizeHit);
 g.resizeHit=hit.best;
 canvas.classList.add('aligning');
 const x=c.x+b.x*c.z,y=c.y+b.y*c.z;
 paintGuide(verticalGuide,hit.vertical,y,y+b.h*c.z*hit.k);
 paintGuide(horizontalGuide,hit.horizontal,x,x+b.w*c.z*hit.k);
 transformGroup(g.items,b,0,0,true,hit.k);
}
function moveAligned(g,c,dx,dy,target){
 if(!g.moved&&(g.freeMove?dx===0&&dy===0:Math.hypot(dx,dy)<3))return g.b;
 g.moved=true;
 if(target||g.freeMove){
  clearGuides();g.snapX=g.snapY=g.prevX=g.prevY=null;
  if(g.freeMove)canvas.classList.add('aligning');
 }else{
  g.targets??=guideTargets(cards,pickedIds,c,canvas.clientWidth,canvas.clientHeight);
  canvas.classList.add('aligning');
  const x=c.x+g.b.x*c.z+dx,y=c.y+g.b.y*c.z+dy,w=g.b.w*c.z,h=g.b.h*c.z;
  g.prevX=g.snapX;g.prevY=g.snapY;
  g.snapX=snapSpacing(x,w,y,h,g.targets.xs,g.snapX);
  g.snapY=snapSpacing(y,h,x,w,g.targets.ys,g.snapY);
  snapInside(g,c,x,y,w,h);
  const sx=g.snapX?.delta??0,sy=g.snapY?.delta??0;
  const r=g.destination;
  const centerX=g.snapX?.key==='center0'?{line:r.x+r.w/2,target:{start:r.y,end:r.y+r.h}}:g.snapX;
  const centerY=g.snapY?.key==='center1'?{line:r.y+r.h/2,target:{start:r.x,end:r.x+r.w}}:g.snapY;
  paintGuide(verticalGuide,centerX,y+sy,y+h+sy);
  paintGuide(horizontalGuide,centerY,x+sx,x+w+sx);
  const edges=g.destination&&frameInsets(g.destination,x+sx,y+sy,w,h);
  if(g.snapX?.kind==='inset')paintInsets(g.snapX,edges,0);
  else paintGaps(g.snapX,y+sy,y+h+sy,true);
  if(g.snapY?.kind==='inset')paintInsets(g.snapY,edges,2);
  else paintGaps(g.snapY,x+sx,x+w+sx,false);
  dx+=sx;dy+=sy;
 }
 transformGroup(g.items,g.b,dx/c.z,dy/c.z,false);
 return {...g.b,x:g.b.x+dx/c.z,y:g.b.y+dy/c.z};
}
function alignFrameEdges(g,c,limit,dx,dy){
 const a=g.origin,side=g.side;
 const right=side.includes('e'),bottom=side.includes('s');
 const x=c.x+(a.x+(right?a.w:0))*c.z+dx,y=c.y+(a.y+(bottom?a.h:0))*c.z+dy;
 g.snapX=right||side.includes('w')?snapFrameEdge(x,g.targets.xs,g.snapX):null;
 g.snapY=bottom||side.includes('n')?snapFrameEdge(y,g.targets.ys,g.snapY):null;
 const b=stretchFrame(a,limit,side,(dx+(g.snapX?.delta??0))/c.z,(dy+(g.snapY?.delta??0))/c.z);
 const l=c.x+b.x*c.z,t=c.y+b.y*c.z,r=l+b.w*c.z,d=t+b.h*c.z;
 if(g.snapX&&Math.abs((right?r:l)-g.snapX.line)>.01)g.snapX=null;
 if(g.snapY&&Math.abs((bottom?d:t)-g.snapY.line)>.01)g.snapY=null;
 paintGuide(verticalGuide,g.snapX,t,d);
 paintGuide(horizontalGuide,g.snapY,l,r);
 return b;
}
// Keep the initial boundaries until release. Otherwise the source frame follows
// its outermost member and the pointer can never leave it.
function frameAt(rects,x,y,source=0){
 let hit=null;
 for(const f of rects){
  if(x<f.x||x>f.x+f.w||y<f.y||y>f.y+f.h)continue;
  if(!hit||hit.cluster===source||(f.cluster!==source&&f.w*f.h<hit.w*hit.h))hit=f;
 }
 return hit;
}
function transferMembers(items,destination){
 for(const {p} of items){
  p.cluster=destination?.cluster||0;
  p.label=destination?.label||'';p.frame=destination?.frame??null;
 }
}
function pointerGroup(g,e){
 const x=g.left+e.clientX-g.x-canvas.clientLeft,y=g.top+e.clientY-g.y-canvas.clientTop;
 return frameAt(g.dropFrames,x,y,g.items[0].start.cluster);
}
canvas.onpointerdown=e=>{
 if(e.button!==0||pending||gesture||libraryDrag)return;
 if(handLocked||spaceHeld){
  const c=camera();c.touched=true;
  gesture={pointer:e.pointerId,x:e.clientX,y:e.clientY,hand:true,base:[...pickedIds],start:{...c},items:[]};
  canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);return;
 }
 if(paletteTarget!==null){
  e.preventDefault();
  const id=Number(e.target.closest('.card')?.dataset.asset);
  if(id>0)bindStrip(id);else paletteMode(null);
  return;
 }
 if(e.target.closest('.caption'))return;
 const edge=e.target.closest('.frameEdge');
 if(edge&&!groupTool){
  const edgeId=Number(edge.dataset.cluster),f=clusterFrames.get(edgeId);
  if(f.locked)return;
  canvas.focus({preventScroll:true});
  gesture={pointer:e.pointerId,x:e.clientX,y:e.clientY,edgeId,side:edge.dataset.side,
   targets:frameTargets(clusterFrames,edgeId,canvas.clientWidth,canvas.clientHeight),b:f.world,origin:f.world,preview:f.world,limit:f.limit,base:[...pickedIds],start:{...camera()},items:[]};
  canvas.setPointerCapture(e.pointerId);camera().touched=true;return;
 }
 const item=e.target.closest('.card'),label=e.target.closest('.clusterName');
 if(label&&!groupTool&&label.dataset.member==='0'){
  const edgeId=Number(label.dataset.cluster),f=clusterFrames.get(edgeId);
  selectEmpty(edgeId);canvas.focus({preventScroll:true});
  if(f.locked)return;
  gesture={pointer:e.pointerId,x:e.clientX,y:e.clientY,edgeId,side:'move',
   targets:frameTargets(clusterFrames,edgeId,canvas.clientWidth,canvas.clientHeight),b:f.world,origin:f.world,preview:f.world,base:[],start:{...camera()},items:[]};
  canvas.setPointerCapture(e.pointerId);camera().touched=true;return;
 }
 const id=groupTool?null:label?Number(label.dataset.member):item?Number(item.dataset.asset):null;
 canvas.focus({preventScroll:true});
 const add=groupTool||e.shiftKey||e.ctrlKey,resize=!groupTool&&e.target.matches('.handle'),c=camera();
 const members=label&&!groupTool?[...cards].filter(([,entry])=>entry.p.cluster===Number(label.dataset.cluster)).map(([key])=>key):null;
 if(id!==null&&add&&!resize){
  const keys=members||[id],remove=keys.every(key=>pickedIds.has(key));
  for(const key of keys)if(remove)pickedIds.delete(key);else pickedIds.add(key);
  setPicked([...pickedIds]);draw();return;
 }
 const frame=add&&id===null&&!resize;
 const whole=groupAction.classList.contains('splitGroup');
 if(!frame&&!resize){
  if(members){setPicked(members);draw();}
  else if(!pickedIds.has(id)||whole)select(id);
 }
 const entries=frame?[]:pickedItems(),r=canvas.getBoundingClientRect();
 if(entries.some(entry=>entry.p.locked)){show(tr('Выделение заблокировано'));return;}
 const movingId=members?Number(label.dataset.cluster):null;
 c.touched=true;
 gesture={pointer:e.pointerId,x:e.clientX,y:e.clientY,left:e.clientX-r.left,top:e.clientY-r.top,
  dropFrames:!frame&&!resize&&!members&&entries.length&&clusterFrames.size?[...clusterFrames.values()].filter(f=>!f.locked).map(f=>f.rect):null,
  movingGroup:!!members,grouping:groupTool,frame,base:[...pickedIds],start:{...c},resize,
  b:members?clusterFrames.get(movingId).world:bounds(entries),
  targets:members?frameTargets(clusterFrames,movingId,canvas.clientWidth,canvas.clientHeight):null,
  items:entries.map(({p})=>({p,start:{...p}}))};
 if(gesture.items.length){
  gesture.swatch=e.target.closest('.colorStrip .palette button');
  gesture.followers=linkedStrips(gesture.items,cards.values());
  if(gesture.followers.length&&!members){
   const skip=new Set([...pickedIds,...gesture.followers.map(({p})=>p.asset)]);
   gesture.targets=guideTargets(cards,skip,c,canvas.clientWidth,canvas.clientHeight);
  }
 }
 canvas.setPointerCapture(e.pointerId);
};
const libraryButton=q('#openLibrary');
function returnTarget(g,e){
 if(g.resize||!g.items.length||g.items.some(({p})=>p.asset<0)||Math.hypot(e.clientX-g.x,e.clientY-g.y)<6)return null;
 const hit=document.elementFromPoint(e.clientX,e.clientY);
 if(libraryButton.contains(hit))return libraryButton;
 return !drawer.inert&&drawer.contains(hit)?drawer:null;
}
function markReturn(target){
 for(const el of [drawer,libraryButton])el.classList.toggle('returnTarget',el===target);
}
canvas.onpointermove=e=>{
 const g=gesture;if(!g||g.pointer!==e.pointerId)return;
 if(g.side==='move'||(!g.resize&&g.items.length)){
  g.lastX=e.clientX;g.lastY=e.clientY;g.freeMove=!!e.altKey;
 }
 const dx=e.clientX-g.x,dy=e.clientY-g.y,c=camera();
 if(g.edgeId){
  if(g.side==='move')g.preview=moveAligned(g,c,dx,dy,null);
  else{
   const a=g.origin,w=Math.min(a.w,48/c.z),h=Math.min(a.h,32/c.z);
   const limit=g.limit||{x:a.x+(g.side.includes('w')?a.w-w:0),y:a.y+(g.side.includes('n')?a.h-h:0),w,h};
   if(!g.moved&&Math.hypot(dx,dy)<2)return;
   g.moved=true;
   g.preview=alignFrameEdges(g,c,limit,dx,dy);
  }
  draw();return;
 }
 if(g.frame){
  const x=g.left+Math.min(0,dx),y=g.top+Math.min(0,dy),w=Math.abs(dx),h=Math.abs(dy);
  g.area={x:x-canvas.clientLeft,y:y-canvas.clientTop,w,h};
  boxStyle(marquee,x,y,w,h);
  const hits=new Set(g.base);
  for(const [id,{p,ratio}] of cards){
   const l=c.x+p.x*c.z,t=c.y+p.y*c.z,size=p.width*c.z;
   if(l<x+w&&l+size>x&&t<y+h&&t+size*ratio>y)hits.add(id);
  }
  setPicked(hits);
 }else if(!g.items.length){c.x=g.start.x+dx;c.y=g.start.y+dy;}
 else {
  const target=returnTarget(g,e);
  if(g.dropFrames)g.destination=target?null:pointerGroup(g,e);
  if(g.resize)resizeAligned(g,c,dx,dy);
  else moveAligned(g,c,dx,dy,target);
  if(g.movingGroup&&g.moved){
   for(const {start,p} of g.items)if(start.frame?.[3]){
    const [color,x,y,w,h]=start.frame;
    p.frame=[color,x+(p.x-start.x),y+(p.y-start.y),w,h,start.frame[5]??19];
   }
  }
  if(g.followers)g.followers.forEach(followStrip);
  markReturn(target);
 }
 draw();
};
// Recalculate from the original grab point even when the mouse is stationary.
function toggleDragAlt(e){
 const g=gesture;
 if(e.key!=='Alt'||!g||g.lastX===undefined||e.repeat)return;
 const altKey=e.type==='keydown';
 e.preventDefault();
 if(altKey!==g.freeMove)canvas.onpointermove({pointerId:g.pointer,clientX:g.lastX,clientY:g.lastY,altKey});
}
window.addEventListener('keydown',toggleDragAlt);
window.addEventListener('keyup',toggleDragAlt);
function revertGroup(g){
 for(const {p,start} of g.followers||[])Object.assign(p,start);
 for(const {p,start} of g.items)Object.assign(p,start);
 draw();
}
function cancel(){
 const g=gesture;if(!g)return;
 gesture=null;refreshHand();clearGuides();markReturn(null);marquee.remove();setPicked(g.base);Object.assign(camera(),g.start);revertGroup(g);
}
canvas.onpointercancel=canvas.onlostpointercapture=cancel;
canvas.onpointerup=async e=>{
 const g=gesture;if(!g||g.pointer!==e.pointerId)return;
 if((g.side==='move'||(!g.resize&&g.items.length))&&(e.altKey||g.freeMove))canvas.onpointermove(e);
 gesture=null;refreshHand();clearGuides();markReturn(null);marquee.remove();
 if(g.edgeId){
  const {x,y,w,h}=g.preview;
  if(x===g.origin.x&&y===g.origin.y&&w===g.origin.w&&h===g.origin.h){draw();return;}
  const before=boardLayout();
  const after=before.map(p=>p.cluster===g.edgeId?{...p,frame:[p.frame?.[0]??-1,x,y,w,h,p.frame?.[5]??19]}:p);
  if(!await commitLayout(before,after))draw();
  return;
 }
 if(g.grouping){
  toggleGroupTool(false);
  if(!pickedIds.size&&g.area?.w>=48&&g.area.h>=32){draftGroup(g.area,camera());return;}
  if(pickedIds.size<2){show(tr('Растяните рамку на свободном месте или обведите элементы'));return;}
  if(groupAction.classList.contains("splitGroup")||await changeGroup(false))renameGroup(cards.get(chosen)?.p.cluster);
  return;
 }
 if(!g.moved&&g.swatch&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<4)copySwatch(g.swatch);
 if(returnTarget(g,e)){
  revertGroup(g);
  await removeBoardItems(g.items.map(({p})=>p.asset));return;
 }
 if(g.moved&&g.dropFrames){
  transferMembers(g.items,pointerGroup(g,e));
  refreshGroupButton();
 }
 if(g.moved&&!g.dropFrames)draw();
 if(!g.items.some(({p,start:s})=>p.x!==s.x||p.y!==s.y||p.width!==s.width||p.cluster!==s.cluster)){if(g.moved)draw();return;}
 const starts=new Map(g.items.concat(g.followers||[]).map(({start})=>[start.asset,start]));
 let after=boardLayout();
 const before=after.map(p=>starts.get(p.asset)||p);
 const dest=g.destination;
 // Preserve the measured boundary when an auto-sized group would otherwise shrink.
 if(dest&&dest.cluster===g.items[0].p.cluster&&!dest.frame?.[3]&&
    (g.snapX?.kind==='inset'||g.snapY?.kind==='inset')){
  const c=camera(),frame=[dest.frame?.[0]??-1,(dest.x-c.x)/c.z,(dest.y-c.y)/c.z,dest.w/c.z,dest.h/c.z,dest.frame?.[5]??19];
  after=after.map(p=>p.cluster===dest.cluster?{...p,frame}:p);
 }
 if(!await commitLayout(before,after,false,'Положение и размер сохранены.',g.dropFrames?clusterFrames:null))revertGroup(g);
};
document.addEventListener('keydown',e=>{
 if(q('dialog[open]'))return;
 if(document.body.classList.contains('home')){
  if((e.ctrlKey||e.metaKey)&&['Digit0','Numpad0'].includes(e.code)){e.preventDefault();q('#all').click();}
  return;
 }
 // Cancel the live gesture before dismissing the library. Holding Esc is one action.
 if(e.key==='Escape'&&e.repeat)return;
 if(e.key==='Escape'&&gesture&&!gesture.hand&&!groupTool){
  e.preventDefault();cancel();return;
 }
 if(!canvas.hidden&&!e.isComposing&&!e.target.isContentEditable&&!e.target.closest?.('input,textarea,select,[contenteditable=true]')&&!e.altKey){
  const mod=e.ctrlKey||e.metaKey;
  if((mod&&['Digit0','Numpad0','KeyD'].includes(e.code))||(!mod&&e.code==='KeyF')){
   e.preventDefault();
   if(pending||gesture||libraryDrag||e.repeat)return;
   if(e.code==='KeyD')duplicateSelection();
   else if(e.code==='KeyF')focusSelection();
   else{camera().touched=true;select(null);fit();}
   return;
  }
  if(!mod&&e.code==='KeyH'){
   e.preventDefault();if(!e.repeat)toggleHand();return;
  }
  if(!mod&&e.code==='Space'&&!e.target.closest?.('button,a,[role=button]')){
   e.preventDefault();
   if(!gesture&&!libraryDrag&&!e.repeat){spaceHeld=true;refreshHand();}
   return;
  }
  if(e.key==='Escape'&&(handLocked||spaceHeld||gesture?.hand)){
   if(gesture?.hand)cancel();
   handLocked=false;releaseSpace();return;
  }
  if(mod&&['KeyZ','KeyY','KeyG'].includes(e.code)){
   e.preventDefault();
   if(!e.repeat&&!pending&&!gesture&&!libraryDrag){
    if(e.code==='KeyG')changeGroup(e.shiftKey);else undoBoard(e.shiftKey||e.code==='KeyY');
   }
   return;
  }
  if(!mod&&e.key==='Delete'&&selectedEmpty&&!e.repeat){
   e.preventDefault();const before=boardLayout();
   commitLayout(before,before.filter(p=>p.asset||p.cluster!==selectedEmpty));return;
  }
  if(!mod&&e.key==='Delete'&&pickedIds.size&&!e.repeat){
   e.preventDefault();removeBoardItems([...pickedIds]);return;
  }
 }
 if(e.key==='Escape'&&paletteTarget!==null){paletteMode(null);return;}
 if(e.key==='Escape'){if(groupTool){cancel();toggleGroupTool(false);select(null);show('');}else if(libraryDrag)stopLibraryDrag();else if(!drawer.inert)library(false);else{cancel();select(null);}}
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();workspace('save');}
});


(()=>{
 const dialog=q('#historyDialog'),list=q('#historyList'),preview=q('#historyPreview');
 const apply=q('#historyApply'),close=q('#historyClose'),status=q('#historyStatus');
 let versions=[],expected='';
 function busy(on){
  pending=on;close.disabled=list.disabled=apply.disabled=on;
  dialog.dataset.recovery=on?'busy':'';
 }
 function display(){
  const item=versions[list.selectedIndex];
  preview.value=item.text;preview.scrollTop=0;
  apply.disabled=item.text===expected;
  status.textContent=apply.disabled?tr('Совпадает с текущим текстом.'):item.text?'':tr('Пустой бриф');
 }
 list.onchange=display;
 close.onclick=()=>dialog.close();
 dialog.oncancel=e=>{if(pending)e.preventDefault();};
 dialog.onclose=()=>{
  versions=[];expected='';list.replaceChildren();preview.value='';
 };
 q('#briefVersions').onclick=async()=>{
  if(pending||closing||!board||dialog.open)return;
  list.hidden=preview.hidden=apply.hidden=true;
  status.textContent=tr('Загрузка…');
  dialog.showModal();busy(true);
  try{
   await save();
   expected=brief.value;
   versions=await invoke('brief_versions',{board});
   if(!versions.length){status.textContent=tr('Предыдущих версий пока нет.');return;}
   list.replaceChildren(...versions.map((v,i)=>{
    const time=new Date(v.saved*1000).toLocaleString(document.documentElement.lang);
    return new Option(time+' · '+(v.text.trim().slice(0,42)||tr('Пустой бриф')),String(i));
   }));
   list.hidden=preview.hidden=apply.hidden=false;
  }catch(e){status.textContent=tr('Ошибка: ')+tr(String(e));}
  finally{busy(false);}
  if(versions.length){display();list.focus();}
 };
 apply.onclick=async()=>{
  if(pending||closing||apply.disabled)return;
  const version=versions[list.selectedIndex].id;
  if(!await decide('Восстановить эту версию?','Восстановить текст',tr('Текущий текст сохранится в истории.')))return;
  busy(true);
  try{
   const restored=await invoke('restore_brief',{board,version,expected});
   model.spaces.find(s=>s.id===board).brief=restored;
   brief.value=restored;brief.scrollTop=0;
   dirty=false;q('#dirty').textContent=tr('Сохранено');
   dialog.close();brief.focus();show(tr('Бриф восстановлен.'),true);
  }catch(e){status.textContent=tr('Ошибка: ')+tr(String(e));}
  finally{busy(false);}
 };
})();

// WebView2 supplies file bytes, never a path that could be opened by the renderer.
function fileTarget(el){
 if(pending||gesture||libraryDrag||document.body.classList.contains('home')||q('dialog[open]'))return null;
 if(!canvas.hidden&&canvas.contains(el))return canvas;
 if(canvas.hidden&&referenceArea.contains(el))return referenceArea;
 return null;
}
function markDrop(target){
 canvas.classList.toggle('receiving',target===canvas);
 referenceArea.classList.toggle('receiving',target===referenceArea);
}
document.addEventListener('dragover',e=>{
 e.preventDefault();
 const target=e.dataTransfer.types.includes('Files')?fileTarget(e.target):null;
 e.dataTransfer.dropEffect=target?'copy':'none';
 markDrop(target);
});
document.addEventListener('dragleave',e=>{
 if(!e.relatedTarget)markDrop(null);
});
window.addEventListener('blur',()=>markDrop(null));
document.addEventListener('drop',e=>{
 e.preventDefault();markDrop(null);
 const target=fileTarget(e.target),files=Array.from(e.dataTransfer.files);
 if(!target||!files.length)return;
 return importFiles(target,files,e.clientX,e.clientY);
});
document.addEventListener('paste',e=>{
 if(e.defaultPrevented||e.target.isContentEditable||e.target.closest?.('input,textarea,select,[contenteditable]'))return;
 const target=fileTarget(canvas.hidden?referenceArea:canvas);
 if(!target||!e.clipboardData)return;
 const files=Array.from(e.clipboardData.files).filter(f=>/^image\/(png|jpeg|webp)$/i.test(f.type)||/\.(png|jpe?g|webp)$/i.test(f.name));
 if(!files.length)return;
 e.preventDefault();
 const r=canvas.getBoundingClientRect();
 const c=camera();
 let offset=0;
 if(target===canvas&&c){
  while(offset<120&&[...cards.values()].some(({p,ratio})=>
   Math.abs((p.x+p.width/2)*c.z+c.x-r.width/2-offset)<10&&
   Math.abs((p.y+p.width*ratio/2)*c.z+c.y-r.height/2-offset)<10))offset+=24;
 }
 return importFiles(target,files,r.left+r.width/2+offset,r.top+r.height/2+offset);
});
function batchFeedback(total){
 const dialog=q('#batchDrop'),meter=q('#batchProgress'),status=q('#batchStatus');
 const list=q('#batchErrors'),button=q('#batchAction');
 let stopped=false;
 list.replaceChildren();list.hidden=true;
 meter.hidden=false;meter.max=total;meter.value=0;
 status.textContent='';
 button.textContent=tr('Остановить после файла');button.disabled=false;
 button.onclick=()=>{
  stopped=true;button.disabled=true;
  button.textContent=tr('Завершаю текущий файл…');
 };
 dialog.oncancel=e=>{e.preventDefault();button.click();};
 dialog.showModal();
 return {
  get stopped(){return stopped;},
  start(index,name){
   status.textContent=(index+1)+' / '+total+' · '+name;
   button.disabled=index+1===total;
  },
  advance(done){meter.value=done;},
  refresh(){button.disabled=true;status.textContent=tr('Обновляю библиотеку…');},
  finish(summary,errors){
   dialog.oncancel=null;
   if(!errors.length&&!stopped){dialog.close();return;}
   meter.hidden=true;status.textContent=summary;
   list.hidden=!errors.length;
   for(const error of errors){
    const item=document.createElement('li');item.textContent=error;list.append(item);
   }
   button.disabled=false;button.textContent=tr('Закрыть');
   button.onclick=()=>dialog.close();button.focus();
  }
 };
}
async function importFiles(target,files,clientX,clientY){
 const onBoard=target===canvas;
 const before=onBoard?boardLayout():null;
 const rect=canvas.getBoundingClientRect(),c={...camera()};
 if(onBoard)camera().touched=true;
 pending=true;q('#import').disabled=true;
 let added=0,reused=0,processed=0;
 const errors=[],placed=[];
 const batch=files.length>1?batchFeedback(files.length):null;
 try{
  show(tr('Импорт изображений…'));
  for(const file of files){
   if(batch?.stopped)break;
   batch?.start(processed,file.name);
   try{
    if(file.size>20*1024*1024)throw Error(tr('Файл не больше 20 МБ.'));
    const headers={
     'x-board':String(board),
     'x-target':onBoard?'canvas':added?'library':'reference',
     'x-name':btoa(String.fromCharCode(...new TextEncoder().encode(file.name)))
    };
    if(onBoard){
     headers['x-cluster']=String(libraryDestination({clientX,clientY})?.cluster||0);
     const x=clientX+(clientX<rect.left+rect.width/2?1:-1)*32*(added%8);
     const y=clientY+(clientY<rect.top+rect.height/2?1:-1)*(24*(added%8)+48*Math.floor(added/8));
     const p=dropGeometry(x,y,rect,c,0);
     headers['x-left']=String(p.x);headers['x-center']=String(p.y);headers['x-width']=String(p.width);
    }
    const bytes=new Uint8Array(await file.arrayBuffer());
    const result=await invoke('import_drop',bytes,{headers});
    if(onBoard)placed.push(result.id);
    if(result.reused)reused++;
    added++;
   }catch(error){errors.push(file.name+' — '+tr(error.message||String(error)));}
   batch?.advance(++processed);
  }
  batch?.refresh();
  if(added){
   model=await invoke('snapshot');update(true);
   if(onBoard){
    rememberChange(before,boardLayout());
    setPicked(placed);draw();
   }
  }
  let message=onBoard?tr('Размещено на доске: ')+added:tr('Добавлено: ')+(added-reused)+'.';
  if(reused)message+=' · '+tr('Уже в библиотеке: ')+reused;
  if(errors.length)message+=tr(' Пропущено: ')+errors.length+'.';
  if(batch?.stopped)message+=' · '+tr('Осталось без обработки: ')+(files.length-processed);
  if(!batch&&errors.length)message+=' '+errors[0];
  batch?.finish(message,errors);
  const complete=added>0&&!errors.length&&!batch?.stopped;
  if(complete)show(tr('Пространство · ')+boardName(board));
  show(message,complete);
 }catch(error){
  const message=added?tr('Файлы могли сохраниться. Перезапусти Atlas перед повтором.'):tr('Ошибка: ');
  const reason=tr(String(error));
  batch?.finish(message,[...errors,reason]);show(message+' '+reason);
 }
 finally{pending=false;q('#import').disabled=false;}
}
