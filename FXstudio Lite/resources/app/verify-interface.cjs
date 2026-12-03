'use strict';
// Uses only the shared, isolated QA profile; never attaches to the user's app.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const qa=require('./verify-recovery.cjs');
const out=path.resolve(__dirname,'../../docs/ru/screenshots/workbench');
let c;const checks=[];
async function resize(width,height=900){await c.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await qa.wait(250);}
async function shot(name){await qa.wait(550);const s=await c.call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(s.data,'base64'));}
async function close(){await c.evaluate(`while(BFX.ui.stack.length)BFX.ui.stack.at(-1).close()`);await qa.wait(400);}
(async()=>{fs.mkdirSync(out,{recursive:true});try{
 await qa.launch();c=qa.connection();await resize(1440);
 await c.evaluate(`BFX.ui.go('fx');document.querySelector('[data-library-tab="all"]').click();document.querySelector('[aria-label="Показать карточки"]').click();`);await qa.wait(1200);
 assert(await c.evaluate(`document.querySelectorAll('.vm-catalog-workspace').length===1&&document.querySelector('.vm-catalog-inspector h2').textContent.length>0`));
 await c.evaluate(`document.querySelector('.fx-library-tile[data-effect-id="new59_quill"] .card').focus()`);
 assert.equal(await c.evaluate(`document.querySelector('.vm-catalog-inspector h2').textContent`),'Запись пером');
 checks.push('Keyboard focus updates the effect inspector without opening an editor');
 await c.evaluate(`document.querySelector('.fx-library-tile .card').focus();document.querySelector('.fxlist').scrollTop=0`);
 await shot('01-library');
 await c.evaluate(`document.querySelector('[aria-label="Показать список"]').click()`);
 assert.equal(await c.evaluate(`document.querySelector('.vm-catalog-workspace').dataset.layout`),'list');
 await shot('02-list');await c.call('Page.reload',{ignoreCache:true});await qa.wait(2200);await close();
 assert.equal(await c.evaluate(`document.querySelector('.vm-catalog-workspace').dataset.layout`),'list');
 checks.push('Grid/list preference survives reload');
 await c.evaluate(`{document.querySelector('[aria-label="Показать карточки"]').click();const s=document.querySelector('[data-v=fx] input.search');s.value='zzzz_nonexistent_12345';s.dispatchEvent(new Event('input',{bubbles:true}));}`);await qa.wait(500);
 assert.equal(await c.evaluate(`document.querySelectorAll('.fx-library-tile').length`),0);
 assert.equal(await c.evaluate(`document.querySelectorAll('.vm-catalog-inspector h2').length`),0);
 checks.push('Empty search clears the inspector');
 await c.evaluate(`{const s=document.querySelector('[data-v=fx] input.search');s.value='';s.dispatchEvent(new Event('input',{bubbles:true}));}`);await qa.wait(350);
 for(const width of [1440,1024,900,760,600]){
  await resize(width);
  const state=await c.evaluate(`(()=>{const b=document.querySelector('.fx-update-button'),r=b.getBoundingClientRect(),list=document.querySelector('.fxlist').getBoundingClientRect(),v=document.querySelector('[data-v=fx]').getBoundingClientRect();return {width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,updateFits:r.left>=0&&r.right<=innerWidth,rowsFit:list.bottom<=v.bottom&&list.height>100};})()`);
  assert(!state.overflow&&state.updateFits&&state.rowsFit,JSON.stringify(state));
 }
 checks.push('Library and update button fit at 1440, 1024, 900, 760 and 600 pixels');
 await resize(760);await shot('03-compact');await resize(1440);
 await c.evaluate(`BFX.ui.openFx('new59_quill')`);await qa.wait(700);
 await c.evaluate(`BFX.ui.stack.at(-1)._historyPreview.pl.pause()`);
 for(const width of [1440,1024,760]){
  await resize(width);
  const buttons=await c.evaluate(`(()=>{const root=BFX.ui.stack.at(-1).body,scene=root.querySelector('.fx-global-scene-controls>.ed-scene'),duration=root.querySelector('.fx-global-scene-controls>.ed-time-button'),sound=root.querySelector('.fx-sound-entry'),a=scene.getBoundingClientRect(),b=duration.getBoundingClientRect(),s=sound.getBoundingClientRect();return {scene:a.height,duration:b.height,sound:s.height,radius:getComputedStyle(scene).borderRadius,overlap:a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom,soundFits:s.right<=innerWidth};})()`);
  assert.equal(buttons.scene,48);assert.equal(buttons.duration,48);assert.equal(buttons.sound,34);assert.equal(buttons.radius,'3px');assert(!buttons.overlap&&buttons.soundFits,JSON.stringify(buttons));
 }
 await resize(1440);
 checks.push('Scene, duration and sound buttons have consistent sizes and do not overlap at three window widths');
 const editor=await c.evaluate(`(()=>{const s=BFX.ui.stack.at(-1),frame=s.body.querySelector('.pv-stage').getBoundingClientRect(),controls=s.body.querySelector('.transport').getBoundingClientRect(),side=s.body.querySelector('.fx-side');return {preview:frame.width>60&&frame.height>60,overlap:frame.bottom>controls.top+2,params:!!side&&getComputedStyle(side,'::before').content.includes('Параметры')};})()`);
 assert(editor.preview&&!editor.overlap&&editor.params,JSON.stringify(editor));
 await shot('04-effect-workspace');checks.push('Effect preview, transport and parameter panel stay visible without overlap');
 await c.evaluate(`BFX.ui.stack.at(-1).head.querySelector('.fx-effect-sound').click()`);await qa.wait(550);
 assert(await c.evaluate(`!!document.querySelector('.fx-sound-choices')`));await shot('05-sounds');await close();
 await c.evaluate(`BFX.updates.open();BFX.updates.open()`);await qa.wait(350);
 assert.equal(await c.evaluate(`document.querySelectorAll('.fx-updates-sheet').length`),1);await shot('06-updates');
 checks.push('Sound library and updates remain accessible');
 await close();
 for(const tab of ['tpl','fox','assets','projects','history']){
  await c.evaluate(`BFX.ui.go(${JSON.stringify(tab)})`);await qa.wait(450);
  assert(await c.evaluate(`BFX.ui.tab===${JSON.stringify(tab)}&&document.documentElement.scrollWidth<=innerWidth`),'Navigation: '+tab);
  if(tab==='tpl')await shot('07-templates');
 }
 await c.evaluate(`BFX.ui.settings()`);await qa.wait(450);await shot('08-settings');
 checks.push('Templates, skins, assets, projects, history and settings stay accessible');
 await close();await c.evaluate(`BFX.ui.go('fx');document.body.dataset.palette='violet'`);
 const alternate=await c.evaluate(`getComputedStyle(document.querySelector('.vm-catalog-inspector')).backgroundColor`);
 assert.equal(alternate,'rgb(28, 23, 37)');await c.evaluate(`document.body.dataset.palette=BFX.store.get('interfacePalette','ocean')`);
 checks.push('Existing alternate colour palettes also apply to the new panels');
 assert.deepEqual(qa.rendererErrors,[]);
 const report={checks,rendererErrors:[],screenshots:out};fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await qa.stop();}})().catch(e=>{console.error(e);process.exitCode=1;});
