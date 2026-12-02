// A blank same-origin realm bypasses page-level fetch wrappers only. It does
// not bypass service workers, authentication, a proxy or the server network.
export function isolatedRequest(document=globalThis.document){
    let frame;
    try{
        if(!document?.body)return null;
        frame=document.createElement('iframe');frame.hidden=true;frame.setAttribute('aria-hidden','true');frame.src='about:blank';
        document.body.append(frame);
        const request=frame.contentWindow?.fetch?.bind(frame.contentWindow);
        if(!request){frame.remove();return null;}
        return {request,close:()=>frame.remove()};
    }catch{frame?.remove();return null;}
}
