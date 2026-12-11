const fs=require('node:fs/promises'),path=require('node:path');
const {read,atomic,location,safeDirectory,safeFile}=require('./paths.cjs');
const chunks=require('./chunks.cjs'),backups=require('./backups.cjs');
const {failure}=require('./limits.cjs');

// Called only under the storage writer lock, after explicit room confirmation.
// Old user-created backups are retained; no new backup is created here.
async function prepare(root,info,next){
    const nodes=chunks.reader(root),candidates=new Set(),protectedRefs=new Set();
    for(const [key,meta]of Object.entries(info.documents))if(!next[key]||next[key].root!==meta.root)await nodes.verify(meta.root,candidates);
    const folder=path.dirname(location(root,'operations','0'.repeat(64)));await safeDirectory(root,folder);
    const operations=[],files=[];
    const roomKeys=new Set(['sessions','characters','chats','history'].map(kind=>'legacy:'+kind+'/'+info.room.ref+'.json'));
    roomKeys.add('scene-reader:shared:v1|emotion|'+info.room.ref);
    const targets=key=>roomKeys.has(key)||key?.startsWith('scene-reader:shared:v1|original|'+info.room.ref+':')
        ||key?.startsWith('scene-reader:shared:v1|migration|'+info.room.ref+':')||Boolean(info.documents[key]&&!next[key]);
    for(const entry of await fs.readdir(folder,{withFileTypes:true})){
        if(!entry.isFile()||!/^[a-f0-9]{64}\.json$/.test(entry.name))continue;
        const file=await safeFile(root,path.join(folder,entry.name)),op=await read(file);
        const affected=(op?.writes||[]).some(write=>targets(write.key))||Object.keys(op?.results||{}).some(targets);
        if(affected){
            // A mixed upload may contain other-room writes. Cancel the upload,
            // keeping its live data in next; never let it recreate this room.
            operations.push({file,value:{operationId:op.operationId,status:'cancelled',cancelReason:'room_deleted',writes:[],results:{}}});
            for(const meta of Object.values(op.results||{}))if(meta?.root)await nodes.verify(meta.root,candidates);
            try{files.push(await safeFile(root,file+'.upload'));}catch(error){if(error.code!=='ENOENT')throw error;}
        }else{
            for(const meta of Object.values(op?.results||{}))if(meta?.root)await nodes.verify(meta.root,protectedRefs);
            const roots=new Set();
            const scan=value=>{if(!value||typeof value!=='object')return;for(const ref of value.storageRefs||[])roots.add(ref);for(const child of Object.values(value))scan(child);};
            scan(op?.outputs);scan(op?.bank);
            // Expand explicit storage refs added by resumable/export operations.
            for(const ref of roots)await nodes.verify(ref,protectedRefs);
        }
    }
    for(const meta of Object.values(next))await nodes.verify(meta.root,protectedRefs);
    for(const backup of await backups.list(root)){
        if(backup.archive)await require('./backup-archive.cjs').verifyStored(root,backup);
        else await nodes.verify(backup.root,protectedRefs);
    }
    for(const folder of ['sessions','characters','chats','history']){
        const file=path.join(root,folder,info.room.ref+'.json');
        try{files.push(await safeFile(root,file));}catch(error){if(error.code!=='ENOENT')throw error;}
    }
    return {operations,files,chunks:[...candidates].filter(ref=>!protectedRefs.has(ref))};
}
async function cancelOperations(root,plan){for(const row of plan.operations)await atomic(root,row.file,JSON.stringify(row.value));}
async function finish(root,plan){
    let removed=0;
    for(const file of [...plan.files,...plan.chunks.map(ref=>location(root,'chunks',ref))]){
        try{await fs.unlink(await safeFile(root,file));removed++;}catch(error){if(error.code!=='ENOENT')throw failure('ROOM_ERASURE_FAILED','방 기록은 삭제됐지만 일부 파일 정리가 끝나지 않았어요. 저장 파일 정리를 실행해 주세요.',500);}
    }
    return removed;
}
module.exports={prepare,cancelOperations,finish};
