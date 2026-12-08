import test from 'node:test';
import assert from 'node:assert/strict';
import {worldPromptName} from '../src/world/prompt-name.js';
import {BUILTIN_WORLDS} from '../src/world/advanced-library.js';
import {INITIAL_CUSTOM_WORLDS} from '../src/world/catalog.js';
import {activeWorldReference,buildInjection} from '../src/injection/assemble.js';
import {buildPausedInjection} from '../src/injection/paused.js';
import {worldPayload} from '../src/world/advanced.js';
import {createSourceRevision} from '../src/context/source-revision.js';

const hangul=/[\p{Script=Hangul}]/u;
const settings={worldDirection:'natural',relationshipDirection:'dynamic'};

test('every bundled world has an English injection title and retains its Korean display name',()=>{
    const worlds=[...BUILTIN_WORLDS,...INITIAL_CUSTOM_WORLDS],before=structuredClone(worlds);
    for(const world of worlds){
        assert.match(world.name,hangul);
        const title=worldPromptName(world.name);
        assert.doesNotMatch(title,hangul,world.id);assert.notEqual(title,'Custom world',world.id);
        const active=activeWorldReference(world.name);
        assert.equal(active,'Active world: '+title+'.');
        assert.doesNotMatch(active+'\n'+worldPayload(world),hangul,world.id);
    }
    assert.deepEqual(worlds,before);
});

test('ordinary, split and paused injection all use the same English title',()=>{
    for(const activeWorldName of ['미국 대학·캠퍼스','영국 대학·캠퍼스','일반세계','해리포터','오메가버스']){
        const delivery={};
        const normal=buildInjection({settings,decisions:{},activeWorldName,delivery});
        const paused=buildPausedInjection({settings,activeWorldName});
        assert.ok(normal.includes(activeWorldReference(activeWorldName)));
        assert.ok(paused.includes(activeWorldReference(activeWorldName)));
        assert.doesNotMatch(normal,hangul);assert.doesNotMatch(paused,hangul);
        assert.doesNotMatch(JSON.stringify(delivery),hangul);
    }
});

test('added world titles retain their original language and do not require a model call',()=>{
    assert.equal(activeWorldReference('  Moonlit   Garden '),'Active world: Moonlit Garden.');
    assert.equal(activeWorldReference('내가 만든 세계관'),'Active world: 내가 만든 세계관.');
    assert.equal(activeWorldReference('학교 Academy'),'Active world: 학교 Academy.');
    assert.equal(activeWorldReference('미국 대학·캠퍼스','custom-campus-copy'),'Active world: 미국 대학·캠퍼스.');
    assert.equal(activeWorldReference('미국 대학·캠퍼스','campus-us'),'Active world: US university and campus.');
    for(const build of [buildInjection,buildPausedInjection])assert.match(build({settings,decisions:{},activeWorldName:'내가 만든 세계관',activeWorldId:'custom-added'}),/Active world: 내가 만든 세계관\./);
    assert.equal(activeWorldReference(''),'');
    // User-authored source content remains source content, never deleted to pass a language check.
    const world={name:'내가 만든 세계관',prompt:'Original user rules.'};
    assert.equal(worldPayload(world),'Original user rules.');assert.equal(world.name,'내가 만든 세계관');
});

test('assembly contract invalidates old cached judgments without changing settings or records',()=>{
    const record={preferences:{}},world=BUILTIN_WORLDS[0];
    const before=structuredClone({record,world});let snapshot;
    const {sourceRevisionKey}=createSourceRevision({settings:{},characterStore:{enabled:false,characters:[],npcs:[]},stableFingerprint:value=>{snapshot=value;return JSON.stringify(value);},getContext:()=>({chat:[]})});
    sourceRevisionKey(record,world);
    assert.equal(snapshot.injectionAssemblyContract,24);
    assert.deepEqual({record,world},before);
});
