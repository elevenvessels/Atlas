import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

// Exercise the actual exporter without opening Atlas, a window or a file dialog.
const read=name=>readFileSync(new URL('../frontend/'+name,import.meta.url),'utf8')
const board=read('board.js')
const shared=['frameBounds','bounds','stripData'].map(name=>{
 const start=board.indexOf('function '+name+'(')
 assert(start>=0)
 return board.slice(start,board.indexOf('\n}',start)+2)
}).join('\n')
const code=read('export.js')
const source=code.slice(code.indexOf('function layout'),code.indexOf('return async (format,selection)'))
const noop=()=>{}
const draws=[],texts=[],colors=[]
const context={
 scale:noop,translate:noop,beginPath:noop,roundRect:noop,clip:noop,save:noop,restore:noop,
 stroke:noop,fill:noop,getTransform:()=>({a:2}),measureText:s=>({width:s.length*7}),
 fillRect(){colors.push(this.fillStyle)},
 drawImage(im,x,y,w,h){draws.push([x,y,w,h])},fillText(s){texts.push(s)}
}
let active=0
const env={
 Blob,setTimeout,canvas:{},getComputedStyle:()=>({getPropertyValue:()=> '#fff',lineHeight:'23px'}),
 clusterFrames:new Map([[1,{tag:{textContent:'Group'}}],[2,{tag:{textContent:'Empty'}}]]),
 document:{createRange:()=>({setStart:noop,setEnd:noop,getBoundingClientRect:()=>({height:18})})},
 libraryId:p=>Number(p.body||p.asset),clamp:(v,a,b)=>Math.max(a,Math.min(v,b)),
 invoke:async(name,args)=>{
  if(name==='export_sizes'){assert.deepEqual([...args.ids],[5]);return [[120,60]]}
  assert.equal(name,'original')
  assert.equal(args.id,5)
  return new ArrayBuffer(16)
 },
 createImageBitmap:async()=>{assert.equal(++active,1);return {close:()=>active--}},
}
const {layout,prepare,render,noteLines}=runInNewContext(shared+'\n'+source+'\n;({layout,prepare,render,noteLines})',env)
const hidden={firstChild:{data:'🙂'.repeat(999)+'\n\nOK'},getBoundingClientRect:()=>({width:0})}
const wrapped=noteLines(hidden,{measureText:()=>({width:400})})
assert.equal(wrapped.length,1002)
assert.equal(wrapped.join(''),hidden.firstChild.data.replace(/\n/g,''))
const entries=[
 {p:{x:-100,y:8,width:100,asset:5,cluster:1}},
 {p:{x:10,y:30,width:200,asset:25,body:'5',cluster:1}},
 {p:{x:8,y:22,width:120,asset:-1,body:'0:10:14:#abc:#def',style:128},ratio:.14},
 {p:{x:48,y:98,width:240,asset:-2,body:'One\nTwo'},ratio:74/240,
  text:{firstChild:{data:'One\nTwo'},getBoundingClientRect:()=>({width:240})}},
]
const empty=[{cluster:2,frame:[-1,520,50,100,150,15]}]
const canvas={getContext:()=>context}
const plan=await prepare(entries,empty)
await render(canvas,entries,plan,noop)
assert.equal(active,0)
assert.deepEqual(draws,[[-100,8,100,50],[10,30,200,100]])
assert.deepEqual(texts,['One','Two','Group','Empty'])
assert.deepEqual(colors.slice(-2),['#abc','#def'])
assert.equal(canvas.width,2*(620+121+64))
assert.equal(canvas.height,2*(200+38+64))
assert.equal(layout([],empty).frames.length,1)
for(const w of [8192,90000,1e6])for(const h of [1,1000,1e6]){
 const {width,height}=layout([{p:{x:-15,y:12,width:w},ratio:h/w}],[])
 assert(width>=1&&height>=1&&width<=8192&&height<=8192&&width*height<=16777216)
}
await assert.rejects(render(canvas,entries,plan,()=>{throw Error('cancelled')}),/cancelled/)
assert.equal(active,0)
console.log('PASS board export, original dimensions, copies, groups, notes, swatches, size limits and cancellation')

// Drive the chooser against synthetic metadata and a fake native save result.
const controls=new Map(),notices=[]
const q=id=>{
 if(!controls.has(id))controls.set(id,{dataset:{},focus:noop})
 return controls.get(id)
}
q('#pngAlpha').parentElement={}
const dialog=q('#exportDialog')
dialog.showModal=()=>{dialog.open=true}
dialog.close=()=>{dialog.open=false;dialog.onclose?.()}
let failSizes=true,saveResult=false,saveCalls=0,measurements=0,stop=false
const testEnv={
 ...env,q,exportDialog:dialog,pending:false,gesture:null,libraryDrag:null,board:1,
 pickedIds:new Set(),selectedEmpty:0,cards:new Map(),boardEmpties:()=>[],boardName:()=>'Test',TextEncoder,btoa,
 show:(...args)=>notices.push(args),
 document:{documentElement:{lang:'en'},createElement:()=>({
  getContext:()=>context,toBlob:(callback,type)=>callback(new Blob(['test'],{type}))
 })},
 invoke:async(name,args)=>{
  if(name==='export_sizes'){
   measurements++
   if(failSizes)throw Error('missing')
   return [[200,100]]
  }
  if(name==='original'){
   if(stop)dialog.close()
   return new ArrayBuffer(16)
  }
  assert.equal(name,'save_export')
  assert.equal(dialog.dataset.phase,'saving')
  saveCalls++
  if(saveResult==='path')throw 'path'
  return saveResult
 }
}
const run=runInNewContext(shared+'\n'+code+'\n;exportBoard',testEnv)
await run()
assert.equal(dialog.dataset.phase,'empty')
assert.equal(notices.length,0)
dialog.close()
testEnv.cards.set(1,{p:{asset:1,x:0,y:0,width:5000},ratio:1})
await run()
assert.equal(dialog.dataset.phase,'failed')
assert(!q('#retryExport').hidden)
failSizes=false
const opening=run()
assert.equal(dialog.dataset.phase,'measuring')
await opening
assert.equal(dialog.dataset.phase,'ready')
assert.equal(q('#exportSize').textContent,'5756 × 2914 px')
assert(!q('#exportLimit').hidden)
const writing=run('pdf')
assert.equal(dialog.dataset.phase,'rendering')
await run('png')
await writing
assert.equal(saveCalls,1)
assert.equal(dialog.dataset.phase,'ready')
assert.match(q('#exportState').textContent,/cancelled/)
assert.equal(notices.length,0)
saveResult='path'
await run('pdf')
assert.match(q('#exportState').textContent,/\.pdf$/)
assert.equal(dialog.dataset.phase,'failed')
saveResult=true
await run('png')
assert.equal(measurements,2)
assert.equal(dialog.open,false)
assert.deepEqual(notices,[['PNG saved · 5756 × 2914 px',true]])
testEnv.cards.get(1).p.width=100
await run()
assert(q('#exportLimit').hidden)
stop=true
await run('png')
assert.equal(testEnv.pending,false)
assert.equal(notices.length,1)
assert.equal(saveCalls,3)
console.log('PASS export chooser, scaled dimensions, metadata retry, double start, save errors, success and both cancellation paths')
