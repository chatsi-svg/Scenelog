const fs=require('node:fs/promises');
const {realpathSync}=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {install,validateManifest}=require('./update-installer.cjs');
const BASE='https://raw.githubusercontent.com/chatsi-svg/Scenelog/main/';
const currentVersion=require('./package.json').version;
let job=null;

async function download(url,maxBytes){
    const response=await fetch(url,{signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw Object.assign(new Error('download'),{code:'DOWNLOAD_FAILED'});
    const parts=[];let size=0;
    for await(const part of response.body){size+=part.length;if(size>maxBytes)throw Object.assign(new Error('size'),{code:'DOWNLOAD_TOO_LARGE'});parts.push(part);}
    return Buffer.concat(parts);
}
async function serverRoot(){
    const root=await fs.realpath(path.resolve(__dirname,'..','..'));
    const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
    if(String(pkg.name).toLowerCase()!=='sillytavern'||!(await fs.stat(path.join(root,'server.js'))).isFile())throw new Error('invalid root');
    return root;
}
function restartAvailable(root){
    // Windows(Start.bat 등)는 콘솔 창이 사라지므로 제외, 그 외(Termux·macOS·Linux)는 자동 재시작 허용
    if(process.platform==='win32'||process.pid===1||process.env.KUBERNETES_SERVICE_HOST)return false;
    if(!process.argv[1])return false;
    try{return realpathSync(process.argv[1])===path.join(root,'server.js');}
    catch{return path.resolve(process.argv[1])===path.join(root,'server.js');}
}
function restart(root){
    // pm2 관리 중이면 종료 시 pm2가 자동 재시작 (중복 spawn으로 인한 포트 충돌 방지)
    if(process.env.pm_id!==undefined){
        setTimeout(()=>process.exit(0),1000).unref();
        return;
    }
    // systemd 서비스(오라클 클라우드 등)는 on-failure/always 모두 재시작되도록 비정상 코드로 종료
    if(process.env.INVOCATION_ID){
        setTimeout(()=>process.exit(1),1000).unref();
        return;
    }
    // 일반 Linux/macOS/Termux 직접 실행은 새 server.js를 띄운 뒤 기존 프로세스 종료
    const args=[path.join(root,'server.js'),...process.argv.slice(2)];
    const code="const {spawn}=require('node:child_process');setTimeout(()=>{const args=JSON.parse(process.env.SCENELOG_RESTART_ARGS);const root=process.env.SCENELOG_RESTART_ROOT;delete process.env.SCENELOG_RESTART_ARGS;delete process.env.SCENELOG_RESTART_ROOT;const child=spawn(process.execPath,args,{cwd:root,env:process.env,detached:true,stdio:'ignore'});child.unref()},2200)";
    const child=spawn(process.execPath,['-e',code],{cwd:root,env:{...process.env,SCENELOG_RESTART_ARGS:JSON.stringify(args),SCENELOG_RESTART_ROOT:root},detached:true,stdio:'ignore'});
    child.unref();
    setTimeout(()=>process.exit(0),1000).unref();
}
function compareVersions(left,right){
    const a=left.split('.').map(Number),b=right.split('.').map(Number);
    for(let i=0;i<3;i++){if(a[i]!==b[i])return a[i]-b[i];}
    return 0;
}
async function run(target){
    try{
        job.stage='downloading';
        const manifest=JSON.parse(await download(BASE+'downloads/plugin-manifest.json',100000));
        validateManifest(manifest);
        job.targetVersion=manifest.version;
        if(manifest.name!=='scenelog-server-plugin')throw new Error('wrong package');
        if(compareVersions(manifest.version,currentVersion)<=0){job.stage='current';return;}
        job.stage='verifying';
        await install({root:target,manifest,getFile:file=>download(BASE+'server-plugin/'+file,2_000_000)});
        job.stage=restartAvailable(target)?'restarting':'restart_required';
        if(job.stage==='restarting')setTimeout(()=>{
            try{restart(target);}catch{job.stage='restart_required';}
        },2500).unref();
    }catch(error){job.stage='failed';job.code=['DOWNLOAD_FAILED','DOWNLOAD_TOO_LARGE'].includes(error.code)?error.code:'UPDATE_FAILED';}
}
function authorized(request,response){
    if(request.user?.profile?.admin!==true||!request.user?.directories?.root){response.status(403).json({ok:false,code:'ADMIN_REQUIRED'});return false;}
    return true;
}
function publicJob(){return {ok:true,id:job?.id||'',stage:job?.stage||'idle',currentVersion,targetVersion:job?.targetVersion||'',code:job?.code||'',platform:process.platform};}
function register(router){
    router.post('/plugin-update/start',async(request,response)=>{
        if(!authorized(request,response))return;
        if(job&&!['failed','current','restart_required'].includes(job.stage))return response.status(409).json(publicJob());
        let root;
        try{root=await serverRoot();}catch{return response.status(500).json({ok:false,code:'ROOT_UNAVAILABLE'});}
        job={id:crypto.randomUUID(),stage:'starting',targetVersion:'',code:''};
        response.json(publicJob());
        void run(root);
    });
    router.get('/plugin-update/status',(request,response)=>{
        if(!authorized(request,response))return;
        response.set('Cache-Control','no-store').json(publicJob());
    });
}
module.exports={register,compareVersions};
