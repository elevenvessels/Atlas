import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {deflateSync} from 'node:zlib'

// Synthetic illustrations for an offline presentation. No filesystem image inputs.
function chunk(type,payload){
 const data=Buffer.concat([Buffer.from(type),payload])
 let crc=-1
 for(const value of data){
  crc^=value
  for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
 }
 const out=Buffer.alloc(data.length+8)
 out.writeUInt32BE(payload.length);data.copy(out,4);out.writeUInt32BE((~crc)>>>0,data.length+4)
 return out
}
function landscape(width,height,id){
 const header=Buffer.alloc(13)
 header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=2
 const raw=Buffer.alloc(height*(width*3+1))
 const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*Math.min(1,Math.max(0,t)))
 const {sin,cos,hypot,abs,exp}=Math
 const ink=[18,39,54],blue=[44,87,104],sand=[254,200,143],paper=[255,235,186],red=[226,92,55]
 let seed=127
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 for(let row=0;row<height;row++){
  const y=row/height,wind=rand(),wave=rand(),line=rand()
  for(let col=0;col<width;col++){
   const x=col/width,aspect=width/height
   const sx=[0,.65,.31,.51][id],sy=[0,.39,.45,.32][id]
   const d=hypot((x-sx)*aspect,y-sy)
   let color=mix(id===1?[173,83,84]:id===2?blue:[241,110,67],id===2?[255,192,146]:sand,y*1.72)
   color=mix(color,sand,.55*exp(-d*6))
   if(d<(id===1?.146:.118))color=paper
   const ridge=(f,p)=>.033*sin(x*f+p)+.014*sin(x*2.7*f+p)+.005*cos(x*8*f+p)+.003*sin(x*17*f+p)
   if(y>.52+ridge(7,id)-.14*abs(x-.5))color=mix(blue,sand,id===2?.35:.56)
   if(y>.56+ridge(12,2+id)-.16*abs(x-.5))color=mix(blue,sand,id===2?.09:.26)
   if(y>.582){
    color=mix(id===2?[95,142,146]:[156,146,136],blue,(y-.58)*3+.18*line)
    const glint=abs(x-sx+.026*(wind-.5))*(1.6-wave)
    if(glint<(.07+.22*(y-.58))&&wave>.14)color=mix(sand,paper,wind)
    if(sin(x*36+wind*73)>wave+.25)color=mix(color,ink,.12)
    if(sin(x*84+line*73)>.9&&wave>.77)color=mix(color,paper,.4)
   }
   const coast=id===2?1-x:x
   if(y>.47+.44*coast+ridge(15,1))color=blue
   if(y>.69-.24*exp(-((coast-.23)**2)*96)+.25*coast+ridge(11,id))color=ink
   if(id!==3){
    const u=(coast-.228)*aspect
    if(y>.306&&y<.56&&abs(u)<.018+.056*(y-.306))color=u<-.008?[191,123,83]:paper
    if(y>.38&&y<.412&&abs(u)<.024)color=red
    if(y>.29&&y<.318&&abs(u)<.023)color=ink
    if(y>.294&&y<.311&&abs(u)<.015)color=paper
    if(y>.26+abs(u)*.9&&y<.291)color=ink
    if(abs(u)<.0017&&y>.239&&y<.27)color=ink
    if(y>.32&&y<.326&&abs(u)<.032)color=ink
    if(y>.445&&y<.462&&abs(u)<.004)color=ink
   }else if(y>.78+ridge(9,3)+.09*sin(5*x))color=mix(ink,red,.2)
   for(const [bx,by,r] of [[.45,.24,.021],[.5,.205,.014],[.55,.252,.01]]){
    const dx=abs(x-bx)
    if(dx<r&&abs(y-by+.008*sin(dx/r*2.1))<.0017)color=ink
   }
   const i=row*(width*3+1)+1+col*3
   const noise=(rand()-.5)*8
   for(let k=0;k<3;k++)raw[i+k]=Math.min(255,Math.max(0,Math.round((color[k]+noise)/4)*4))
  }
 }
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}

const artwork=[null,landscape(1024,768,1),landscape(640,960,2),landscape(900,600,3)]
const read=name=>readFileSync(new URL('../frontend/'+name,import.meta.url),'utf8')
const source=read('board.js')
const shared=['frameBounds','bounds','stripData','styleNote','frameHex','boardEmpties','boardLayout','layoutOrder'].map(name=>{
 const start=source.indexOf('function '+name+'(')
 assert(start>=0)
 const end=source.indexOf('\n',start)
 return source[end-1]==='}'?source.slice(start,end):source.slice(start,source.indexOf('\n}',start)+2)
}).join('\n')+'\n'+source.slice(source.indexOf('const fills='),source.indexOf('function styleNote'))
const get=()=>({
 style:{setProperty(k,v){this[k]=v},getPropertyValue(k){return this[k]}},
 dataset:{},children:[],append(...nodes){this.children.push(...nodes)},prepend(node){this.children.unshift(node)},
 offsetHeight:136,clientWidth:1320,clientHeight:800,
 focus(){},showModal(){this.open=true},close(){this.open=false;this.onclose?.()},remove(){},
 addEventListener(type,fn){this[type]=fn},setAttribute(key,value){this[key]=value},removeAttribute(key){delete this[key]},
 classList:{add(){},remove(){}}
})
function page(lang){
 const elements=new Map()
 const q=id=>{if(!elements.has(id))elements.set(id,get());return elements.get(id)}
 const document={documentElement:{...get(),lang},body:get(),getElementById:q,createElement:get}
 return {document,q}
}
const {q,document}=page('ru')
const dialog=q('#exportDialog')
const title=q('#title'),brief=q('#brief')
title.value='Северный свет'
brief.value='Визуальная серия для летнего выпуска журнала о путешествиях.\n\nИдея\nПоказать один берег в разное время суток. Маяк связывает кадры, линия горизонта задаёт ритм разворота.\n\nПалитра\nСланцевый синий, тёплая охра и молочный свет. Оставить воздух над скалами для заголовка.'
const model={spaces:[{id:7,reference:1},{id:8,reference:99,title:'PRIVATE_SPACE'}],
 assets:[{id:1,path:'C:/PRIVATE_PATH.jpg',tags:'PRIVATE_TAG'},{id:99,name:'PRIVATE_ASSET'}],
 placements:[
  {board:7,asset:1,x:0,y:0,width:440,cluster:1,label:'01   Основной кадр'},
  {board:7,asset:2,x:510,y:0,width:236,cluster:2,label:'02   Свет и ритм',frame:[0x86bace,494,-16,570,425,20]},
  {board:7,asset:3,x:764,y:0,width:284,cluster:2},
  {board:8,asset:99,x:0,y:0,width:100}],
 notes:[
  {board:7,asset:-1,style:128,body:'1:18:11:#122736:#2c5768:#b57864:#ec8957:#fec88f:#ffebba',x:0,y:348,width:440,cluster:1,label:'01   Основной кадр'},
  {board:7,asset:-2,style:9,body:'Для обложки\n\nТёплый свет на башне, мягкая зернистость на небе.',x:764,y:207,width:284,cluster:2,label:'02   Свет и ритм',frame:[0x86bace,494,-16,570,425,20]}],
 empty_groups:[]}
const theme={bg:'#19191b',panel:'#242427',ink:'#f5f2ee',line:'#39393d',muted:'#bbb9b7',accent:'#ffcb94',wash:'#382e28',from:'#ffe4bb',to:'#ef985b','grid-opacity':'12%'}
let file,oversize=false,cancel=false
const loaded=[]
document.createElement=tag=>{
 const obj=get()
 if(tag==='canvas'){
  obj.getContext=()=>({drawImage(bitmap){obj.blob=bitmap.blob}})
  obj.toBlob=fn=>fn(oversize?{size:54*1024*1024,type:'image/png'}:obj.blob)
 }
 return obj
}
const env={q,document,model,board:7,title,brief,canvas:{hidden:true},exportDialog:dialog,crypto,btoa,Blob,TextEncoder,
 FileReader:class{async readAsDataURL(blob){this.result='data:image/png;base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload()}},
 createImageBitmap:async blob=>({width:400,height:300,blob:new Blob([blob],{type:'image/png'}),close(){}}),
 getComputedStyle:()=>({getPropertyValue:key=>theme[key.slice(2)],backgroundColor:'#19191b'}),
 pending:false,gesture:null,libraryDrag:null,tr:s=>s,show(){},libraryId:p=>Number(p.body||p.asset),
 invoke:async(name,args,options)=>{
  if(name==='export_sizes')return args.ids.map(id=>[artwork[id].readUInt32BE(16),artwork[id].readUInt32BE(20)])
  if(name==='original'){loaded.push(args.id);return artwork[args.id]}
  assert.equal(name,'save_export');assert.equal(options.headers['x-format'],'html')
  if(cancel)return false
  file=Buffer.from(args).toString('utf8');return true
 }}
const run=runInNewContext([shared,read('presentation.js'),read('export.js'),'exportBoard'].join('\n'),env)
await run()
assert(!q('#saveHTML').hidden&&q('#exportFormats').hidden)
await run('html')
assert(file?.startsWith('<!doctype html>')&&file.endsWith('</script></body></html>'),q('#exportState').textContent)
assert.deepEqual(loaded,[1,2,3])
assert(!/PRIVATE_|https?:\/\/|<script src=/.test(file))
assert(file.includes("default-src 'none'")&&file.includes("img-src data:"))
const demo=file
function open(html,lang){
 const view=page(lang)
 const scripts=[...html.matchAll(/<script nonce="([^"]+)">([\s\S]*?)<\/script>/g)]
 assert.equal(scripts.length,1);assert(html.includes("'nonce-"+scripts[0][1]+"'"))
 runInNewContext(scripts[0][2],{document:view.document,window:get(),URL})
 return view.q
}
const viewer=open(file,'ru')
assert.equal(viewer('copy').children.join(''),brief.value)
assert.equal(viewer('heading').textContent,title.value)
viewer('boardTab').onclick()
assert(!viewer('board').hidden&&viewer('overview').hidden)
const world=viewer('world')
assert.equal(world.children.length,9)
assert.equal(world.children[2].children[0].textContent,model.notes[1].body)
assert.equal(world.children[3].children.length,6)
assert.equal(world.children[4].style.height,'330px')
assert.equal(world.children[5].style.left,'510px')
world.children[4].onclick();assert(viewer('lightbox').open)
const before=world.style.transform
viewer('plus').onclick();assert.notEqual(before,world.style.transform)
viewer('fit').onclick();assert.equal(before,world.style.transform)
env.canvas.hidden=false
env.cards=new Map([[1,{p:model.placements[0],ratio:.75}],[5,{p:{...model.placements[0],asset:5,body:'1'},ratio:.75}]])
document.documentElement.lang='en'
brief.value='</script><img src=x onerror=alert(1)> javascript:test https://example.invalid/page'
title.value='</title><script>throw 1</script>'
loaded.length=0
await run()
assert(!q('#exportFormats').hidden&&!q('#saveHTML').hidden)
oversize=true
await run('html')
assert.equal(dialog.dataset.phase,'failed')
assert.match(q('#exportState').textContent,/64 MiB/)
oversize=false;cancel=true
await run('html')
assert.equal(dialog.dataset.phase,'ready')
assert.equal(file,demo)
cancel=false
await run('html')
assert.deepEqual(loaded,[1,1,1])
assert(!file.includes('<img src=x'))
const hostile=open(file,'en')
assert.equal(hostile('heading').textContent,title.value)
assert.equal(hostile('copy').children[1].href,'https://example.invalid/page')
assert.equal(hostile('boardTab').textContent,'Moodboard')
if(process.argv[2])writeFileSync(process.argv[2],demo)
console.log('PASS synthetic HTML export and offline viewer · '+Buffer.byteLength(demo)+' bytes')
