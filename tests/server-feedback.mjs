import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServerProgress} from '../src/ui/server-progress.js';
import {bindServerCheck,serverCheckMessage} from '../src/ui/server-check.js';
import {createActivity} from '../src/ui/activity.js';
import {createServerSettingsSync} from '../src/adapters/server-settings.js';

test('checkpoint settings advance through input, card and preset macros without overwriting local changes',()=>{
    const sync=createServerSettingsSync(),account={counter:0};
    const ctx={extensionSettings:{variables:{global:{counter:0}}},accountStorage:{getState:()=>account,setItem:(key,value)=>account[key]=value,removeItem:key=>delete account[key]}};
    const update=value=>({jobId:'macro',settingsChanges:['variables','accountStorage'].map(kind=>({kind,entries:[{key:'counter',beforeExists:true,before:0,value}]}))});
    sync(ctx,update(1));assert.equal(ctx.extensionSettings.variables.global.counter,1);assert.equal(account.counter,1);
    sync(ctx,update(3));assert.equal(ctx.extensionSettings.variables.global.counter,3);assert.equal(account.counter,3);
    ctx.extensionSettings.variables.global.counter=42;account.counter=42;
    sync(ctx,update(4));assert.equal(ctx.extensionSettings.variables.global.counter,42);assert.equal(account.counter,42);
});

test('a new native judgment reopens its original activity toast after the preceding toast was dismissed',()=>{
    const toasts=[],activityToasts=new Map();
    const ui=createActivity({activityToasts,noteDiagnostic(){},clearTimeout(){},setTimeout(){},window:{},
        notifySceneReaderToast(_host,_level,text){const toast={text,closed:false,remove(){this.closed=true;}};toasts.push(toast);return toast;},
        updateSceneReaderToast(toast,text){if(!toast.closed)toast.text=text;}});
    const progress=createServerProgress({status(){},activity:ui.updateActivity,startActivity:ui.showActivity,toast(){}});
    progress({jobId:'first',phase:'preparing',report:[{kind:'activity',sequence:1,text:'입력 확인 중…',reset:true}]});
    toasts[0].remove();
    progress({jobId:'second',phase:'preparing',report:[{kind:'activity',sequence:1,text:'입력 확인 중…',reset:true},
        {kind:'activity',sequence:2,text:'판독 완료 · 필요한 주입문을 조립하고 있습니다…'}]});
    assert.equal(toasts.length,2);assert.equal(toasts[1].closed,false);assert.match(toasts[1].text,/주입문/);
    progress({jobId:'second',phase:'generating',report:[{kind:'activity',sequence:3,text:'백로그 검수 중…',owner:'backlog',done:false}]});
    assert.equal(activityToasts.size,2);assert.equal(toasts[2].closed,false);
});
test('original server toasts retain their appearance options, run once and do not replay on completed chat restore',()=>{
    const calls=[],progress=createServerProgress({status(){},activity(){},toast:(...args)=>calls.push(args)});
    const toast={kind:'toast',sequence:1,level:'info',message:'동적 주입을 쉬고 있습니다.',title:'씬판독기',options:{sceneState:'paused',timeOut:6000}};
    const state={jobId:'one',phase:'preparing',report:[toast]};
    progress(state);progress(state);assert.deepEqual(calls,[['info',toast.message,toast.title,toast.options]]);
    progress({...state,jobId:'two',phase:'completed',silent:true});assert.equal(calls.length,1);
    progress({...state,jobId:'two'});assert.equal(calls.length,1);
});
test('reopening an active room shows only its current activity and follows new reports',()=>{
    const rendered=[],progress=createServerProgress({status(){},activity:text=>rendered.push(text),toast:()=>rendered.push('toast')});
    const state={jobId:'return',phase:'collecting',report:[
        {kind:'toast',sequence:1,message:'old'},{kind:'activity',owner:'scene',sequence:2,text:'판독',done:true},
        {kind:'activity',owner:'backlog',sequence:3,text:'수집 시작'},{kind:'activity',owner:'backlog',sequence:4,text:'수집 중'},
    ]};
    progress({...state,restoring:true});assert.deepEqual(rendered,['수집 중']);
    state.report.push({kind:'activity',owner:'backlog',sequence:5,text:'수집 완료',done:true});
    progress({...state,phase:'completed'});assert.deepEqual(rendered,['수집 중','수집 완료']);
});

test('finished scene and backlog toasts use the original dismissal timer exactly once',()=>{
    const activityToasts=new Map(),timers=new Map(),removed=[];
    const ui=createActivity({activityToasts,window:{},noteDiagnostic(){},clearTimeout:id=>timers.delete(id),
        setTimeout(fn,ms){const id=Symbol();timers.set(id,{fn,ms});return id;},
        notifySceneReaderToast(_window,_level,message){return {remove:()=>removed.push(message)};},updateSceneReaderToast(){}});
    const progress=createServerProgress({status(){},activity:ui.updateActivity,startActivity:ui.showActivity,toast(){}});
    const report=['scene','backlog'].map((owner,i)=>({kind:'activity',owner,text:owner,sequence:i+1,reset:true}));
    progress({jobId:'turn',phase:'preparing',report});
    report.push({kind:'activity',owner:'scene',text:'판독 완료',sequence:3,done:true});
    const done={jobId:'turn',phase:'completed',report};progress(done);progress(done);
    assert.equal(activityToasts.size,2);assert.deepEqual([...timers.values()].map(t=>t.ms),[4000,4000]);
    for(const {fn} of timers.values())fn();
    progress(done);assert.equal(activityToasts.size,0);assert.deepEqual(removed,['scene','backlog']);
});

test('connection button is between the existing status and embedding buttons, outside shared settings',async()=>{
    const template=await readFile(new URL('../src/ui/dialog-template.js',import.meta.url),'utf8');
    const status=template.indexOf('id="sr-current-status"'),check=template.indexOf('id="sr-server-check"'),embedding=template.indexOf('id="sr-embedding-rebuild"');
    assert.ok(status<check&&check<embedding);assert.equal(template.match(/id="sr-server-check"/g).length,1);
    assert.ok(check<template.indexOf('id="sr-settings-shared"'));
});
test('server checking prevents duplicate clicks and reports its own result without starting a generation',async()=>{
    let click,release,calls=0;const notifications=[];
    const button={innerHTML:'<span>서버<br>확인</span>',dataset:{},setAttribute(){},removeAttribute(){},addEventListener(_name,fn){click=fn;}};
    bindServerCheck({document:{getElementById:()=>button},getServerExecution:()=>({verify:async()=>{calls++;await new Promise(resolve=>release=resolve);return {available:true,extensionVersion:'1.1.1',pluginVersion:'1.1.1',checks:{server:true,runtime:true,storage:true}};}}),notify:(...args)=>notifications.push(args)});
    const pending=click();await click();assert.equal(calls,1);assert.equal(button.disabled,true);release();await pending;
    assert.equal(button.dataset.state,'ready');assert.equal(button.disabled,false);assert.match(notifications[0][1],/읽기·쓰기 정상/);
    assert.equal(serverCheckMessage({available:true,checks:{server:true,runtime:true,storage:false}}).ok,false);
    const mismatch=serverCheckMessage({available:false,extensionVersion:'1.1.1',pluginVersion:'1.1.0',reason:'TURN_PLUGIN_VERSION_MISMATCH',checks:{server:true,runtime:true,storage:true}});
    assert.equal(mismatch.ok,false);assert.match(mismatch.message,/1.1.0/);assert.match(mismatch.message,/1.1.1/);
});
