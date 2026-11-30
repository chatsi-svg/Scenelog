const path = require('node:path');
const {atomic, id, read, writer} = require('./storage/paths.cjs');

const running = new Map();
const terminal = new Set(['completed', 'failed', 'stale','cancelled']);
function conflict(code) {
    return Object.assign(new Error(code), {code, status:409});
}
function fileFor(root, room) {
    return path.join(root, 'storage-v2', 'turns', id(room) + '.json');
}
function publicState(state) {
    return state && {jobId:state.jobId, kind:state.kind, actionName:state.actionName, source:state.source, phase:state.phase, saved:state.saved, inputSaved:state.inputSaved,chatRevision:state.chatRevision,failedPhase:state.failedPhase,error:state.error,report:state.report,timings:state.timings,result:state.result,settingsChanges:state.settingsChanges};
}

async function status(root, room, {after,jobId}={}) {
    const file = fileFor(root, room);
    let entry=running.get(file);
    if(entry && entry.state.jobId===jobId && entry.revision===after && !terminal.has(entry.state.phase)){
        await new Promise(resolve=>{
            const done=()=>{clearTimeout(timer);entry.waiters.delete(done);resolve();};
            const timer=setTimeout(done,15000);
            entry.waiters.add(done);
        });
        entry=running.get(file);
    }
    const state = entry?.state || await read(file);
    if (state && !terminal.has(state.phase) && !running.has(file))
        return {...publicState(state), phase:'interrupted'};
    const live=entry?.host;
    if(!live)return publicState(state);
    return {...publicState({...state,
        ...(live.report?{report:live.report()}:{}),
        ...(live.inputSaved?{inputSaved:live.inputSaved()}:{}),
        ...(live.outputSaved?{saved:live.outputSaved()}:{}),
        ...(live.chatRevision?{chatRevision:live.chatRevision()}:{}),
        ...(live.settingsChanges?{settingsChanges:live.settingsChanges()}:{}),
    }),revision:entry.revision,...(live.preview?.()?{preview:live.preview()}: {})};
}

// The host must perform an atomic source check inside saveReply and make both
// saveReply and collect idempotent using jobId. No client connection owns this job.
function createTurnWorker(host) {
    async function submit(root, input) {
        const {room, jobId, source, previousJobId = null} = input;
        const file = fileFor(root, room);
        id(jobId);
        id(source);
        return writer(root, async () => {
            const prior = await read(file);
            if (prior?.jobId === jobId) {
                if (prior.source !== source) throw conflict('TURN_INPUT_CHANGED');
                return status(root, room);
            }
            const previous=running.get(file);
            const following=previous?.state.phase==='collecting' && previous.host.outputSaved?.()
                && input.kind==='normal' && input.snapshot?.rawInput;
            if ((prior?.jobId ?? null) !== previousJobId || (previous && !following))
                throw conflict('TURN_ROOM_CHANGED');
            // An interrupted process has no live owner. The matching previousJobId
            // is the explicit retry boundary; a live job remains protected above.
            if (!await host.sourceIsCurrent(input)) throw conflict('TURN_SOURCE_CHANGED');
            const state = {jobId, kind:input.kind, actionName:input.action?.name, source, phase:'accepted', saved:false};
            const persist = () => atomic(root,file,JSON.stringify(terminal.has(state.phase)?state:{
                jobId,source,kind:state.kind,actionName:state.actionName,phase:state.phase,saved:state.saved,inputSaved:state.inputSaved,chatRevision:state.chatRevision,
            }));
            const entry={state:{...state},host,revision:0,waiters:new Set()};
            const changed=()=>{entry.revision++;for(const wake of entry.waiters)wake();};
            host.onChange=changed;
            running.set(file,entry);
            try{await persist();}catch(error){
                if(previous)running.set(file,previous);else running.delete(file);
                throw error;
            }
            const accepted = publicState(state);
            const task = Promise.resolve().then(async () => {
                let phaseStarted=performance.now();
                async function phase(name) {
                    const durationMs=Math.round(performance.now()-phaseStarted);
                    state.timings=[...(state.timings||[]),{stage:state.phase,durationMs}].slice(-12);
                    phaseStarted=performance.now();
                    state.phase = name;
                    if(host.report)state.report=host.report();
                    if(host.inputSaved)state.inputSaved=host.inputSaved();
                    if(host.outputSaved)state.saved=host.outputSaved();
                    if(host.chatRevision)state.chatRevision=host.chatRevision();
                    if(host.settingsChanges)state.settingsChanges=host.settingsChanges();
                    await writer(root,()=>running.get(file)===entry?persist():undefined);
                    if(!terminal.has(name)){entry.state={...state};changed();}
                }
                async function guard() {
                    if (!await host.sourceIsCurrent(input)) throw conflict('TURN_SOURCE_CHANGED');
                }
                try {
                    if(following){
                        // The previous collector still owns the room's write transaction.
                        // The next input is already accepted and survives the client leaving.
                        const signal=host.signal;
                        signal?.throwIfAborted();
                        const {promise, reject}=Promise.withResolvers();
                        const stop=()=>reject(signal.reason);
                        signal?.addEventListener('abort',stop,{once:true});
                        try{await Promise.race([input.sourceEvents?.length?previous.task:previous.host.sceneSettled||previous.task,promise]);}
                        finally{signal?.removeEventListener('abort',stop);}
                    }
                    await host.rebaseAfterCollection?.(following?previous.task:null,following?previous.host:null);
                    await guard();
                    await phase('preparing');
                    const prompt = await host.prepare(input);
                    await guard();
                    await phase('generating');
                    const draft = await host.generate(input, prompt);
                    await guard();
                    await phase('reviewing');
                    const reply = await host.review(input, draft);
                    await guard();
                    await phase('saving');
                    const receipt = await host.saveReply(input, reply);
                    state.saved = true;
                    await phase('collecting');
                    await host.collect(input, receipt);
                    if(host.result)state.result=host.result();
                    if(host.settingsChanges)state.settingsChanges=host.settingsChanges();
                    await phase('completed');
                } catch (error) {
                    const err = host.resolveError?.(error) ?? error;
                    state.error = /^TURN_[A-Z_]+$/.test(err.code || '') ? err.code : 'TURN_STAGE_FAILED';
                    state.failedPhase = state.phase;
                    host.recordFailure?.(err,state.phase,state.error);
                    await phase(state.error === 'TURN_SOURCE_CHANGED' ? 'stale' : state.error==='TURN_CANCELLED'?'cancelled':'failed');
                } finally {
                    await host.close?.();
                    if(following)await previous.task;
                }
            }).finally(() => {if(running.get(file)===entry)running.delete(file);changed();});
            entry.task=task;
            // If storage itself fails, the last checkpoint stays interrupted.
            void task.catch(() => {});
            return accepted;
        });
    }
    return {submit,status};
}
module.exports = {createTurnWorker,status};
