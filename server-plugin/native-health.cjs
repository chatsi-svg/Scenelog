const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {fork}=require('node:child_process');
const {capabilities,serverDirectory}=require('./native-config.cjs');
const {safeDirectory}=require('./storage/paths.cjs');

function probeWorker(serverRoot) {
    return new Promise((resolve,reject)=>{
        const child=fork(path.join(__dirname,'native/child.mjs'),[],{cwd:serverRoot,windowsHide:true,stdio:['ignore','ignore','ignore','ipc']});
        let finished=false;
        const finish=(error,value)=>{if(finished)return;finished=true;clearTimeout(timer);child.kill();error?reject(error):resolve(value);};
        const timer=setTimeout(()=>finish(new Error('Worker check timed out')),10000);
        child.once('error',error=>finish(error));
        child.once('exit',()=>finish(new Error('Worker exited')));
        child.on('message',message=>{
            if(message.type!=='result'||message.id!==1)return;
            message.error||message.value?.ready!==true?finish(new Error('Worker check failed')):finish(null,true);
        });
        child.send({type:'command',id:1,method:'health',args:{serverRoot}});
    });
}

// No chat or model is opened. Only a temporary storage probe is written and removed.
async function checkNativeServer(root,{readCapabilities=capabilities,resolveRoot=serverDirectory,probe=probeWorker}={}) {
    const caps=readCapabilities(),checks={server:true,runtime:false,storage:false};
    const result={...caps,checks,checkedAt:new Date().toISOString()};
    if(!caps.available)return result;
    try{await probe(resolveRoot());checks.runtime=true;}
    catch{return {...result,available:false,reason:'TURN_WORKER_CHECK_FAILED'};}
    let file,handle,created=false;
    try{
        const directory=path.join(root,'storage-v2');await safeDirectory(root,directory);
        const nonce=randomUUID(),hash=createHash('sha256').update(nonce).digest('hex');
        file=path.join(directory,hash+'.json.'+nonce+'.tmp');
        handle=await fs.open(file,'wx',0o600);created=true;await handle.writeFile(nonce);await handle.sync();await handle.close();handle=null;
        if(await fs.readFile(file,'utf8')!==nonce)throw new Error('Storage readback failed');
        await fs.unlink(file);created=false;checks.storage=true;
        return result;
    }catch{return {...result,available:false,reason:'TURN_STORAGE_CHECK_FAILED'};}
    finally{await handle?.close().catch(()=>{});if(created)await fs.unlink(file).catch(()=>{});}
}
module.exports={checkNativeServer,probeWorker};
