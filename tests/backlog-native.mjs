import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, mkdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import backlog from '../server-plugin/100log-store.cjs';
import stages from '../server-plugin/execution.cjs';
import * as runtime from '../server-plugin/runtime/vendor/100log/index.js';

test('the packaged 100LOG runtime initializes, prepares and flushes against server files without a browser', async t => {
    const root = await mkdtemp(path.join(tmpdir(),'scenelog-native-backlog-'));
    t.after(() => rm(root,{recursive:true,force:true}));
    const files = path.join(root,'files');
    await mkdir(files);
    const store = backlog.openBacklogStore(path.join(root,'plugin'), {root,files});
    const handlers = new Map();
    const prompts = [];
    const ctx = {
        characterId:0, chatId:'room', groupId:null, chat:[], name1:'User', name2:'Dana',
        characters:[{avatar:'Dana.png',name:'Dana',data:{extensions:{}}}],
        extensionSettings:{hundredlog:{autoMemory:false}},
        eventTypes:{MESSAGE_RECEIVED:'received'},
        eventSource:{on(name,handler){const list=handlers.get(name)||[];list.push(handler);handlers.set(name,list);}},
        getRequestHeaders:() => ({}), saveSettingsDebounced(){},
        setExtensionPrompt:async (...args) => {prompts.push(args);},
    };
    let judgments = 0;
    const request = async (url,options) => {
        const action = String(url).split('/100log/store/')[1];
        if (action) {
            const value = await store[action](JSON.parse(options.body || '{}'));
            return Response.json(value);
        }
        if (String(url).endsWith('/100log/connections/status'))
            return Response.json({providers:{typesafe:{saved:true},nanogpt:{shared:false}}});
        if (String(url).endsWith('/systemone')) {
            const body = JSON.parse(options.body);
            judgments++;
            return Response.json({answers:Object.fromEntries(Object.keys(body.questions).map((key,index) =>
                [key,{type:'choice',choice:judgments===1 && index===0?'contradiction':'no_conflict',confidence:1}]))});
        }
        throw new Error('Unexpected native request ' + url);
    };
    await runtime.initializeNative({context:ctx,request,executeStage:stages.executeStage}, () => ({}));
    let aborted = false;
    await runtime.beforeGenerate([],8192,() => {aborted=true;},'normal');
    await runtime.settleServerTurn();
    assert.equal(aborted,false);
    const saved = await store.read();
    assert.equal(saved.format,'100LOG');
    assert.equal(saved.data.autoMemory,false);
    assert.ok(saved.data.characterStores);
    assert.equal(typeof globalThis.document,'undefined');
    const owner = Object.values(saved.data.characterStores)[0];
    owner.facts.push({id:'manual-fact',text:'Dana owns a red notebook.',kind:'state',active:true,origin:'manual',knowledge:{}});
    saved.data.autoMemory = true;
    saved.data.reviewEnabled = false;
    saved.data.autoCleanup = false;
    const expected = saved.revision;
    saved.revision = 'manual-edit';
    await store.write({expected,document:saved});
    await runtime.beforeGenerate([],8192,() => {aborted=true;},'normal');
    await runtime.settleServerTurn();
    assert.equal(aborted,false);
    assert.ok(prompts.some(([key,text]) => key === '100log-context' && text.includes('Dana owns a red notebook.')));
    const source = 'Dana promises to visit the library on Friday.';
    ctx.chat.push({is_user:true,mes:'What will you do?',name:'User'}, {is_user:false,mes:source,name:'Dana'});
    const requests = [];
    ctx.generateRaw = async ({prompt}) => {
        requests.push(prompt);
        return JSON.stringify({operations:[{action:'add',kind:'commitment',progress:'planned',
            text:source,sourceId:1,evidence:source,evidenceType:'explicit_statement',confidence:1,knowledge:{},reason:'Direct statement.'}]});
    };
    await runtime.syncMemories({force:true});
    await runtime.settleServerTurn();
    assert.ok(requests.length > 0);
    const collected = await store.read();
    const collectedOwner = Object.values(collected.data.characterStores)[0];
    assert.ok(collectedOwner.facts.some(fact => fact.text === source));
    const beforeReview = await store.read();
    const reviewExpected = beforeReview.revision;
    beforeReview.revision = 'enable-review';
    beforeReview.data.reviewEnabled = true;
    await store.write({expected:reviewExpected,document:beforeReview});
    ctx.chat.push({is_user:true,mes:'Show me your notebook.',name:'User'});
    const rewritten = 'Dana opens her red notebook.';
    let rewriteCalls = 0;
    ctx.generateQuietPrompt = async ({quietPrompt}) => {
        rewriteCalls++;
        assert.ok(quietPrompt.includes('Dana owns a red notebook.'));
        return rewritten;
    };
    await runtime.beforeGenerate([],8192,() => {aborted=true;},'normal');
    ctx.chat.push({is_user:false,mes:'Dana opens her blue notebook.',name:'Dana'});
    for (const listener of handlers.get('received') || []) await listener(ctx.chat.length-1,'normal');
    await runtime.settleServerTurn();
    assert.equal(ctx.chat.at(-1).mes,rewritten);
    assert.equal(rewriteCalls,1);
    assert.ok(judgments >= 2);



});
