import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const read=name=>readFileSync(new URL('../frontend/'+name,import.meta.url),'utf8')
const atlas=read('atlas.js'),board=read('board.js')
const source=atlas.slice(atlas.indexOf('const searchText='),atlas.indexOf("q('#import').addEventListener"))+
 board.slice(board.indexOf('async function importFiles('))
const noop=()=>{}
const assets=[{id:1,name:'Sky',tags:'blue',description:''},{id:2,name:'Brick',tags:'red',description:''}]
const search={value:'BLUE sky'},lib={scrollTop:0,append:noop}
let batch={added:0,reused:0,errors:['broken.png']}
const ctx={search,lib,filtered:[],fields:['name','tags','description'],rows:new Map(),
 document:{createElement:()=>({style:{}})},layoutColumns:1,layoutHeight:150,
 indexModel:noop,renderRows:noop,clearImages:noop,paintReference:noop,paintBoard:noop,
 pending:false,gesture:null,q:()=>({}),tr:t=>t,show:noop,board:1,boardName:()=>'',camera:()=>({}),
 canvas:{hidden:true,getBoundingClientRect:()=>({})},TextEncoder,btoa,
 invoke:async cmd=>{
  if(cmd==='snapshot')return {assets:[...assets]}
  if(cmd==='import_images')return batch
  if(cmd==='import_drop')return {id:3,reused:true}
  throw Error(cmd)
 }}
const api=runInNewContext(source+'\n;({act,importFiles})',ctx)
const state=()=>[search.value,...ctx.filtered.map(a=>a.id)]
await api.act('import_images')
const failed=state()
search.value='BLUE sky'
batch={added:1,reused:0,errors:[]}
assets.push({id:3,name:'Clouds',tags:'sky',description:'blue light'})
await api.act('import_images')
const added=state()
search.value='BLUE sky'
await api.importFiles({},[{name:'clouds.png',size:1,arrayBuffer:async()=>new ArrayBuffer(1)}],0,0)
const reused=state()
assert.deepEqual(failed,['BLUE sky',1])
assert.deepEqual(added,['BLUE sky',1,3])
assert.deepEqual(reused,['BLUE sky',1,3])
console.log('PASS library search survives rejected files, a new match and a reused drop/paste reference')
