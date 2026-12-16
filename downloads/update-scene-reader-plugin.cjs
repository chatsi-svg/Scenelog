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
function explainError(error){
    const msg=String(error?.message||error||'알 수 없는 오류');
    if(/SillyTavern folder not found/i.test(msg))return '실리태번 설치 폴더(server.js, package.json이 있는 폴더) 안에서 실행해야 합니다. 폴더로 이동(예: cd SillyTavern)한 뒤 다시 실행해 주세요.';
    if(/Another update is running/i.test(msg))return '이전 업데이트가 중단되어 잠금 파일(backups/scene-reader-plugin/update.lock)이 남아 있습니다. 다른 업데이트가 실행 중이 아니라면 해당 파일을 삭제 후 다시 시도해 주세요.';
    if(/verification failed|version mismatch/i.test(msg))return '파일 무결성 검사에 실패했습니다(다운로드 손상 또는 GitHub 캐시 반영 지연). 기존 플러그인은 안전하게 유지되었으니 1~2분 뒤 다시 시도해 주세요.';
    if(/Download failed|fetch|timeout|abort|ENOTFOUND|ECONN|network/i.test(msg))return '네트워크 또는 GitHub 다운로드 연결에 실패했습니다. 인터넷 상태를 확인한 뒤 다시 시도해 주세요.';
    if(/syntax check failed/i.test(msg))return '다운로드된 플러그인 파일의 문법 검사에 실패했습니다. 기존 플러그인은 유지되었습니다.';
    if(/not the Scene Reader plugin/i.test(msg))return 'plugins/scene-reader-jev 폴더에 다른 플러그인이 들어 있어 안전을 위해 중단했습니다.';
    return '예상치 못한 오류로 업데이트를 중단했습니다. 기존 플러그인과 저장 자료는 유지됩니다.';
}
async function main(){
    console.log('');
    console.log('[1/4] 실리태번 설치 폴더 확인 중...');
    const root=await findRoot(process.argv[2]);
    console.log(`      확인됨: ${root}`);
    console.log('[2/4] 최신 씬로그 서버 플러그인 목록 확인 중...');
    const manifest=JSON.parse(await download(`${BASE}downloads/plugin-manifest.json`,100000));
    console.log(`[3/4] 서버 플러그인 v${manifest.version} (${manifest.files.length}개 파일) 다운로드 및 무결성 검증 중...`);
    console.log('      (기존 저장 자료·설정·API 키는 그대로 보존됩니다)');
    const result=await install({root,manifest,getFile:file=>download(`${BASE}server-plugin/${file}`)});
    console.log('[4/4] 플러그인 교체 및 최종 파일 검증 완료!');
    console.log('');
    console.log('============================================================');
    console.log(`[완료] 씬로그 서버 플러그인 v${result.version} 업데이트가 정상 완료되었습니다!`);
    console.log(`- 설치 위치: ${result.target}`);
    console.log(`- 이전 백업: ${result.backup || '없음 (신규 설치)'}`);
    if(result.relocated.length){
        for(const item of result.relocated)console.log(`- 중복 플러그인 정리: ${item.from} -> ${item.to}`);
    }
    console.log('- 다음 단계:');
    console.log('  1) SillyTavern 서버를 재시작해 주세요. (재시작 명령어가 붙어 있으면 자동으로 시작됩니다)');
    console.log('  2) 서버가 켜진 뒤 브라우저에서 SillyTavern 화면을 새로고침(F5)하세요.');
    console.log('  3) 처음 설치라면 config.yaml에 enableServerPlugins: true 가 켜져 있는지 확인하세요.');
    console.log('============================================================');
    console.log('');
}
if(require.main===module)main().catch(error=>{
    console.error('');
    console.error('============================================================');
    console.error('[실패] 씬로그 서버 플러그인 업데이트가 중단되었습니다.');
    console.error(`- 원인 안내: ${explainError(error)}`);
    console.error(`- 상세 오류: ${error?.message || error}`);
    console.error('============================================================');
    console.error('');
    process.exitCode=1;
});
module.exports={findRoot,validateManifest,install,duplicatePlugins,declaresScenePlugin};
