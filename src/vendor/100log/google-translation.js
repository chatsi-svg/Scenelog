// Use the host's translation endpoint; no browser CORS proxy or AI profile is needed.
export async function translateGoogle(value,{request=globalThis.fetch,headers={},signal}={}) {
    const text=String(value??'').trim();if(!text)return '';
    let response;
    try{
        response=await request('/api/translate/google',{
            method:'POST',credentials:'same-origin',headers:{...headers,'Content-Type':'application/json'},
            body:JSON.stringify({text,lang:'ko'}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000),
        });
    }catch(error){
        if(['TimeoutError','AbortError'].includes(error?.name))throw new Error('Google 번역 연결 시간이 초과됐어요.');
        throw new Error('실리태번의 Google 번역 기능에 연결하지 못했어요. 서버 연결을 확인해 주세요.');
    }
    if(!response.ok){
        if(response.status===429)throw new Error('Google 번역 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.');
        if([401,403].includes(response.status))throw new Error(`실리태번 번역 요청의 접속 권한을 확인해 주세요 (${response.status}).`);
        if(response.status===404)throw new Error('실리태번의 Google 번역 기능을 찾지 못했어요. 실리태번 버전을 확인해 주세요.');
        throw new Error(`Google 번역 오류 (${response.status})`);
    }
    let translated;
    try{translated=(await response.text()).trim();}catch{throw new Error('Google 번역 응답을 읽지 못했어요.');}
    if(!translated)throw new Error('Google 번역 결과가 비어 있어요.');
    return translated;
}
