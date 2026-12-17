const UPSTREAM = 'https://api.typesafe.ai/v1/systemone';
const DEFAULT_MODEL = 'jev-latest';
function prepare(key, body) {
    if (!key) throw Object.assign(new Error('Jev API key is missing.'), {status:401});
    if (!body || typeof body !== 'object' || Array.isArray(body))
        throw Object.assign(new Error('A JSON request body is required.'), {status:400});
    const model = body.model || DEFAULT_MODEL;
    if (typeof model !== 'string' || !/^jev-(?:latest|[a-z0-9._-]{1,40})$/i.test(model))
        throw Object.assign(new Error('Unsupported TypeSafe Jev model.'), {status:400});
    const payload = JSON.stringify({...body, model});
    if (Buffer.byteLength(payload, 'utf8') > 1_000_000)
        throw Object.assign(new Error('The Jev request is too large.'), {status:413});
    return payload;
}
async function request({key, payload, signal, fetchImpl=fetch}) {
    return fetchImpl(UPSTREAM, {
        method:'POST',
        headers:{Authorization:'Bearer ' + key, 'Content-Type':'application/json', Accept:'application/json'},
        body:payload, signal,
    });
}
module.exports = {prepare, request, DEFAULT_MODEL};
