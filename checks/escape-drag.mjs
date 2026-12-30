import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

// Use the real drag rollback, pointer release and shortcut handlers without a WebView.
const src=readFileSync(new URL('../frontend/board.js',import.meta.url),'utf8')
const handlers=src.slice(src.indexOf('function revertGroup('),src.indexOf('// WebView2 supplies'))
const noop=()=>{}
let keydown,writes=0,highlight=true
const card={asset:1,x:120,y:20,width:100},strip={asset:-1,x:120,y:130,width:100}
const ctx={
 canvas:{hidden:false},drawer:{inert:false},library:open=>{ctx.drawer.inert=!open},
 document:{body:{classList:{contains:()=>false}},addEventListener:(type,fn)=>{keydown=fn}},
 gesture:{pointer:4,base:[1],start:{},moved:true,items:[{p:card,start:{...card,x:30}}],
  followers:[{p:strip,start:{...strip,x:30}}]},
 handLocked:false,spaceHeld:false,groupTool:false,paletteTarget:null,libraryDrag:null,
 q:()=>null,camera:()=>({}),refreshHand:noop,clearGuides:noop,marquee:{remove:noop},
 setPicked:noop,select:noop,draw:noop,returnTarget:()=>null,markReturn:target=>{highlight=!!target},
 boardLayout:()=>[card,strip],commitLayout:async()=>{writes++;return true}
}
runInNewContext(handlers,ctx)
const escape=(repeat=false)=>keydown({key:'Escape',target:{},repeat,preventDefault:noop})
escape()
await ctx.canvas.onpointerup({pointerId:4})
assert.equal(writes,0)
assert.equal(ctx.gesture,null)
assert.equal(card.x,30)
assert.equal(strip.x,30)
assert(!highlight)
escape(true)
assert(!ctx.drawer.inert)
escape()
assert(ctx.drawer.inert)
console.log('PASS Escape rolls back the card and linked palette without saving. A second press closes the library.')
