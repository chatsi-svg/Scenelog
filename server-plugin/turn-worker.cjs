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
    return state && {jobId:state.jobId, kind:state.kind, source:state.source, phase:state.phase, saved:state.saved, inputSaved:state.inputSaved,chatRevision:state.chatRevision,failedPhase:state.failedPhase,error:state.error,report:state.report,result:state.result,settingsChanges:state.settingsChanges};
}

async function status(root, room) {
    const file = fileFor(root, room);
    const state = await read(file);
    if (state && !terminal.has(state.phase) && !running.has(file))
        return {...publicState(state), phase:'interrupted'};
    const live=running.get(file)?.host;
    return publicState(live?{...state,
        ...(live.report?{report:live.report()}:{}),
        ...(live.inputSaved?{inputSaved:live.inputSaved()}:{}),
        ...(live.outputSaved?{saved:live.outputSaved()}:{}),
        ...(live.chatRevision?{chatRevision:live.chatRevision()}:{}),
        ...(live.settingsChanges?{settingsChanges:live.settingsChanges()}:{}),
    }:state);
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
            if ((prior?.jobId ?? null) !== previousJobId || running.has(file))
                throw conflict('TURN_ROOM_CHANGED');
            // An interrupted process has no live owner. The matching previousJobId
            // is the explicit retry boundary; a live job remains protected above.
            if (!await host.sourceIsCurrent(input)) throw conflict('TURN_SOURCE_CHANGED');
            const state = {jobId, kind:input.kind, source, phase:'accepted', saved:false};
            const persist = () => atomic(root, file, JSON.stringify(state));
            await persist();
            const accepted = publicState(state);
            const task = Promise.resolve().then(async () => {
                async function phase(name) {
                    state.phase = name;
                    if(host.report)state.report=host.report();
                    if(host.inputSaved)state.inputSaved=host.inputSaved();
                    if(host.outputSaved)state.saved=host.outputSaved();
                    if(host.chatRevision)state.chatRevision=host.chatRevision();
                    if(host.settingsChanges)state.settingsChanges=host.settingsChanges();
                    await persist();
                }
                async function guard() {
                    if (!await host.sourceIsCurrent(input)) throw conflict('TURN_SOURCE_CHANGED');
                }
                try {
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
                    await phase(state.error === 'TURN_SOURCE_CHANGED' ? 'stale' : state.error==='TURN_CANCELLED'?'cancelled':'failed');
                } finally {
                    await host.close?.();
                }
            }).finally(() => running.delete(file));
            running.set(file, {task,host});
            // If storage itself fails, the last checkpoint stays interrupted.
            void task.catch(() => {});
            return accepted;
        });
    }
    return {submit,status};
}
module.exports = {createTurnWorker,status};
