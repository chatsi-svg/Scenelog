const version=value=>/^\d+\.\d+\.\d+$/.test(value||'')?value:null;
export function httpEvidence(response,url){
    const get=name=>response.headers?.get?.(name)||'';
    const type=get('content-type');
    const result={httpStatus:response.status,responseType:/\bjson\b/i.test(type)?'json':/\bhtml\b/i.test(type)?'html':'other',redirected:Boolean(response.redirected)};
    try{if(response.url){const expected=new URL(url,globalThis.location?.href||'https://diagnostic.invalid');const actual=new URL(response.url,expected);result.expectedPath=actual.pathname===expected.pathname;result.sameOrigin=actual.origin===expected.origin;}}catch{}
    result.pluginVersion=version(get('x-scenelog-plugin'));
    result.build=/^[a-f0-9]{64}$/.test(get('x-scenelog-build'))?get('x-scenelog-build'):null;
    result.instance=/^[a-f0-9]{16}$/.test(get('x-scenelog-instance'))?get('x-scenelog-instance'):null;
    result.intermediaryHeaders={via:Boolean(get('via')),cloudflare:Boolean(get('cf-ray')),cache:Boolean(get('x-cache'))};
    return result;
}
// Only fixed classifications leave this function. Never retain text, URLs or headers.
export async function boundedResponse(response,limit=65536){
    if(response.body?.getReader){
        const reader=response.body.getReader(),decoder=new TextDecoder();let text='',bytes=0;
        try{
            for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>limit){void reader.cancel().catch(()=>{});return {data:null,bodyKind:'too_large'};}text+=decoder.decode(value,{stream:true});}
            text+=decoder.decode();return classify(text);
        }finally{reader.releaseLock();}
    }
    if(typeof response.text==='function')return classify((await response.text()).slice(0,limit));
    try{return {data:await response.json(),bodyKind:'json'};}catch{return {data:null,bodyKind:'unreadable'};}
}
function classify(text){
    try{return {data:JSON.parse(text),bodyKind:'json'};}catch{}
    return {data:null,bodyKind:/Cannot\s+(?:GET|POST)\s+\/?(?:api\/plugins\/)?scene-reader-jev\//i.test(text)?'route_not_found':/<(?:!doctype\s+html|html|body)\b/i.test(text)?'html':'other'};
}
