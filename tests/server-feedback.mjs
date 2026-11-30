import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServerProgress} from '../src/ui/server-progress.js';
import {bindServerCheck,serverCheckMessage} from '../src/ui/server-check.js';
test('original server toasts retain their appearance options, run once and do not replay on completed chat restore',()=>{
    const calls=[],progress=createServerProgress({status(){},activity(){},toast:(...args)=>calls.push(args)});
    const toast={kind:'toast',sequence:1,level:'info',message:'동적 주입을 쉬고 있습니다.',title:'씬판독기',options:{sceneState:'paused',timeOut:6000}};
    const state={jobId:'one',phase:'preparing',report:[toast]};
    progress(state);progress(state);assert.deepEqual(calls,[['info',toast.message,toast.title,toast.options]]);
    progress({...state,jobId:'two',phase:'completed',silent:true});assert.equal(calls.length,1);
    progress({...state,jobId:'two'});assert.equal(calls.length,1);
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
