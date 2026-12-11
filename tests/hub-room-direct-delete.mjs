import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {documentKey,envelope} from '../src/storage/shared-document.js';
import {createSharedService} from '../src/migration/shared-service.js';
const require=createRequire(import.meta.url),tx=require('../server-plugin/storage/transactions.cjs'),p=require('../server-plugin/storage/paths.cjs');
const rooms=require('../server-plugin/storage/room-cleanup.cjs'),backups=require('../server-plugin/storage/backups.cjs');
const {openBacklogStore}=require('../server-plugin/100log-store.cjs');
const {prune}=require('../server-plugin/backlog-room-cleanup.cjs');
const a='character-avatar:A.png|chat:deleted',b='character-avatar:A.png|chat:kept';
const session=key=>'legacy:sessions/'+p.hash(key)+'.json';
const value=async(root,key)=>(await tx.readDocuments(root,[key])).documents[key]?.value;
const put=(root,kind,id,data)=>tx.writeDocument(root,documentKey(kind,id),envelope(kind,id,data));
async function setup(t){
    const root=await mkdtemp(path.join(tmpdir(),'room-delete-'));t.after(()=>rm(root,{recursive:true,force:true}));
    await tx.writeDocument(root,'metadata:migration-v2',{status:'completed'});
    await tx.writeDocument(root,session(a),{chat:{marker:'ROOM_ONLY_SECRET',sharedLinkV1:{storylineId:'shared'}}});
    await tx.writeDocument(root,session(b),{chat:{marker:'KEEP_OTHER',sharedLinkV1:{storylineId:'shared'}}});
    await rooms.remember(root,a);await rooms.remember(root,b);
    await put(root,'storyline','shared',{id:'shared',checkpoints:{head:{state:{keep:true}}}});
    await put(root,'catalog',p.hash('character-avatar:A.png'),{ownerRef:p.hash('character-avatar:A.png'),rooms:[a,b].map(chatKey=>({chatKey,chatRef:p.hash(chatKey),storylineId:'shared'})),stories:[{id:'shared'}],deferred:[]});
    return root;
}
test('direct deletion removes actual room documents, original copies, emotion chunks and legacy file; no backup is made',async t=>{
    const root=await setup(t),before=await value(root,session(b));
    await put(root,'original',p.hash(a)+':old',{private:'ORIGINAL_ONLY_SECRET'});
    const emotionKey='scene-reader:shared:v1|emotion|'+p.hash(a);
    await tx.writeDocument(root,emotionKey,{only:'EMOTION_ONLY_SECRET'});
    const emotion=(await tx.entry(root,emotionKey)).root;
    await mkdir(path.join(root,'sessions'),{recursive:true});const old=path.join(root,'sessions',p.hash(a)+'.json');await writeFile(old,'{"private":"OLD_ONLY_SECRET"}');
    const preview=await rooms.preview(root,{chatKey:a});
    const result=await rooms.remove(root,{chatKey:a,token:preview.token,confirm:true,backup:false});
    assert.equal(result.backupId,null);assert.equal((await backups.list(root)).length,0);assert.ok(result.deletedFiles>0);
    for(const key of [session(a),documentKey('original',p.hash(a)+':old'),emotionKey])assert.equal(await tx.entry(root,key),null,key);
    await assert.rejects(readFile(old),{code:'ENOENT'});
    await assert.rejects(readFile(p.location(root,'chunks',emotion)),{code:'ENOENT'});
    assert.deepEqual(await value(root,session(b)),before);assert.equal(result.sharedStoryPreserved,true);
    assert.ok(await tx.entry(root,documentKey('storyline','shared')));
    assert.equal((await rooms.inventory(root,{deletedName:'deleted'})).rooms.length,0);
});
test('default backup deletion remains compatible and pre-existing backups survive direct deletion',async t=>{
    const root=await setup(t),saved=await backups.capture(root,'manual');
    let preview=await rooms.preview(root,{chatKey:a});
    await rooms.remove(root,{chatKey:a,token:preview.token,confirm:true,backup:false});
    assert.equal((await backups.list(root)).length,1);assert.ok((await backups.get(root,saved.id)).id);
    preview=await rooms.preview(root,{chatKey:b});const result=await rooms.remove(root,{chatKey:b,token:preview.token,confirm:true});
    assert.ok(result.backupId);assert.equal((await backups.list(root)).length,2);
});
test('confirmation and stale preview reject without deleting or creating a backup; pending target upload cannot resurrect',async t=>{
    const root=await setup(t),preview=await rooms.preview(root,{chatKey:a});
    await assert.rejects(rooms.remove(root,{chatKey:a,token:preview.token,backup:false}),{code:'STORAGE_CONFIRM_REQUIRED'});
    await tx.writeDocument(root,'metadata:changed',{value:1});
    await assert.rejects(rooms.remove(root,{chatKey:a,token:preview.token,confirm:true,backup:false}),{code:'STORAGE_CONFLICT'});
    assert.ok(await tx.entry(root,session(a)));assert.equal((await backups.list(root)).length,0);
    const operationId=p.hash('pending-room-write');
    await tx.begin(root,{operationId,writes:[{key:session(a),expectedRevision:(await tx.entry(root,session(a))).revision}]});
    const newEmotion=p.hash('pending-new-emotion');
    await tx.begin(root,{operationId:newEmotion,writes:[{key:'scene-reader:shared:v1|emotion|'+p.hash(a),expectedRevision:0}]});
    const fresh=await rooms.preview(root,{chatKey:a});await rooms.remove(root,{chatKey:a,token:fresh.token,confirm:true,backup:false});
    assert.equal((await tx.status(root,operationId)).status,'cancelled');
    assert.equal((await tx.status(root,newEmotion)).status,'cancelled');
});
test('backlog private room store is removed from disk and stale clients cannot write it back; shared and other-owner facts survive',async t=>{
    const root=await setup(t),directories={root,files:path.join(root,'files')};await mkdir(directories.files,{recursive:true});
    const store=openBacklogStore(root,directories);
    const document={format:'100LOG',schema:1,revision:'initial',data:{characterIdentityRegistry:{records:{a:{avatar:'A.png'},b:{avatar:'B.png'}}},characterStores:{
        'uuid:a':{uuid:'a',facts:[{text:'SHARED_KEEP'}],chats:{deleted:{cursor:1},kept:{cursor:2}},chatMemoryScopes:{deleted:{independent:true,store:{facts:[{text:'PRIVATE_DELETE'}]}},kept:{independent:true,store:{facts:[{text:'COPIED_KEEP'}],chats:{deleted:{cursor:0},kept:{cursor:2}}}}},
        'uuid:b':{uuid:'b',chats:{deleted:{cursor:3}},chatMemoryScopes:{deleted:{independent:true,store:{facts:[{text:'OTHER_OWNER_KEEP'}]}}}}},
    }}};
    await store.write({expected:null,document});
    const oldIndex=JSON.parse(await readFile(path.join(root,'backlog','index.json'),'utf8'));
    const preview=await rooms.preview(root,{chatKey:a});await rooms.remove(root,{chatKey:a,token:preview.token,confirm:true,backup:false},{directories});
    const saved=await store.read();assert.notEqual(saved.revision,'initial');assert.equal(saved.data.characterStores['uuid:a'].chatMemoryScopes.deleted,undefined);
    assert.doesNotMatch(JSON.stringify(saved),/PRIVATE_DELETE/);assert.match(JSON.stringify(saved),/SHARED_KEEP|COPIED_KEEP/);
    assert.deepEqual(saved.data.characterStores['uuid:b'],document.data.characterStores['uuid:b']);
    for(const row of oldIndex.characters.filter(row=>row.key==='uuid:a'))await assert.rejects(readFile(path.join(root,'backlog','characters',row.file)),{code:'ENOENT'});
    await assert.rejects(store.write({expected:'initial',document:{...document,revision:'stale-write'}}),{code:'BACKLOG_CONFLICT'});
});
test('same-name rooms without matching character identity are not guessed',()=>{
    const doc={data:{characterStores:{'uuid:unknown':{uuid:'unknown',chatMemoryScopes:{deleted:{store:{facts:[1]}}}}}}};
    const before=structuredClone(doc);assert.equal(prune(doc,a),false);assert.deepEqual(doc,before);
});

test('client refuses direct deletion on an old plugin and preserves the legacy backup request',async()=>{
    const calls=[],hooks=[];let features=['room-cleanup'];
    const rawPost=async(route,body)=>{calls.push({route,body});return {features};};
    const router={rawPost,documents:{},required:()=>{},serial:()=>{},scope:()=>1,post:async(route,body)=>{calls.push({route,body});return {roomDeleted:true};}};
    const service=createSharedService({stateChatKey:()=>b,chatReadyKey:b,getContext:()=>({chatId:'kept',name2:'A',characterId:0,characters:[{avatar:'A.png'}]}),withBacklogRoomDeletion:async task=>{hooks.push('flush');const result=await task();hooks.push('refresh');return result;}},router);
    await assert.rejects(service.deleteRoom(a,'token',{backup:false}),{code:'STORAGE_UPDATE_REQUIRED'});
    assert.equal(calls.some(call=>call.route==='v2/room/delete'),false);assert.deepEqual(hooks,[]);
    calls.length=0;await service.deleteRoom(a,'token');assert.equal(calls.length,1);assert.equal(calls[0].body.backup,undefined);
    calls.length=0;features=['room-cleanup','room-delete-no-backup'];await service.deleteRoom(a,'token',{backup:false});
    assert.equal(calls.at(-1).body.backup,false);assert.deepEqual(hooks,['flush','refresh']);
});

test('real plugin route requires confirmation, exposes support and isolates another account',async t=>{
    const base=await mkdtemp(path.join(tmpdir(),'room-route-'));t.after(()=>rm(base,{recursive:true,force:true}));
    const routes=new Map(),plugin=require('../server-plugin/index.cjs');
    await plugin.init({get:(url,handler)=>routes.set('GET '+url,handler),post:(url,handler)=>routes.set('POST '+url,handler)});
    const request=async(route,body={},account='user-a')=>{
        const directories={root:path.join(base,account),files:path.join(base,account,'files')};
        let result,status=200;
        await routes.get('POST /storage/v2/'+route)({body,user:{directories}}, {json:value=>{result=value;},status(value){status=value;return this;}});
        return {status,result};
    };
    assert.ok((await request('capabilities')).result.features.includes('room-delete-no-backup'));
    const root=path.join(base,'user-a','scene-reader');
    await tx.writeDocument(root,session(a),{chat:{private:'only-user-a'}});await rooms.remember(root,a);
    const preview=(await request('room/delete-preview',{chatKey:a})).result;
    const wrong=await request('room/delete',{chatKey:a,token:preview.token,confirm:true,backup:false},'user-b');
    assert.equal(wrong.status,404);assert.ok(await tx.entry(root,session(a)));
    const rejected=await request('room/delete',{chatKey:a,token:preview.token,backup:false});assert.equal(rejected.status,400);
    const result=await request('room/delete',{chatKey:a,token:preview.token,confirm:true,backup:false});
    assert.equal(result.status,200);assert.equal(result.result.backupId,null);assert.equal(await tx.entry(root,session(a)),null);
});
