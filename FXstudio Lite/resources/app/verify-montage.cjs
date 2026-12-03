'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const qa=require('./verify-recovery.cjs'),ffmpeg=require('ffmpeg-static');
const dir=path.resolve(__dirname,'../../../tmp/montage-test'),out=path.resolve(__dirname,'../../docs/ru/screenshots/montage');fs.mkdirSync(dir,{recursive:true});fs.mkdirSync(out,{recursive:true});
function ff(args){return cp.execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-y',...args],{windowsHide:true,maxBuffer:40*1024*1024});}
ff(['-f','lavfi','-i','color=c=red:s=320x180:r=30','-t','2','-c:v','libx264','-pix_fmt','yuv420p',path.join(dir,'red.mp4')]);
ff(['-f','lavfi','-i','color=c=lime:s=320x180','-frames:v','1',path.join(dir,'green.png')]);
ff(['-f','lavfi','-i','sine=frequency=600:sample_rate=48000','-t','1.5',path.join(dir,'tone.wav')]);
let c;const checks=[];
const launch=()=>qa.launch(process.argv[2]?{executable:path.resolve(process.argv[2]),packaged:true}:{});
async function shot(name){await qa.wait(600);const image=await c.call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(image.data,'base64'));}
async function field(label,value){await c.evaluate(`(()=>{const e=document.querySelector('input[aria-label=${JSON.stringify(label)}]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);}
(async()=>{try{
 await launch();c=qa.connection();await c.call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await c.evaluate(`localStorage.removeItem('voxelmotion.montage.v1')`);await c.call('Page.reload',{ignoreCache:true});await qa.wait(2000);await c.evaluate(`while(BFX.ui.stack.length)BFX.ui.stack.at(-1).close();document.querySelector('[data-t=montage]').click()`);
 await c.evaluate(`BFX.montage.ready`);await shot('01-empty-editor');
 await c.call('Page.setInterceptFileChooserDialog',{enabled:true});await c.evaluate(`document.querySelector('[aria-label="Импорт материалов"]').click()`);
 const input=await c.call('Runtime.evaluate',{expression:`document.querySelector('[aria-label="Импорт материалов"]')`});
 await c.call('DOM.setFileInputFiles',{objectId:input.result.objectId,files:['red.mp4','green.png','tone.wav'].map(f=>path.join(dir,f))});
 await qa.until(`BFX.montage.assets.length===3`,'Imported three files');
 await c.evaluate(`(()=>{const m=BFX.montage;for(const a of m.assets)m.add(a.id);m.select(m.project.clips[1].id)})()`);await field('Длительность, с',1);
 await c.evaluate(`BFX.montage.select(BFX.montage.project.clips[0].id);BFX.montage.seek(1);BFX.montage.split()`);
 assert.equal(await c.evaluate(`BFX.montage.project.clips.length`),3);checks.push('Import actual MP4, PNG and WAV through the file chooser; trim and split clips');
 await c.evaluate(`BFX.montage.remove()`);assert.equal(await c.evaluate(`BFX.montage.project.clips.length`),2);
 await c.evaluate(`document.querySelector('.mt-timeline-tools button').click()`);assert.equal(await c.evaluate(`BFX.montage.project.clips.length`),3);
 checks.push('Delete clip and undo restore the timeline');
 await c.evaluate(`BFX.montage.select(BFX.montage.project.audio[0].id)`);await field('Начало на таймлайне, с',.4);await field('Громкость, %',40);
 await c.evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Добавить текст');b.click()})()`);await field('Текст','Первый монтаж');await field('Начало, с',0);
 await c.evaluate(`BFX.montage.seek(.5)`);await qa.wait(350);await shot('02-timeline');
 assert.equal(await c.evaluate(`BFX.montage.project.texts[0].text`),'Первый монтаж');
 checks.push('Music offset and volume, and editable text overlay');
 const blob=await c.evaluate(`(async()=>{const blob=await BFX.montage.exportMovie('mp4');const buffer=await blob.arrayBuffer();let text='';for(const byte of new Uint8Array(buffer))text+=String.fromCharCode(byte);return btoa(text);})()`);
 const file=path.join(dir,'export.mp4');fs.writeFileSync(file,Buffer.from(blob,'base64'));
 const pixels=t=>ff(['-ss',String(t),'-i',file,'-frames:v','1','-vf','scale=1:1','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
 const red=pixels(.4),green=pixels(2.5);assert(red[0]>red[1]*2,JSON.stringify([...red]));assert(green[1]>green[0]*2,JSON.stringify([...green]));
 const pcm=ff(['-i',file,'-vn','-ac','1','-ar','48000','-f','f32le','pipe:1']);const length=pcm.length/4/48000;assert(length>2.8&&length<3.3,'Duration: '+length);
 function rms(start,end){let n=0,sum=0;for(let i=Math.round(start*48000);i<Math.min(pcm.length/4,end*48000);i++){sum+=pcm.readFloatLE(i*4)**2;n++;}return Math.sqrt(sum/n);}
 assert(rms(.65,1)>.01);assert(rms(.03,.25)<.005);
 checks.push('Real MP4 export decodes with consecutive red video and green image, timed audible music and correct duration');
 await c.evaluate(`while(BFX.ui.stack.length)BFX.ui.stack.at(-1).close();BFX.montage.save()`);
 const cancelResult=await c.evaluate(`(async()=>{const done=BFX.montage.exportMovie('webm');setTimeout(()=>{const panel=BFX.ui.stack.at(-1);[...panel.body.querySelectorAll('button')].find(b=>b.textContent.trim()==='Отменить').click()},250);return (await done)===undefined})()`);
 assert(cancelResult);checks.push('Cancelling an active export stops rendering without producing a file');
 const saved=await c.evaluate(`JSON.stringify(BFX.montage.project)`);await qa.stop();await launch();c=qa.connection();await c.evaluate(`BFX.ui.go('montage');BFX.montage.ready`);
 assert.equal(await c.evaluate(`JSON.stringify(BFX.montage.project)`),saved);assert.equal(await c.evaluate(`BFX.montage.assets.length`),3);checks.push('Montage and media survive restart');
 for(const width of [1440,1024,760]){await c.call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});await qa.wait(200);assert(await c.evaluate(`document.documentElement.scrollWidth<=innerWidth`));}
 await shot('03-compact-editor');checks.push('Responsive editor at three widths');
 await c.evaluate(`BFX.ui.go('fx')`);assert(await c.evaluate(`!!document.querySelector('.fx-library-tile')`));checks.push('Effect catalog remains available separately');
 assert.deepEqual(qa.rendererErrors,[]);console.log(JSON.stringify({checks,bytes:fs.statSync(file).size,duration:length,rendererErrors:[],screenshots:out},null,2));
}finally{await qa.stop();}})().catch(e=>{console.error(e);process.exitCode=1;});
