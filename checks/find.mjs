import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const nodes=new Map(),calls=[]
function node(){
 return {children:[],append(...items){this.children.push(...items)},replaceChildren(){this.children=[]},
 showModal(){this.open=true},close(){this.open=false},focus(){},click(){return this.onclick()},
 setSelectionRange(a,b){calls.push([a,b])}}
}
function q(id){
 if(id==='dialog[open]')return nodes.get('#findDialog')?.open
 if(!nodes.has(id))nodes.set(id,node())
 return nodes.get(id)
}
const ctx={q,document:{createElement:node,addEventListener(_,fn){this.key=fn}},
 model:{version:'0.1.0-alpha.4',spaces:[{id:7,title:'North',brief:'A test brief'}],
 notes:[{asset:-1,board:7,body:'ТЕСТ'},{asset:-2,board:7,style:128,body:'Тест'}],
 assets:[{name:'Book',tags:'cover'}]},dirty:false,title:node(),brief:node(),
 pending:false,closing:false,gesture:null,libraryDrag:null,tr:s=>s,save:async()=>{},
 spaceMap:{hide(){}},enter:id=>calls.push(id),tab:()=>{},select:id=>calls.push(id),
 focusSelection:()=>calls.push('fit'),edit:a=>calls.push(a.name)}
runInNewContext(readFileSync(new URL('../frontend/find.js',import.meta.url),'utf8'),ctx)
const input=q('#findInput'),dialog=q('#findDialog'),rows=q('#findList')
async function find(term){
 ctx.document.key({ctrlKey:true,code:'KeyK',preventDefault(){}})
 assert(dialog.open);input.value=term;input.oninput()
 assert.equal(rows.children.length,1)
 await rows.children[0].click()
}
for(const term of ['north','TEST','тест','cover'])await find(term)
assert.deepEqual(calls,[7,[0,5],7,[2,6],7,-1,'fit','Book'])
ctx.save=async()=>{throw Error('disk')}
await find('North')
assert(dialog.open&&!ctx.pending&&q('#findStatus').textContent.includes('disk'))
console.log('PASS Ctrl+K, four destinations and blocked navigation on save failure')
