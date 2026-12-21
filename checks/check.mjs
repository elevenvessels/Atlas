import fs from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
const [mode,dir]=process.argv.slice(2)
const wait=async f=>{for(let i=0;i<300;i++){let x=await f();if(x)return x;await delay(50)}throw Error(String(f))}
const file=dir+'/'+process.argv[4]+'/EBWebView/DevToolsActivePort'
const page=await wait(async()=>{
 try{
  const port=fs.readFileSync(file,'utf8').split(/\s/)[0]
  return (await (await fetch('http://127.0.0.1:'+port+'/json')).json()).find(x=>x.type==='page'&&x.url.includes('tauri'))
 }catch{return null}
})
const ws=new WebSocket(page.webSocketDebuggerUrl)
await new Promise(r=>ws.onopen=r)
let id=0
function call(method,params={}){return new Promise(r=>{ws.onmessage=e=>{let m=JSON.parse(e.data);if(m.id===id)r(m.result)};ws.send(JSON.stringify({id:++id,method,params}))})}
const ev=async expression=>(await call('Runtime.evaluate',{expression,returnByValue:true})).result.value
const ready=()=>ev("!!document.querySelector('.node')")
await wait(ready)
console.log('snapshot ms',await ev('performance.now()'))
const click=s=>ev(`document.querySelector('${s}').click()`)
const expect=async code=>{if(!await ev(code))throw Error(code)}
const until=code=>wait(()=>ev(code))
async function restoreCopy(){
 await until("q('#decision').open&&!q('#copies').hidden")
 await click('#accept')
 await until("q('#decision').open&&q('#copies').hidden")
 await click('#decision button[value=cancel]')
}
const idle=()=>until('!pending')
async function fill(s,v){
 await ev(`{const el=document.querySelector('${s}');el.value=${JSON.stringify(v)};el.dispatchEvent(new Event('input'))}`)
}
async function switchTo(id){
 await ev(`spaces.value=${id};spaces.dispatchEvent(new Event('change'))`)
 await until(`board===${id}&&!pending`)
}
async function openBoard(){
 if(await ev("canvas.hidden")){await click('#boardTab');await idle()}
 await until("!canvas.hidden")
}
async function dragFromLibrary(){
 await openBoard()
 if(await ev("drawer.inert"))await click('#openLibrary')
 await delay(380)
 await until("q('.draggable img')?.naturalWidth>0")
 const start=await rect('.draggable'),end=await rect('#canvas')
 const x=start.x+26,y=start.y+30
 await drag(x,y,end.x+end.width*.48-x,end.y+end.height*.44-y)
 await loaded()
 await click('#closeLibrary');await delay(400)
}
const loaded=()=>until("document.querySelector('.card img')?.naturalWidth===128")
const geom=()=>ev("model.placements.find(p=>p.board===board)")
const rect=s=>ev(`document.querySelector('${s}').getBoundingClientRect().toJSON()`)
async function drag(x,y,dx,dy,waitForIdle=true){
 for(const [type,buttons] of [['mousePressed',1],['mouseMoved',1],['mouseReleased',0]]){
  await call('Input.dispatchMouseEvent',{type,button:'left',buttons,clickCount:1,x,y})
  if(type==='mousePressed'){x+=dx;y+=dy}
 }
 if(waitForIdle)await idle()
}
async function previewImage(selector,escape,name){
 const r=await rect(selector),x=r.x+r.width/2,y=r.y+r.height/2
 const before=await ev('[innerWidth,innerHeight]')
 for(const count of [1,2]){
  for(const type of ['mousePressed','mouseReleased'])
   await call('Input.dispatchMouseEvent',{type,button:'left',buttons:type==='mousePressed'?1:0,clickCount:count,x,y})
  await delay(55)
 }
 await delay(450)
 console.log('viewer',name,await ev("[viewer.open,editor.open,innerWidth,innerHeight,screen.width,screen.height,viewer.querySelector('img')?.naturalWidth]"))
 await expect("viewer.open&&!editor.open&&viewer.querySelector('img')?.naturalWidth>0")
 await mapShot(name)
 await expect('innerWidth==='+before[0]+'&&innerHeight==='+before[1])
 if(name==='tileViewer'){
  await expect("q('#slideCount').textContent==='1 of 6'")
  for(const [selector,expected] of [['#viewerNext','2 of 6'],['#viewerPrev','1 of 6']]){
   const b=await rect(selector)
   await drag(b.x+18,b.y+18,0,0)
   await until("q('#slideCount').textContent==='"+expected+"'&&!viewing.loading")
  }
  await delay(2450)
  await expect("getComputedStyle(q('#slideInfo')).opacity==='0'&&getComputedStyle(q('#viewerNext')).opacity==='0'")
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:200,y:200})
  await delay(300)
  await expect("getComputedStyle(q('#slideInfo')).opacity==='1'")
 }else if(name==='canvasViewer')await expect("q('#viewerNext').hidden&&q('#slideCount').textContent==='1 из 1'")
 const im=await rect('#viewer img')
 await drag(im.x+30,im.y+30,0,0)
 await expect('viewer.open')
 if(escape){
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
 }else await drag(7,7,0,0)
 await until('!viewer.open&&!viewing')
 await delay(220)
 await expect('innerWidth==='+before[0]+'&&innerHeight==='+before[1])
}
async function mapShot(name){
 await delay(350)
 fs.writeFileSync(dir+'/'+name+'.png',Buffer.from((await call('Page.captureScreenshot')).data,'base64'))
}
if(mode==='paste'){
 console.log('intro',await ev("document.getAnimations().map(a=>a.animationName).slice(0,8)"))
 await delay(700)
}
await expect("document.body.classList.contains('home')&&getComputedStyle(q('main')).display==='none'")
if(mode==='empty'){
 await expect("model.spaces.length===0&&model.assets.length===1&&q('.node.add')")
 await click('.node.add');await fill('#newTitle','Новый проект');await click('#create .primary');await idle()
 await expect("model.spaces.length===1&&model.assets.length===1")
 console.log('empty UI PASS');ws.close();process.exit(0)
}
if(mode==='map'){
 await expect("q('.node.add').style.left==='0px'&&q('.node.add').style.top==='0px'&&!q('.shared')")
 await mapShot('first')
 for(const name of ['Сад у моря','Океан','Орбита','Палитра','Северный склон']){
  await click('.node.add');await fill('#newTitle',name)
  await expect("!q('#emojiGrid [aria-pressed=true]')")
  if(name==='Сад у моря'){
   await click('#emojiGrid button:nth-child(13)');await mapShot('emoji')
  }else if(name==='Орбита'){
   await click('#emojiGrid button');await click('#emojiGrid button')
   await expect("!q('#emojiGrid [aria-pressed=true]')")
  }else if(name!=='Океан'){
   await click(name==='Палитра'?'#emojiGrid button:nth-child(5)':'#emojiGrid button:nth-child(6)')
  }
  await click('#create .primary')
  await until("!pending&&!document.body.classList.contains('home')")
  await fill('#brief','Черновик');await click('#home');await idle()
 }
 await expect("model.spaces.at(-1).brief==='Черновик'&&document.querySelectorAll('.node').length===7")
 await expect("!q('.shared')&&document.querySelectorAll('#threads .pulse').length>6")
 const a=await rect('.node')
 await drag(a.x+35,a.y+32,15,28);await delay(350)
 await expect("document.body.classList.contains('home')&&!!localStorage.getItem('atlas.map.v1.1')")
 await drag(90,240,45,20)
 await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:400,y:310,deltaX:0,deltaY:-90})
 await delay(160);await click('#all');await mapShot('map')
}
if(mode==='map'||mode==='mapAgain'){
 await expect("document.querySelectorAll('.node')[1].querySelector('i').textContent==='🌸' && !document.querySelectorAll('.node')[2].querySelector('i') && !document.querySelectorAll('.node')[3].querySelector('i')")
}
if(mode==='map'){
 await click('#settingsButton');await mapShot('settings')
 await expect("Array.from(document.querySelectorAll('input:not([type=color]):not([type=range]),textarea')).every(el=>el.autocomplete==='off')")
 await ev("q('#language').value='en';q('#language').dispatchEvent(new Event('change'))")
 await expect("q('#settingsHeading').textContent==='Settings'&&q('.node.add span').textContent==='New space'")
 for(const theme of ['blue','red','linen','blush','amber','mist']){
  await click('#settings button[data-theme='+theme+']')
  await until("!themeChange&&document.documentElement.dataset.theme==='"+theme+"'")
 }
 await mapShot('settings-en');await click('#dismiss');await mapShot('mist')
}
if(mode==='mapAgain'){
 await expect("document.documentElement.lang==='en'&&document.documentElement.dataset.theme==='mist'")
 await expect("model.spaces.length===6&&parseFloat(q('.node').style.top)>15&&model.spaces.at(-1).brief==='Черновик'")
}
await delay(400)
const node=await rect('.node')
await drag(node.x+node.width/2,node.y+node.height/2,0,0,false)
await until("!document.body.classList.contains('home')")
if(mode==='map'){
 await delay(145)
 await expect("matchMedia('(prefers-reduced-motion: reduce)').matches||!document.startViewTransition||document.getAnimations().some(a=>a.animationName==='enterSpace')")
}
await idle()
if(mode==='map'){
 await click('#home');await idle()
 await expect("Math.abs(parseFloat(q('.node').style.top)-JSON.parse(localStorage.getItem('atlas.map.v1.1')).y)<.01")
}
if(mode==='paste'){
 async function paste(n,w,h){
  const payload=await ev(`(()=>{
   const c=document.createElement('canvas');c.width=${w};c.height=${h};
   const g=c.getContext('2d');g.fillStyle=['#354865','#965131','#455746','#694556','#44546d','#825d39'][${n}];g.fillRect(0,0,c.width,c.height)
   g.fillStyle='#ffddb7';g.beginPath();g.arc(c.width/2,c.height/2,Math.min(c.width,c.height)*.32,0,Math.PI*2);g.fill();
   g.fillStyle='#1f2130';for(let i=0;i<60;i++)g.fillRect(c.width*.4+i*4,c.height*.42,1,c.height*.16)
   const d=new DataTransfer()
   d.items.add(new File([Uint8Array.from(atob(c.toDataURL().split(',')[1]),x=>x.charCodeAt(0))],'visual-${n}.png',{type:'image/png'}))
   return !document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,cancelable:true,bubbles:true}))
  })()`)
  if(!payload)throw Error('paste not handled')
  await idle()
  console.log('paste',n,await ev("q('#status').textContent"))
  await expect('model.assets.length==='+ (n+1))
 }
 await click('#home');await idle()
 const nodeRect=await rect('.node:not(.add)')
 for(const type of ['mousePressed','mouseReleased']){
  await call('Input.dispatchMouseEvent',{type,button:'right',buttons:type==='mousePressed'?2:0,clickCount:1,x:nodeRect.x+60,y:nodeRect.y+30})
 }
 await until("q('#spaceMenu').open");await click('#askDelete');await delay(200)
 await drag(8,8,0,0);await expect("!q('#deleteDialog').open&&model.spaces.length===1")
 await click('.node:not(.add)');await idle()
 await paste(0,1600,900)
 await until("q('#cover img')?.naturalWidth===1024")
 await mapShot('brief')
 for(const [button,modal] of [['#settingsButton','#settings'],['#new','#creator']]){
  await click(button);await delay(200);await drag(12,12,0,0);await expect("!q('"+modal+"').open")
 }
 await click('#briefLibrary');await delay(420)
 await previewImage('.details img',true,'briefViewer')
 await click('#closeLibrary');await delay(380)
 await click('#boardTab');await delay(145)
 console.log('transition',await ev("document.getAnimations().map(a=>a.animationName)"))
 await idle()
 await paste(1,1800,1200)
 await until("q('.card img')?.naturalWidth>0")
 await ev('zoom(6)')
 await until("q('.card .original')?.naturalWidth===1800")
 await click('#plus');await click('#plus')
 await mapShot('original')
 await previewImage('.card .original',false,'canvasViewer')
 await click('.chosen .caption [data-icon=edit]')
 await fill('#name','CHAINS')
 await fill('#description','Матовая сталь, мягкий боковой свет и глубокий синий фон. Крупный план звеньев цепи.')
 await click('#apply');await idle()
 await expect("q('.chosen .caption small').textContent.startsWith('Матовая')&&[...document.querySelectorAll('.chosen .caption button')].every(b=>!b.textContent&&b.title)")
 await mapShot('caption')
 await click('#settingsButton');await delay(220)
 const option=await rect('#settings button[data-theme=mist]')
 await drag(option.left+19,option.top+20,0,0)
 await until("root.dataset.theme==='mist'")
 if(await ev("!!document.startViewTransition&&!matchMedia('(prefers-reduced-motion: reduce)').matches")){
  await until("document.getAnimations().some(a=>a.animationName==='themeCircle')")
  console.log('reveal',await ev("getComputedStyle(root,'::view-transition-new(root)').clipPath"))
  fs.writeFileSync(dir+'/circle.png',Buffer.from((await call('Page.captureScreenshot')).data,'base64'))
  await until('!themeChange')
 }
 await ev("q('#language').value='en';q('#language').dispatchEvent(new Event('change'))")
 await click('#dismiss')
 await expect("q('.chosen .caption button').title==='Edit details'&&!q('.chosen .caption button').textContent")
 await mapShot('lightCaption')

 for(const [i,w,h] of [[2,450,780],[3,600,600],[4,900,500],[5,1300,680]])await paste(i,w,h)
 await click('#openLibrary');await delay(420)
 await mapShot('list')
 await previewImage('.details img',true,'libraryViewer')
 await previewImage('.draggable img',false,'dragViewer')
 await click('.details');await delay(250);await expect('editor.open')
 await drag(18,18,0,0);await expect('!editor.open')
 const split=await rect('#split')
 await drag(split.left+7,split.top+50,280,0)
 await until("q('#library').classList.contains('tiles')")
 await delay(400);await mapShot('tiles')
 await previewImage('.draggable img',false,'tileViewer')
 const a=await rect('.draggable'),end=await rect('#canvas')
 const x=a.x+45,y=a.y+52
 for(const [type,px,py] of [['mousePressed',x,y],['mouseMoved',x+55,y+25],['mouseMoved',x+160,y+60],['mouseMoved',end.x+140,end.y+115]]){
  await call('Input.dispatchMouseEvent',{type,button:'left',buttons:1,clickCount:1,x:px,y:py});await delay(40)
 }
 console.log('swing',await ev("q('.dragPreview')?.style.transform"))
 await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:end.x+140,y:end.y+115})
 await idle()
 await expect('model.placements.length===6')
 await drag(7+Number((await rect('#split')).left),split.top+50,280,0)
 await delay(400)
 await expect("getComputedStyle(q('.chosen .caption button'),'::before').display!=='none'")
 await mapShot('narrowCaption')
}
if(mode==='base'){
 await expect("!q('#briefPane').hidden&&drawer.inert&&canvas.hidden");await fill('#title','Север');await fill('#brief','Бриф A')
 await openBoard();await click('#briefTab');await expect("brief.value==='Бриф A'")
 await click('#briefLibrary');await delay(380)
 console.log('PICK')
 await click('#import');await until('model.assets.length===1&&!pending')
 await click('[data-icon=reference]');await idle();await until("q('#cover img')?.naturalWidth===128")
 await dragFromLibrary()
 await click('#new');await fill('#newTitle','Юг');await click('#create .primary')
 await until('board===2&&!pending');await fill('#brief','Бриф B')
 await dragFromLibrary()
 const b=await geom()
 await switchTo(1);await openBoard();await loaded()
 const a=await geom(),c=await rect('#canvas')
 await expect("getComputedStyle(q('.caption')).display==='none' && getComputedStyle(q('.card')).borderWidth==='0px'")
 const beforePan=await ev('({...camera()})')
 await drag(c.x+12,c.y+108,13,14)
 await expect('camera().x==='+ (beforePan.x+13)+'&&camera().y==='+ (beforePan.y+14))
 const img=await rect('.card img'),x=img.x+img.width/2,y=img.y+img.height/2
 await call('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaY:-100,deltaX:0})
 await until('camera().z>1.1')
 const z=await ev('camera().z'),zoomed=await rect('.card img')
 if(Math.abs(zoomed.x+zoomed.width/2-x)>1)throw Error('zoom anchor')
 await drag(x,y,48,24)
 const moved=await geom()
 if(Math.abs(moved.x-a.x-48/z)>.1||Math.abs(moved.y-a.y-24/z)>.1)throw Error('drag')
 const h=await rect('.handle')
 await drag(h.x+8,h.y+8,48,36)
 const resized=await geom(),r=await rect('.card img')
 if(Math.abs(resized.width-a.width-48/z)>.1||Math.abs(r.width/r.height-4/3)>.002)throw Error('resize')
 console.log('geometry',z,a,resized,b)
 await click('.caption button');await expect("q('#tagField').hidden");await fill('#name','Один оригинал');await click('#apply')
 await until("!editor.open&&!pending")
 await switchTo(2);await openBoard();await loaded()
 if(JSON.stringify(b)!==JSON.stringify(await geom()))throw Error('B changed')
 await expect("q('.caption strong').textContent==='Один оригинал'")
 await click('#fit')
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',windowsVirtualKeyCode:27})
 await expect('chosen===null')
}
if(mode==='again'||mode==='migration'){
 for(const id of [1,2]){
  await switchTo(id);await expect("!q('#briefPane').hidden")
  if(mode==='again'&&id===1)await until("q('#cover img')?.naturalWidth===128")
  const expected=mode==='migration'?(id===1?'Бриф v3':''):(id===1?'Бриф A':'Бриф B')
  if(await ev('brief.value')!==expected)throw Error('brief')
  await openBoard();await loaded();await click('#fit')
  const box=await rect('.card img'),view=await rect('#canvas')
  if(box.left<view.left||box.right>view.right||box.top<view.top||box.bottom>view.bottom)throw Error('fit')
  await delay(120)
  const pos=await rect('.card img')
  console.log('hit',pos.x,pos.y,await ev(`document.elementFromPoint(${pos.x+10},${pos.y+10})?.className`))
  await drag(pos.x+10,pos.y+10,0,0)
  fs.writeFileSync(dir+'/'+mode+id+'.png',Buffer.from((await call('Page.captureScreenshot')).data,'base64'))
  await expect("getComputedStyle(q('.caption')).display!=='none'")
  if(mode==='again')await expect("q('.caption strong').textContent==='Один оригинал'")
 }
 if(mode==='again'){
  for(const id of ['backup','restore']){await click('#'+id);if(id==='restore')await restoreCopy();await idle();await expect("!q('#status').textContent.includes('Ошибка')")}
 }
}
if(mode==='again'){
 await click('#home');await idle()
 await expect("document.querySelectorAll('#threads .shared').length===1")
 await mapShot('shared')
}
if(mode==='mapAgain'){
 await expect("q('#boardTab').textContent==='Moodboard'&&q('#briefTab').textContent==='Brief'")
 await click('#briefTab');await fill('#brief','Черновик draft')
 await click('#settingsButton');await click('#settings button[data-theme=red]');await until('!themeChange');await click('#dismiss')
 await expect("brief.value==='Черновик draft'&&(dirty||model.spaces.find(s=>s.id===board).brief===brief.value)")
 await mapShot('red');await openBoard();await click('#openLibrary');await delay(380)
 const split=await rect('#split'),width=await ev("q('aside').offsetWidth")
 await drag(split.x+8,split.y+80,-125,0)
 await expect("q('aside').offsetWidth<"+(width-110))
 await mapShot('resize')
 console.log('COMPACT')
 await until('innerWidth<700')
 await expect("document.documentElement.scrollWidth===innerWidth&&q('#canvas').clientWidth>260")
 await mapShot('compact')
}
if(mode==='detach'){
 await openBoard();await loaded();await click('#openLibrary');await delay(380);await click('[data-icon=locate]');await click('.remove');await idle()
 await expect('cards.size===0&&model.assets.length===1')
 await switchTo(2);await openBoard();await loaded()
 await click('#home');await idle();await expect("!q('.shared')")
}
if(mode==='delete'){
 await dragFromLibrary()
 await click('#home');await idle()
 await expect("model.placements.length===2")
 async function context(){
  const r=await rect('.node:not(.add)')
  for(const type of ['mousePressed','mouseReleased']){
   await call('Input.dispatchMouseEvent',{type,button:'right',buttons:type==='mousePressed'?2:0,clickCount:1,x:r.x+r.width/2,y:r.y+r.height/2})
  }
  await until("q('#spaceMenu').open")
 }
 await context();await mapShot('context');await click('#askDelete');await mapShot('delete')
 await expect("q('#deleteTitle').textContent==='Север'&&document.activeElement===q('#keepSpace')")
 await click('#keepSpace');await expect("model.spaces.length===2")
 for(const count of [1,0]){
  await context();await click('#askDelete');await click('#deleteSpace');await idle()
  await expect("model.assets.length===1&&model.placements.length==="+count+"&&model.spaces.length==="+count)
  if(count)await expect("model.spaces[0].title==='Юг'&&model.spaces[0].brief==='Бриф B'&&model.placements[0].board===2")
  await click('#backup');await idle();await expect("!q('#status').textContent.includes('Ошибка')")
 }
 await click('#restore');await restoreCopy();await idle();await expect("!q('#status').textContent.includes('Ошибка')")
}
console.log(mode,'UI PASS')
ws.close()
