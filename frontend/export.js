'use strict';

const exportBoard=(()=>{
 const message=(ru,en)=>document.documentElement.lang==='en'?en:ru;

 // Work at a fixed board zoom, independent of the current selection and viewport.
 function layout(entries,empty){
  const grouped=new Map(),frames=[];
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  function include(x,y,w,h){
   left=Math.min(left,x);top=Math.min(top,y);
   right=Math.max(right,x+w);bottom=Math.max(bottom,y+h);
  }
  for(const entry of entries){
   const {p,ratio}=entry;
   include(p.x,p.y,p.width,p.width*ratio);
   if(!p.cluster)continue;
   if(!grouped.has(p.cluster))grouped.set(p.cluster,[]);
   grouped.get(p.cluster).push(entry);
  }
  function add(p,rect){
   const {x,y,w,h}=rect;
   include(x-5,y-30,Math.max(85,w+5),h+30);
   frames.push({p,...rect});
  }
  for(const group of grouped.values()){
   const p=group[0].p;
   add(p,frameBounds(bounds(group),p.frame,p.frame?.[3]?6:16));
  }
  for(const p of empty){
   const [,x,y,w,h]=p.frame;
   add(p,{x,y,w,h});
  }
  const width=right-left+64,height=bottom-top+64;
  const scale=Math.min(2,8192/width,8192/height,Math.sqrt(16777216/(width*height)));
  if(!(scale>0&&Number.isFinite(scale)))throw Error('size');
  return {frames,x:32-left,y:32-top,scale,worldWidth:width,worldHeight:height,
   width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(height*scale))};
 }

 function round(ctx,x,y,w,h,r){
  ctx.beginPath();ctx.roundRect(x,y,w,h,r);
 }
 function group(ctx,{p,x,y,w,h},accent){
  const color=p.frame?.[0]??-1;
  ctx.save();
  ctx.strokeStyle=ctx.fillStyle=color<0?accent:frameHex(color);
  round(ctx,x+.5,y+.5,w-1,h-1,p.frame?.[5]??19);
  ctx.globalAlpha=.07;ctx.fill();
  ctx.globalAlpha=.4;ctx.stroke();
  ctx.restore();
 }
 function label(ctx,{p,x,y,w},font){
  const tag=clusterFrames.get(p.cluster).tag;
  ctx.fillStyle=getComputedStyle(tag).color;
  ctx.font='600 14px '+font;
  const max=clamp(w,80,340),letters=Array.from(tag.textContent);
  let text=letters.join('');
  if(ctx.measureText(text).width>max){
   do{letters.pop();text=letters.join('')+'…';}while(letters.length&&ctx.measureText(text).width>max);
  }
  ctx.fillText(text,x-5,y-17);
 }
 function palette(ctx,p,h){
  const {radius,colors}=stripData(p);
  ctx.save();
  round(ctx,p.x,p.y,p.width,h,h*radius/100);ctx.clip();
  const span=p.width/colors.length;
  // Overpaint the next swatch by one output pixel to prevent hairline seams.
  colors.forEach((value,i)=>{
   ctx.fillStyle=value;
   ctx.fillRect(p.x+i*span,p.y,span+1/ctx.getTransform().a,h);
  });
  ctx.restore();
 }

 // Reuse WebView's actual line breaks, including emoji and long words. The
 // note text node is always 240 CSS px wide before its camera transform.
 function noteLines(text,ctx){
  const node=text.firstChild,lines=[];
  if(!node)return lines;
  const lineHeight=parseFloat(getComputedStyle(text).lineHeight)*text.getBoundingClientRect().width/240;
  // No layout box during an interrupted redraw. Preserve text and guarantee
  // forward progress even if a single glyph is wider than the note.
  if(!(lineHeight>0)){
   for(const part of node.data.split('\n')){
    let line='';
    for(const letter of part){
     if(line&&ctx.measureText(line+letter).width>200){lines.push(line);line='';}
     line+=letter;
    }
    lines.push(line);
   }
   return lines;
  }
  const range=document.createRange();
  let start=0;
  for(const part of node.data.split('\n')){
   const end=start+part.length;
   if(!part)lines.push('');
   while(start<end){
    range.setStart(node,start);
    let low=start+1,high=end;
    while(low<high){
     const mid=Math.ceil((low+high)/2);
     range.setEnd(node,mid);
     if(range.getBoundingClientRect().height>lineHeight*1.35)high=mid-1;
     else low=mid;
    }
    lines.push(node.data.slice(start,low));start=low;
   }
   start++;
  }
  return lines;
 }
 function note(ctx,{p,text,ratio}){
  const css=getComputedStyle(text),h=ratio*240,center=css.textAlign==='center';
  ctx.save();ctx.translate(p.x,p.y);ctx.scale(p.width/240,p.width/240);
  round(ctx,1,1,238,h-2,19);
  ctx.fillStyle=css.backgroundColor;ctx.fill();
  ctx.lineWidth=2;ctx.strokeStyle=css.borderTopColor;ctx.stroke();
  ctx.clip();ctx.fillStyle=css.color;
  ctx.font=css.fontWeight+' '+css.fontSize+' '+css.fontFamily;
  ctx.textAlign=center?'center':'left';
  const step=parseFloat(css.lineHeight);
  noteLines(text,ctx).forEach((line,i)=>ctx.fillText(line,center?120:20,14+(i+.5)*step));
  ctx.restore();
 }

 async function prepare(entries,empty){
  const ids=[...new Set(entries.filter(({p})=>p.asset>0).map(({p})=>libraryId(p)))];
  if(ids.length){
   const sizes=await invoke('export_sizes',{ids});
   const ratios=new Map(ids.map((id,i)=>[id,sizes[i][1]/sizes[i][0]]));
   for(const entry of entries)if(entry.p.asset>0)entry.ratio=ratios.get(libraryId(entry.p));
  }
  return layout(entries,empty);
 }

 async function render(output,entries,plan,progress){
  progress(0);
  output.width=plan.width;output.height=plan.height;
  const ctx=output.getContext('2d',{alpha:false,willReadFrequently:true});
  const theme=getComputedStyle(canvas);
  ctx.fillStyle=theme.backgroundColor;ctx.fillRect(0,0,output.width,output.height);
  ctx.scale(plan.scale,plan.scale);ctx.translate(plan.x,plan.y);
  ctx.textBaseline='middle';ctx.imageSmoothingQuality='high';
  for(const frame of plan.frames)group(ctx,frame,theme.getPropertyValue('--accent'));
  let done=0;
  for(const entry of entries){
   const {p,ratio}=entry,h=p.width*ratio;
   if(p.asset>0){
    // Keep at most one source bitmap decoded, even for very large boards.
    const bytes=await invoke('original',{id:libraryId(p),boardDetail:true});
    progress(done);
    const image=await createImageBitmap(new Blob([bytes]));
    try{progress(done);ctx.drawImage(image,p.x,p.y,p.width,h);}
    finally{image.close();}
   }else if(p.style===128)palette(ctx,p,h);
   else note(ctx,entry);
   progress(++done);
   if(done%16===0){
    await new Promise(resolve=>setTimeout(resolve,0));
    progress(done);
   }
  }
  for(const frame of plan.frames)label(ctx,frame,theme.fontFamily);
 }

 // The chooser and renderer share the same source dimensions and layout.
 let prepared=null;
 function phase(name,text){
  exportDialog.dataset.phase=name;
  q('#exportState').textContent=text;
  const raster=prepared?.plan&&!canvas.hidden;
  q('#rasterHint').hidden=q('#exportSummary').hidden=!raster;
  q('#exportFormats').hidden=!raster||!['ready','failed'].includes(name);
  q('#saveHTML').hidden=!prepared||!['ready','empty','failed'].includes(name);
  q('#exportMeter').hidden=name!=='rendering';
  q('#retryExport').hidden=name!=='failed'||!!prepared;
  q('#stopExport').hidden=!['measuring','rendering','encoding'].includes(name);
  q('#cancelExport').disabled=name==='saving';
 }
 function describe(plan){
  return plan.width+' × '+plan.height+message(' пикс.',' px');
 }

 return async format=>{
  if(pending||gesture||libraryDrag||!board)return;
  const dialog=exportDialog;
  if(!format){
   if(dialog.open&&(dialog.dataset.phase!=='failed'||prepared))return;
   prepared=null;
   dialog.onclose=()=>{if(!dialog.open)prepared=null;};
   dialog.oncancel=e=>{if(dialog.dataset.phase==='saving')e.preventDefault();};
   const entries=canvas.hidden?htmlPresentation.fromBrief():Array.from(cards.values(),({p,ratio,text})=>({p,ratio,text}));
   const empty=boardEmpties();
   const hasItems=entries.length||empty.length;
   if(hasItems)phase('measuring',message('Рассчитываю размер…','Calculating dimensions…'));
   else{
    prepared={entries,plan:null};
    phase('empty',message('Доска пуста. Бриф можно сохранить в HTML.','The board is empty. You can still export the brief to HTML.'));
   }
   if(!dialog.open)dialog.showModal();
   if(!hasItems)return;
   pending=true;
   try{
    const plan=await prepare(entries,empty);
    if(!dialog.open)return;
    prepared={entries,plan};
    q('#exportSize').textContent=describe(plan);
    q('#exportLimit').hidden=plan.scale>=2;
    phase('ready','');
    q(canvas.hidden?'#saveHTML':'#savePNG').focus();
   }catch(error){
    if(!dialog.open)return;
    phase('failed',String(error)==='size'
     ?message('Не удалось определить размер доски.','Could not determine board dimensions.')
     :message('Не удалось прочитать размеры изображений. Проверьте оригиналы.','Could not read image dimensions. Check the originals.'));
    q('#retryExport').focus();
   }finally{pending=false;}
   return;
  }
  if(!dialog.open||!prepared||!['png','pdf','html'].includes(format))return;
  const html=format==='html';
  if(!html&&(!prepared.plan||canvas.hidden))return;
  const {entries,plan}=prepared;
  const output=document.createElement('canvas'),meter=q('#exportMeter');
  const label=format.toUpperCase(),title=message('Экспорт ','Exporting ')+label;
  pending=true;
  let failure=message('Не удалось отрисовать доску. Проверьте оригиналы изображений.','Could not render the board. Check the original images.');
  try{
   let bytes;
   if(html){
    failure=message('Не удалось подготовить HTML. Проверьте изображения брифа и доски.','Could not prepare HTML. Check the brief and board images.');
    phase('rendering',title+'…');q('#stopExport').focus();
    bytes=await htmlPresentation.create(entries,plan,(done,total)=>{
     if(!dialog.open)throw Error('cancelled');
     meter.max=Math.max(1,total);meter.value=done;
     q('#exportState').textContent=title+' · '+done+' / '+total;
    });
    if(!dialog.open)return;
   }else{
    meter.max=Math.max(1,entries.length);meter.value=0;
    phase('rendering',title+'…');q('#stopExport').focus();
    await render(output,entries,plan,n=>{
     if(!dialog.open)throw Error('cancelled');
     if(n===meter.value)return;
     meter.value=n;
     q('#exportState').textContent=title+' · '+n+' / '+entries.length;
    });
    if(!dialog.open)return;
    failure=message('Не удалось подготовить изображение.','Could not encode the image.');
    phase('encoding',message('Подготавливаю файл…','Preparing file…'));
    const mime=format==='png'?'image/png':'image/jpeg';
    const data=await new Promise(resolve=>output.toBlob(resolve,mime,.98));
    if(!dialog.open)return;
    if(!data||data.type!==mime)throw Error('format');
    output.width=0;
    bytes=await data.arrayBuffer();
    if(!dialog.open)return;
   }
   phase('saving',message('Сохранение ','Saving ')+label+'…');
   failure=message('Не удалось сохранить файл. Проверьте папку, расширение и свободное место.','Could not save the file. Check the folder, extension and available disk space.');
   const headers={'x-format':format,'x-name':btoa(String.fromCharCode(...new TextEncoder().encode(html?q('#title').value:boardName(board))))};
   const bytesSize=(bytes.byteLength/1048576).toFixed(2);
   if(await invoke('save_export',bytes,{headers})){
    dialog.close();
    show(label+message(' сохранён',' saved')+' · '+(html?(bytesSize+message(' МБ',' MiB')):describe(plan)),true);
   }else{
    phase('ready',message('Сохранение отменено.','Save cancelled.'));
    q('#save'+label).focus();
   }
  }catch(error){
   if(!dialog.open)return;
   phase('failed',html&&(error?.message==='limit'||String(error)==='size')
    ?message('HTML превышает 64 МБ. Уменьшите изображения или разделите доску. Файл не сохранён.','HTML exceeds 64 MiB. Reduce image sizes or split the board. No file was saved.')
    :String(error)==='path'
    ?message('Выберите папку вне данных Atlas и сохраните расширение .','Choose a folder outside Atlas data and keep the extension .')+format
    :failure);
   q('#save'+label).focus();
  }finally{
   output.width=0;pending=false;
  }
 };
})();
