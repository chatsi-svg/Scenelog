import {digest} from './shared-document.js';

// Only a failed session commit opts in. Never merge divergent story data or
// retry model inference. A revision-only change can reuse the prepared result.
export function createConflictRecovery({post,capture,isCurrent,applyFresh,noteDiagnostic}) {
    return async function storagePost(route,body={},options={}) {
        const baseline=route==='transaction'?capture(body.chatKey):null;
        try { return await post(route,body,options); }
        catch(error) {
            if(error?.code!=='STORAGE_CONFLICT'||error.httpStatus!==409||!baseline)throw error;
            const assertCurrent=()=>{
                options.signal?.throwIfAborted();
                if(!isCurrent(body.chatKey,baseline))throw Object.assign(new Error('대화나 저장 상태가 바뀌어 이전 결과를 저장하지 않았습니다.'),{code:'STORAGE_STALE_CHAT'});
                options.validate?.();
            };
            const report=(code,status)=>noteDiagnostic?.('storage_conflict',{module:'src/storage/conflict-recovery.js',phase:'commit',code,status,attempt:1});
            assertCurrent();report('STORAGE_CONFLICT_REFRESH','started');
            let fresh;
            try { fresh=await post('bootstrap',{chatKey:body.chatKey},{signal:options.signal}); }
            catch(refreshError) {
                assertCurrent();report('STORAGE_CONFLICT_REFRESH_FAILED','failed');throw error;
            }
            assertCurrent();
            if(!fresh?.chat||!Array.isArray(fresh.history)){
                report('STORAGE_CONFLICT_REFRESH_FAILED','failed');throw error;
            }
            const unchanged=digest(baseline.session())===digest({chat:fresh.chat,history:fresh.history});
            if(!unchanged){
                applyFresh(body.chatKey,fresh,baseline);
                report('STORAGE_CONFLICT_CONTENT_CHANGED','failed');throw error;
            }
            report('STORAGE_CONFLICT_REVISION_ONLY','info');
            try {
                assertCurrent();
                const result=await post(route,body,options);
                assertCurrent();
                noteDiagnostic?.('storage_resolution',{module:'src/storage/conflict-recovery.js',phase:'v2/operations/commit',storageScope:error.storageScope||'',status:'succeeded',code:'STORAGE_REVISION_RECOVERED',attempt:1});
                return result;
            } catch(retryError) {
                // The read snapshot is safe for the next run. Preserve newer local
                // edits, and never overwrite a second remote change by retrying.
                assertCurrent();applyFresh(body.chatKey,fresh,baseline);
                report('STORAGE_CONFLICT_RETRY_FAILED','failed');throw retryError;
            }
        }
    };
}
