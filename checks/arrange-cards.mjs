import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext,Script} from 'node:vm'
const read=name=>readFileSync(new URL('../frontend/'+name+'.js',import.meta.url),'utf8')
const js=read('board')
for(const source of [js,read('settings'),read('export')])new Script(source)
const arrange=runInNewContext(js.slice(js.indexOf('function arrangeCards('),js.indexOf('function focusSelection('))+';arrangeCards')
const rows=Array.from({length:225},(_,i)=>Object.freeze({asset:i+1,x:i%11-70,y:i%7-40,width:120+i%29}))
const views=new Map(rows.map(p=>[p.asset,{ratio:0.5+p.asset%4,measured:true}]))
const other=Object.freeze({asset:999,locked:true}),before=Object.freeze([...rows,other])
for(const mode of ['row','column','grid']){
 const after=arrange(before,rows,mode,views)
 assert.equal(after.at(-1),other)
 const cards=after.slice(0,-1)
 assert.equal(new Set(cards.map(p=>p.x)).size,{row:225,column:1,grid:15}[mode])
 assert.equal(Math.min(...cards.map(p=>p.x)),-70)
 assert.equal(Math.min(...cards.map(p=>p.y)),-40)
 for(const [i,a] of cards.entries()){
  assert.equal(a.width,rows[i].width)
  for(const b of cards.slice(i+1)){
   const separate=(a,b)=>a.x+a.width+24<=b.x||a.y+a.width*views.get(a.asset).ratio+24<=b.y
   assert(separate(a,b)||separate(b,a))
  }
 }
}
views.get(1).measured=false
assert.equal(arrange(before,rows,'grid',views),null)
const start=js.indexOf("document.addEventListener('keydown',e=>{",js.indexOf('if(!await commitLayout(before,after,false,'))
const handler=runInNewContext(js.slice(start,js.indexOf(" if(e.key==='Escape'&&paletteTarget",start)).replace("document.addEventListener('keydown',","(")+'})',{q:()=>null,document:{body:{classList:{contains:()=>false}}},canvas:{hidden:false}})
for(const code of ['KeyD','KeyF','KeyZ'])for(const target of [{closest:()=>true},{isContentEditable:true}]){
 handler({code,target,ctrlKey:code!=='KeyF',preventDefault:()=>assert.fail('editing shortcut intercepted')})
}
console.log('225 cards, spacing, untouched item, unavailable sizes and editing guards OK')
