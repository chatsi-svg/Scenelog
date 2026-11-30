// Observe edits from the UI or a different worker. The token identifies the
// writer to this in-process cache only; normal route authentication still applies.
const {randomUUID}=require('node:crypto');
const sessions=new Set();
const header='x-scenelog-room-writer';
const reads=new Set(['bootstrap','v2/capabilities','v2/read','v2/metadata','v2/character/records',
    'v2/parts/read','v2/operations/status','v2/migration/status','v2/maintenance/status','v2/room/list',
    'v2/backup/list','v2/backup/rooms','v2/backup/characters','v2/backup/export']);
function invalidate(root,writer){
    for(const session of sessions)if(session.root===root && session.token!==writer)session.changed=true;
}
function observe(router,safeRoot){
    if(typeof router.use!=='function')return;
    router.use('/storage',(req,res,next)=>{
        let root;
        try{root=safeRoot(req);}catch{return next();}
        // Record that this installation routes storage through the observer.
        for(const session of sessions)if(session.root===root)session.observed=true;
        const route=req.path.replace(/^\//,'');
        if(req.method==='GET'||reads.has(route))return next();
        const writer=req.get(header);
        invalidate(root,writer);
        res.once('finish',()=>invalidate(root,writer));
        next();
    });
}
function track(root,child){
    const session={root,token:randomUUID(),changed:true};
    sessions.add(session);
    child.once('exit',()=>{sessions.delete(session);});
    return session;
}
function needsRefresh(session){
    const changed=session.changed||!session.observed;
    session.changed=false;
    return changed;
}
module.exports={header,invalidate,observe,track,needsRefresh};
