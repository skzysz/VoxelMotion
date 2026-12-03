'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
function validate(job){
  if(!job||typeof job.id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(job.id)||!(job.bytes instanceof Uint8Array)||job.bytes.length<32||job.bytes.length>512*1024*1024)throw Error('Недопустимый файл монтажа');
  return job;
}
class MontageEncoder{
  constructor(binary,folder){this.binary=binary;this.folder=path.resolve(folder);this.task=null;}
  cancel(id){if(this.task&&(!id||id===this.task.id)){this.task.cancelled=true;this.task.child?.kill();return true;}return false;}
  async encode(input){
    const job=validate(input);if(this.task)throw Error('Экспорт уже выполняется');
    fs.mkdirSync(this.folder,{recursive:true});const folder=fs.mkdtempSync(path.join(this.folder,'encode-'));
    const task=this.task={id:job.id,cancelled:false};
    try{
      fs.writeFileSync(path.join(folder,'input.webm'),job.bytes);
      await new Promise((resolve,reject)=>{
        const child=task.child=spawn(this.binary,['-nostdin','-hide_banner','-loglevel','error','-y','-i',path.join(folder,'input.webm'),'-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart',path.join(folder,'output.mp4')],{windowsHide:true,shell:false,stdio:['ignore','ignore','pipe']});
        let error='';child.stderr.on('data',b=>{error=(error+b).slice(-2000);});
        const timer=setTimeout(()=>{task.cancelled=true;child.kill();},15*60*1000);
        child.once('error',e=>{clearTimeout(timer);reject(e);});child.once('close',code=>{clearTimeout(timer);if(task.cancelled)resolve();else if(code===0)resolve();else{console.warn('Montage encode:',error);reject(Error('Не удалось создать MP4. Попробуйте WebM.'));}});
      });
      if(task.cancelled)return {cancelled:true};
      const file=path.join(folder,'output.mp4');if(fs.statSync(file).size>600*1024*1024)throw Error('Результат превышает 600 МБ');
      return {bytes:new Uint8Array(fs.readFileSync(file)),mime:'video/mp4'};
    }finally{this.task=null;if(!path.resolve(folder).startsWith(this.folder+path.sep))throw Error('Неверная временная папка');fs.rmSync(folder,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
  }
}
module.exports={MontageEncoder,validate};
