const http = require('node:http');
const https = require('node:https');
const {createHash}=require('node:crypto');
const {createModelRequestQueue, isModelRequest} = require('./model-requests.cjs');

const models = createModelRequestQueue();
// The browser tokenizer remembers message counts across turns. Keep only the
// hash and integer for this deterministic local endpoint when a worker exits.
const tokenCounts=new Map();
const MAX_RESPONSE_BYTES = 100_000_000;
const googleTranslate = url => url.protocol === 'https:' && url.hostname === 'translate.googleapis.com'
    && url.pathname === '/translate_a/single';
function failure(code) {
    return Object.assign(new Error(code), {code});
}
function allowed(pathname) {
    return pathname.startsWith('/api/plugins/scene-reader-jev/')
        || /^\/api\/backends\/(?:chat|text)-completions\/(?:generate(?:-stream)?|bias)$/.test(pathname)
        || /^\/api\/(?:backends\/kobold|novelai)\/generate(?:-stream)?$/.test(pathname)
        || /^\/api\/horde\/(?:generate-text|task-status|cancel-task|text-models|text-workers)$/.test(pathname)
        || pathname.startsWith('/api/tokenizers/')
        || ['/api/worldinfo/get','/api/characters/chats','/api/characters/get',
            '/api/stats/get','/api/stats/update','/api/images/upload','/thumbnail'].includes(pathname)
        || /^\/(?:user\/(?:images|files)\/|characters\/)/.test(pathname);
}
function localRequest(url, options, signal) {
    return new Promise((resolve,reject) => {
        const headers = Object.fromEntries(new Headers(options.headers));
        const transport = url.protocol === 'https:' ? https : http;
        const request = transport.request(url, {
            method:options.method || 'GET', headers, signal,
            // Only the authenticated server's fixed local origin uses this transport.
            rejectUnauthorized:false,
        }, response => {
            if(options.streamEvents && /^text\/event-stream\b/i.test(response.headers['content-type']||'')){
                resolve(new Response(require('node:stream').Readable.toWeb(response),{status:response.statusCode,headers:{'content-type':'text/event-stream'}}));
                return;
            }
            const chunks = [];
            let size = 0;
            response.on('data', chunk => {
                size += chunk.length;
                if (size > MAX_RESPONSE_BYTES) {
                    response.destroy(failure('TURN_RESPONSE_TOO_LARGE'));
                    return;
                }
                chunks.push(chunk);
            });
            response.on('error',reject);
            response.on('aborted',() => reject(failure('TURN_RESPONSE_INTERRUPTED')));
            response.on('end',() => {
                const resultHeaders = new Headers();
                for (const [name,value] of Object.entries(response.headers))
                    if (value !== undefined) resultHeaders.set(name, Array.isArray(value) ? value.join(', ') : value);
                const status = response.statusCode;
                resolve(new Response([204,205,304].includes(status) ? null : Buffer.concat(chunks),
                    {status, headers:resultHeaders}));
            });
        });
        request.on('error',reject);
        if (options.body !== undefined) request.write(options.body);
        request.end();
    });
}

// The accepted job owns cancellation. The originating browser connection does not.
function createServerRequest(request, {owner, signal, current, send = localRequest, external = fetch}) {
    const port = request.socket.localPort;
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !owner)
        throw failure('TURN_SERVER_ADDRESS_INVALID');
    const address = request.socket.localAddress || '127.0.0.1';
    const hostname = address.includes(':') ? '[' + address + ']' : address;
    const origin = new URL((request.socket.encrypted ? 'https://' : 'http://') + hostname + ':' + port);
    const session = {
        cookie:request.headers.cookie,
        authorization:request.headers.authorization,
        csrf:request.headers['x-csrf-token'],
    };
    return async function sendRequest(input, options = {}, consumeEvents) {
        const url = new URL(String(input), origin);
        const operationSignal = options.signal && signal
            ? AbortSignal.any([signal,options.signal]) : options.signal || signal;
        async function guard() {
            operationSignal?.throwIfAborted();
            if (!await current()) throw failure('TURN_SOURCE_CHANGED');
            operationSignal?.throwIfAborted();
        }
        await guard();
        if (googleTranslate(url)) {
            const response=await external(url, {...options, headers:undefined, signal:operationSignal});
            const body=await response.arrayBuffer();
            await guard();
            return new Response(body,{status:response.status,headers:response.headers});
        }
        if (url.origin !== origin.origin || (!allowed(url.pathname) && !url.pathname.startsWith('/proxy/')))
            throw failure('TURN_REQUEST_NOT_ALLOWED');
        if (url.pathname.startsWith('/proxy/')) {
            let target;
            try { target = new URL(decodeURIComponent(url.pathname.slice('/proxy/'.length))); } catch {}
            if (!target || !googleTranslate(target)) throw failure('TURN_REQUEST_NOT_ALLOWED');
        }
        const headers = new Headers(options.headers);
        headers.delete('host');
        if (session.cookie) headers.set('Cookie',session.cookie);
        if (session.authorization) headers.set('Authorization',session.authorization);
        if (session.csrf) headers.set('X-CSRF-Token',session.csrf);
        const countKey=url.pathname==='/api/tokenizers/openai/count' && options.method==='POST' && typeof options.body==='string'
            ? createHash('sha256').update(JSON.stringify([owner,url.href,options.body])).digest('hex') : null;
        if(countKey && tokenCounts.has(countKey)){
            const count=tokenCounts.get(countKey);
            tokenCounts.delete(countKey);
            tokenCounts.set(countKey,count);
            return Response.json({token_count:count});
        }
        const action = async () => {
            await guard();
            const response = await send(url, {...options,headers,streamEvents:Boolean(consumeEvents)}, operationSignal);
            await guard();
            if(countKey && response.ok){
                const result=await response.clone().json().catch(()=>null);
                await guard();
                if(Number.isSafeInteger(result?.token_count) && result.token_count>=0){
                    tokenCounts.set(countKey,result.token_count);
                    if(tokenCounts.size>8192)tokenCounts.delete(tokenCounts.keys().next().value);
                }
            }
            if(consumeEvents && response.ok && /^text\/event-stream\b/i.test(response.headers.get('content-type')||'')){
                await consumeEvents(response);
                return null;
            }
            return response;
        };
        return isModelRequest(url.pathname)
            ? models(owner,action,{signal:operationSignal}) : action();
    };
}
module.exports = {createServerRequest};
