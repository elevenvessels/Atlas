import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const src=readFileSync(new URL('../frontend/board.js',import.meta.url),'utf8')
const source=src.slice(src.indexOf('function listSpaces('),src.indexOf('const mainPane='))+
 src.slice(src.indexOf('async function workspace('),src.indexOf('spaces.onchange='))+
 '\n;({workspace,enter})'
const noop=()=>{}
const saved=[],calls=[],emojis=new Map(),assets=[{id:1}],placements=[{board:2,asset:1}]
const original={id:2,title:'Earlier',brief:'Keep this',reference:1}
const ctx={spaceShortcuts:{visit:noop},
 model:{spaces:[original],map_state:[{board:2,emoji:'',x:10,y:15}],assets,placements},
 board:2,title:{},brief:{focus:noop},pending:false,gesture:null,libraryDrag:null,
 spaces:{value:'2',replaceChildren(...options){this.options=options}},controls:[],
 creator:{open:true,close(){this.open=false}},
 Option:class{constructor(text,id){this.text=text;this.id=id}},
 q:key=>key==='#templatePreview'?{textContent:''}:key==='#newTitle'?{value:'  Cover  '}:{textContent:'🎧'},
 localStorage:{getItem:()=>null},draftKey:String,save:async()=>{},tr:t=>t,show:noop,
 boardName:id=>ctx.model.spaces.find(s=>s.id===id).title,
 rememberEmoji:(id,emoji)=>emojis.set(id,emoji),spaceEmoji:id=>emojis.get(id),
 spaceMap:{hide:noop,transition:async fn=>fn()},tab:overview=>{ctx.overview=overview},
 invoke:async(cmd,data)=>{
  calls.push(cmd)
  if(cmd==='snapshot')throw Error('Simulated read failure after a committed insert')
  if(cmd!=='create_space')throw Error(cmd)
  saved.push({id:9,title:data.title.trim(),brief:'',reference:null})
  return 9
 }
}
const api=runInNewContext(source,ctx)
await api.workspace('create')
assert.deepEqual(calls,['create_space'])
assert.equal(ctx.board,9)
assert(ctx.overview)
assert.equal(ctx.creator.open,false)
assert.equal(ctx.pending,false)
assert.deepEqual({...ctx.model.spaces[1]},saved[0])
assert.deepEqual({...ctx.model.map_state[1]},{board:9,emoji:'🎧',x:null,y:null})
assert.equal(ctx.spaces.options[1].text,'🎧 Cover')
assert.equal(ctx.model.assets,assets)
assert.equal(ctx.model.placements,placements)
api.enter(2)
assert.equal(ctx.brief.value,'Keep this')
api.enter(9)
assert.equal(ctx.title.value,'Cover')
assert.equal(ctx.brief.value,'')
assert.equal(saved.length,1)
ctx.invoke=async()=>{throw Error('Write rejected')}
ctx.creator.open=true
await api.workspace('create')
assert.equal(ctx.model.spaces.length,2)
assert.equal(ctx.model.map_state.length,2)
assert.equal(ctx.pending,false)
console.log('PASS one committed create, immediate brief, emoji, earlier space and reopen without a full reload')
