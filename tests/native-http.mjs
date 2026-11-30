import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import output from '../server-plugin/turn-output.cjs';

const serverRoot=process.env.SCENELOG_ST_TEST_ROOT;
test('real SillyTavern HTTP acceptance survives client disconnect and commits native output',
    {skip:!serverRoot&&'Set SCENELOG_ST_TEST_ROOT to an isolated SillyTavern checkout.',timeout:90000},async t=>{
    const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'scenelog-http-'));
    let child,log='';
    t.after(async()=>{
        if(child&&child.exitCode===null){child.kill();await once(child,'exit');}
        await fs.rm(temporary,{recursive:true,force:true});
    });
    const requireST=createRequire(path.join(serverRoot,'package.json'));
    const YAML=requireST('yaml');
    const config=YAML.parse(await fs.readFile(path.join(serverRoot,'default/config.yaml'),'utf8'));
    Object.assign(config,{listen:false,enableServerPlugins:true,enableAccounts:false,port:18738});
    config.browserLaunch.enabled=false;
    const configFile=path.join(temporary,'config.yaml');await fs.writeFile(configFile,YAML.stringify(config));
    const destination=path.join(serverRoot,'plugins/scene-reader-jev');
    await fs.mkdir(destination,{recursive:true});
    // Test checkout only. Old retired files are harmless, but never execute them.
    await fs.cp(new URL('../server-plugin/',import.meta.url),destination,{recursive:true});
    const preload=path.join(temporary,'fixture.cjs');
    await fs.writeFile(preload,`
const jev=require(${JSON.stringify(path.join(destination,'official-jev.cjs'))});
jev.request=async({payload})=>{const body=JSON.parse(payload);return Response.json({answers:Object.fromEntries(Object.entries(body.questions).map(([key,q])=>{
const choice=key==='scene_status'?'ordinary':['none','no','hold','normal','ordinary'].find(value=>value in(q.criteria||{}))||Object.keys(q.criteria||{})[0];
return [key,q.type==='noul'?{type:'noul',noul:0,confidence:1}:{type:'choice',choice,confidence:1}];}))});};
`);
    let providerCalls=0,releaseProvider;
    const providerWaiting=new Promise(resolve=>releaseProvider=resolve);
    t.after(()=>releaseProvider());
    const provider=http.createServer(async(req,res)=>{
        let body='';for await(const data of req)body+=data;
        const input=JSON.parse(body);assert.ok(JSON.stringify(input.messages).includes('HTTP accepted input'));
        assert.ok(JSON.stringify(input.messages).includes('A careful librarian.'));
        providerCalls++;await providerWaiting;
        res.writeHead(200,{'Content-Type':'application/json'});
        res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'Completed after the originating connection closed.'}}]}));
    });
    provider.listen(18739,'127.0.0.1');await once(provider,'listening');
    t.after(()=>new Promise(resolve=>provider.close(resolve)));
    const dataRoot=path.join(temporary,'data');
    child=spawn(process.execPath,['--require',preload,'server.js','--configPath',configFile,'--dataRoot',dataRoot,
        '--port','18738','--browserLaunchEnabled','false','--listen','false'],
        {cwd:serverRoot,windowsHide:true,stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',data=>{log=(log+data).slice(-12000);});
    child.stderr.on('data',data=>{log=(log+data).slice(-12000);});
    const origin='http://127.0.0.1:18738';let response;
    for(let i=0;i<300;i++){
        try{response=await fetch(origin+'/csrf-token');if(response.ok)break;}catch{}
        if(child.exitCode!==null)break;
        await new Promise(resolve=>setTimeout(resolve,200));
    }
    assert.ok(response?.ok,'ST did not start: '+log);
    const cookie=response.headers.getSetCookie().map(value=>value.split(';')[0]).join('; '),{token}=await response.json();
    async function post(route,body={}) {
        const response=await fetch(origin+'/api/plugins/scene-reader-jev/'+route,{method:'POST',
            headers:{'Content-Type':'application/json','X-CSRF-Token':token,Cookie:cookie,Connection:'close'},body:JSON.stringify(body)});
        const result=await response.json();assert.equal(response.status,200,route+' '+JSON.stringify(result));return result;
    }
    assert.deepEqual(Object.fromEntries(Object.entries(await post('turn/capabilities')).filter(([key])=>key!=='user')),
        {available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:'1.1.9'});
    const health=await post('turn/check');
    assert.equal(health.available,true);assert.deepEqual(health.checks,{server:true,runtime:true,storage:true});assert.equal(providerCalls,0);
    await post('storage/key',{key:'isolated-http-fixture'});
    await post('storage/settings',{settings:{global:{enabled:true,continuityEnabled:false}}});
    const settings=JSON.parse(await fs.readFile(path.join(serverRoot,'default/content/settings.json')));
    const card={name:'Dana',avatar:'Dana.png',chat:'room',description:'A careful librarian.',personality:'Careful',scenario:'A library.',mes_example:'',data:{name:'Dana',extensions:{}}};
    const names=['GENERATION_STARTED','GENERATION_AFTER_COMMANDS','GENERATE_AFTER_DATA','CHAT_COMPLETION_SETTINGS_READY',
        'CHAT_COMPLETION_PROMPT_READY','CHAT_CHANGED','MESSAGE_SENT','MESSAGE_RECEIVED','MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_DELETED',
        'GENERATION_ENDED','GENERATION_STOPPED','CHARACTER_MESSAGE_RENDERED','WORLD_INFO_ACTIVATED'];
    settings.oai_settings={...settings.oai_settings,chat_completion_source:'custom',custom_model:'gpt-4o',custom_url:'http://127.0.0.1:18739/v1',stream_openai:false};
    const snapshot={protocol:2,rawInput:true,input:'HTTP accepted input',context:{mainApi:'openai',name1:'User',name2:'Dana',onlineStatus:'connected'},
        eventTypes:Object.fromEntries(names.map(name=>[name,name])),
        worldInfoSettings:{world_info:{charLore:[]},selected_world_info:[],world_info_depth:2,world_info_budget:25,world_info_include_names:true,
            world_info_min_activations:0,world_info_min_activations_depth_max:0,world_info_recursive:false,world_info_character_strategy:1,world_info_budget_cap:0,world_info_max_recursion_steps:0},
        locale:'en-US',timezone:'UTC',promptConfiguration:{promptOrder:{strategy:'global',dummyId:100000}}};
    const userRoot=path.join(dataRoot,'default-user'),chatDirectory=path.join(userRoot,'chats/Dana');
    await fs.mkdir(chatDirectory,{recursive:true});
    await fs.writeFile(path.join(userRoot,'settings.json'),JSON.stringify(settings));
    const {write}=await import(pathToFileURL(path.join(serverRoot,'src/character-card-parser.js')).href);
    const picture=await fs.readFile(path.join(serverRoot,'default/content/Seraphina/admiration.png'));
    await fs.writeFile(path.join(userRoot,'characters','Dana.png'),write(picture,JSON.stringify(card)));
    const rows=[{chat_metadata:{integrity:'http-test'}},{name:'Dana',is_user:false,mes:'Welcome.',send_date:'fixture'}];
    const file=path.join(chatDirectory,'room.jsonl');await fs.writeFile(file,rows.map(JSON.stringify).join('\n'));
    const target={avatar:'Dana.png',chat:'room',group:''},jobId='http-'+Date.now();
    const accepted=await post('turn/submit',{...target,jobId,source:output.projection(rows.slice(1)),kind:'normal',snapshot});
    assert.equal(accepted.phase,'accepted');
    let state,liveInputChecked=false;
    for(let i=0;i<300;i++){
        state=await post('turn/status',target);
        if(providerCalls&&!liveInputChecked){
            assert.equal(state.inputSaved,true);assert.ok(state.chatRevision>=1);
            assert.ok(state.report.some(item=>item.kind==='activity'&&/판독|주입/.test(item.text)),JSON.stringify(state.report));
            const live=(await fs.readFile(file,'utf8')).trimEnd().split('\n').map(JSON.parse);
            assert.equal(live.at(-1).mes,'HTTP accepted input');assert.equal(live.at(-1).is_user,true);
            const view=await post('turn/view',{...target,jobId});
            assert.equal(view.messages.at(-1).mes,'HTTP accepted input');assert.equal(view.metadata.integrity,'http-test');
            const prefixHash=createHash('sha256').update(JSON.stringify(view.messages.slice(0,1))).digest('hex');
            const delta=await post('turn/view',{...target,jobId,prefixLength:1,prefixHash});
            assert.equal(delta.startIndex,1);assert.deepEqual(delta.messages,view.messages.slice(1));
            const mismatch=await post('turn/view',{...target,jobId,prefixLength:1,prefixHash:'0'.repeat(64)});
            assert.equal(mismatch.startIndex,0);assert.deepEqual(mismatch.messages,view.messages);
            liveInputChecked=true;releaseProvider();
        }
        if(['completed','failed','stale','cancelled'].includes(state.phase))break;
        await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.equal(state.phase,'completed',JSON.stringify(state)+' '+log.slice(-5000));
    assert.equal(liveInputChecked,true);assert.ok(state.chatRevision>=2);
    const saved=(await fs.readFile(file,'utf8')).trimEnd().split('\n').map(JSON.parse);
    assert.equal(saved.at(-2).mes,'HTTP accepted input');assert.equal(saved.at(-1).mes,'Completed after the originating connection closed.');
    assert.equal(saved.at(-1).extra.sceneLogTurnId,jobId);assert.equal(providerCalls,1);
});
