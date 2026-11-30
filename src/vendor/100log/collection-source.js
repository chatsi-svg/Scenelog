import {stripCollectionRanges} from './collection-ranges.js';
const VOID=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);

// Scan tags with quoted attributes and nesting before splitting messages into batches.
// Masking preserves original source offsets; hidden text can never become evidence.
export function collectionText(value,ranges=[],preserveLength=false){
    const text=stripCollectionRanges(value,ranges,true),spans=[],stack=[];
    let i=0,outer=-1;
    while(i<text.length){
        const start=text.indexOf('<',i);if(start<0)break;
        if(text.startsWith('<!--',start)||text.startsWith('<![CDATA[',start)){
            const marker=text.startsWith('<!--',start)?'-->':']]>';
            const end=text.indexOf(marker,start+4),to=end<0?text.length:end+marker.length;
            if(!stack.length)spans.push([start,to]);i=to;continue;
        }
        const match=/^<\s*(\/?)\s*([a-zA-Z][\w:.-]*)(?=[\s/>]|$)/.exec(text.slice(start));
        if(!match){i=start+1;continue;}
        let quote='',end=start+match[0].length;
        for(;end<text.length;end++){
            const c=text[end];
            if(quote){if(c===quote)quote='';}
            else if(c==='"'||c==="'")quote=c;
            else if(c==='>')break;
        }
        if(end===text.length){spans.push([stack.length?outer:start,text.length]);stack.length=0;break;}
        const name=match[2].toLowerCase(),closing=Boolean(match[1]),self=/\/\s*>$/.test(text.slice(start,end+1))||VOID.has(name);
        if(closing){
            const at=stack.lastIndexOf(name);
            if(at>=0){stack.length=at;if(!stack.length){spans.push([outer,end+1]);outer=-1;}}
            else if(!stack.length)spans.push([start,end+1]);
        }else if(self){if(!stack.length)spans.push([start,end+1]);}
        else{if(!stack.length)outer=start;stack.push(name);}
        i=end+1;
    }
    if(stack.length)spans.push([outer,text.length]);
    let cursor=0,out='';
    for(const [from,to] of spans){if(from<cursor)continue;out+=text.slice(cursor,from)+text.slice(from,to).replace(/[^\r\n]/g,' ');cursor=to;}
    out+=text.slice(cursor);
    return preserveLength?out:out.replace(/[ \t]+/g,' ').trim();
}
export const collectionRows=rows=>(rows||[]).map(row=>({...row,text:collectionText(row.text)})).filter(row=>row.text.trim());

export function collectionContext(ctx,start,ranges=[]){
    const rows=[];
    for(let id=start-1;id>=0&&rows.length<8;id--){
        const message=ctx.chat[id];
        if(!message||message.is_system||message.is_hidden||message.hidden)continue;
        const text=collectionText(message.mes,ranges).slice(-1800);if(!text.trim())continue;
        rows.push({id,name:message.name??(message.is_user?ctx.name1:ctx.name2),text});
    }
    return rows.reverse();
}
