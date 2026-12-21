// A dedicated typed-decision transport. Never forwards chat presets or billing overrides.
const isAllowedNanoModel = model => typeof model === 'string' && /^typesafe\/jev-[a-z0-9._-]{1,40}$/i.test(model);
const DEFAULT_NANO_MODELS = ['typesafe/jev-1.16', 'typesafe/jev-1.15', 'typesafe/jev-1.14', 'typesafe/jev-1.13'];
const DEFAULT_OFFICIAL_MODELS = ['jev-latest', 'jev-1.16.0', 'jev-1.15.0', 'jev-1.14.0', 'jev-1.13.0'];
const compareJevVersion = (a, b) => {
    if (a === b) return 0;
    if (a === 'jev-latest') return -1;
    if (b === 'jev-latest') return 1;
    if (a === 'jev-preview') return -1;
    if (b === 'jev-preview') return 1;
    const nums = s => (String(s).match(/\d+/g) || []).map(Number);
    const av = nums(a), bv = nums(b);
    for (let i = 0; i < Math.max(av.length, bv.length); i++) {
        const diff = (bv[i] || 0) - (av[i] || 0);
        if (diff !== 0) return diff;
    }
    return String(b).localeCompare(String(a));
};
const BASE = 'https://api.nano-gpt.com/api/v1';
const failure = (code, message, status = 400) => Object.assign(new Error(message), {code, status, nanoSafe:true});
async function readResponse(response) {
    if (!response.ok) {
        const status = response.status;
        throw failure('NANO_UPSTREAM_ERROR', status === 429 ? '나노GPT 사용 한도에 도달했습니다. 잠시 후 다시 확인하세요.' : `나노GPT가 요청을 거절했습니다 (${status}). 키·구독·모델 이용 가능 여부를 확인하세요.`, status);
    }
    try { return await response.json(); } catch { throw failure('NANO_INVALID_RESPONSE', '나노GPT 응답을 읽지 못했습니다.', 502); }
}
async function request(url, options, fetchImpl, phase) {
    try { return await readResponse(await fetchImpl(url, options)); }
    catch (error) {
        if (options.signal?.aborted) throw error;
        const safe = error.nanoSafe ? error : failure('NANO_CONNECTION_FAILED', '나노GPT와 통신하지 못했습니다. 잠시 후 다시 확인하세요.', 502);
        safe.phase = phase;
        throw safe;
    }
}
function readAnswers(data, questions) {
    let result;
    try { result = JSON.parse(data?.choices?.[0]?.message?.content); }
    catch { throw failure('NANO_INVALID_RESPONSE', '나노GPT가 응답했지만 Jev 판독 JSON을 읽지 못했습니다.', 502); }
    const object = value => value && typeof value === 'object' && !Array.isArray(value);
    // Compatibility endpoints may return the answer map itself as JSON text.
    // Keep the typed entries intact; the Hub validates every requested answer.
    const matches = value => object(value) && Object.keys(questions).some(name => Object.hasOwn(value, name) && object(value[name]));
    const answers = matches(result?.answers) ? result.answers : matches(result) ? result : null;
    if (!answers) throw failure('NANO_INVALID_RESPONSE', '나노GPT가 응답했지만 요청한 Jev 판독 항목을 찾지 못했습니다.', 502);
    return Object.fromEntries(Object.keys(questions).filter(name => Object.hasOwn(answers, name)).map(name => [name, answers[name]]));
}
async function decide({key, body, signal, fetchImpl = fetch}) {
    if (!key) throw failure('NANO_KEY_MISSING', '나노GPT API 키를 먼저 저장하세요.', 401);
    if (!isAllowedNanoModel(body?.model)) throw failure('NANO_MODEL_INVALID', '올바른 나노GPT Jev 모델을 선택하세요.');
    if (!body.questions || typeof body.questions !== 'object' || Array.isArray(body.questions) || !Object.keys(body.questions).length)
        throw failure('NANO_QUESTIONS_MISSING', 'Jev 판독 질문이 없습니다.');
    const payload = JSON.stringify({model:body.model, messages:[{role:'user', content:JSON.stringify(body.state ?? {})}], stream:false, response_format:{type:'questions', questions:body.questions}});
    if (Buffer.byteLength(payload) > 1_000_000) throw failure('NANO_REQUEST_TOO_LARGE', 'Jev 판독 요청이 너무 큽니다.', 413);
    const headers = {Authorization:`Bearer ${key}`, 'Content-Type':'application/json', Accept:'application/json'};
    // Only allowlisted Jev models reach the provider; billing is owned by the API key.
    signal?.throwIfAborted();
    const data = await request(`${BASE}/chat/completions`, {method:'POST', headers, body:payload, signal, redirect:'error'}, fetchImpl, 'decision');
    try { return {model:body.model,answers:readAnswers(data, body.questions)}; }
    catch (error) { error.phase = 'response'; throw error; }
}
function register(router, {pathsFor, load, save, storageHandler}) {
    router.post('/storage/nanogpt/key', storageHandler(async (req,res) => {
        const key=String(req.body?.key||'').trim();
        if(key.length>2048 || /[\r\n]/.test(key))throw failure('NANO_KEY_INVALID','API 키 형식을 확인하세요.');
        const files=pathsFor(req), saved={...await load(files.root,files.secret,{})};
        if(key)saved.nanoJevKey=key;else delete saved.nanoJevKey;
        await save(files.root,files.secret,saved);
        res.json({ok:true,keyStatus:key?'저장됨':'저장된 키 없음'});
    }));
    router.post('/storage/jev/models', storageHandler(async (req, res) => {
        const provider = req.body?.provider === 'nanogpt' ? 'nanogpt' : 'typesafe';
        const files = pathsFor(req), saved = await load(files.root, files.secret, {});
        const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
        try {
            if (provider === 'nanogpt') {
                const headers = { Accept: 'application/json' };
                if (saved.nanoJevKey) headers.Authorization = `Bearer ${saved.nanoJevKey}`;
                const response = await fetch(`${BASE}/models`, { headers, signal: controller.signal, redirect: 'error' });
                if (!response.ok) return res.json({ ok: true, provider, models: DEFAULT_NANO_MODELS, live: false });
                const data = await response.json().catch(() => ({}));
                const list = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
                const found = [...new Set(list.map(item => String(item?.id || item || '').trim()).filter(isAllowedNanoModel))].sort(compareJevVersion);
                return res.json({ ok: true, provider, models: found.length ? found : DEFAULT_NANO_MODELS, live: found.length > 0 });
            }
            const headers = { Accept: 'application/json' };
            if (saved.jevKey) headers.Authorization = `Bearer ${saved.jevKey}`;
            const response = await fetch('https://api.typesafe.ai/v1/models', { headers, signal: controller.signal, redirect: 'error' });
            if (!response.ok) return res.json({ ok: true, provider, models: DEFAULT_OFFICIAL_MODELS, live: false });
            const data = await response.json().catch(() => ({}));
            const list = Array.isArray(data?.models) ? data.models : Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
            const found = [...new Set(list.flatMap(item => [
                item?.name,
                item?.id,
                ...(Array.isArray(item?.aliases) ? item.aliases : []),
                typeof item === 'string' ? item : '',
            ]).map(id => String(id || '').trim()).filter(id => /^jev-[a-z0-9._-]{1,40}$/i.test(id)))];
            const merged = [...new Set(['jev-latest', ...found, ...DEFAULT_OFFICIAL_MODELS])].sort(compareJevVersion);
            return res.json({ ok: true, provider, models: found.length ? merged : DEFAULT_OFFICIAL_MODELS, live: found.length > 0 });
        } catch {
            return res.json({ ok: true, provider, models: provider === 'nanogpt' ? DEFAULT_NANO_MODELS : DEFAULT_OFFICIAL_MODELS, live: false });
        } finally {
            clearTimeout(timer);
        }
    }));
    async function handleNanoJev(req,res) {
        const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),30000);
        const disconnected=()=>{if(!res.writableEnded)controller.abort();};
        res.on('close',disconnected);
        try {
            const files=pathsFor(req), saved=await load(files.root,files.secret,{});
            const key=String(req.get('X-NanoGPT-Key')||saved?.nanoJevKey||'').trim();
            const result=await decide({key,body:req.body,signal:controller.signal});
            if(!res.destroyed)res.json(result);
        } catch(error) {
            const safe=error.nanoSafe, aborted=controller.signal.aborted;
            if(!res.destroyed)res.status(safe?error.status:aborted?504:502).json({
                error:safe?error.message:aborted?'나노GPT 연결 시간이 초과되었습니다.':'나노GPT 연결 준비에 실패했습니다. 잠시 후 다시 확인하세요.',
                code:safe?error.code:aborted?'NANO_TIMEOUT':'NANO_CONNECTION_FAILED',
                phase:safe?error.phase:undefined,
            });
        } finally {clearTimeout(timeout);res.off('close',disconnected);}
    }
    router.post('/nanogpt/systemone',handleNanoJev);
    return handleNanoJev;
}
module.exports={register,decide};
