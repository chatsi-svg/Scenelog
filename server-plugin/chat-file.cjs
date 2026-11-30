const fs=require('node:fs');
const {isDeepStrictEqual:equal}=require('node:util');
const parse=text=>text.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line));
const swipeKeys=['swipes','swipe_id','swipe_info'];
function defaultSwipe(row){
    if(row.is_user||row.extra?.isSmallSys||row.swipe_id!==0||!Array.isArray(row.swipes)||row.swipes.length!==1||row.swipes[0]!==row.mes)return false;
    const info={extra:{}};
    for(const key of ['send_date','gen_started','gen_finished'])if(row[key]!==undefined)info[key]=row[key];
    return equal(row.swipe_info,[info]);
}
function comparable(row){
    const result={...row};
    if(defaultSwipe(row))for(const key of swipeKeys)delete result[key];
    if(Number.isSafeInteger(row.extra?.token_count)&&row.extra.token_count>=0){
        result.extra={...row.extra};delete result.extra.token_count;
    }
    if(equal(result.extra,{}))delete result.extra;
    return result;
}
const crypto=require('node:crypto');
const salt=crypto.randomBytes(32);
const digest=value=>crypto.createHmac('sha256',salt).update(JSON.stringify(value)??'undefined').digest('hex').slice(0,16);
const safeJob=id=>/^[a-f0-9]{64}$/.test(id)?id:digest(id);
const record=value=>value!==null && typeof value==='object' && !Array.isArray(value);
const messageFields=new Set(['name','is_user','is_system','send_date','mes','swipes','swipe_id','swipe_info','is_hidden','extra','gen_started','gen_finished']);
const extraFields=new Set(['isHidden','reasoning','media','file','files','sceneLogTurnId','ooc_chat','token_count','gen_id']);
function difference(a,b){
    if(a===b)return null;
    function diff(field,left,right,index){
        return {field,...(index!==undefined?{index}:{}),expectedHash:digest(left),actualHash:digest(right)};
    }
    try{
        const left=parse(a),right=parse(b);
        if(left.length!==right.length)return diff('messageCount',left.length-1,right.length-1);
        const {chat_metadata:l,...lh}=left[0],{chat_metadata:r,...rh}=right[0];
        if(!equal(lh,rh))return diff('header',lh,rh);
        if((l!==undefined&&!record(l))||(r!==undefined&&!record(r)))return diff('chat_metadata.type',l,r);
        if(!equal(l?.integrity,r?.integrity))return diff('chat_metadata.integrity',l?.integrity,r?.integrity);
        for(let i=1;i<left.length;i++){
            if(equal(left[i],right[i]))continue;
            const x=comparable(left[i]),y=comparable(right[i]);
            for(const k of new Set([...Object.keys(x),...Object.keys(y)])){
                if(equal(x[k],y[k]))continue;
                if(k==='extra' && record(x.extra??{}) && record(y.extra??{})){
                    for(const e of new Set([...Object.keys(x.extra??{}),...Object.keys(y.extra??{})])){
                        if(!equal(x.extra?.[e],y.extra?.[e]))return diff(extraFields.has(e)?'extra.'+e:'extra.other',x.extra?.[e],y.extra?.[e],i-1);
                    }
                }
                return diff(messageFields.has(k)?k:'message.other',x[k],y[k],i-1);
            }
        }
        return null;
    }catch{return diff('chat.fileFormat',a,b);}
}
// Apply worker metadata edits to the newest file. A concurrent edit to the
// same leaf wins, including deletion. Treat arrays as single values.
function mergedMetadata(base,disk,next){
    if(equal(base,disk))return next;
    if(equal(base,next))return disk;
    if(!record(disk)||!record(next)||(base!==undefined&&!record(base)))return disk;
    const merged=Object.create(null);
    const own=(obj,k)=>obj&&Object.hasOwn(obj,k)?obj[k]:undefined;
    for(const key of new Set([...Object.keys(disk),...Object.keys(next)])){
        const value=mergedMetadata(own(base,key),own(disk,key),own(next,key));
        if(value!==undefined)merged[key]=value;
    }
    return merged;
}
// Carry forward display fields recorded by ST while this worker was generating.
// The reply being replaced or extended is excluded by the caller's prefix.
function checkedRows(file,expected,next,prefix=next.length-1,workerHeader,check='chat.write'){
    const current=fs.readFileSync(file,'utf8');
    const mismatch=difference(expected,current);
    if(mismatch)throw Object.assign(new Error('TURN_SOURCE_CHANGED'),{code:'TURN_SOURCE_CHANGED',check,mismatch});
    const disk=parse(current),base=current===expected?disk:parse(expected);
    const metadata=mergedMetadata(workerHeader?workerHeader.chat_metadata:base[0].chat_metadata,disk[0].chat_metadata,next[0].chat_metadata);
    next[0]={...next[0]};
    if(metadata===undefined)delete next[0].chat_metadata;
    else next[0].chat_metadata=metadata;
    for(let i=1;i<=Math.min(prefix,disk.length-1,next.length-1);i++){
        const before=disk[i],after=next[i],count=before.extra?.token_count;
        const addSwipe=!swipeKeys.some(key=>Object.hasOwn(after,key))&&defaultSwipe(before);
        const keepCount=Number.isSafeInteger(count)&&count>=0&&count!==after.extra?.token_count&&
            (after.extra?.token_count===undefined||after.extra.token_count===base[i].extra?.token_count);
        if(!addSwipe&&!keepCount)continue;
        // Scene processing can add its own metadata to the same stored message.
        // Keep a count only for the same text, reasoning, attachments and swipe.
        if(['name','is_user','is_system','mes'].some(key=>before[key]!==after[key])||
            ['send_date','gen_started','gen_finished'].some(key=>JSON.stringify(before[key])!==JSON.stringify(after[key]))||
            (before.swipe_id??0)!==(after.swipe_id??0)||
            (before.extra?.reasoning??'')!==(after.extra?.reasoning??'')||
            ['media','file','files'].some(key=>!equal(before.extra?.[key],after.extra?.[key])))continue;
        const merged={...after};next[i]=merged;
        if(addSwipe)for(const key of swipeKeys)merged[key]=before[key];
        if(keepCount)merged.extra={...merged.extra,token_count:count};
    }
    return next;
}
module.exports={checkedRows,difference,safeJob};
