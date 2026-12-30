import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=file=>readFileSync(new URL('../frontend/'+file,import.meta.url),'utf8')
const board=source('board.js'),controls=source('controls.js')
const section=(start,end,js=board)=>js.slice(js.indexOf(start),js.indexOf(end,js.indexOf(start)))
const dialog=()=>({
 open:false,dataset:{},close(){this.open=false},
 addEventListener(type,fn){this[type]=fn},
 getBoundingClientRect:()=>({left:10,top:10,right:100,bottom:100})
})
const note=dialog(),group=dialog(),palette=dialog(),elements={},questions=[],calls=[]
const q=id=>elements[id]??={}
let discard=false,picking=false
const ctx={
 q,window:{},document:{querySelectorAll:()=>[note,group,palette]},editor:{},editorChanged:()=>false,
 noteDialog:note,noteDraft:{body:'Hello'},noteBody:{value:'Hello'},noteStyle:0,
 labelDialog:group,frameDraft:null,groupName:{value:'A'},colorDraft:2,frameRadius:{value:'19'},
 autoFrame:{getAttribute:()=>'true'},paletteDialog:palette,editingStrip:{body:'1:4:20:#112233:#abcdef'},
 stripColors:['#112233','#abcdef'],radiusInput:{value:'4'},heightInput:{value:'20'},
 stripSession:{picker:{cancel(){const was=picking;picking=false;return was}}},
 pending:false,closing:false,decide:async question=>{questions.push(question);return discard},
 title:{},brief:{},save:async()=>{},mapWrites:Promise.resolve(),automaticCopies:{finish:async()=>{}},
 invoke:async cmd=>calls.push(cmd)
}
runInNewContext([
 section('window.atlasClose=','async function recover('),
 section('function stripData(','function linkedStrips('),
 section('function stripDraft(','function previewStrip('),
 section('function groupEditorState(','function paintNote('),
 section("const viewer=q('#viewer')",'let viewing=',controls)
].join('\n'),ctx)
const escape=async d=>{
 let prevented=false
 await d.oncancel({preventDefault(){prevented=true}})
 assert(prevented)
}
async function outside(d){
 const e={button:0,target:d,clientX:0,clientY:0}
 d.pointerdown(e);d.click(e)
 await Promise.resolve()
}
palette.open=true
await escape(palette)
assert(!palette.open&&questions.length===0)
palette.open=true
ctx.stripColors.reverse()
picking=true
await escape(palette)
assert(palette.open&&!picking&&questions.length===0)
await escape(palette)
await outside(palette)
await q('#paletteCancel').onclick()
await ctx.window.atlasClose()
assert(palette.open&&calls.length===0)
assert.deepEqual(questions,Array(4).fill('Отменить изменения палитры?'))
discard=true
await q('#paletteCancel').onclick()
assert(!palette.open)
discard=false
note.open=true
ctx.noteBody.value=''
await outside(note)
assert(note.open&&questions.at(-1)==='Отменить изменения заметки?')
ctx.noteBody.value='Hello'
ctx.noteStyle=1
await q('#noteClose').onclick()
assert(note.open)
q('#noteForm').requestSubmit=()=>calls.push('note')
await outside(note)
ctx.noteStyle=0
await escape(note)
assert(!note.open)
group.open=true
ctx.initialGroup=ctx.groupEditorState()
ctx.frameRadius.value='27'
await escape(group)
assert(group.open&&questions.at(-1)==='Отменить изменения группы?')
q('#labelForm').requestSubmit=()=>calls.push('group')
await outside(group)
ctx.frameRadius.value='19'
await ctx.window.atlasClose()
assert.deepEqual(calls,['note','group','finish_close'])
assert.equal(questions.length,8)
console.log('Board drafts passed')
