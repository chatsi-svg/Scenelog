const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const ROUTES={health:['get','/health'],runtime:['post','/turn/capabilities'],backlog:['post','/100log/connections/status'],store:['post','/100log/store/read'],storage:['post','/storage/v2/capabilities']};
const FILES=['index.cjs','package.json','100log-store.cjs','100log-connections.cjs','turn-routes.cjs','native-config.cjs','route-diagnostics.cjs'];
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const version=value=>/^\d+\.\d+\.\d+$/.test(value||'')?value:null;
function createDiagnostics(root=__dirname){
    const read=name=>{try{return fs.readFileSync(path.join(root,name),'utf8').replaceAll('\r\n','\n');}catch{return null;}};
    const digest=()=>Object.fromEntries(FILES.map(name=>{const value=read(name);return [name,value===null?null:hash(value)];}));
    const loaded=digest(),build=hash(JSON.stringify(loaded)),instance=crypto.randomBytes(8).toString('hex');
    const loadedVersion=version(JSON.parse(read('package.json')||'{}').version);
    const recent=new Map();
    let router;
    function prune(){for(const [key,item] of recent)if(Date.now()-item.at>120000)recent.delete(key);while(recent.size>96)recent.delete(recent.keys().next().value);}
    function middleware(req,res,next){
        res.setHeader('X-Scenelog-Plugin',loadedVersion||'unknown');
        res.setHeader('X-Scenelog-Build',build);
        res.setHeader('X-Scenelog-Instance',instance);
        const probe=req.query?.scenelog_probe;
        const route=Object.entries(ROUTES).find(([,value])=>(value[0]===String(req.method).toLowerCase()||(value[1]==='/100log/store/read'&&req.method==='OPTIONS'))&&value[1]===req.path)?.[0];
        if(route&&/^[a-f0-9]{24}$/.test(probe||'')&&req.user){
            prune();
            // User identity is only an in-process isolation key, never serialized.
            const owner=req.user.profile?.handle??req.user.directories?.root;
            if(owner){
                const key=owner+':'+probe+':'+route,item={owner,probe,route,at:Date.now(),status:null,finished:false};
                recent.set(key,item);
                res.once('finish',()=>{item.status=res.statusCode;item.finished=true;});
            }
        }
        next();
    }
    function report(req){
        prune();
        const current=digest();
        let expected=null,diskVersion=null;
        try{expected=JSON.parse(read('diagnostic-build.json'));}catch{}
        try{diskVersion=version(JSON.parse(read('package.json')).version);}catch{}
        const stack=router?.stack;
        const routes=Object.fromEntries(Object.entries(ROUTES).map(([name,[method,url]])=>[name,Array.isArray(stack)?stack.some(layer=>layer.route?.path===url&&layer.route.methods?.[method]):null]));
        const same=(a,b)=>a&&b&&FILES.every(file=>a[file]===b[file]);
        const probe=req.query?.scenelog_diagnostics;
        const owner=req.user?.profile?.handle??req.user?.directories?.root;
        const observed=Object.fromEntries([...recent.values()].filter(item=>owner&&item.owner===owner&&item.probe===probe).map(item=>[item.route,{reached:true,finished:item.finished,httpStatus:item.status}]));
        let duplicateCandidates=null;
        try{
            const dirs=fs.readdirSync(path.dirname(root),{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.name.startsWith('.'));
            if(dirs.length<=80)duplicateCandidates=dirs.filter(e=>{
                const candidate=path.join(path.dirname(root),e.name);if(path.resolve(candidate)===path.resolve(root))return false;
                try{const pkg=JSON.parse(fs.readFileSync(path.join(candidate,'package.json'),'utf8'));return ['scenelog-server-plugin','scene-reader-jev-plugin'].includes(pkg.name);}catch{return false;}
            }).length;
        }catch{}
        return {schema:1,loadedVersion,diskVersion,build,instance,
            diskMatchesLoaded:Boolean(same(loaded,current)),releaseMatchesLoaded:expected?.files?Boolean(same(loaded,expected.files)):null,
            files:Object.fromEntries(FILES.map(file=>[file,{present:current[file]!==null,loadedMatchesDisk:loaded[file]===current[file],releaseMatchesLoaded:expected?.files?loaded[file]===expected.files[file]:null}])),
            routes,observed,duplicateCandidates,nodeMajor:Number(process.versions.node.split('.')[0]),
            limitations:['upstream_proxy_not_directly_observed','duplicate_candidates_not_loaded_plugins','fingerprints_cover_critical_route_files']};
    }
    return {attach(value){router=value;if(typeof router.use==='function')router.use(middleware);},report,middleware};
}
module.exports={createDiagnostics,FILES,ROUTES};
