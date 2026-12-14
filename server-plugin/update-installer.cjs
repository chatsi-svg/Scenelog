#!/usr/bin/env node
// Download and verify all files before replacing this plugin only.
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const BASE='https://raw.githubusercontent.com/chatsi-svg/Scenelog/main/';
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');

async function download(url,max=2_000_000){
    const response=await fetch(url,{signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw new Error(`Download failed (${response.status}).`);
    const chunks=[];let length=0;
    for await(const chunk of response.body){length+=chunk.length;if(length>max)throw new Error('Download is too large.');chunks.push(chunk);}
    return Buffer.concat(chunks);
}
async function exists(file){try{await fs.access(file);return true;}catch{return false;}}
async function findRoot(explicit){
    for(const candidate of [explicit||process.cwd()]){
        const root=path.resolve(candidate);
        try{const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));if(String(pkg.name).toLowerCase()==='sillytavern'&&await exists(path.join(root,'server.js')))return await fs.realpath(root);}catch{/* Try the next known location. */}
    }
    throw new Error('SillyTavern folder not found. Run from that folder, or add its path after the command.');
}
// Do not import other plugins just to identify them. Match only a literal
// exported plugin-info declaration; matching a folder name is insufficient.
function declaresScenePlugin(source){
    const clean=source.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
    return /(?:\binfo\s*:|\b(?:exports|module\.exports)\.info\s*=|\b(?:const|let|var)\s+info\s*=)\s*\{[^{}]{0,1000}\bid\s*:\s*['"]scene-reader-jev['"]/.test(clean);
}
async function duplicatePlugins(plugins,target){
    const duplicates=[];
    for(const entry of await fs.readdir(plugins,{withFileTypes:true})){
        const candidate=path.join(plugins,entry.name);if(candidate===target)continue;
        // Never follow a link into another installation.
        if(entry.isSymbolicLink())continue;
        // Only known Scene Reader/Scenelog packages are automatically moved.
        // An unrelated package may contain the same text in examples or tests.
        if(!entry.isDirectory())continue;
        let pkg;
        try{pkg=JSON.parse(await fs.readFile(path.join(candidate,'package.json'),'utf8'));}catch{continue;}
        if(!['scenelog-server-plugin','scene-reader-jev-plugin'].includes(pkg.name))continue;
        let files=[];
        if(typeof pkg.main==='string'){
            const main=path.resolve(candidate,pkg.main);
            if(main.startsWith(candidate+path.sep)&&await exists(main))files=[main];
        }
        if(!files.length){
            for(const name of ['index.js','index.cjs','index.mjs']){
                const file=path.join(candidate,name);if(await exists(file)){files=[file];break;}
            }
        }
        for(const file of [...new Set(files)]){
            try{
                const stat=await fs.lstat(file);
                if(!stat.isFile()||stat.isSymbolicLink()||stat.size>2_000_000)continue;
                if(declaresScenePlugin(await fs.readFile(file,'utf8'))){duplicates.push(candidate);break;}
            }catch(error){if(error.code!=='ENOENT'&&error.code!=='ENOTDIR')throw error;}
        }
    }
    return duplicates;
}
function validateManifest(manifest){
    if(!['scenelog-server-plugin','scene-reader-jev-plugin'].includes(manifest.name)||!/^\d+\.\d+\.\d+$/.test(manifest.version)||!Array.isArray(manifest.files)||!manifest.files.length||manifest.files.length>512)throw new Error('Invalid plugin manifest.');
    const names=new Set();let total=0;
    for(const file of manifest.files){
        if(typeof file.path!=='string'||!/^([a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+$/.test(file.path)||file.path.split('/').some(part=>part==='.'||part==='..')||names.has(file.path.toLowerCase())||!/^[a-f0-9]{64}$/.test(file.sha256)||!Number.isInteger(file.bytes)||file.bytes<1||file.bytes>2_000_000)throw new Error('Invalid plugin file.');
        names.add(file.path.toLowerCase());total+=file.bytes;
    }
    if(total>8_000_000||!names.has('index.cjs')||!names.has('package.json'))throw new Error('Incomplete plugin manifest.');
}
async function safeDirectory(root,relative){
    let current=root;
    for(const part of relative.split('/')){
        current=path.resolve(current,part);
        if(!current.startsWith(root+path.sep))throw new Error('Invalid installation path.');
        try{const stat=await fs.lstat(current);if(stat.isSymbolicLink()||!stat.isDirectory())throw new Error('Installation directory must not be a link or file.');}
        catch(error){if(error.code==='ENOENT')await fs.mkdir(current);else throw error;}
    }
    return current;
}
async function install({root,manifest,getFile,check=true,move=fs.rename}){
    root=await fs.realpath(root);validateManifest(manifest);
    const plugins=await safeDirectory(root,'plugins');
    const backups=await safeDirectory(root,'backups/scene-reader-plugin');
    const lockPath=path.join(backups,'update.lock');
    let lock;
    try{lock=await fs.open(lockPath,'wx');}catch(error){if(error.code==='EEXIST')throw new Error('Another update is running, or was interrupted. Check backups/scene-reader-plugin/update.lock before retrying.');throw error;}
    try{return await replacePlugin({plugins,backups,manifest,getFile,check,move});}
    finally{await lock.close();await fs.unlink(lockPath);}
}
async function replacePlugin({plugins,backups,manifest,getFile,check,move}){
    const target=path.resolve(plugins,'scene-reader-jev');
    if(!target.startsWith(plugins+path.sep))throw new Error('Invalid plugin target.');
    const previous=await exists(target);
    if(previous){
        const stat=await fs.lstat(target);if(stat.isSymbolicLink()||!stat.isDirectory())throw new Error('Plugin folder must not be a link.');
        const pkg=JSON.parse(await fs.readFile(path.join(target,'package.json'),'utf8'));
        if(!['scenelog-server-plugin','scene-reader-jev-plugin'].includes(pkg.name))throw new Error('This folder is not the Scene Reader plugin.');
    }
    const staging=await fs.mkdtemp(path.join(backups,'prepared-'));
    try {
        for(const dir of new Set(manifest.files.map(file=>path.posix.dirname(file.path)))){
            if(dir!=='.')await safeDirectory(staging,dir);
        }
        let cursor=0;
        const jobs=await Promise.allSettled(Array.from({length:4},async()=>{
            while(cursor<manifest.files.length){
                const file=manifest.files[cursor++],data=await getFile(file.path);
                if(data.length!==file.bytes||sha(data)!==file.sha256)throw new Error(`File verification failed: ${file.path}. Existing plugin kept.`);
                const dest=path.resolve(staging,...file.path.split('/'));
                if(!dest.startsWith(staging+path.sep))throw new Error('Invalid staging path.');
                await fs.writeFile(dest,data,{flag:'wx'});
            }
        }));
        const failed=jobs.find(job=>job.status==='rejected');if(failed)throw failed.reason;
        const pkg=JSON.parse(await fs.readFile(path.join(staging,'package.json'),'utf8'));
        if(pkg.name!==manifest.name||pkg.version!==manifest.version)throw new Error('Plugin version mismatch. Existing plugin kept.');
        if(check)for(const file of manifest.files.filter(file=>/\.(?:cjs|mjs|js)$/.test(file.path))){
            const result=spawnSync(process.execPath,['--check',path.join(staging,file.path)],{windowsHide:true,stdio:'pipe'});
            if(result.status!==0)throw new Error(`Plugin syntax check failed: ${file.path}. Existing plugin kept.`);
        }
        const duplicates=await duplicatePlugins(plugins,target);
        const backup=path.join(backups,`previous-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`);
        const relocated=[];let backedUp=false,published=false;
        try{
            if(previous){await move(target,backup);backedUp=true;}
            for(const from of duplicates){
                const to=path.join(backups,`duplicate-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`);
                await move(from,to);relocated.push({from,to});
            }
            await move(staging,target);published=true;
            for(const file of manifest.files){
                const data=await fs.readFile(path.join(target,file.path));
                if(data.length!==file.bytes||sha(data)!==file.sha256)throw new Error(`Installed file verification failed: ${file.path}.`);
            }
        }catch(error){
            // Keep the prior installation and every duplicate recoverable if
            // replacement or verification fails. Never delete user data.
            const failures=[];
            if(published)try{await fs.rename(target,staging);}catch(e){failures.push(e);}
            for(const item of relocated.reverse())try{await fs.rename(item.to,item.from);}catch(e){failures.push(e);}
            if(backedUp)try{await fs.rename(backup,target);}catch(e){failures.push(e);}
            if(failures.length)throw new Error('Update and rollback failed. Keep backups/scene-reader-plugin and restore the previous code before restarting.');
            throw error;
        }
        return {version:manifest.version,backup:previous?backup:null,root:path.dirname(plugins),target,relocated,runtimeVerified:false};
    } finally {
        await fs.rm(staging,{recursive:true,force:true});
    }
}
async function main(){
    const root=await findRoot(process.argv[2]);
    console.log(`SillyTavern folder: ${root}`);
    console.log('Preparing Scene Reader plugin update. Saved data and keys are preserved.');
    const manifest=JSON.parse(await download(`${BASE}downloads/plugin-manifest.json`,100000));
    const result=await install({root,manifest,getFile:file=>download(`${BASE}server-plugin/${file}`)});
    console.log(`Installed SceneLog server plugin ${result.version}.`);
    console.log(`Verified plugin files: ${result.target}`);
    if(result.backup)console.log(`Previous plugin: ${result.backup}`);
    for(const item of result.relocated)console.log(`Duplicate plugin backed up: ${item.from} -> ${item.to}`);
    console.log(`Duplicate plugins moved: ${result.relocated.length}.`);
    console.log('Files are verified on disk. The running server is not verified by this installer.');
    console.log('Restart SillyTavern to load this version. This tool does not stop or start your server.');
}
if(require.main===module)main().catch(error=>{console.error(`Update stopped: ${error.message}`);process.exitCode=1;});
module.exports={findRoot,validateManifest,install,duplicatePlugins,declaresScenePlugin};
