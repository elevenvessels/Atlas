'use strict';

const exportDialog=q('#exportDialog');
q('#exportButton').onclick=()=>exportBoard();
q('#retryExport').onclick=()=>exportBoard();
q('#stopExport').onclick=q('#cancelExport').onclick=()=>exportDialog.close();
for(const format of ['png','pdf']){
 q('#save'+format.toUpperCase()).onclick=()=>exportBoard(format);
}

q('#saveHTML').onclick=()=>exportBoard('review');

// Atlas ships numeric alpha, beta and rc tags and stable releases.
// Compare components numerically, including e.g. alpha.10 after alpha.9.
function atlasVersionParts(tag){
 const m=/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.(0|[1-9]\d*))?$/.exec(tag);
 if(!m)return null;
 const parts=[+m[1],+m[2],+m[3],['alpha','beta','rc',undefined].indexOf(m[4]),+(m[5]||0)];
 return parts.every(Number.isSafeInteger)?parts:null;
}
function latestAtlasRelease(installed,releases){
 const current=atlasVersionParts(installed);
 if(!current||!Array.isArray(releases))throw Error('version');
 let best=current,tag='',recognized=false;
 for(const release of releases){
  if(!release||release.draft||typeof release.tag_name!=='string')continue;
  const parts=atlasVersionParts(release.tag_name);
  if(!parts)continue;
  recognized=true;
  if(current[3]===3&&(release.prerelease||parts[3]!==3))continue;
  const index=parts.findIndex((v,i)=>v!==best[i]);
  if(index>=0&&parts[index]>best[index]){
   best=parts;tag=release.tag_name;
  }
 }
 if(!recognized)throw Error('releases');
 return tag;
}
const checkUpdate=q('#checkUpdate');
let updateMessage='',updateTag='';
function renderUpdate(){
 q('#updateStatus').textContent=tr(updateMessage)+updateTag+
  (updateMessage==='Обновлений нет'?' · v'+model.version:'');
 q('#releasesLink').classList.toggle('primary',!!updateTag);
}
bindings.push(renderUpdate);
// Network access only on an explicit click. No project information, cookies or referrer.
checkUpdate.onclick=async()=>{
 if(checkUpdate.disabled)return;
 checkUpdate.disabled=true;updateTag='';updateMessage='Проверяю GitHub…';renderUpdate();
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{
  const response=await fetch('https://api.github.com/repos/elevenvessels/Atlas/releases?per_page=100',{
   signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'
  });
  if(!response.ok)throw Error(String(response.status));
  updateTag=latestAtlasRelease(model.version,await response.json());
  updateMessage=updateTag?'Доступна версия ':'Обновлений нет';
 }catch(e){
  updateMessage=controller.signal.aborted?'GitHub не ответил за 10 секунд. Повторите попытку.':
   globalThis.navigator?.onLine===false?'Нет подключения к сети.':
   ['version','releases'].includes(e.message)||e.name==='SyntaxError'?'Не удалось прочитать версии GitHub.':
   ['429','403'].includes(e.message)?'Слишком много запросов. Попробуйте позже.':'Не удалось проверить обновления. Попробуйте позже.';
 }finally{
  clearTimeout(timer);checkUpdate.disabled=false;renderUpdate();
 }
};

function backupTime(id){
 return new Date(Number(BigInt(id.replace(/^auto-/,''))/1000000n));
}
function backupLabel(id){
 return tr(id.startsWith('auto-')?'Автокопия · ':'Вручную · ')+backupTime(id).toLocaleString(root.lang);
}
const automaticCopies=(()=>{
 const menu=q('#autoBackup'),status=q('#autoStatus');
 let last='',failure=false,inFlight=null,nextCheck=0;
 const pref=()=> 'automatic.'+model.profile;
 function render(){
  const enabled=menu.value!=='0';
  q('#autoHint').hidden=!enabled;
  status.classList.toggle('failed',failure);
  status.textContent=inFlight?tr('Создаю автокопию…'):!enabled?'':failure?
   tr('Не удалось создать автокопию.')+' '+tr('Проверьте оригиналы и свободное место.'):
   last?tr('Последняя автокопия · ')+backupTime(last).toLocaleString(root.lang):'';
 }
 function tick(){
  const hours=Number(menu.value);
  if(!hours||closing||pending||gesture||libraryDrag||inFlight||Date.now()<nextCheck)return;
  // Copy the last committed state. Never override an unfinished brief.
  inFlight=(async()=>{
   await mapWrites.catch(()=>{});
   const saved=new Set(model.map_state.map(m=>m.board));
   const missing=model.spaces.filter(s=>!saved.has(s.id));
   if(missing.length)await persistMap(missing.map(s=>s.id));
   last=await invoke('auto_backup',{hours});
   failure=false;
   const now=Date.now(),due=backupTime(last).getTime()+hours*3600000;
   nextCheck=due>now?due:now+hours*3600000;
  })().catch(()=>{
   if(!failure)show(tr('Не удалось создать автокопию.'));
   failure=true;nextCheck=Date.now()+5*60000;
  }).finally(()=>{
   inFlight=null;menu.disabled=false;render();
  });
  menu.disabled=true;render();
 }
 menu.onchange=()=>{
  writePref(pref(),menu.value);failure=false;nextCheck=0;render();tick();
 };
 bindings.push(render);
 return {
  start(){
   const value=readPref(pref());
   menu.value=['1','24'].includes(value)?value:'0';
   menu.disabled=false;render();
   setTimeout(tick,15000);
   setInterval(tick,60000);
  },
  async finish(){
   if(inFlight){show(tr('Завершаю резервное копирование…'));await inFlight;}
  }
 };
})();
function startServices(){
 checkUpdate.disabled=false;
 automaticCopies.start();
}
