// Reuse the original activity/toast renderers for server events, once per event.
export function createServerProgress({status,activity,startActivity=activity,clearActivity=()=>{},toast}) {
    let jobId,lastSequence=0;
    const working=new Set();
    return state=>{
        if(jobId!==state.jobId){
            for(const owner of working)clearActivity(owner);
            working.clear();jobId=state.jobId;lastSequence=0;
        }
        const reports=state.report||[];
        let currentStatus;
        for(const report of reports){
            if(report.kind==='status')currentStatus=report;
        }
        if(currentStatus?.text)status(currentStatus.text);
        if(!state.silent){
            let visible=reports;
            if(state.restoring){
                const current=new Map();
                for(const report of reports){
                    if(report.kind!=='activity')continue;
                    const owner=report.owner||'scene';
                    if(report.done||report.error)current.delete(owner);
                    else current.set(owner,report);
                }
                visible=[...current.values()].sort((a,b)=>a.sequence-b.sequence);
            }
            for(const report of visible){
                if(!Number.isInteger(report.sequence)||report.sequence<=lastSequence)continue;
                if(report.kind==='activity'&&report.text){
                    const render=report.reset?startActivity:activity;
                    const owner=report.owner||'scene';
                    render(report.text,{owner,done:Boolean(report.done),error:Boolean(report.error)});
                    if(report.done||report.error)working.delete(owner);
                    else working.add(owner);
                }
                if(report.kind==='toast')toast(report.level,report.message,report.title,report.options||{});
                lastSequence=report.sequence;
            }
            if(['completed','failed','stale','cancelled','interrupted'].includes(state.phase)){
                for(const owner of working)activity(state.phase==='completed'?'작업 완료':'작업 중단',{owner,done:true,error:state.phase==='failed'});
                working.clear();
            }
        }
        lastSequence=Math.max(lastSequence,...reports.map(report=>Number(report.sequence)||0));
    };
}
