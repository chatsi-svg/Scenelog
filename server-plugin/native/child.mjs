import {createApplication} from './application.mjs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {readFile} from 'node:fs/promises';

let app,draft,sequence=0;
const pending=new Map(), streams=new Map();
const failure=data=>Object.assign(new Error(data?.message||'Native operation failed'),{code:data?.code});
process.on('disconnect',()=>process.exit(0));
if(process.argv.includes('--preload')){
    // Link and compile the scene modules while idle. The ST adapter waits for
    // this worker's authentic room context before executing any room-bound code.
    void import('../runtime/app/bootstrap.js').catch(()=>{});
    const root=process.cwd();
    const requireST=createRequire(path.join(root,'package.json'));
    for(const name of ['moment','seedrandom','droll','handlebars','lodash','image-size'])requireST(name);
    const factories=JSON.parse(await readFile(new URL('../vendor/sillytavern/factories.json',import.meta.url),'utf8'));
    await Promise.all([
        ...factories.map(spec=>import(new URL('../vendor/sillytavern/'+spec.file,import.meta.url))),
        import('../runtime/scene/execution.js'),import('../runtime/storage/repository.js'),
        import('../runtime/ui/controller.js'),import('../runtime/ui/results.js'),import('../runtime/lifecycle/startup.js'),
        import('../runtime/vendor/100log/index.js'),
    ]);
}
async function request(input,options={}) {
    options.signal?.throwIfAborted();
    const id=++sequence;
    const {signal,...wireOptions}=options;
    const {promise,resolve,reject}=Promise.withResolvers();
    const abort=()=>{pending.delete(id);process.send?.({type:'request-cancel',id});reject(signal.reason||new Error('Request aborted'));};
    pending.set(id,{resolve,reject});
    signal?.addEventListener('abort',abort,{once:true});
    process.send({type:'request',id,input:String(input),options:wireOptions});
    try {
        const result=await promise;
        return new Response([204,205,304].includes(result.status)?null:result.body,{status:result.status,headers:result.headers});
    }finally{signal?.removeEventListener('abort',abort);pending.delete(id);}
}
async function checkpoint(captured,settingsChanges,details={}) {
    const id=++sequence;
    const {promise,resolve,reject}=Promise.withResolvers();pending.set(id,{resolve,reject});
    process.send({type:'checkpoint',id,captured,settingsChanges,...details});
    try{return await promise;}finally{pending.delete(id);}
}
process.on('message',async message=>{
    if(message.type==='stream-start'){
        const entry=pending.get(message.id);if(!entry)return;
        const body=new ReadableStream({
            start(controller){streams.set(message.id,controller);},
            cancel(){streams.delete(message.id);process.send?.({type:'request-cancel',id:message.id});},
        });
        entry.resolve({body,status:message.status,headers:message.headers});return;
    }
    const stream=streams.get(message.id);
    if(stream){
        if(message.type==='stream-chunk'){stream.enqueue(message.chunk);return;}
        if(message.type==='stream-end'||message.error){
            streams.delete(message.id);
            if(message.error)stream.error(failure(message.error));else stream.close();
            return;
        }
    }
    if(message.type==='response') {
        const entry=pending.get(message.id);if(!entry)return;
        message.error?entry.reject(failure(message.error)):entry.resolve(message.value);
        return;
    }
    if(message.type!=='command')return;
    const {id,method,args}=message;
    try {
        let value;
        if(method==='health') {
            const requireST=createRequire(path.join(args.serverRoot,'package.json'));
            for(const dependency of ['moment','seedrandom','droll','handlebars','lodash','image-size','write-file-atomic'])requireST(dependency);
            value={ready:true};
        } else if(method==='admission')value=app?.backlog.turnAdmission();
        else if(method==='prepare') {
            const started=performance.now(),stage=app?'runtime_resume':'runtime_create';
            if(app)await app.resume(args);
            else app=await createApplication({...args,request,checkpoint,report:report=>process.send?.({type:'report',report})});
            process.send?.({type:'report',report:{kind:'turn-timing',stage,durationMs:Math.round(performance.now()-started)}});
            if(args.input.sourceEvents?.length)await app.executeAction({name:'scene.sourceMutation',args:{events:args.input.sourceEvents}});
            value=args.input.kind==='action'?{ready:true}:await app.prepare();
        } else if(method==='generate'){draft=await app.generate();value={ready:true};}
        else if(method==='action')value=await app.executeAction(args);
        else if(method==='review')value={captured:await app.review(draft),kind:app.generationKind()};
        else if(method==='collect')value={captured:await app.collect(args.jobId),settingsChanges:app.userSettingsChanges()};
        else throw new Error('Unknown native operation');
        process.send?.({type:'result',id,value});
    }catch(error) {
        process.send?.({type:'report',report:{kind:'failure',phase:method,errorKind:error.code||error.name}});
        if(app)process.send?.({type:'report',report:{kind:'diagnostics',...app.diagnostics()}});
        process.send?.({type:'result',id,error:{code:error.code,message:error.message,stack:error.stack}});
    }
});
