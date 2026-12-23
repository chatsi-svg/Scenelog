import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {installGenerationInterceptor} from '../src/adapters/generation-interceptor.js';
import {applyCollectedMemory} from '../src/vendor/100log/collection-result.js';
import stages from '../server-plugin/execution.cjs';

test('unrelated browser execution files remain identical to the 1.1.9 source',async()=>{
    // 100log/core.js now has the intentional profile-bound Vertex authentication covered by
    // backlog-vertex-profile.mjs; the frozen server runtime remains unchanged.
    const manifest=JSON.parse(await readFile(new URL('./fixtures/browser-restore-preserved.json',import.meta.url),'utf8'));
    const intentionalChanges=new Set(['src/adapters/jev-connection.js','src/injection/preset-request.js','src/injection/assemble.js','src/injection/prepare.js','src/injection/world-agency.js','src/injection/paused.js','src/injection/opportunity-prompts.js','src/injection/character-behavior.js','src/injection/character-macro.js','src/world/advanced.js','src/world/advanced-library.js','src/world/catalog.js','src/world/prompt-name.js','src/world/scene-date.js','src/world/story-direction.js','src/scene/gate-stage.js','src/scene/draws.js','src/scene/state-effects.js','src/scene/coordinator.js','src/decision/questions.js','src/decision/activity-questions.js','src/decision/policy.js','src/decision/prepare.js','src/decision/legacy-prompts.js','src/character/live.js','src/character/sexual-conduct.js','src/character/state-injection.js','src/character/state-main-output.js','src/character/selection-policy.js','src/character/selection.js','src/character/compiler-policy.js','src/character/bundles.js','src/character/compiler-prompt.js','src/character/records.js','src/character/versions.js','src/vendor/100log/memory-engine.js','src/ui/results.js','src/ui/presentation.js','src/ui/results/character.js','src/ui/results/judgment.js','src/ui/results/continuity.js','src/ui/person-preview.js','src/ui/shared-storage.js','src/ui/plugin-update.js','src/ui/nanogpt-jev.js','src/ui/behavior-toggle.js','src/ui/font-size.js','src/ui/window-size.js','src/ui/workspace-tabs.js','src/ui/preset-slots.js','src/ui/forms/settings.js','src/ui/forms/bind.js','src/ui/forms/character.js','src/ui/forms/world.js','src/storage/injection-placement.js','src/retrieval/vectors.js','src/retrieval/maintenance.js','src/ui/embedding-maintenance.js','src/ui/dialog-template.js','src/ui/record-bundles.js','src/ui/seasonal.js','src/world/seasonal.js','src/storage/contract.js','src/storage/record.js']);
    for(const [file,hash] of Object.entries(manifest.files)){
        if(intentionalChanges.has(file))continue;
        const bytes=await readFile(new URL('../'+file,import.meta.url),'utf8');
        assert.equal(createHash('sha256').update(bytes.replaceAll('\r\n','\n')).digest('hex'),hash,file);
    }
});

test('the browser entry point cannot load server execution or headless UI adapters',async()=>{
    const visited=new Set(),root=new URL('../',import.meta.url);
    async function visit(url){
        url=new URL(url.href.split('?')[0]);
        if(!url.href.startsWith(root.href))return;
        if(visited.has(url.href))return;
        visited.add(url.href);
        const file=url.href.slice(root.href.length);
        assert.ok(!/(?:^src\/native\/|^src\/adapters\/server-|^src\/shared\/plugin-stage\.js|^src\/ui\/server-(?:check|progress)\.js)/.test(file),file);
        const source=await readFile(url,'utf8');
        assert.ok(!source.includes('SceneLogServerExecution'),file);
        for(const match of source.matchAll(/(?:from\s*|import\s*\(?\s*)['"](\.[^'"]+\.js(?:\?[^'"]*)?)['"]/g))await visit(new URL(match[1],url));
    }
    await visit(new URL('index.js',root));
    assert.ok(visited.has(new URL('src/app/bootstrap.js',root).href));
    assert.ok(visited.has(new URL('src/vendor/100log/index.js',root).href));
});

test('the native ST generation is not aborted and existing scene/backlog ordering is preserved',async()=>{
    const host={},calls=[];
    installGenerationInterceptor({window:host,ready:async()=>calls.push('ready'),
        prepareFallback:async type=>{calls.push(type);return 'prepared';},
        integrateBacklog:()=>async memory=>calls.push(['memory',memory]),
        serverTurns:{handoff(){assert.fail('Server handoff must not run');}}});
    const abort=()=>assert.fail('Browser generation must continue through ST');
    assert.equal(await host.SceneReaderHubBeforeGenerate([],100,abort,'swipe'),'prepared');
    assert.deepEqual(calls,['ready','swipe',['memory','']]);
    calls.length=0;
    await host.SceneReaderHubBeforeGenerate([],100,abort,'quiet');
    assert.deepEqual(calls,['ready','quiet']);
});

test('local collection retains current parsing/results and does not mutate the live store before validation',async()=>{
    const text='Dana promises to visit the library on Friday.';
    const rows=[{id:3,text,signature:'fixture'}];
    const input={raw:JSON.stringify({operations:[{action:'add',kind:'commitment',progress:'planned',text,sourceId:3,evidence:text,evidenceType:'explicit_statement',confidence:1,knowledge:{},reason:'Direct statement.'}]}),rows,contextRows:rows,sourceChatId:'fixture',facts:[],nameAliases:{},rejectedMemories:[],autoEvict:false,memoryLimit:100};
    const before=structuredClone(input);
    const local=applyCollectedMemory(input);
    const expected=await stages.executeStage('backlog-memory',structuredClone(input));
    // Keep legacy factual parity while allowing the browser's new verification
    // metadata. The frozen server stage is intentionally not being upgraded.
    assert.deepEqual(local.parsed.pending,[]);assert.deepEqual(local.recheckCompleted,[]);
    assert.equal(local.facts[0].evidenceStatus,'exact');
    const metadata=['pending','reassessments','rechecks','recheckCompleted'];
    const normalize=result=>JSON.stringify(result, (key,value)=>['id','createdAt','updatedAt'].includes(key)
        ||(key==='evidenceStatus'&&value==='exact')||(metadata.includes(key)&&Array.isArray(value)&&!value.length)?undefined:value);
    assert.equal(normalize(local),normalize(expected));
    assert.deepEqual(input,before);
});
