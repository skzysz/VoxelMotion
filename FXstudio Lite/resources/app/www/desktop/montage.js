/* Experimental montage workspace. Media stays in IndexedDB; projects contain references. */
(()=>{
 'use strict';
 const UI=BFX.ui,h=UI.h,KEY='voxelmotion.montage.v1',uid=()=>crypto.randomUUID();
 const fresh=()=>({version:1,name:'Новый монтаж',ratio:'16:9',clips:[],audio:[],texts:[]});
 let project=fresh(),assets=[],selected=null,time=0,playing=false,exporting=false,cancelled=false,zoom=66,view,raf,epoch=0,context,destination,notice;
 const elements=new Map(),urls=new Map(),undo=[],redo=[];
 let canvas,ctx,library,tracks,inspector,clock,playButton,status,projectName,exportButton,range,jobId;
 const duration=()=>project.clips.reduce((n,c)=>n+c.out-c.in,0);
 const all=()=>[...project.clips,...project.audio,...project.texts];
 const asset=id=>assets.find(a=>a.id===id);
 const fmt=t=>`${Math.floor(t/60).toString().padStart(2,'0')}:${(t%60).toFixed(2).padStart(5,'0')}`;
 function message(text){if(status)status.textContent=text;}
 function save(){try{localStorage.setItem(KEY,JSON.stringify({project,assets:assets.map(({blob,...a})=>a)}));message('Черновик сохранён на этом компьютере');return true;}catch{message('Не удалось сохранить черновик: недостаточно места');return false;}}
 function checkpoint(){undo.push(JSON.stringify(project));if(undo.length>60)undo.shift();redo.length=0;}
 function edit(fn){if(exporting)return;pause();checkpoint();fn();time=Math.min(time,duration());save();refresh();}
 function history(from,to){if(!from.length||exporting)return;pause();to.push(JSON.stringify(project));project=JSON.parse(from.pop());selected=null;time=Math.min(time,duration());save();refresh();}
 function media(clip){
  if(elements.has(clip.id))return elements.get(clip.id);
  const a=asset(clip.asset);if(!a)return null;
  const el=document.createElement(a.kind==='image'?'img':a.kind==='audio'?'audio':'video');el.src=urls.get(a.id);el.preload='auto';el.playsInline=true;
  const entry={el,gain:null};elements.set(clip.id,entry);el.addEventListener(a.kind==='image'?'load':'loadeddata',()=>{if(!playing)paint();});return entry;
 }
 function soundGraph(entry){
  if(!context){context=new AudioContext();destination=context.createMediaStreamDestination();}
  if(!entry.gain){const source=context.createMediaElementSource(entry.el),gain=context.createGain();source.connect(gain);gain.connect(context.destination);gain.connect(destination);entry.gain=gain;}
 }
 function positions(){let start=0;return project.clips.map(c=>{const p={clip:c,start,end:start+c.out-c.in};start=p.end;return p;});}
 function paint(){
  if(!canvas)return;
  const [w,h]=project.ratio==='9:16'?[720,1280]:project.ratio==='1:1'?[720,720]:[1280,720];
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  ctx.fillStyle='#101216';ctx.fillRect(0,0,w,h);
  const active=positions().find(p=>time>=p.start&&time<p.end),audible=new Map();
  if(active){const c=active.clip,a=asset(c.asset),entry=media(c);if(entry){
    const el=entry.el;if(a.kind!=='image')audible.set(c.id,{entry,position:c.in+time-active.start,volume:c.volume});
    if((a.kind==='image'&&el.complete)||(a.kind==='video'&&el.readyState>=2)){
      const iw=el.videoWidth||el.naturalWidth,ih=el.videoHeight||el.naturalHeight,scale=Math.min(w/iw,h/ih);
      if(iw&&ih)ctx.drawImage(el,(w-iw*scale)/2,(h-ih*scale)/2,iw*scale,ih*scale);
    }
  }}
  for(const c of project.audio)if(time>=c.start&&time<c.start+c.out-c.in){const entry=media(c);if(entry)audible.set(c.id,{entry,position:c.in+time-c.start,volume:c.volume});}
  for(const [id,entry]of elements){const a=audible.get(id),el=entry.el;if(el.tagName==='IMG')continue;
    if(a){if(Math.abs(el.currentTime-a.position)>.18){try{el.currentTime=a.position;}catch{}}
      if(entry.gain)entry.gain.gain.value=a.volume;
      if(playing&&el.paused)el.play().catch(()=>{if(!notice){notice=true;UI.toast('Не удалось воспроизвести один из файлов. Проверьте его формат.');}});
      if(!playing&&!el.paused)el.pause();
    }else if(!el.paused)el.pause();
  }
  for(const c of project.texts)if(time>=c.start&&time<c.start+c.duration){
    ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=`600 ${c.size*w/1280}px "Segoe UI",sans-serif`;ctx.lineWidth=5*w/1280;ctx.strokeStyle='#000';ctx.fillStyle=c.color;
    c.text.split('\n').slice(0,5).forEach((line,i,lines)=>{const y=h*.78+(i-(lines.length-1)/2)*c.size*w/1280*1.3;ctx.strokeText(line,w/2,y,w*.9);ctx.fillText(line,w/2,y,w*.9);});ctx.restore();
  }
  clock.textContent=fmt(time)+' / '+fmt(duration());range.max=String(Math.max(.01,duration()));range.value=String(time);
  tracks?.querySelectorAll('.mt-playhead').forEach(p=>p.style.left=(time*zoom)+'px');
 }
 function pause(){playing=false;cancelAnimationFrame(raf);for(const {el}of elements.values())el.pause?.();if(playButton)playButton.textContent='Воспроизвести';}
 async function play(){
  if(!duration())return;if(playing){pause();return;}
  for(const c of [...project.clips,...project.audio]){const a=asset(c.asset),entry=media(c);if(entry&&a?.kind!=='image')soundGraph(entry);}
  if(context)await context.resume();if(time>=duration()-.01)time=0;playing=true;epoch=performance.now()-time*1000;playButton.textContent='Пауза';
  function tick(){if(!playing)return;time=(performance.now()-epoch)/1000;if(time>=duration()){time=duration();pause();paint();return;}paint();raf=requestAnimationFrame(tick);}tick();
 }
 function seek(value){if(exporting)return;pause();time=Math.max(0,Math.min(duration(),Number(value)));paint();setTimeout(paint,90);}
 async function importFiles(files){
  if(exporting)return;let added=0;
  for(const file of files){try{
    if(file.size>100*1024*1024)throw Error('Размер файла превышает 100 МБ');
    if(assets.reduce((n,a)=>n+a.size,0)+file.size>500*1024*1024)throw Error('Лимит медиатеки — 500 МБ');
    const kind=file.type.startsWith('video/')?'video':file.type.startsWith('audio/')?'audio':file.type.startsWith('image/')?'image':null;if(!kind)throw Error('Нужны видео, изображения или аудио');
    const id=uid(),url=URL.createObjectURL(file),el=document.createElement(kind==='image'?'img':kind==='video'?'video':'audio');
    let length=5;
    try{await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Не удалось прочитать медиафайл')),12000);el[kind==='image'?'onload':'onloadedmetadata']=()=>{clearTimeout(timer);resolve();};el.onerror=()=>{clearTimeout(timer);reject(Error('Формат файла не поддерживается'));};el.src=url;});if(kind!=='image'){length=el.duration;if(!Number.isFinite(length)||length<=0)throw Error('Не удалось определить длительность файла');}
      const a={id,name:file.name,kind,duration:length,size:file.size,type:file.type};if(await BFX.db.set('kv','montage-media:'+id,{blob:file})!==true)throw Error('Не удалось сохранить материал на диске');assets.push(a);urls.set(id,url);added++;
    }catch(e){URL.revokeObjectURL(url);throw e;}finally{el.removeAttribute('src');el.load?.();}
  }catch(e){UI.toast(file.name+': '+e.message,5000);}}
  if(added){save();renderLibrary();}return added;
 }
 function add(id){const a=asset(id);if(!a||exporting)return;edit(()=>{const c={id:uid(),asset:id,in:0,out:a.duration,volume:1};if(a.kind==='audio'){c.start=time;project.audio.push(c);}else project.clips.push(c);selected=c.id;});}
 function split(){const p=positions().find(p=>p.clip.id===selected);if(!p){UI.toast('Выберите видеоклип');return;}const offset=time-p.start;if(offset<.05||offset>p.end-p.start-.05){UI.toast('Переместите курсор внутрь выбранного клипа');return;}edit(()=>{const c=p.clip,index=project.clips.indexOf(c),cut=c.in+offset;project.clips.splice(index+1,0,{...c,id:uid(),in:cut});c.out=cut;});}
 function remove(){if(!selected)return;edit(()=>{for(const key of ['clips','audio','texts'])project[key]=project[key].filter(c=>c.id!==selected);selected=null;});}
 function move(delta){const i=project.clips.findIndex(c=>c.id===selected);if(i<0||i+delta<0||i+delta>=project.clips.length)return;edit(()=>{const [c]=project.clips.splice(i,1);project.clips.splice(i+delta,0,c);});}
 function text(){edit(()=>{const c={id:uid(),text:'Ваш текст',start:time,duration:Math.min(3,Math.max(1,duration()-time)),size:54,color:'#ffffff'};project.texts.push(c);selected=c.id;});}
 function renderLibrary(){
  library.replaceChildren(...assets.map(a=>h('button',{class:'mt-asset',type:'button',title:'Добавить на таймлайн: '+a.name,onclick:()=>add(a.id),draggable:true,ondragstart:e=>e.dataTransfer.setData('text/plain',a.id)},
    a.kind==='image'?h('img',{src:urls.get(a.id),alt:''}):UI.ic(a.kind==='audio'?'music':'play'),h('b',null,a.name),h('small',null,(a.kind==='image'?'Изображение':fmt(a.duration))+' · '+Math.round(a.size/1024)+' КБ'))));
  if(!assets.length)library.append(h('div',{class:'mt-empty'},UI.ic('folder'),h('b',null,'Ваши материалы'),h('p',null,'Импортируйте видео, картинки или музыку. Нажмите на файл, чтобы добавить его на таймлайн.')));
 }
 function renderTimeline(){
  const width=Math.max(800,(duration()+5)*zoom),ruler=h('div',{class:'mt-ruler',style:{width:width+'px'},onclick:e=>seek((e.clientX-e.currentTarget.getBoundingClientRect().left)/zoom)});
  const step=zoom<40?5:zoom<80?2:1;for(let t=0;t<width/zoom;t+=step)ruler.append(h('span',{style:{left:(t*zoom)+'px'}},fmt(t)));
  const rows=[['Видео',positions().map(p=>({...p.clip,start:p.start})),false],['Аудио',project.audio,true],['Текст',project.texts,false]];
  const content=h('div',{class:'mt-track-content',style:{width:width+'px'}},ruler);
  for(const [label,clips,audio]of rows){const row=h('div',{class:'mt-track','aria-label':label,style:{width:width+'px'}});
    for(const c of clips){const a=asset(c.asset),length=c.duration??c.out-c.in;const b=h('button',{class:'mt-clip'+(audio?' audio':'')+(c.text?' text':'')+(selected===c.id?' selected':''),'data-clip':c.id,style:{left:c.start*zoom+'px',width:Math.max(12,length*zoom)+'px'},title:(a?.name||c.text)+' · '+fmt(length),onclick:e=>{e.stopPropagation();selected=c.id;renderTimeline();renderInspector();}},h('span',null,a?.name||c.text),h('small',null,fmt(length)));
      b.draggable=true;b.ondragstart=e=>e.dataTransfer.setData('application/x-voxelmotion-clip',c.id);
      row.append(b);
    }
    row.onclick=e=>{if(e.target===row)seek((e.clientX-row.getBoundingClientRect().left)/zoom);};
    row.ondragover=e=>{if(e.dataTransfer.types.includes('application/x-voxelmotion-clip'))e.preventDefault();};
    row.ondrop=e=>{const id=e.dataTransfer.getData('application/x-voxelmotion-clip');if(!id)return;e.preventDefault();e.stopPropagation();const clip=all().find(c=>c.id===id);if(!clip)return;const at=Math.max(0,(e.clientX-row.getBoundingClientRect().left)/zoom);
      if(label==='Видео'&&project.clips.includes(clip)){const target=positions().find(p=>at<p.end)?.clip;edit(()=>{const index=project.clips.indexOf(clip);project.clips.splice(index,1);const next=target&&target!==clip?project.clips.indexOf(target):index;project.clips.splice(Math.max(0,next<0?project.clips.length:next),0,clip);});}
      else if(label==='Аудио'&&project.audio.includes(clip)||label==='Текст'&&project.texts.includes(clip))edit(()=>clip.start=Math.min(600,at));};content.append(row);
  }
  content.append(h('div',{class:'mt-playhead',style:{left:time*zoom+'px'}}));tracks.replaceChildren(content);
 }
 function field(label,value,onchange,{min=0,max=600,step=.01,type='number'}={}){
  const input=h('input',{class:'inp',type,value,min,max,step,'aria-label':label,onchange:()=>onchange(input.value)});return h('label',{class:'mt-field'},h('span',null,label),input);
 }
 function renderInspector(){
  const c=all().find(c=>c.id===selected),a=c&&asset(c.asset);
  inspector.replaceChildren(h('div',{class:'vm-panel-caption'},'Параметры клипа'));
  if(!c){inspector.append(h('p',{class:'mt-inspector-hint'},'Выберите клип на таймлайне. Здесь можно обрезать начало и конец, изменить громкость или текст.'));return;}
  const body=h('div',{class:'mt-inspector-body'},h('b',null,a?.name||'Текст'));
  const number=(label,value,update,opts)=>body.append(field(label,value,v=>{const n=Number(v);if(!Number.isFinite(n))return;edit(()=>update(n));},opts));
  if(c.text!==undefined){body.append(field('Текст',c.text,v=>edit(()=>c.text=v.slice(0,500)),{type:'text'}));number('Начало, с',c.start,n=>c.start=Math.max(0,n));number('Длительность, с',c.duration,n=>c.duration=Math.max(.1,Math.min(600,n)));number('Размер текста',c.size,n=>c.size=Math.max(16,Math.min(180,n)),{min:16,max:180,step:1});body.append(field('Цвет текста',c.color,v=>edit(()=>c.color=v),{type:'color'}));}
  else{
    if(project.audio.includes(c))number('Начало на таймлайне, с',c.start,n=>c.start=Math.max(0,Math.min(600,n)));
    if(a?.kind==='image')number('Длительность, с',c.out-c.in,n=>{c.in=0;c.out=Math.max(.1,Math.min(600,n));});
    else{number('Обрезать начало, с',c.in,n=>c.in=Math.max(0,Math.min(c.out-.05,n)),{max:a?.duration||600});number('Конец исходника, с',c.out,n=>c.out=Math.max(c.in+.05,Math.min(a?.duration||600,n)),{max:a?.duration||600});number('Громкость, %',Math.round(c.volume*100),n=>c.volume=Math.max(0,Math.min(2,n/100)),{max:200,step:1});}
    body.append(h('div',{class:'mt-inspector-hint'},'Обрезка сохраняет исходный файл. Видеоклипы идут последовательно, без промежутков.'));
  }
  body.append(UI.btn('Удалить клип',remove,'danger wide','trash'));inspector.append(body);
 }
 function refresh(){if(!view)return;for(const [id,entry]of elements)if(!all().some(c=>c.id===id)){entry.el.pause?.();entry.gain?.disconnect();entry.el.removeAttribute('src');entry.el.load?.();elements.delete(id);}projectName.value=project.name;renderTimeline();renderInspector();renderLibrary();paint();setTimeout(paint,120);}
 function download(blob,name){const url=URL.createObjectURL(blob),a=h('a',{href:url,download:name});a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
 async function exportMovie(format='mp4'){
  if(exporting||!duration())return;if(duration()>600){UI.toast('Первая версия поддерживает экспорт до 10 минут.');return;}
  const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(m=>MediaRecorder.isTypeSupported(m));if(!mime){UI.toast('Запись WebM недоступна на этом компьютере');return;}
  exporting=true;cancelled=false;jobId=uid();pause();time=0;
  const panel=UI.sheet({title:'Экспорт монтажа',cls:'mt-export',modal:true,onClose:()=>{if(exporting){cancelled=true;pause();window.FXDesktopAPI.cancelMontage(jobId);}}}),progress=h('progress',{max:100,value:0}),label=h('p',null,'Подготовка видео…');
  const cancel=UI.btn('Отменить',()=>{cancelled=true;pause();window.FXDesktopAPI.cancelMontage(jobId);},'ghost wide');panel.body.append(label,progress,h('p',{class:'f-hint'},'Рендер выполняется в реальном времени. Оставьте приложение открытым.'),cancel);
  let stream,recorder,poll;const parts=[];
  try{
    await window.FXDesktopAPI.exportActive(true);
    for(const c of [...project.clips,...project.audio]){const entry=media(c);if(entry&&asset(c.asset)?.kind!=='image')soundGraph(entry);}
    paint();await new Promise(r=>setTimeout(r,200));
    stream=canvas.captureStream(30);if(destination)destination.stream.getAudioTracks().forEach(t=>stream.addTrack(t.clone()));
    recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:6000000});
    const stopped=new Promise((resolve,reject)=>{recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};recorder.onstop=resolve;recorder.onerror=e=>reject(Error(e.error?.message||'Ошибка записи видео'));});
    recorder.start(500);await play();label.textContent='Рендер видео…';
    await new Promise(resolve=>{poll=setInterval(()=>{progress.value=Math.min(90,time/duration()*90);label.textContent='Рендер: '+fmt(time)+' / '+fmt(duration());if(cancelled||!playing){clearInterval(poll);resolve();}},50);});
    recorder.stop();await stopped;if(cancelled)return;
    let blob=new Blob(parts,{type:'video/webm'});
    if(blob.size>512*1024*1024)throw Error('Результат превышает 512 МБ. Уменьшите длительность.');
    if(format==='mp4'){label.textContent='Подготовка MP4…';progress.value=95;const result=await window.FXDesktopAPI.encodeMontage({id:jobId,bytes:new Uint8Array(await blob.arrayBuffer())});if(result.cancelled||cancelled)return;blob=new Blob([result.bytes],{type:result.mime});}
    const name=project.name.replace(/[^\p{L}\p{N}_ -]/gu,'').trim()||'Монтаж';download(blob,name+'.'+format);progress.value=100;label.textContent='Готово — файл передан на сохранение';cancel.textContent='Закрыть';cancel.onclick=()=>panel.close();
    return blob;
  }catch(error){UI.toast('Экспорт: '+error.message,6000);panel.close();throw error;}
  finally{clearInterval(poll);if(recorder?.state==='recording')recorder.stop();stream?.getTracks().forEach(t=>t.stop());pause();exporting=false;await window.FXDesktopAPI.exportActive(false).catch(()=>{});if(cancelled)panel.close();paint();}
 }
 async function restore(){
  try{const data=JSON.parse(localStorage.getItem(KEY));if(data?.project?.version===1&&Array.isArray(data.project.clips)&&Array.isArray(data.assets)){project=data.project;for(const a of data.assets){const saved=await BFX.db.get('kv','montage-media:'+a.id);if(saved?.blob){assets.push(a);urls.set(a.id,URL.createObjectURL(saved.blob));}else message('Часть материалов недоступна');}}}catch(error){message('Не удалось восстановить монтаж: '+error.message);}
 }
 const ready=restore();
 UI.views.montage=function(root){
  view=root;view.classList.add('mt-workspace');
  const file=h('input',{type:'file',multiple:true,accept:'video/*,audio/*,image/*',hidden:true,'aria-label':'Импорт материалов',onchange:async()=>{await importFiles([...file.files]);file.value='';}});
  projectName=h('input',{class:'mt-project-name',value:project.name,'aria-label':'Название монтажа',onchange:()=>{project.name=projectName.value.trim().slice(0,100)||'Новый монтаж';save();}});
  const ratio=h('select',{class:'inp','aria-label':'Формат монтажа',onchange:()=>edit(()=>project.ratio=ratio.value)},...['16:9','9:16','1:1'].map(r=>h('option',{value:r},r)));
  exportButton=UI.btn('Экспорт',()=>UI.menu([{label:'MP4 · H.264 + AAC',icon:'export',on:()=>exportMovie('mp4').catch(()=>{})},{label:'WebM · VP9 + Opus',icon:'export',on:()=>exportMovie('webm').catch(()=>{})}],'Экспорт монтажа'),'primary sm','export');
  const header=h('div',{class:'mt-header'},h('span',{class:'mt-beta'},'MONTAGE · BETA'),projectName,h('div',{class:'grow'}),ratio,UI.btn('Сохранить',()=>save(),'ghost sm','save'),exportButton);
  library=h('div',{class:'mt-library'});const bin=h('aside',{class:'mt-bin'},h('div',{class:'vm-panel-caption'},'Материалы проекта'),h('div',{class:'mt-bin-actions'},UI.btn('Импорт файлов',()=>file.click(),'primary wide','plus'),UI.btn('Добавить текст',text,'ghost wide','edit')),library);
  canvas=h('canvas',{'aria-label':'Предпросмотр монтажа'});ctx=canvas.getContext('2d',{alpha:false});
  playButton=UI.btn('Воспроизвести',()=>play().catch(e=>UI.toast(e.message)),'ghost sm');clock=h('span',{class:'mt-time'},'00:00.00');range=h('input',{type:'range',min:0,max:1,step:.01,value:0,'aria-label':'Позиция монтажа',oninput:()=>seek(range.value)});
  const monitor=h('section',{class:'mt-monitor'},h('div',{class:'vm-panel-caption'},'Проигрыватель'),h('div',{class:'mt-canvas-wrap'},canvas),h('div',{class:'mt-monitor-controls'},playButton,range,clock));
  inspector=h('aside',{class:'mt-inspector','aria-label':'Параметры монтажа'});
  tracks=h('div',{class:'mt-tracks',ondragover:e=>{e.preventDefault();},ondrop:e=>{e.preventDefault();add(e.dataTransfer.getData('text/plain'));}});
  const zoomInput=h('input',{type:'range',min:24,max:160,value:zoom,'aria-label':'Масштаб таймлайна',oninput:()=>{zoom=Number(zoomInput.value);renderTimeline();}});
  const timeline=h('section',{class:'mt-timeline'},h('div',{class:'mt-timeline-tools'},h('b',null,'Таймлайн'),UI.btn('Отменить',()=>history(undo,redo),'ghost sm','reset'),UI.btn('Повторить',()=>history(redo,undo),'ghost sm'),UI.btn('Разделить',split,'ghost sm'),UI.btn('Удалить',remove,'ghost sm','trash'),UI.btn('Раньше',()=>move(-1),'ghost sm','back'),UI.btn('Позже',()=>move(1),'ghost sm'),h('div',{class:'grow'}),h('span',null,'Масштаб'),zoomInput),h('div',{class:'mt-timeline-body'},h('div',{class:'mt-track-labels'},h('span',null,'Время'),h('span',null,'V1 · Видео'),h('span',null,'A1 · Аудио'),h('span',null,'T1 · Текст')),tracks));
  status=h('div',{class:'mt-status',role:'status'},'Видео, музыка и текст · экспериментальная версия');
  root.append(file,header,h('div',{class:'mt-top'},bin,monitor,inspector),timeline,status);
  view._hide=()=>{if(!exporting)pause();};view._show=()=>{ratio.value=project.ratio;paint();};
  root.addEventListener('keydown',e=>{if(e.target.matches('input,textarea,select')||UI.stack.length||exporting)return;if(e.code==='Space'){e.preventDefault();e.stopPropagation();play();}if(e.code==='Delete'){e.preventDefault();remove();}if((e.ctrlKey||e.metaKey)&&e.code==='KeyZ'){e.preventDefault();e.stopPropagation();e.shiftKey?history(redo,undo):history(undo,redo);}});
  ready.then(()=>{ratio.value=project.ratio;refresh();});
 };
 function mount(){const nav=document.querySelector('#app.ready>.tabbar');if(nav&&!nav.querySelector('[data-t=montage]')){const b=h('button',{class:'tab','data-t':'montage',title:'Монтаж',onclick:()=>UI.go('montage')},UI.ic('play'),h('span',null,'Монтаж'));nav.querySelector('[data-t=fx]')?.after(b);}}
 const originalMount=UI.mount;UI.mount=function(...args){const result=originalMount.apply(this,args);mount();return result;};
 const go=UI.go;UI.go=function(...args){if(exporting){UI.toast('Дождитесь экспорта или отмените его.');return;}const result=go.apply(this,args);if(args[0]==='montage'){const title=document.querySelector('.pc-page-title');if(title)title.textContent='Монтаж';}return result;};mount();
 window.addEventListener('beforeunload',()=>{if(view)save();for(const url of urls.values())URL.revokeObjectURL(url);});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&!exporting)pause();});
 BFX.montage={ready,importFiles,add,split,remove,seek,play,pause,exportMovie,save,get project(){return project;},get assets(){return assets;},get time(){return time;},select(id){selected=id;renderTimeline();renderInspector();}};
})();
