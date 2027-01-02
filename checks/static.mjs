import {readFileSync} from 'node:fs'
import {Script,runInNewContext} from 'node:vm'
import assert from 'node:assert/strict'
const read=name=>readFileSync(new URL('../frontend/'+name,import.meta.url),'utf8')
const html=read('index.html')
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1])
assert.equal(ids.length,new Set(ids).size)
const code=[...html.matchAll(/<script defer src="(.+?)"/g)].map(m=>read(m[1])).join('\n')
new Script(code)
for(const [,id] of code.matchAll(/\bq\(['"]#([\w-]+)['"]\)/g))assert(ids.includes(id),id)
for(const [,name] of html.matchAll(/<link rel="stylesheet" href="(.+?)"/g)){
 const css=read(name)
 assert.equal(css.split('{').length,css.split('}').length)
 for(const [,asset] of css.matchAll(/url\("([^"]+)"\)/g))assert(read(asset).length>0)
}
// Run the pure coordinate conversion only. No WebView, executable or GUI.
const js=read('board.js')
const clamp=js.match(/const clamp=.*?;/)[0]
const geometry=js.slice(js.indexOf('function dropGeometry'),js.indexOf('async function dropAsset'))
const drop=runInNewContext(clamp+geometry+';dropGeometry')
let count=0
for(const z of [.04,.18,1,1.22,3,6])for(const x of [-5000,0,81])for(const ratio of [.25,1,1.9]){
 const rect={left:307,top:82},c={x,y:-109,z}
 const p=drop(640,392,rect,c,ratio)
 assert(Math.abs((p.x+p.width/2)*z+c.x+rect.left-640)<1e-8)
 assert(Math.abs((p.y+p.width*ratio/2)*z+c.y+rect.top-392)<1e-8)
 assert(p.width>=32&&p.width<=8192)
 count++
}
console.log('PASS',count,'drop positions, markup IDs, script syntax and linked styles/assets')
const sizing=runInNewContext(js.slice(js.indexOf('function referenceSize'),js.indexOf('function fitReference'))+';referenceSize')
for(const [w,h] of [[420,480],[290,150],[712,344],[180,490]]){
 for(const ratio of [.1,.5,1,1.5,16/9,4]){
  const size=sizing(w,h,ratio)
  assert(size.width<=w+.001&&size.height<=h+.001)
  assert(Math.abs(size.width/size.height-ratio)<1e-8)
  assert(Math.abs(size.width-w)<.001||Math.abs(size.height-h)<.001)
 }
}
const config=JSON.parse(readFileSync(new URL('../tauri.conf.json',import.meta.url),'utf8'))
assert.equal(config.app.windows[0].dragDropEnabled,false)
// Isolate the browser drop handler with a fake document and transport.
const events={},sent=[]
const surface=()=>({contains(el){return el===this},classList:{toggle(){}},getBoundingClientRect:()=>({left:10,top:15,width:900,height:600})})
const canvas=surface(),referenceArea=surface(),noop=()=>{}
const importFeedback=[],picked=[],failures=[]
const batchUI={
 '#batchDrop':{showModal:noop,close:noop},
 '#batchErrors':{replaceChildren(){failures.length=0},append(item){failures.push(item.textContent)}},
 '#batchAction':{focus:noop},'#batchProgress':{},'#batchStatus':{}
}
const sandbox={boardName:()=> 'Alpha',libraryDestination:()=>({cluster:17}),
 document:{createElement:()=>({}),addEventListener:(name,fn)=>events[name]=fn,body:{classList:{contains:()=>false}}},
 window:{addEventListener:noop},pending:false,gesture:null,libraryDrag:null,model:{},board:7,
 canvas,referenceArea,cards:new Map(),search:{},q:s=>s==='dialog[open]'?null:batchUI[s]??{},camera:()=>({x:4,y:3,z:2}),
 boardLayout:()=>[],rememberChange:noop,setPicked:ids=>picked.push(...ids),draw:noop,btoa,TextEncoder,tr:x=>x,show:text=>importFeedback.push(text),select:noop,update:noop,
 invoke:async(cmd,data,options)=>{
  if(cmd==='snapshot')return {}
  assert.equal(cmd,'import_drop')
  if(!data.length)throw Error('invalid')
  sent.push(options.headers)
  return {id:sent.length,reused:sent.length>1}
 }
}
runInNewContext(clamp+geometry+js.slice(js.indexOf('function fileTarget')),sandbox)
const file=(name,n)=>({name,size:n,arrayBuffer:async()=>new ArrayBuffer(n)})
const files=[file('bad.png',0),file('Север.png',5),file('south.jpg',7)]
const send=target=>events.drop({target,clientX:312,clientY:280,preventDefault:noop,dataTransfer:{files}})
canvas.hidden=true
await send(canvas)
assert.equal(sent.length,0)
await send(referenceArea)
assert.deepEqual(sent.map(h=>h['x-target']),['reference','library'])
assert.equal(Buffer.from(sent[0]['x-name'],'base64').toString(),'Север.png')
canvas.hidden=false
await send(canvas)
assert.deepEqual(picked,[3,4])
assert.deepEqual(failures,['bad.png — invalid'])
assert.equal(batchUI['#batchProgress'].value,3)
assert.equal(sent[2]['x-cluster'],'17')
assert.deepEqual(sent.slice(2).map(h=>h['x-target']),['canvas','canvas'])
assert.equal(Number(sent[2]['x-left']),96.5)
assert.equal(Number(sent[2]['x-center']),131)
assert.notEqual(sent[2]['x-left'],sent[3]['x-left'])
assert.equal(sandbox.pending,false)
console.log('PASS 24 reference sizes and simulated multi-file drops')
const paste=(files,target=canvas)=>events.paste({target,clipboardData:{files},preventDefault:noop})
await paste([file('ignored.png',10)],{closest:()=>true})
await paste([file('ignored.png',10)],{isContentEditable:true})
await paste([])
assert.equal(sent.length,4)
await paste([file('clipboard.png',40)])
assert(importFeedback.some(s=>s.includes('Уже в библиотеке: 1')))
assert.equal(sent[4]['x-target'],'canvas')
assert.equal(Number(sent[4]['x-center']),148.5)
canvas.hidden=true
await paste([file('clipboard.jpg',10)])
assert.equal(sent[5]['x-target'],'reference')
const atlas=read('atlas.js')
const layout=runInNewContext(atlas.slice(atlas.indexOf('function libraryLayout'),atlas.indexOf('let layoutColumns'))+';libraryLayout')
for(const [w,n] of [[210,1],[390,1],[416,2],[570,2],[635,3],[870,4]])assert.equal(layout(w).columns,n)
console.log('PASS paste routing and adaptive library')

const paletteSource=read('atlas.js')
const extractColors=runInNewContext(paletteSource.slice(paletteSource.indexOf('function dominantColors'),paletteSource.indexOf('function makePalette'))+';dominantColors')
assert.deepEqual([...extractColors([255,0,0,0])],[])
assert.deepEqual([...extractColors([255,0,0,255,255,0,0,255,0,0,255,255,255,0,0,0])],['#FF0000','#0000FF'])
const groupMath=runInNewContext(clamp+js.slice(js.indexOf('function bounds('),js.indexOf('function zoom('))+';({bounds,transformGroup})')
const pair=[{x:-50,y:5,width:64},{x:20,y:25,width:128}].map(start=>({start,p:{...start},ratio:1}))
const box=groupMath.bounds(pair)
groupMath.transformGroup(pair,box,box.w,box.h,true)
assert.deepEqual(pair[1].p,{x:90,y:45,width:256})
groupMath.transformGroup(pair,box,-10000,-10000,true)
assert.equal(pair[0].p.width,32)
assert.equal(pair[1].p.width,64)
groupMath.transformGroup(pair,box,1e6,1e6,true)
assert.equal(pair[1].p.width,8192)
groupMath.transformGroup(pair,box,10,-10,false)
assert.deepEqual(pair[0].p,{x:-40,y:-5,width:64})
assert.deepEqual(pair[1].p,{x:30,y:15,width:128})
console.log('PASS palette transparency, dominance, group movement and proportional scale limits')

const pixelAt=runInNewContext(paletteSource.slice(paletteSource.indexOf('function pixelPoint('),paletteSource.indexOf('function setupPicker('))+';pixelPoint')
const previewBounds={left:35,top:15,width:240,height:160}
for(const [x,y,px,py] of [[35,15,0,0],[155,95,960,640],[275,175,1919,1279]]){
 assert.deepEqual([...pixelAt(previewBounds,x,y,1920,1280)],[px,py])
}
const zone={drawer:{inert:false,contains:x=>x==='panel'},libraryButton:{contains:x=>x==='button'},document:{elementFromPoint:x=>x===40?'panel':'button'}}
const destination=runInNewContext(js.slice(js.indexOf('function returnTarget('),js.indexOf('function markReturn('))+';returnTarget',zone)
const dragItems={x:0,y:0,items:[{p:{asset:2}}]}
assert.equal(destination(dragItems,{clientX:40,clientY:20}),zone.drawer)
assert.equal(destination(dragItems,{clientX:60,clientY:20}),zone.libraryButton)
assert.equal(destination({...dragItems,resize:true},{clientX:40,clientY:20}),null)
assert.equal(destination(dragItems,{clientX:2,clientY:2}),null)
zone.drawer.inert=true
assert.equal(destination(dragItems,{clientX:40,clientY:20}),null)
console.log('PASS original pixel coordinates and board-to-library targets')

const lensAt=runInNewContext(paletteSource.slice(paletteSource.indexOf('function lensPosition('),paletteSource.indexOf('function pixelPoint('))+';lensPosition')
for(const x of [0,150,500,799])for(const y of [0,100,430,599]){
 const [left,top]=lensAt(x,y,800,600)
 assert(left>=0&&top>=0&&left+132<=800&&top+166<=600)
 assert(x<left||x>=left+132||y<top||y>=top+166)
}
console.log('PASS magnifier placement near viewport edges')

const snapMath=runInNewContext(js.slice(js.indexOf('function snapAxis('),js.indexOf('const verticalGuide='))+';({snapAxis,guideTargets,snapSpacing,snapResize,frameTargets,snapFrameEdge,frameInsets,matchInsets})')
const candidates=snapMath.guideTargets([[1,2],[2,5],[3,80]].map(([id,x])=>[id,{p:{x,y:1,width:10},ratio:2}]),new Set([1]),{x:50,y:10,z:10},600,400)
assert.equal(candidates.xs.length,1)
const align=(x,prior)=>snapMath.snapAxis(x,40,30,40,candidates.xs,prior)
assert.equal(align(56).delta,4)
assert.equal(align(204).delta,-4)
assert.equal(align(97).delta,3)
assert.equal(align(158).delta,2)
assert.equal(align(132).delta,-2)
assert.equal(align(54),null)
assert.equal(align(53,align(56)).delta,7)
assert.equal(align(51,align(56)),null)
assert.equal(snapMath.snapAxis(217,60,55,50,candidates.ys).delta,3)
console.log('PASS smart guides, edge and center alignment, exclusion and release distance')

const block=(pos,size,start=0,end=100)=>({pos,size,start,end})
const row=[block(0,80),block(100,50),block(240,60)]
const spacing=(pos,targets=row,prev)=>snapMath.snapSpacing(pos,50,20,40,targets,prev)
for(const [pos,items,kind,goal] of [[173,row,'between',170],[168,row.slice(0,2),'following',170],[-73,row,'preceding',-70]]){
 const hit=spacing(pos,items)
 assert.equal(hit.kind,kind)
 assert.equal(hit.delta+pos,goal)
 assert.equal(hit.gap,20)
}
assert.equal(spacing(177,row,spacing(172)).delta,-7)
assert.equal(spacing(179),null)
assert.equal(spacing(172,[block(100,50),block(240,60,200,300)]),null)
assert.equal(spacing(172,[...row,block(187,30)])?.kind,undefined)
for(const z of [.25,1,4]){
 const scaled=row.map(t=>block(t.pos*z,t.size*z))
 const hit=snapMath.snapSpacing(170*z+1,50*z,15,20,scaled)
 assert.equal(hit.gap,20*z)
 assert.equal(hit.delta,-1)
}
console.log('PASS equal spacing between and beyond neighbors, zoom, release and unrelated rows')

const resizeBox={x:10,y:15,w:100,h:50,lo:.32,hi:2}
for(const z of [.25,1,4]){
 const camera={x:13,y:22,z}
 const target={xs:[block(13+160*z,200)],ys:[block(22+90*z,200)]}
 const resize=(k,t=target,prev)=>snapMath.snapResize(resizeBox,camera,k,t,prev)
 const locked=resize(1.5-4/(100*z))
 assert.equal(locked.k,1.5)
 assert(locked.vertical&&locked.horizontal)
 assert.equal(resize(1.5+7/(100*z),target,locked.best).k,1.5)
 assert.equal(resize(1.5+9/(100*z),target,locked.best).best,null)
 assert.equal(resize(1.5+3/(100*z),{xs:[],ys:target.ys}).k,1.5)
 assert.equal(resize(2,{xs:[block(13+211*z,40)],ys:[]}).best,null)
}
console.log('PASS proportional resize snapping, dual guides, zoom, release and width limits')

const historyTest=runInNewContext(js.slice(js.indexOf('function layoutOrder'),js.indexOf('async function commitLayout'))+';({changesBetween,replayChanges})')
const initialRows=[{board:1,asset:3,x:0,y:0,width:150,cluster:0,body:null}]
const noteRow={...initialRows[0],asset:-1,body:'Обложка'}
const groupedRows=[noteRow,...initialRows].map(p=>({...p,cluster:1}))
const diff=historyTest.changesBetween(initialRows,groupedRows)
assert.equal(JSON.stringify(historyTest.replayChanges(groupedRows,diff,false)),JSON.stringify(initialRows))
assert.equal(JSON.stringify(historyTest.replayChanges(initialRows,diff,true)),JSON.stringify(groupedRows))
assert.equal(historyTest.replayChanges(initialRows,diff,false),null)

assert.equal(destination({x:0,y:0,items:[{p:noteRow}]},{clientX:60,clientY:20}),null)
console.log('PASS mixed groups, note history, stale replay and note drop protection')

const timeline={clusterFrames:new Map(),board:1,model:{placements:[{...initialRows[0]}],notes:[]},pickedIds:new Set([3,-1]),
 pending:false,gesture:null,libraryDrag:null,paintBoard:()=>{},show:()=>{},tr:x=>x,
 invoke:async cmd=>assert.equal(cmd,'save_layout'),updateLibrary:()=>{},cards:new Map(),draw:()=>{},setPicked:()=>{}}
const api=runInNewContext(js.slice(js.indexOf('const boardHistory='),js.indexOf('const groupAction='))+
 ';({boardLayout,commitLayout,changeGroup,undoBoard,removeBoardItems,historyForBoard})',timeline)
await api.commitLayout(api.boardLayout(),[...api.boardLayout(),noteRow])
await api.changeGroup(false)
assert(api.boardLayout().every(p=>p.cluster===1))
await api.commitLayout(api.boardLayout(),api.boardLayout().map(p=>({...p,x:p.x+29})))
await api.removeBoardItems([3,-1])
assert.equal(api.boardLayout().length,0)
await api.undoBoard(false)
assert.equal(api.boardLayout()[0].body,noteRow.body)
assert(api.boardLayout().every(p=>p.x===29))
timeline.board=2
assert.equal(api.historyForBoard().undo.length,0)
timeline.board=1
await api.undoBoard(false)
assert(api.boardLayout().every(p=>p.x===0))
await api.undoBoard(true)
assert(api.boardLayout().every(p=>p.x===29))
await api.changeGroup(true)
assert(api.boardLayout().every(p=>!p.cluster))
assert.equal(api.historyForBoard().redo.length,0)
timeline.invoke=async()=>{throw Error('rejected')}
const depth=api.historyForBoard().undo.length
await api.undoBoard(false)
assert.equal(api.historyForBoard().undo.length,depth)
console.log('PASS board history, undo/redo, group removal, branching and failed writes')

const styled=groupedRows.map(p=>({...p,style:p.asset<0?83:0,label:'Подборка'}))
const appearance=historyTest.changesBetween(groupedRows,styled)
assert.equal(appearance.length,2)
assert.equal(historyTest.replayChanges(groupedRows,appearance,true)[0].style,83)
assert.equal(historyTest.replayChanges(styled,appearance,false)[0].label,undefined)

const noteStyles=runInNewContext(js.slice(js.indexOf('const fills='),js.indexOf('const noteOptions='))+';styleNote')
const properties={}
for(let i=0;i<128;i++){
 noteStyles({style:{setProperty:(name,value)=>properties[name]=value}},i)
 assert.notEqual(properties['--paper'],properties['--pen'])
 assert.equal(properties['--align'],i&32?'center':'left')
}
console.log('PASS note styles, group labels and undo')

const membership=runInNewContext(js.slice(js.indexOf('function frameAt('),js.indexOf('canvas.onpointerdown=e=>'))+';({frameAt,transferMembers})')
const frameA={cluster:1,label:'Подборка',x:10,y:15,w:300,h:200}
const frameB={cluster:2,label:'Другое',x:250,y:125,w:300,h:250}
assert.equal(membership.frameAt([frameA,frameB],275,150,1),frameB)
assert.equal(membership.frameAt([frameA,frameB],275,150,2),frameA)
assert.equal(membership.frameAt([frameA],11,16,1),frameA)
assert.equal(membership.frameAt([frameA],350,16,1),null)
timeline.invoke=async()=>{}
timeline.model.notes=[{...styled[0]}];timeline.model.placements=[{...styled[1]}]
const moveTo=async (target,x)=>{
 const before=api.boardLayout(),after=before.map(p=>({...p}))
 after[0].x=x
 membership.transferMembers([{p:after[0]}],target)
 await api.commitLayout(before,after)
}
await moveTo(frameA,50)
assert.equal(api.boardLayout()[1].x,0)
await moveTo(null,400)
assert.equal(api.boardLayout()[0].cluster,0)
assert.equal(api.boardLayout()[1].label,frameA.label)
assert.equal(api.boardLayout()[1].cluster,1)
await moveTo(frameB,290)
assert.equal(api.boardLayout()[0].style,83)
assert.equal(api.boardLayout()[0].label,frameB.label)
await api.undoBoard(false)
assert.equal(api.boardLayout()[0].x,400)
assert.equal(api.boardLayout()[0].cluster,0)
await api.undoBoard(false)
assert.equal(api.boardLayout()[0].label,frameA.label)
assert.equal(api.boardLayout()[0].x,50)
await api.undoBoard(true)
assert.equal(api.boardLayout()[0].cluster,0)
console.log('PASS group entry, local move, exit, overlap, preserved labels and undo/redo')

const frameMath=runInNewContext(js.slice(js.indexOf('function frameBounds('),js.indexOf('function paintGroups('))+';({frameBounds,stretchFrame})')
const content={x:10,y:15,w:100,h:80},limit=frameMath.frameBounds(content,null,6)
const outer={x:-20,y:0,w:160,h:120}
for(const edge of ['n','s','e','w','ne','nw','se','sw']){
 const resized=frameMath.stretchFrame(outer,limit,edge,edge.includes('w')?200:-200,edge.includes('n')?200:-200)
 assert(resized.x<=limit.x&&resized.y<=limit.y&&resized.x+resized.w>=limit.x+limit.w&&resized.y+resized.h>=limit.y+limit.h)
}
const expanded=frameMath.stretchFrame(outer,limit,'nw',-40,-60)
assert.deepEqual({...expanded},{x:-60,y:-60,w:200,h:180})
const framed=styled.map(p=>({...p,frame:[0x8855dd,-60,-60,200,180,19]}))
const fd=historyTest.changesBetween(styled,framed)
assert.equal(fd.length,2)
assert.equal(historyTest.replayChanges(framed,fd,false)[0].frame,undefined)
assert.equal(historyTest.replayChanges(styled,fd,true)[1].width,styled[1].width)
const joined={p:{...noteRow}}
membership.transferMembers([joined],{...frameA,frame:framed[0].frame})
assert.deepEqual(joined.p.frame,framed[0].frame)
membership.transferMembers([joined],null)
assert.equal(joined.p.frame,null)
console.log('PASS independent group edges, corners, content bounds, color, transfers and history')

timeline.board=9
const blank=(id,label)=>({board:9,asset:0,x:0,y:0,width:0,body:null,cluster:id,label,style:0,frame:[123,10,20,400,250,19]})
const firstBlank=blank(1,'Свет'),secondBlank=blank(2,'Типографика')
await api.commitLayout([], [secondBlank,firstBlank])
assert.equal(api.boardLayout().length,2)
assert.equal(api.boardLayout()[0].label,'Свет')
await api.undoBoard(false)
assert.equal(api.boardLayout().length,0)
await api.undoBoard(true)
const firstNote={...firstBlank,asset:-1,width:150,body:'Текст'}
await api.commitLayout(api.boardLayout(),[...api.boardLayout(),firstNote])
assert.equal(api.boardLayout().length,2)
assert.equal(api.boardLayout()[0].asset,-1)
await api.removeBoardItems([-1])
assert.equal(api.boardLayout()[0].asset,0)
assert.equal(api.boardLayout()[0].label,'Свет')
await api.undoBoard(false)
assert.equal(api.boardLayout()[0].body,'Текст')
await api.undoBoard(false)
assert.equal(api.boardLayout()[0].asset,0)
assert.equal(api.boardLayout()[1].label,'Типографика')
console.log('PASS multiple empty frames, first note, last removal and independent undo')

const testFrames=new Map([[1,{rect:{x:10,y:15,w:110,h:80}}],[2,{rect:{x:150,y:15,w:140,h:100}}],
 [3,{rect:{x:322,y:18,w:80,h:60}}],[4,{rect:{x:1600,y:20,w:80,h:60}}]])
const ft=snapMath.frameTargets(testFrames,3,960,640)
assert.equal(ft.xs.length,2)
assert.equal(snapMath.snapSpacing(322,80,18,60,ft.xs).delta,-2)
assert.equal(snapMath.snapSpacing(18,60,322,80,ft.ys).delta,-3)
assert.equal(snapMath.snapFrameEdge(293,ft.xs,null).line,290)
const corners=framed.map(p=>({...p,frame:[...p.frame.slice(0,5),0]}))
const roundedDiff=historyTest.changesBetween(framed,corners)
assert.equal(roundedDiff.length,2)
assert.equal(historyTest.replayChanges(corners,roundedDiff,false)[0].frame[5],19)
console.log('PASS group frame targets, spacing, edge snapping, radius and undo')

for(const z of [.5,1,4]){
 const rect={x:20,y:12,w:400*z,h:300*z}
 const inside=(x,y,peers=[])=>snapMath.matchInsets(rect,20+x*z,12+y*z,80*z,60*z,peers,6*z)
 const middle=inside(160+3/z,120-2/z)
 assert.equal(middle[0].delta,-3)
 assert.equal(middle[1].delta,2)
 const corner=inside(40+3/z,40)
 assert.equal(corner[0].delta,-3)
 const neighbors=snapMath.frameInsets(rect,20+32*z,12+45*z,100*z,80*z)
 const equal=inside(288-2/z,85,neighbors)
 assert.equal(equal[0].delta,2)
 assert.equal(equal[0].reference.gap,32*z)
 assert.equal(inside(80,51)[0],null)
}
const handEvents={},handCamera={x:10,y:15,z:1}
const panCtx={paletteTarget:null,q:()=>({setAttribute:noop}),canvas:{classList:{toggle:noop},focus:noop,setPointerCapture:noop},window:{addEventListener:(type,fn)=>handEvents[type]=fn},pending:false,libraryDrag:null,gesture:null,groupTool:false,pickedIds:new Set([7]),camera:()=>handCamera,draw:noop}
const panApi=runInNewContext(js.slice(js.indexOf('const handTool='),js.indexOf('function toggleGroupTool('))+
 js.slice(js.indexOf('canvas.onpointerdown=e=>'),js.indexOf('const libraryButton='))+
 js.slice(js.indexOf('canvas.onpointermove=e=>'),js.indexOf('function toggleDragAlt('))+
 ';({toggleHand,hold:()=>{spaceHeld=true;refreshHand()}})',panCtx)
for(const temporary of [true,false]){
 if(temporary)panApi.hold();else panApi.toggleHand()
 const start=handCamera.x
 panCtx.canvas.onpointerdown({button:0,pointerId:1,clientX:1,clientY:2})
 assert(panCtx.gesture.hand)
 handEvents.keyup({code:'Space'})
 panCtx.canvas.onpointermove({pointerId:1,clientX:35,clientY:9})
 assert.equal(handCamera.x,start+34)
 assert.equal(panCtx.gesture.items.length,0)
 assert(panCtx.pickedIds.has(7))
 panCtx.gesture=null
}
console.log('PASS centered and equal frame insets, hand and temporary panning')

const modifiers={},panZoom={x:0,y:0,z:2}
const freeCtx={canvas:{classList:{add:noop,remove:noop}},window:{addEventListener:(type,fn)=>modifiers[type]=fn},
 document:{createElement:()=>({remove:noop})},camera:()=>panZoom,draw:noop,returnTarget:()=>null,
 markReturn:noop,boxStyle:noop,clamp:(v,a,b)=>Math.max(a,Math.min(v,b))}
runInNewContext(js.slice(js.indexOf('function transformGroup('),js.indexOf('function zoom('))+
 js.slice(js.indexOf('function snapAxis('),js.indexOf('function frameAt('))+
 js.slice(js.indexOf('canvas.onpointermove=e=>'),js.indexOf('function revertGroup(')),freeCtx)
for(const kind of ['image','note','group','empty']){
 const empty=kind==='empty',group=kind==='group'
 const items=empty?[]:[{p:{},start:{asset:kind==='note'?-1:4,x:0,y:0,width:20,frame:group?[1,0,0,20,20,19]:null}}]
 const g=freeCtx.gesture={pointer:5,x:0,y:0,b:{x:0,y:0,w:20,h:20},items,movingGroup:group,
  edgeId:empty?1:0,side:empty?'move':null,targets:{xs:[{pos:50,size:30,start:0,end:40}],ys:[]}}
 const move=(x,altKey)=>freeCtx.canvas.onpointermove({pointerId:5,clientX:x,clientY:0,altKey})
 const position=()=>empty?g.preview.x:items[0].p.x
 move(1,true);assert.equal(position(),.5)
 move(9,false);assert.equal(position(),5)
 modifiers.keydown({type:'keydown',key:'Alt',preventDefault:noop})
 assert.equal(position(),4.5);assert.equal(g.snapX,null)
 if(group)assert.equal(items[0].p.frame[1],4.5)
 modifiers.keyup({type:'keyup',key:'Alt',preventDefault:noop})
 assert.equal(position(),5)
}
console.log('PASS Alt fine movement, live modifier switching and snap restoration')

const quality=runInNewContext(js.slice(js.indexOf('function qualityPlan'),js.indexOf('function scheduleQuality'))+';qualityPlan')
const load=Array.from({length:200},(_,i)=>({item:i,edge:4000,distance:i}))
const plan=quality(load.reverse())
assert.equal(plan.size,18)
assert.equal(plan.get(0),'full')
assert.equal(plan.get(1),'full')
assert.equal(plan.get(2),'medium')
assert.equal(quality(load.map(c=>({...c,edge:210}))).size,0)
console.log('PASS 200-card quality budget, distance priority and zoom-out')
const storage=new Map(),writes=[]
const draftCtx={spaceShortcuts:{visit:noop},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
 model:{profile:'alpha',spaces:[{id:1,title:'old',brief:''}]},board:1,title:{value:'new'},brief:{value:'draft'},dirty:false,
 setTimeout:noop,clearTimeout:noop,drawer:{inert:true},q:()=>({}),tr:x=>x,listSpaces:noop,tab:noop,
 invoke:async(cmd,data)=>{assert.equal(cmd,'save_workspace');writes.push(data)}}
const drafts=runInNewContext(js.slice(js.indexOf('function enter('),js.indexOf('const mainPane='))+
 js.slice(js.indexOf('const draftKey='),js.indexOf('window.atlasClose='))+';({save,enter})',draftCtx)
draftCtx.title.value=''
draftCtx.brief.oninput()
draftCtx.brief.value=''
drafts.enter(1)
assert.equal(draftCtx.title.value,'')
assert.equal(draftCtx.brief.value,'draft')
draftCtx.title.value='new'
draftCtx.title.oninput()
await drafts.save()
assert.equal(writes.length,1)
assert.equal(storage.size,0)
draftCtx.brief.value='retain'
draftCtx.brief.oninput()
draftCtx.invoke=async()=>{throw Error('disk full')}
await assert.rejects(drafts.save(),/disk full/)
assert.equal(storage.size,1)
draftCtx.model.profile='restored'
drafts.enter(1)
assert.equal(draftCtx.brief.value,'draft')
console.log('PASS interrupted draft, blank title, failed write and restored workspace isolation')

// Exercise the actual fit/zoom math without constructing a window.
for(const dpi of [1,1.5]){
 const cameraState={x:0,y:0,z:1}
 const fixture={canvas:{clientWidth:1200/dpi,clientHeight:750/dpi},camera:()=>cameraState,gesture:null,
  boardEmpties:()=>[],draw:noop,cards:new Map(load.map(({item})=>[item,{ratio:0.75,p:{x:item%20*420,y:Math.floor(item/20)*330,width:400}}]))}
 const math=runInNewContext(clamp+js.slice(js.indexOf('function bounds('),js.indexOf("q('#fit').onclick"))+';({fit,zoom})',fixture)
 math.fit()
 const c=cameraState
 for(const {p} of fixture.cards.values()){
  assert(p.x*c.z+c.x>=0&&(p.x+p.width)*c.z+c.x<=fixture.canvas.clientWidth)
  assert(p.y*c.z+c.y>=0&&(p.y+300)*c.z+c.y<=fixture.canvas.clientHeight)
 }
 const world=(200-c.x)/c.z
 math.zoom(2,200,100)
 assert(Math.abs((200-c.x)/c.z-world)<1e-8)
}
const settingsSource=read('settings.js')
const translate=runInNewContext(settingsSource.split('const preferences=')[0]+
 "const root={};"+settingsSource.slice(settingsSource.indexOf('function tr('),settingsSource.indexOf('const bindings='))+
 ';(lang,text)=>{root.lang=lang;return tr(text)}')
for(const [,label] of [...html.matchAll(/(?:>|(?:placeholder|aria-label|title)=")([^"<]*[а-яА-Я][^"<]*)(?=<|")/g),
 ...code.matchAll(/tr\('([^']*[а-яА-Я][^']*)'/g)]){
 if(label==='Русский')continue
 assert.equal(translate('ru',label),label)
 assert(!/[а-яА-Я]/.test(translate('en',label)),label)
}
const themeCSS=read('settings.css')
function tokens(css){
 return Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6}|white)(?=[;\s}]|$)/g)].map(([,k,v])=>[k,v]))
}
function luminance(hex){
 const rgb=(hex==='white'?'ffffff':hex.slice(1)).match(/../g).map(s=>parseInt(s,16)/255)
 const [r,g,b]=rgb.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
 return .2126*r+.7152*g+.0722*b
}
for(const theme of ['amber','blue','red','linen','mist','blush']){
 const palette=tokens(read('atlas.css').split('}')[0])
 for(const [,selector,body] of themeCSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
  if(selector.includes(':root,')||selector.includes('[data-theme='+theme+']'))Object.assign(palette,tokens(body))
 }
 for(const [fg,bg] of [['ink','panel'],['muted','panel'],['muted','bg'],['on','from'],['on','to'],['accent','panel']]){
  const a=luminance(palette[fg]),b=luminance(palette[bg])
  const ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05)
  assert(ratio>=4.5,theme+' '+fg+'/'+bg+' '+ratio)
 }
}
console.log('PASS 200-item fit and zoom at 100/150%, RU/EN labels, six theme contrast palettes')

const released=[],cleanup={selectedEmpty:0,paletteTarget:null,originals:new Map(),originalQueue:new Set(),nearby:new Set(),cards:new Map(),
 URL:{revokeObjectURL:url=>released.push(url)},visibleCards:{disconnect:noop},cancelAnimationFrame:noop,fitFrame:0,
 canvas:{},clearImages:noop,handLocked:false,releaseSpace:noop,clusterFrames:new Map(),toggleGroupTool:noop,pickedIds:new Set(),chosen:null}
for(let i=0;i<200;i++){
 const item={classList:{remove:noop}}
 cleanup.cards.set(i,{item})
 cleanup.nearby.add(item)
 if(i<2)cleanup.originals.set(item,{src:'blob:'+i,remove:noop,removeAttribute:noop})
 else cleanup.originalQueue.add(item)
}
runInNewContext(js.slice(js.indexOf('function releaseOriginal('),js.indexOf('async function originalURL('))+
 js.slice(js.indexOf('function clearBoard('),js.indexOf('function paintBoard('))+';clearBoard()',cleanup)
assert.deepEqual(released,['blob:0','blob:1'])
for(const collection of [cleanup.cards,cleanup.nearby,cleanup.originalQueue,cleanup.originals])assert.equal(collection.size,0)
console.log('PASS board exit releases detail URLs and queued cards')

const stripJS=js.slice(js.indexOf('function stripData('))
const strips=runInNewContext(stripJS.slice(0,stripJS.indexOf('const paletteTool='))+';({stripData,stripBody,linkedStrips,followStrip,withoutSource})')
const swatches={asset:-2,board:1,x:25,y:120,width:100,style:128,body:'8:20:15:#FFBB66:#1166BB',cluster:0}
assert.equal(strips.stripBody(strips.stripData(swatches)),swatches.body)
const sourceMove={p:{asset:8,x:50,y:20,width:200},start:{asset:8,x:25,y:10,width:100}}
const follower=strips.linkedStrips([sourceMove],[{p:{...swatches}}])[0]
strips.followStrip(follower)
assert.deepEqual([follower.p.x,follower.p.y,follower.p.width],[50,240,200])
assert.equal(strips.linkedStrips([sourceMove,follower],[{p:swatches}]).length,0)
const detached=strips.withoutSource(swatches,new Set([8]))
assert.equal(detached.body,'0:20:15:#FFBB66:#1166BB')
const delta=historyTest.changesBetween([swatches],[detached])
assert.equal(historyTest.replayChanges([detached],delta,false)[0].body,swatches.body)
assert.equal(historyTest.replayChanges([swatches],delta,true)[0].body,detached.body)
console.log('PASS palette link, movement, scaling, unlink and undo/redo')

const swatchMath=runInNewContext(js.slice(js.indexOf('function resizeSwatches('),js.indexOf('const stripCount='))+';({moveSwatch,resizeSwatches})')
const paletteEdit=['#010203','#112233','#ABCDEF'],reserve=[]
swatchMath.moveSwatch(paletteEdit,2,0)
assert.deepEqual(paletteEdit,['#ABCDEF','#010203','#112233'])
swatchMath.resizeSwatches(paletteEdit,1,[],reserve)
assert.deepEqual(paletteEdit,['#ABCDEF'])
swatchMath.resizeSwatches(paletteEdit,4,['#ABCDEF','#DDAA00'],reserve)
assert.deepEqual(paletteEdit,['#ABCDEF','#010203','#112233','#DDAA00'])
swatchMath.resizeSwatches(paletteEdit,12,[],reserve)
assert.equal(paletteEdit.length,12)
assert.equal(strips.stripData({body:strips.stripBody({source:2,radius:12,height:15,colors:paletteEdit})}).colors.join(),paletteEdit.join())
console.log('PASS palette count, reordering, manual color retention and 12-swatch persistence')

const duplicateRows=runInNewContext(js.slice(js.indexOf('function copyRows('),js.indexOf('let selectedEmpty='))+';copyRows',
 {itemKey:p=>p.asset||'frame-'+p.cluster,libraryId:p=>p.body?Number(p.body):p.asset,...strips})
const sharedFrame=[-1,10,20,500,500,12]
const mixedSource=[{asset:8,x:44,y:53,body:null},{...swatches},{asset:-1,x:80,y:71,body:'note'}]
 .map(p=>({...p,frame:sharedFrame,cluster:7,label:'Shared',locked:true}))
const clones=duplicateRows(mixedSource,new Set([8,-2,-1]),32)
assert.equal(clones.length,3)
assert.equal(clones[0].body,'8')
assert.equal(clones[0].asset,2**40)
assert.equal(strips.stripData(clones[1]).source,clones[0].asset)
assert(clones.every(p=>p.cluster===8&&!p.locked&&p.frame[1]===42&&p.frame[2]===52))
assert.equal(sharedFrame[1],10)
assert.equal(duplicateRows(mixedSource,new Set([-1]),32)[0].cluster,0)
const copyAgain=duplicateRows([...mixedSource,...clones],new Set([clones[0].asset]),32)[0]
assert.equal(copyAgain.body,'8')
assert.equal(copyAgain.asset,2**40+1)
const emptyCopy=duplicateRows([{asset:0,cluster:4,x:0,y:0,frame:sharedFrame}],new Set(['frame-4']),8)[0]
assert.equal(emptyCopy.cluster,5)
assert.equal(emptyCopy.frame[1],18)
assert.equal(emptyCopy.x,0)
const lockBefore=api.boardLayout()
const lockAfter=lockBefore.map(p=>({...p,locked:true}))
assert(await api.commitLayout(lockBefore,lockAfter))
assert.equal(await api.commitLayout(lockAfter,[]),false)
assert.equal(await api.commitLayout(lockAfter,lockAfter.map(p=>({...p,x:p.x+1}))),false)
assert(await api.commitLayout(lockAfter,lockAfter.map(p=>({...p,locked:false}))))
console.log('PASS group copy, shared originals, palette remapping, empty frames and locking')

const opacityValue=runInNewContext(settingsSource.slice(settingsSource.indexOf('function gridValueFor('),settingsSource.indexOf('function paintGrid('))+';gridValueFor')
assert.deepEqual([null,'bad','0','24','150'].map(opacityValue),[12,12,0,24,100])
let rafId=0,flightCallback,reduce=false
const testCam={x:75,y:300,z:.25}
const flightContext={camera:()=>testCam,canvas:{clientWidth:960,clientHeight:640},cards:new Map([[4,{p:{x:200,y:40,width:200},ratio:1}]]),
 gesture:null,libraryDrag:null,document:{body:{classList:{contains:()=>false}}},performance:{now:()=>0},draw:noop,
 matchMedia:()=>({matches:reduce}),requestAnimationFrame:cb=>{flightCallback=cb;return ++rafId},cancelAnimationFrame:()=>{flightCallback=null}}
const flightTest=runInNewContext(clamp+js.slice(js.indexOf('function bounds('),js.indexOf("q('#fit').onclick"))+';({fit,zoom})',flightContext)
flightTest.fit(4,true)
flightCallback(120)
assert(testCam.z>.25&&testCam.z<1)
flightTest.zoom(1.2)
assert.equal(flightCallback,null)
flightTest.fit(4,true)
flightCallback(350)
assert.equal(testCam.z,1)
assert.equal(testCam.x,180)
assert.equal(testCam.flight,0)
reduce=true;testCam.x=50;flightTest.fit(4,true)
assert.equal(testCam.x,180)
assert.equal(testCam.flight,0)
console.log('PASS grid preferences, camera animation, interruption and reduced motion')

const mapJS=read('map.js')
const previewPosition=runInNewContext(clamp+mapJS.slice(mapJS.indexOf('function peekPosition('),mapJS.indexOf('const spaceMap='))+';peekPosition')
const ownerRect={left:300,right:490,top:60,bottom:140},neighbor={left:320,right:460,top:180,bottom:245}
assert.deepEqual([...previewPosition([[300,150],[300,-100],[500,20]],[ownerRect,neighbor],ownerRect,180,120,800,400)],[500,20])
console.log('PASS map preview avoids owner and nearby nodes')
