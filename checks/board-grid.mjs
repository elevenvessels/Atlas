import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const read=file=>readFileSync(new URL('../frontend/'+file,import.meta.url),'utf8')
const js=read('board.js')
const grid=js.slice(js.indexOf('const step=24*c.z;'),js.indexOf('let selectedCard;',js.indexOf('const step=24*c.z;')))
const render=runInNewContext(js.match(/const clamp=.*?;/)[0]+'(c,canvas)=>{'+grid+'}')
assert(read('settings.css').includes('calc(var(--grid-opacity,12%) * var(--grid-fade,1))'))
let last=0
for(let i=40;i<=6000;i++){
 const c=Object.freeze({x:-70,y:123,z:i/1000})
 const style={setProperty(key,value){this[key]=value}}
 render(c,{style})
 const fade=Number(style['--grid-fade'])
 assert(fade>=last&&fade<=1&&fade-last<=0.00301)
 if(i<=250)assert.equal(fade,0)
 if(i===500)assert.equal(fade,0.5)
 if(i>=750)assert.equal(fade,1)
 assert.equal(style.backgroundPosition,'-70px 123px')
 assert.equal(style.backgroundSize,[24*c.z+'px',24*c.z+'px'].join(' '))
 last=fade
}
console.log('Board grid passed')
