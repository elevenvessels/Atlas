'use strict';
const originalIcons=['🧭','🌿','🌊','🪐','🎨','🏔️','🌙','📷','💡','🪴'];
const emojiCache=new Map();
const mapSuffix=id=>model.profile?.split(/[\\/]/).pop()==='workspace'?id:model.profile+'.'+id;
const emojiKey=id=>'atlas.emoji.v1.'+mapSuffix(id);
const positionKey=id=>'atlas.map.v1.'+mapSuffix(id);
const mapPositions=new Map();
let mapWrites=Promise.resolve();
function positionOf(id){
 if(mapPositions.has(id))return mapPositions.get(id);
 try{return JSON.parse(localStorage.getItem(positionKey(id)));}catch{return null;}
}
function persistMap(ids){
 const items=ids.map(board=>{
  const pos=positionOf(board);
  const valid=Number.isFinite(pos?.x)&&Number.isFinite(pos?.y);
  return {board,emoji:spaceEmoji(board),x:valid?pos.x:null,y:valid?pos.y:null};
 });
 mapWrites=mapWrites.catch(()=>{}).then(()=>invoke('save_map',{items}));
 return mapWrites;
}
function spaceEmoji(id){
 if(!emojiCache.has(id)){
  let value=null;
  try{value=localStorage.getItem(emojiKey(id));}catch{}
  emojiCache.set(id,value??originalIcons[(id-1)%originalIcons.length]);
 }
 return emojiCache.get(id);
}
function rememberEmoji(id,value){
 emojiCache.set(id,value);
 try{localStorage.setItem(emojiKey(id),value);}catch{show(tr('Эмодзи сохранён только до закрытия окна.'));}
}
function resetEmoji(){
 q('#emojiGrid [aria-pressed=true]')?.setAttribute('aria-pressed','false');
}
for(const emoji of [...originalIcons,'✨','🔥','🌸','🍋','🐈','🦋','🚀','💎','🧩','🎧','🎬','✏️','📚','🏠','💼','🎮','⚡','❤️','⭐','🌈','🛠️','🖤']){
 const choice=button(emoji);
 choice.setAttribute('aria-pressed','false');
 choice.onclick=()=>{
  const selected=choice.matches('[aria-pressed=true]');
  resetEmoji();
  if(!selected)choice.setAttribute('aria-pressed','true');
 };
 q('#emojiGrid').append(choice);
}

function peekPosition(options,rects,owner,w,h,vw,vh){
 const overlap=(x,y,b)=>Math.max(0,Math.min(x+w,b.right)-Math.max(x,b.left))*
  Math.max(0,Math.min(y+h,b.bottom)-Math.max(y,b.top));
 let best,score=Infinity;
 for(const [left,top] of options){
  const x=clamp(left,10,vw-w-10),y=clamp(top,8,vh-h-8);
  const penalty=overlap(x,y,owner)*100+rects.reduce((sum,b)=>sum+overlap(x,y,b),0);
  if(penalty<score){score=penalty;best=[x,y];}
  if(!score)break;
 }
 return best;
}
const spaceMap=(()=>{
 const map=q('#map'),world=q('#world'),threads=q('#threads'),sky=q('#sky');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const hint=()=>tr('Тяните карточки для расстановки · Фон перемещает карту · Колесо меняет масштаб');
 let nodes=[],links=[],x=0,y=0,z=1,drag=null,opening=false,initialized=false;
 const key=positionKey;
 const peek=q('#mapPeek');
 let peekTimer,peekOwner;
 function hidePeek(){
  clearTimeout(peekTimer);peekOwner=null;
  if(!peek.hidden){peek.hidden=true;clearImages(peek);}
 }
 function previewNode(el,s){
  hidePeek();
  if(!s.id||drag||opening||pending)return;
  peekOwner=el;
  peekTimer=setTimeout(()=>{
   if(peekOwner!==el||!el.isConnected||drag||opening||pending||q('dialog[open]')||!document.body.classList.contains('home'))return;
   const placements=model.placements.filter(p=>p.board===s.id);
   const ids=[...new Set([s.reference,...placements.map(libraryId)].filter(Boolean))].slice(0,3);
   const notes=model.notes.filter(p=>p.board===s.id&&p.style!==128);
   const heading=document.createElement('strong'),meta=document.createElement('small');
   heading.textContent=[spaceEmoji(s.id),s.title].filter(Boolean).join(' ');
   peek.append(heading);
   if(ids.length){
    const tiles=document.createElement('div');tiles.className='peekImages';
    for(const id of ids)tiles.append(imageFor({id},true));
    peek.append(tiles);
   }
   const description=s.brief.trim()||notes[0]?.body;
   if(description){
    const copy=document.createElement('p');copy.textContent=description;peek.append(copy);
   }
   meta.textContent=ids.length||notes.length||description||model.empty_groups.some(p=>p.board===s.id)
    ?tr('Изображений')+' · '+placements.length+'   /   '+tr('Заметок')+' · '+notes.length:tr('Пустое пространство');
   peek.append(meta);peek.hidden=false;
   const r=el.getBoundingClientRect(),w=peek.offsetWidth,h=peek.offsetHeight;
   const rects=nodes.map(n=>n.el.getBoundingClientRect());
   const options=[
    [r.left+(r.width-w)/2,r.bottom+12],[r.left+(r.width-w)/2,r.top-h-12],
    [r.right+12,r.top+(r.height-h)/2],[r.left-w-12,r.top+(r.height-h)/2]
   ];
   const [px,py]=peekPosition(options,rects,r,w,h,innerWidth,innerHeight);
   peek.style.left=px+'px';peek.style.top=py+'px';
  },340);
 }
 document.addEventListener('pointerdown',hidePeek,true);
 window.addEventListener('blur',hidePeek);
 window.addEventListener('resize',hidePeek);
 document.addEventListener('keydown',hidePeek,true);
 function draw(){
  world.style.transform='translate('+x+'px,'+y+'px) scale('+z+')';
  q('#scale').textContent=Math.round(100*z)+'%';
 }
 function fitMap(){
  if(!nodes.length||!map.clientWidth)return;
  const xs=nodes.map(n=>n.x),ys=nodes.map(n=>n.y);
  const radiusX=Math.max(...xs.map(Math.abs)),radiusY=Math.max(...ys.map(Math.abs));
  z=Math.min(1.12,(map.clientWidth-64)/(2*radiusX+230),(map.clientHeight-160)/(2*radiusY+90));
  x=map.clientWidth/2;y=map.clientHeight/2;draw();
 }
 function scaleBy(f,a=map.clientWidth/2,b=map.clientHeight/2){
  hidePeek();
  if(drag||opening)return;
  const next=clamp(z*f,Math.min(.15,z),2);
  x=a-(a-x)*next/z;y=b-(b-y)*next/z;z=next;draw();
 }
 function place(n){
  n.el.style.left=n.x+'px';n.el.style.top=n.y+'px';
  for(const edge of links)if(edge.a===n||edge.b===n)route(edge);
 }
 function route({a,b,line,pulse,shared}){
  const dx=b.x-a.x,dy=b.y-a.y;
  let d;
  if(shared){
   const mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
   const length=Math.hypot(dx,dy)||1;
   const bend=(Math.abs(mx)<140&&Math.abs(my)<80?270:58)*(dx*my-dy*mx<0?-1:1);
   d='M'+a.x+' '+a.y+' Q'+[mx-dy*bend/length,my+dx*bend/length,b.x,b.y].join(' ');
  }else{
   const horizontal=Math.abs(a.x||b.x)>Math.abs(a.y||b.y)*1.3;
   const u=horizontal?.54:.06,v=horizontal?.06:.54;
   d='M'+a.x+' '+a.y+' C'+[a.x+dx*u,a.y+dy*v,b.x-dx*u,b.y-dy*v,b.x,b.y].join(' ');
  }
  line.setAttribute('d',d);pulse?.setAttribute('d',d);
 }
 function link(a,b,shared=false){
  const line=document.createElementNS(threads.namespaceURI,'path');
  threads.append(line);
  let pulse;
  if(shared)line.classList.add('shared');
  else{
   pulse=line.cloneNode();pulse.setAttribute('pathLength','1');pulse.classList.add('pulse');
   pulse.style.animationDelay=-(links.length*1.7%5)+'s';threads.append(pulse);
  }
  const edge={a,b,line,pulse,shared};links.push(edge);route(edge);
 }
 function connect(){
  threads.replaceChildren();links=[];
  const hub=nodes.at(-1),byId=new Map(),groups=new Map();
  for(const n of nodes){
   if(!n.id)continue;
   byId.set(n.id,n);
   const side=Math.abs(n.x)>Math.abs(n.y)*1.3?(n.x<0?'left':'right'):(n.y<0?'top':'bottom');
   if(!groups.has(side))groups.set(side,[]);
   groups.get(side).push(n);
  }
  for(const [side,group] of groups){
   if(group.length===1){link(hub,group[0]);continue;}
   const horizontal=side==='left'||side==='right';
   const length=Math.min(...group.map(n=>Math.abs(horizontal?n.x:n.y)))*.57;
   const offset=length*(side==='left'||side==='top'?-1:1);
   const fork={x:horizontal?offset:0,y:horizontal?0:offset,group};
   link(hub,fork);
   for(const n of group)link(fork,n);
  }
  const owners=new Map(),pairs=new Set();
  for(const placement of model.placements){
   const asset=libraryId(placement),board=placement.board;
   if(!owners.has(asset))owners.set(asset,[]);
   const previous=owners.get(asset);
   if(previous.includes(board))continue;
   for(const other of previous){
    const pair=Math.min(board,other)+':'+Math.max(board,other);
    if(pairs.has(pair))continue;
    pairs.add(pair);link(byId.get(other),byId.get(board),true);
   }
   previous.push(board);
  }
 }
 function highlight(n){
  for(const {a,b,line,shared} of links)
   line.classList.toggle('hot',!!n&&(n===a||n===b||b.group?.includes(n)||(!n.id&&!shared)));
 }
 function hide(){hidePeek();document.body.classList.remove('home');}
 async function transition(update,el){
  if(reduced.matches||!document.startViewTransition){update();return;}
  const rect=el?.getBoundingClientRect();
  const origin=rect?(rect.left+rect.width/2)+'px '+(rect.top+rect.height/2)+'px':'50% 50%';
  document.documentElement.style.setProperty('--origin',origin);
  const effect=document.startViewTransition(update);
  await effect.finished;
 }
 async function openNode(n){
  if(pending||opening||drag)return;
  if(!n.id){q('#new').click();return;}
  opening=true;pending=true;
  try{
   await transition(()=>{
    hide();enter(n.id);q('#boardTab').focus({preventScroll:true});
    show(tr('Пространство · ')+boardName(board));
   },n.el);
  }finally{opening=false;pending=false;}
 }
 const menu=q('#spaceMenu'),confirmDelete=q('#deleteDialog');
 let targetSpace;
 function openMenu(e,s){
  e.preventDefault();
  if(pending||opening||drag)return;
  targetSpace=s;
  menu.showModal();
  const box=e.currentTarget.getBoundingClientRect();
  menu.style.left=clamp(e.clientX||box.left,6,innerWidth-menu.offsetWidth-6)+'px';
  menu.style.top=clamp(e.clientY||box.bottom,6,innerHeight-menu.offsetHeight-6)+'px';
 }

 const rename=q('#renameDialog'),nameField=q('#renameTitle');
 q('#askRename').onclick=()=>{
  menu.close();nameField.value=targetSpace.title;rename.showModal();nameField.select();
 };
 q('#cancelRename').onclick=()=>rename.close();
 q('#renameForm').onsubmit=async e=>{
  e.preventDefault();if(pending)return;
  const space=targetSpace,next=nameField.value.trim();
  if(!next){nameField.focus();return;}
  pending=true;
  try{
   await invoke('save_workspace',{board:space.id,title:next,brief:space.brief});
   try{
    const key=draftKey(space.id),draft=JSON.parse(localStorage.getItem(key));
    if(draft?.title===space.title)localStorage.setItem(key,JSON.stringify({...draft,title:next}));
   }catch{}
   space.title=next;rename.close();listSpaces();
   const node=nodes.find(n=>n.id===space.id)?.el;
   if(node){node.title=next;node.querySelector('span').textContent=next;node.focus();}
   show(tr('Сохранено'),true);
  }catch(error){rename.close();show(tr('Ошибка: ')+tr(String(error)));}
  finally{pending=false;}
 };
 q('#askDelete').onclick=()=>{
  menu.close();
  q('#deleteTitle').textContent=targetSpace.title;
  confirmDelete.showModal();
 };
 q('#keepSpace').onclick=()=>confirmDelete.close();
 q('#deleteSpace').onclick=async()=>{
  if(pending||!confirmDelete.open)return;
  const {id,title,brief}=targetSpace;
  pending=true;confirmDelete.close();
  try{
   const layout=[...model.placements,...model.notes,...model.empty_groups].filter(p=>p.board===id).sort(layoutOrder);
   await mapWrites.catch(()=>{});
   await invoke('delete_space',{board:id,title,brief,layout,reference:targetSpace.reference});
   model.spaces=model.spaces.filter(s=>s.id!==id);
   model.placements=model.placements.filter(p=>p.board!==id);
   if(board===id)board=model.spaces[0]?.id??0;
   boardHistory.delete(id);model.empty_groups=model.empty_groups.filter(p=>p.board!==id);model.notes=model.notes.filter(p=>p.board!==id);
   cameras.delete(id);emojiCache.delete(id);mapPositions.delete(id);
   try{localStorage.removeItem(draftKey(id));localStorage.removeItem(key(id));localStorage.removeItem(emojiKey(id));}catch{}
   listSpaces();render();show(tr('Пространство удалено.'),true);
  }catch(e){show(tr('Ошибка: ')+tr(String(e)));}
  finally{pending=false;targetSpace=null;}
 };
 function render(){
  hidePeek();threads.replaceChildren();world.replaceChildren(threads);links=[];nodes=[];
  q('#total').textContent=model.spaces.length;
  const items=[...model.spaces,{id:0,title:tr('Новое пространство')}];
  const positions=new Map();
  for(const s of model.spaces){
   try{
    const pos=positionOf(s.id);
    if(Number.isFinite(pos?.x)&&Number.isFinite(pos?.y)&&(Math.abs(pos.x)>235||Math.abs(pos.y)>86))positions.set(s.id,pos);
   }catch{}
  }
  const occupied=[{x:0,y:0},...positions.values()];
  for(const [i,s] of items.entries()){
   const el=button(''),icon=document.createElement('i'),label=document.createElement('span');
   el.className='node'+(!s.id?' add':s.id===board?' current':'');
   if(!s.id)el.dataset.icon='add';icon.textContent=s.id?spaceEmoji(s.id):'';icon.setAttribute('aria-hidden','true');
   label.textContent=s.title;el.title=s.title;if(icon.textContent)el.append(icon);el.append(label);world.append(el);
   const n={el,id:s.id,x:0,y:0};
   const saved=positions.get(s.id);
   if(saved){n.x=saved.x;n.y=saved.y;}
   else if(s.id){
    let slot=i+1;
    do{
     if(slot){
      const ring=Math.ceil((Math.sqrt(1+4*slot/3)-1)/2);
      const index=slot-1-3*ring*(ring-1);
      const angle=ring===1&&items.length<=7?index*2*Math.PI/(items.length-1):index*Math.PI/(3*ring);
      n.x=Math.round(348*ring*Math.cos(angle));n.y=Math.round(194*ring*Math.sin(angle));
     }
     slot++;
    }while(occupied.some(a=>Math.abs(a.x-n.x)<235&&Math.abs(a.y-n.y)<85));
   }
   if(!saved)occupied.push(n);

   el.style.setProperty('--arrival',(70+Math.min(i,7)*35)+'ms');
   nodes.push(n);el.onclick=()=>openNode(n);
   if(s.id)el.oncontextmenu=e=>openMenu(e,s);
   el.onmouseenter=()=>{highlight(n);previewNode(el,s);};el.onmouseleave=el.onblur=()=>{highlight(null);if(peekOwner===el)hidePeek();};
   el.onfocus=()=>{
    highlight(n);
    if(!el.matches(':focus-visible'))return;
    if(n.x*z+x<115*z||n.x*z+x>map.clientWidth-115*z||n.y*z+y<80||n.y*z+y>map.clientHeight-85){
     x=map.clientWidth/2-n.x*z;y=map.clientHeight/2-n.y*z;draw();
    }
    previewNode(el,s);
   };
  }
  nodes.forEach(place);connect();fitMap();
 }
 function home(){
  document.body.classList.add('home');render();show(hint());initialized=true;
 }
 map.onpointerdown=e=>{
  if(e.button||drag||opening||e.target.closest('#mapTools'))return;
  const n=nodes.find(a=>a.el===e.target.closest('.node'));
  drag={id:e.pointerId,n:n?.id?n:null,a:e.clientX,b:e.clientY,x:n?.id?n.x:x,y:n?.id?n.y:y};
  (n?.el||map).setPointerCapture(e.pointerId);
 };
 map.onpointermove=e=>{
  if(!drag){
   if(!reduced.matches)sky.style.transform='translate('+(innerWidth/2-e.clientX)*.022+'px,'+(innerHeight/2-e.clientY)*.022+'px)';
   return;
  }
  if(e.pointerId!==drag.id)return;
  const dx=e.clientX-drag.a,dy=e.clientY-drag.b;
  if(!drag.moved&&Math.hypot(dx,dy)<5)return;
  drag.moved=true;map.classList.add('dragging');
  if(drag.n){drag.n.x=drag.x+dx/z;drag.n.y=drag.y+dy/z;place(drag.n);}
  else{x=drag.x+dx;y=drag.y+dy;draw();}
 };
 function finish(e){
  if(!drag||drag.id!==e.pointerId)return;
  const {n,moved}=drag,old=drag;drag=null;map.classList.remove('dragging');
  if(!moved)return;
  if(e.type==='pointerup'){
   const block=event=>{event.stopPropagation();};
   map.addEventListener('click',block,{capture:true,once:true});
   setTimeout(()=>map.removeEventListener('click',block,true),0);
   if(n&&nodes.some(a=>a!==n&&Math.abs(n.x-a.x)<226&&Math.abs(n.y-a.y)<78)){
    n.x=old.x;n.y=old.y;place(n);show(tr('Карточки пересекаются. Выберите свободное место.'));return;
   }
   if(n)try{connect();show(hint());
    mapPositions.set(n.id,{x:n.x,y:n.y});
    persistMap([n.id]).catch(e=>show(tr('Ошибка: ')+tr(String(e))));
    localStorage.setItem(key(n.id),JSON.stringify({x:n.x,y:n.y}));}
   catch{show(tr('Позиция сохранена только до закрытия окна.'));}
  }else if(n){n.x=old.x;n.y=old.y;place(n);}
 }
 map.onpointerup=map.onpointercancel=map.onlostpointercapture=finish;
 map.onwheel=e=>{
  e.preventDefault();const r=map.getBoundingClientRect();
  scaleBy(Math.exp(-clamp(e.deltaY,-240,240)*.002),e.clientX-r.left,e.clientY-r.top);
 };
 q('#more').onclick=()=>scaleBy(1.2);q('#less').onclick=()=>scaleBy(1/1.2);
 q('#all').onclick=fitMap;
 q('#home').onclick=()=>workspace('map');
 q('#new').addEventListener('click',e=>{if(opening||drag)e.stopImmediatePropagation();},true);
 new ResizeObserver(()=>{if(initialized)fitMap();}).observe(map);
 return {show:home,hide,transition,hint};
})();
invoke('snapshot').then(data=>{
 model=data;
 startServices();
 for(const row of data.map_state){
  emojiCache.set(row.board,row.emoji);mapPositions.set(row.board,row);
 }
 invoke('guard_close').catch(e=>show(tr(String(e))));
 board=data.spaces[0]?.id??0;
 controls.forEach(el=>el.disabled=false);
 document.body.classList.add('arrival');
 spaceMap.show();
 setTimeout(()=>document.body.classList.remove('arrival'),950);
},e=>show(tr('Ошибка открытия: ')+tr(String(e))));
