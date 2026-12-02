import {withRequestLifetime} from '../adapters/request-lifetime.js';
import {httpEvidence,boundedResponse} from './http-evidence.js';
import {isolatedRequest} from './isolated-request.js';

const ROOT='/api/plugins/scene-reader-jev';
const routes={runtime:['/turn/capabilities','POST'],backlog:['/100log/connections/status','POST'],store:['/100log/store/read','OPTIONS'],storage:['/storage/v2/capabilities','POST']};
const version=value=>/^\d+\.\d+\.\d+$/.test(value||'')?value:null;
const bool=value=>typeof value==='boolean'?value:null;
function serverReport(value){
    if(value?.schema!==1)return null;
    const names=['health',...Object.keys(routes)],files=['index.cjs','package.json','100log-store.cjs','100log-connections.cjs','turn-routes.cjs','native-config.cjs','route-diagnostics.cjs'];
    return {schema:1,loadedVersion:version(value.loadedVersion),diskVersion:version(value.diskVersion),
        build:/^[a-f0-9]{64}$/.test(value.build||'')?value.build:null,instance:/^[a-f0-9]{16}$/.test(value.instance||'')?value.instance:null,
        diskMatchesLoaded:bool(value.diskMatchesLoaded),releaseMatchesLoaded:bool(value.releaseMatchesLoaded),
        duplicateCandidates:Number.isInteger(value.duplicateCandidates)&&value.duplicateCandidates>=0&&value.duplicateCandidates<=80?value.duplicateCandidates:null,
        nodeMajor:Number.isInteger(value.nodeMajor)&&value.nodeMajor>0&&value.nodeMajor<100?value.nodeMajor:null,
        files:Object.fromEntries(files.map(file=>[file,Object.fromEntries(['present','loadedMatchesDisk','releaseMatchesLoaded'].map(key=>[key,bool(value.files?.[file]?.[key])]))])),
        routes:Object.fromEntries(names.map(name=>[name,bool(value.routes?.[name])])),
        observed:Object.fromEntries(names.filter(name=>value.observed?.[name]?.reached===true).map(name=>[name,{reached:true,finished:bool(value.observed[name].finished),httpStatus:Number.isInteger(value.observed[name].httpStatus)&&value.observed[name].httpStatus>=100&&value.observed[name].httpStatus<=599?value.observed[name].httpStatus:null}]))};
}
function batchId(){const bytes=new Uint8Array(12);globalThis.crypto.getRandomValues(bytes);return Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');}
async function checkTransport(request,headers,timeoutMs,id){
    async function probe(name,path,method){
        const url=ROOT+path+(name==='plugin'?'?scenelog_diagnostics=':'?scenelog_probe=')+id;
        let evidence;
        try{return await withRequestLifetime(async signal=>{
            const response=await request(url,{method,headers:headers(),credentials:'same-origin',cache:'no-store',signal,...(method==='POST'?{body:'{}'}:{})});
            evidence={method,...httpEvidence(response,url)};
            if(name==='store'&&response.ok){void response.body?.cancel?.().catch(()=>{});return evidence;}
            const body=await boundedResponse(response);evidence.bodyKind=body.bodyKind;
            if(response.ok&&name==='plugin'){evidence.serviceMatched=body.data?.service==='scene-reader-jev';evidence.server=serverReport(body.data?.diagnostics);}
            if(response.ok&&name==='runtime')evidence.pluginVersion=version(body.data?.pluginVersion)||evidence.pluginVersion;
            if(response.ok&&name==='backlog')evidence.connectionStatusAvailable=Boolean(body.data?.providers&&typeof body.data.providers==='object'&&!Array.isArray(body.data.providers));
            return evidence;
        },{timeoutMs});}catch(error){return {...evidence,error:error?.code==='REQUEST_TIMEOUT'?'timeout':'request_failed'};}
    }
    const entries=await Promise.all(Object.entries(routes).map(async([name,[path,method]])=>[name,await probe(name,path,method)]));
    // Read after the probes so server-side arrival records belong to this batch.
    return {plugin:await probe('plugin','/health','GET'),...Object.fromEntries(entries)};
}
export function interpretServerChecks(page,isolated){
    const findings=[];
    const server=page.plugin?.server||isolated?.plugin?.server;
    if(!server)findings.push('server_evidence_unavailable');
    if(server?.diskMatchesLoaded===false)findings.push('loaded_code_differs_from_disk');
    if(server?.releaseMatchesLoaded===false)findings.push('critical_files_differ_from_release');
    if(server?.duplicateCandidates>0)findings.push('duplicate_install_candidates');
    for(const name of Object.keys(routes)){
        const a=page[name],b=isolated?.[name];
        if(a?.httpStatus===404&&b?.httpStatus===200)findings.push(name+':page_transport_differs');
        if(server?.routes?.[name]===false)findings.push(name+':server_route_missing');
        const observed=page.plugin?.server?.observed?.[name];
        if(observed?.finished&&observed.httpStatus!==a?.httpStatus)findings.push(name+':server_client_status_differs');
        if(a?.httpStatus===404&&a.bodyKind==='route_not_found')findings.push(name+':route_not_found_response');
    }
    return {findings,rootCause:'not_confirmed',limitations:['same_origin_comparison_not_direct_server_connection','service_worker_and_proxy_can_affect_both_transports','unobserved_requests_do_not_prove_proxy_fault']};
}
export async function checkBacklogServer({request=globalThis.fetch,headers=()=>({}),timeoutMs=4000,createIsolated=isolatedRequest}={}){
    let isolated=null;
    try{isolated=createIsolated?.();}catch{}
    try{
        const [page,clean]=await Promise.all([checkTransport(request,headers,timeoutMs,batchId()),isolated?checkTransport(isolated.request,headers,timeoutMs,batchId()):null]);
        return {status:'complete',...page,isolated:clean||{status:'unavailable'},
            browser:{serviceWorkerControlled:Boolean(globalThis.navigator?.serviceWorker?.controller),secureContext:globalThis.isSecureContext===true},
            assessment:interpretServerChecks(page,clean)};
    }finally{isolated?.close();}
}
