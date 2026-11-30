// Reuse the original activity/toast renderers for server events, once per event.
export function createServerProgress({status,activity,startActivity=activity,toast}) {
    let jobId,lastSequence=0,lastPhase;
    return state=>{
        if(jobId!==state.jobId){jobId=state.jobId;lastSequence=0;lastPhase=undefined;}
        const reports=state.report||[];
        let currentStatus;
        const activities=new Map();
        for(const report of reports){
            if(report.kind==='status')currentStatus=report;
            if(report.kind==='activity')activities.set(report.owner||'scene',report);
        }
        if(currentStatus?.text)status(currentStatus.text);
        if(!state.silent){
            for(const report of reports){
                if(!Number.isInteger(report.sequence)||report.sequence<=lastSequence)continue;
                if(report.kind==='activity'&&report.text){
                    const render=report.reset?startActivity:activity;
                    render(report.text,{owner:report.owner||'scene',done:Boolean(report.done),error:Boolean(report.error)});
                }
                if(report.kind==='toast')toast(report.level,report.message,report.title,report.options||{});
                lastSequence=report.sequence;
            }
            if(lastPhase!==state.phase&&['completed','failed','stale','cancelled','interrupted'].includes(state.phase))
                for(const [owner,report] of activities)activity(report.text,{owner,done:true,error:Boolean(report.error)||state.phase!=='completed'});
        }
        lastSequence=Math.max(lastSequence,...reports.map(report=>Number(report.sequence)||0));
        lastPhase=state.phase;
    };
}
