const fs=require('node:fs');
const path=require('node:path');
const {createRequire}=require('node:module');
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const failure=code=>Object.assign(new Error(code),{code});

// Merge only macro variables/account preferences changed by this job. Other UI
// settings are read fresh and remain owned by the normal SillyTavern settings API.
function commitUserSettings(directories,changes,{serverRoot=process.cwd()}={}) {
    if(!changes?.some(group=>group.entries?.length))return [];
    const root=fs.realpathSync(directories.root),file=path.join(root,'settings.json');
    if(fs.realpathSync(file)!==file)throw failure('TURN_SETTINGS_PATH_INVALID');
    const original=fs.readFileSync(file,'utf8'),settings=JSON.parse(original);
    let changed=false;
    for(const group of changes) {
        let target;
        if(group.kind==='variables') {
            settings.extension_settings??={};settings.extension_settings.variables??={};settings.extension_settings.variables.global??={};target=settings.extension_settings.variables.global;
        }else if(group.kind==='accountStorage'){settings.accountStorage??={};target=settings.accountStorage;}
        else throw failure('TURN_SETTINGS_INVALID');
        for(const entry of group.entries) {
            if(entry.remove?!Object.hasOwn(target,entry.key):Object.hasOwn(target,entry.key)&&equal(target[entry.key],entry.value))continue;
            if(Object.hasOwn(target,entry.key)!==entry.beforeExists||!equal(target[entry.key],entry.before))throw failure('TURN_SETTINGS_CHANGED');
            changed=true;
            if(entry.remove)delete target[entry.key];
            else Object.defineProperty(target,entry.key,{value:entry.value,writable:true,enumerable:true,configurable:true});
        }
    }
    if(!changed)return changes;
    if(fs.readFileSync(file,'utf8')!==original)throw failure('TURN_SETTINGS_CHANGED');
    const require=createRequire(path.join(serverRoot,'package.json'));
    require('write-file-atomic').sync(file,JSON.stringify(settings,null,4),'utf8');
    return changes;
}
module.exports={commitUserSettings};
