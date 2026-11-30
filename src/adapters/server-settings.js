// Server changes are cumulative from the original snapshot. After an input
// checkpoint, compare the next update to what we applied, preserving local edits.
export function createServerSettingsSync() {
    let jobId;
    const applied=new Map();
    return (ctx,state)=>{
        if(jobId!==state.jobId){jobId=state.jobId;applied.clear();}
        for(const group of state.settingsChanges||[]){
            const target=group.kind==='variables'?((ctx.extensionSettings.variables??={}).global??={}):ctx.accountStorage?.getState?.();
            if(!target)continue;
            for(const entry of group.entries){
                const key=group.kind+':'+entry.key,previous=applied.get(key);
                const beforeExists=previous?!previous.remove:entry.beforeExists,before=previous?previous.value:entry.before;
                if(Object.hasOwn(target,entry.key)!==beforeExists||JSON.stringify(target[entry.key])!==JSON.stringify(before))continue;
                if(group.kind==='accountStorage'){
                    if(entry.remove)ctx.accountStorage.removeItem(entry.key);else ctx.accountStorage.setItem(entry.key,entry.value);
                }else if(entry.remove)delete target[entry.key];
                else Object.defineProperty(target,entry.key,{value:entry.value,writable:true,enumerable:true,configurable:true});
                applied.set(key,entry);
            }
        }
    };
}
