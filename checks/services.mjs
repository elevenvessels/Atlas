import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const read=name=>readFileSync(new URL('../frontend/'+name,import.meta.url),'utf8')
const services=read('services.js'),board=read('board.js')
const controls=new Map(),storage=new Map()
const noop=()=>{}
function q(id){
 if(!controls.has(id))controls.set(id,{classList:{toggle:noop}})
 return controls.get(id)
}
let tick,requests=0,backups=0,release
const sandbox={
 q,bindings:[],root:{lang:'en'},tr:t=>t,closing:false,pending:false,gesture:null,libraryDrag:null,
 readPref:k=>storage.get(k),writePref:(k,v)=>storage.set(k,v),
 model:{profile:'test-1',version:'0.1.0-alpha.2',spaces:[],map_state:[]},
 mapWrites:Promise.resolve(),setTimeout:noop,clearTimeout:noop,setInterval:fn=>{tick=fn},
 AbortController,show:noop,invoke:async(cmd,args)=>{
  assert.equal(cmd,'auto_backup')
  assert.equal(args.hours,1)
  backups++
  return new Promise(resolve=>{release=resolve})
 },
 fetch:async(url,options)=>{
  requests++
  assert.equal(new URL(url).hostname,'api.github.com')
  assert.equal(new URL(url).pathname,'/repos/elevenvessels/Atlas/releases')
  assert.equal(options.credentials,'omit')
  assert.equal(options.referrerPolicy,'no-referrer')
  return {ok:true,json:async()=>[{tag_name:'v0.1.0-alpha.11'}]}
 }
}
const api=runInNewContext(services+';({latestAtlasRelease,startServices,automaticCopies,backupLabel})',sandbox)
const latest=api.latestAtlasRelease
const candidates=[{tag_name:'v0.1.0-alpha.2'},{tag_name:'v0.1.0-alpha.10',prerelease:true},
 {tag_name:'v0.1.0-alpha.9'},{tag_name:'v9.0.0',draft:true},{tag_name:'https://example.invalid'}]
assert.equal(latest('0.1.0-alpha.1',candidates),'v0.1.0-alpha.10')
assert.equal(latest('0.1.0-alpha.10',candidates),'')
assert.equal(latest('0.1.0-alpha.10',candidates.concat({tag_name:'v0.1.0'})),'v0.1.0')
assert.equal(latest('0.1.0',[{tag_name:'v0.2.0-alpha.1'}]),'')
assert.throws(()=>latest('0.1.0-alpha.2',[]))
api.startServices()
tick()
assert.equal(requests,0)
assert.equal(backups,0)
await q('#checkUpdate').onclick()
assert.match(q('#updateStatus').textContent,/v0\.1\.0-alpha\.11$/)
sandbox.fetch=async()=>{throw Error('offline')}
await q('#checkUpdate').onclick()
assert(!q('#checkUpdate').disabled)
assert(!q('#updateStatus').textContent.includes('v0.1'))
q('#autoBackup').value='1'
q('#autoBackup').onchange()
tick()
await new Promise(setImmediate)
assert.equal(backups,1)
release(String(BigInt(Date.now())*1000000n))
await api.automaticCopies.finish()
tick()
assert.equal(backups,1)
assert.equal(storage.get('automatic.test-1'),'1')
assert.match(api.backupLabel('auto-1000000000'),/^Автокопия/)
assert.match(api.backupLabel('1000000000'),/^Вручную/)
console.log('PASS offline startup, version ordering, manual updates, backup scheduling and labels')

// Count work done by the real draw loop with fake DOM nodes, not browser FPS.
const camera={x:0,y:0,z:1},cards=new Map(),nearby=new Set(),previews=new Map(),pickedIds=new Set()
let writes=0,loads=0
for(let i=0;i<5000;i++){
 const item={classList:{toggle:noop},style:new Proxy({},{set(t,k,v){writes++;t[k]=v;return true}})}
 const id=i+1
 cards.set(id,{item,img:{id},asset:{id},p:{x:i%100*300,y:Math.floor(i/100)*300,width:210},measured:true,ratio:1})
}
const env={q,camera:()=>camera,canvas:{clientWidth:1200,clientHeight:800,style:{setProperty:noop},classList:{remove:noop}},
 cards,nearby,previews,pickedIds,chosen:null,groupBox:{remove:noop},paintGroups:noop,scheduleQuality:noop,
 releaseOriginal:noop,releaseImage:img=>previews.delete(img.id),
 requestImage(img,id){loads++;previews.set(id,new Set([img]))}}
const draw=runInNewContext(board.match(/const clamp=.*?;/)[0]+board.slice(board.indexOf('function updateVisibility'),board.indexOf('const pickedIds='))+';draw',env)
draw()
assert.equal(nearby.size,20)
assert.equal(loads,20)
writes=0
camera.x=-12
draw()
assert.equal(writes,20)
console.log('PASS 5,000 cards, 12px horizontal pan,',writes,'card style writes,',nearby.size,'previews')
camera.x=-15000
draw()
assert.equal(nearby.size,previews.size)
assert(!previews.has(1))
assert.equal(cards.get(1).item.style.visibility,'hidden')
camera.x=0
pickedIds.add(1)
draw()
assert.equal(cards.get(1).item.style.visibility,'')
assert.equal(cards.get(1).picked,true)
assert(previews.has(1))
if(process.argv.includes('--live')){
 sandbox.fetch=fetch;sandbox.setTimeout=setTimeout;sandbox.clearTimeout=clearTimeout
 sandbox.model.version='0.1.0-alpha.1'
 await q('#checkUpdate').onclick()
 const available=q('#updateStatus').textContent
 assert.match(available,/^Доступна версия v/)
 console.log('PASS installed alpha.1',available)
 sandbox.model.version=JSON.parse(readFileSync(new URL('../tauri.conf.json',import.meta.url),'utf8')).version
 await q('#checkUpdate').onclick()
 const status=q('#updateStatus').textContent
 assert.match(status,/^(Обновлений нет|Доступна версия )/)
 console.log('PASS public GitHub releases',status)
}
