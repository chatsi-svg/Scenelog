import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../src/adapters/server-input.js',import.meta.url),'utf8');
const load=new Function('document','Event','modules',source.replace('export async function','async function')
    .replace(/import\('([^']+)'\)/g,(_,name)=>`Promise.resolve(modules[${JSON.stringify(name)}])`)+'\nreturn bindServerInput;');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function fixture({accepted=true,command=false}={}) {
    const listeners={},textarea={id:'send_textarea',value:'{{incglobalvar::counter}} Raw input',dispatchEvent(){}},calls=[];
    const document={getElementById:()=>textarea,querySelector:()=>null,addEventListener:(name,fn)=>{listeners[name]=fn;}};
    const context={chatId:'room',chat:[],powerUserSettings:{},onlineStatus:'connected',eventTypes:{GENERATION_STARTED:'start',GENERATION_AFTER_COMMANDS:'after'},
        eventSource:{emit:async name=>calls.push(name)}};
    const native={is_send_press:false,swipeState:'none',saveSettings:async()=>calls.push('save-settings'),processCommands:async()=>command};
    let waiting=false,cancelled=0,release;
    const modules={'/script.js':native,'/scripts/chats.js':{hasPendingFileAttachment:()=>false},'/scripts/RossAscends-mods.js':{shouldSendOnEnter:()=>true},
        '/scripts/slash-commands.js':{},'/scripts/popup.js':{Popup:{util:{isPopupOpen:()=>false}}}};
    const bind=load(document,class {constructor(type){this.type=type;}},modules);
    await bind({context:()=>context,enabled:()=>true,watching:()=>waiting,lock(){},notice(){},cancel:async()=>cancelled++,
        submit:async(_ctx,kind,_action,boundary)=>{calls.push({kind,boundary});await new Promise(resolve=>release=resolve);waiting=accepted;return {accepted};}});
    function event(name,{key,target=textarea,...extra}={}) {
        const event={key,target,prevented:false,stopped:false,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;},...extra};
        listeners[name](event);return event;
    }
    return {context,textarea,calls,event,release:()=>release?.(),get cancelled(){return cancelled;}};
}
test('native send owns raw input, blocks rapid duplicate Enter, and clears only after acceptance',async()=>{
    const f=await fixture(),first=f.event('keydown',{key:'Enter'});
    assert.ok(first.prevented&&first.stopped);const duplicate=f.event('keydown',{key:'Enter'});assert.ok(duplicate.stopped);
    await tick();assert.equal(f.calls.filter(call=>call.kind).length,1);assert.equal(f.context.chat.length,0);
    assert.equal(f.calls.find(call=>call.kind).boundary.input,'{{incglobalvar::counter}} Raw input');
    assert.ok(f.textarea.value);f.release();await tick();assert.equal(f.textarea.value,'');
    f.event('keydown',{key:'Escape'});await tick();assert.equal(f.cancelled,1);
});
test('unaccepted sends preserve input and accepted sends preserve newly typed text',async()=>{
    for(const accepted of [false,true]){
        const f=await fixture({accepted});f.event('keydown',{key:'Enter'});await tick();
        if(accepted)f.textarea.value='New draft';
        const expected=f.textarea.value;f.release();await tick();assert.equal(f.textarea.value,expected);
    }
});
test('IME, modified Enter and slash command completion retain the original input flow',async()=>{
    const f=await fixture({command:true});
    assert.equal(f.event('keydown',{key:'Enter',isComposing:true}).stopped,false);
    assert.equal(f.event('keydown',{key:'Enter',shiftKey:true}).stopped,false);
    f.event('keydown',{key:'Enter'});await tick();assert.equal(f.calls.filter(call=>call.kind).length,0);
    assert.ok(f.textarea.value);
});
