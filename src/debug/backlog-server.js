import {withRequestLifetime} from '../adapters/request-lifetime.js';

const ROOT='/api/plugins/scene-reader-jev';
// These routes only report existing state. Do not send a room, warmTimezone,
// save request or generation request, and never retain response bodies.
export async function checkBacklogServer({request=globalThis.fetch,headers=()=>({}),timeoutMs=4000}={}) {
    const checks=[['plugin','/health','GET'],['runtime','/turn/capabilities','POST'],['backlog','/100log/connections/status','POST']];
    const results=await Promise.all(checks.map(async([name,path,method])=>{
        try {
            const result=await withRequestLifetime(async signal=>{
                const response=await request(ROOT+path,{method,headers:headers(),credentials:'same-origin',signal,
                    ...(method==='POST'?{body:'{}'}:{})});
                const type=response.headers?.get('content-type')||'';
                const responseType=/\bjson\b/i.test(type)?'json':/\bhtml\b/i.test(type)?'html':'other';
                let data=null;
                if(responseType==='json')try{data=await response.json();}catch{/* Keep only HTTP/type evidence. */}
                const result={httpStatus:response.status,responseType,redirected:Boolean(response.redirected)};
                if(response.url){
                    try {result.expectedPath=new URL(response.url,'https://diagnostic.invalid').pathname===ROOT+path;}catch{/* No URL retained. */}
                }
                if(response.ok&&name==='plugin')result.serviceMatched=data?.service==='scene-reader-jev';
                if(response.ok&&name==='runtime'&&/^\d+\.\d+\.\d+$/.test(data?.pluginVersion||''))result.pluginVersion=data.pluginVersion;
                if(response.ok&&name==='backlog')result.connectionStatusAvailable=Boolean(data?.providers&&typeof data.providers==='object'&&!Array.isArray(data.providers));
                return result;
            },{timeoutMs});
            return [name,result];
        }catch(error){return [name,{error:error?.code==='REQUEST_TIMEOUT'?'timeout':'request_failed'}];}
    }));
    return {status:'complete',...Object.fromEntries(results)};
}
