import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

// Run the actual decision and recovery functions against a synthetic dialog and IPC.
const read=name=>readFileSync(new URL('../frontend/'+name,import.meta.url),'utf8')
const extract=(file,start,end)=>read(file).split(start)[1].split(end)[0]
class Control extends EventTarget {
 dataset={}
 hidden=false
 disabled=false
 focus(){focus=this}
 replaceChildren(...options){this.options=options;this.selectedIndex=0}
 get value(){return this.options?.[this.selectedIndex]?.value||''}
 showModal(){this.open=true}
 close(value){this.open=false;this.returnValue=value;this.dispatchEvent(new Event('close'))}
}
let focus,attempt,opened=false
const controls=new Map(),q=id=>{
 if(!controls.has(id))controls.set(id,new Control())
 return controls.get(id)
}
const dialog=q('#decision'),form=q('form'),copies=q('#copies'),older=q('#olderCopy')
dialog.querySelector=form.querySelector=q
const calls=[]
const env={q,AbortController,Option:class{constructor(label,value){this.value=value}},
 automaticCopies:{finish:async()=>{}},backupLabel:id=>id,show:()=>{},tr:t=>t,
 invoke:async(name,args)=>{
  if(name==='backups')return ['auto-2','1']
  if(name==='open_recovered'){opened=true;return}
  assert.equal(name,'archive')
  assert.equal(args.restore,true)
  calls.push(args.choice)
  return new Promise((resolve,reject)=>{attempt={resolve,reject}})
 }}
const recover=runInNewContext('function decide('+extract('atlas.js','function decide(','let editorInitial')+
 '\nasync function recover('+extract('board.js','async function recover(','async function workspace(')+'\nrecover',env)
const flush=()=>new Promise(setImmediate)
function submit(){
 const event=new Event('submit',{cancelable:true})
 event.submitter=q('#accept')
 assert.equal(form.dispatchEvent(event),false)
}
const result=recover()
await flush()
assert.equal(copies.value,'auto-2')
submit()
assert.equal(dialog.dataset.recovery,'busy')
assert(copies.disabled&&q('#accept').disabled)
assert.equal(dialog.dispatchEvent(new Event('cancel',{cancelable:true})),false)
submit()
attempt.reject('checksum mismatch')
await flush()
assert(dialog.open)
assert.equal(dialog.dataset.recovery,'failed')
assert.match(q('#detail').textContent,/checksum mismatch/)
assert.equal(focus,copies)
assert(!older.hidden)
older.dispatchEvent(new Event('click'))
assert.equal(copies.value,'1')
assert.deepEqual(calls,['auto-2'])
assert.equal(dialog.dataset.recovery,'ready')
submit()
attempt.reject('disk full')
await flush()
assert(older.hidden)
assert(!q('#accept').disabled)
submit()
attempt.resolve('test/restored-100')
await flush()
assert.deepEqual(calls,['auto-2','1','1'])
assert(dialog.open&&copies.hidden&&older.hidden)
assert.equal(dialog.dataset.recovery,undefined)
assert.equal(q('#detail').textContent,'test/restored-100')
dialog.close('cancel')
await result
assert(!opened)
const cancelled=recover()
await flush()
dialog.close('cancel')
await cancelled
assert.equal(calls.length,3)
console.log('PASS recovery chooser: failure, explicit earlier selection, retry, duplicate guard, success and cancel')
