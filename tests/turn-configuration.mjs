import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import configuration from '../server-plugin/turn-configuration.cjs';
import routes from '../server-plugin/turn-routes.cjs';

async function fixture(t) {
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'scenelog-configuration-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
    const dirs={root};
    for(const key of ['characters','groups','chats','openAI_Settings','textGen_Settings','koboldAI_Settings','novelAI_Settings','instruct','context','sysprompt','reasoning']){
        dirs[key]=path.join(root,key);await fs.mkdir(dirs[key]);
    }
    const saved={power_user:{instruct:{enabled:true}},oai_settings:{openai_model:'saved-model'},textgenerationwebui_settings:{},
        extension_settings:{variables:{global:{counter:7}},connectionManager:{profiles:[{id:'p',api:'openai',preset:'Profile preset',instruct:'Profile instruct'}]},
            'knowledge-vault':{enabled:true},unrelatedExtension:{large:'This must not be copied'}},accountStorage:{saved:'yes'}};
    await fs.writeFile(path.join(root,'settings.json'),JSON.stringify(saved));
    for(const [folder,name,value] of [['openAI_Settings','Selected preset',{name:'selected'}],['openAI_Settings','Profile preset',{name:'profile'}],['instruct','Profile instruct',{input_sequence:'User:'}]])
        await fs.writeFile(path.join(dirs[folder],name+'.json'),JSON.stringify(value));
    const cards=new Map(['Dana','Eli','Unrelated'].map(name=>[name+'.png',{name,avatar:name+'.png',data:{extensions:{}}}]));
    for(const avatar of cards.keys())await fs.writeFile(path.join(dirs.characters,avatar),'fixture');
    const calls=[];
    const requestFactory=()=>async(_url,options)=>{const {avatar_url}=JSON.parse(options.body);calls.push(avatar_url);return Response.json(cards.get(avatar_url));};
    const req={user:{directories:dirs}},snapshot={protocol:2,context:{mainApi:'openai',name1:'User',name2:'Dana'},selectedPresets:{openai:'Selected preset'},
        input:'Keep this input',extensionPrompts:{browserOnly:{value:'unsaved injection'}},mediaData:{blob:'attachment'},generationOptions:{}};
    return {root,dirs,saved,req,snapshot,calls,requestFactory};
}
test('compact configuration reads only the current card and required presets while retaining live injection and attachments',async t=>{
    const f=await fixture(t);
    const result=await configuration.resolveTurnConfiguration(f.req,f.root,{avatar:'Dana.png',chat:'room'},f.snapshot,{requestFactory:f.requestFactory});
    assert.deepEqual(f.calls,['Dana.png']);assert.equal(result.characters.length,1);assert.equal(result.context.characterId,0);
    assert.equal(result.chatCompletionSettings.openai_model,'saved-model');assert.equal(result.extensionSettings.variables.global.counter,7);
    assert.equal(result.extensionSettings.unrelatedExtension,undefined);assert.equal(result.extensionSettings['knowledge-vault'].enabled,true);
    assert.equal(result.presets.openai.presets[result.presets.openai.preset_names['Profile preset']].name,'profile');
    assert.equal(result.presets.instruct.presets[0].input_sequence,'User:');
    assert.deepEqual(result.extensionPrompts,f.snapshot.extensionPrompts);assert.deepEqual(result.mediaData,f.snapshot.mediaData);
});
test('group compact configuration preserves member order and remaps forced/current avatars after a deleted card',async t=>{
    const f=await fixture(t);
    await fs.writeFile(path.join(f.dirs.groups,'group.json'),JSON.stringify({members:['Deleted.png','Eli.png','Dana.png'],disabled_members:['Dana.png'],activation_strategy:1}));
    const snapshot={...f.snapshot,currentAvatar:'Dana.png',forcedAvatar:'Eli.png',generationOptions:{force_chid:99}};
    const result=await configuration.resolveTurnConfiguration(f.req,f.root,{group:'group',chat:'group-room'},snapshot,{requestFactory:f.requestFactory});
    assert.deepEqual(f.calls,['Eli.png','Dana.png']);assert.equal(result.context.characterId,1);assert.equal(result.generationOptions.force_chid,0);
    assert.deepEqual(result.groups[0].members,['Deleted.png','Eli.png','Dana.png']);assert.deepEqual(result.groups[0].disabled_members,['Dana.png']);
});
test('oversized submission returns the computed category and lengths without echoing submitted data',async t=>{
    const f=await fixture(t),handlers=new Map();routes.register({post:(route,fn)=>handlers.set(route,fn)},()=>f.root);
    await fs.mkdir(path.join(f.dirs.chats,'Dana'));await fs.writeFile(path.join(f.dirs.chats,'Dana/room.jsonl'),'{}');
    let status=200,body;
    const res={status(value){status=value;return this;},json(value){body=value;}};
    const request={...f.req,body:{avatar:'Dana.png',chat:'room',kind:'normal',snapshot:{protocol:2,context:{mainApi:'openai'},oversized:'x'.repeat(20_000_001)}}};
    await handlers.get('/turn/submit')(request,res);
    assert.equal(status,413);assert.equal(body.error,'TURN_INPUT_TOO_LARGE');assert.deepEqual(body.exceeded,['configuration']);
    assert.ok(body.sizes.configuration>20_000_000);assert.equal(body.sizes.media,2);assert.ok(JSON.stringify(body).length<500);
});
