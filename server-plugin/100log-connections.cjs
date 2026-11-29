const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');

const GOOGLE_KEYS = { 'google-ai-studio': 'MAKERSUITE', 'vertex-express': 'VERTEXAI' };
const JEV_KEYS = { typesafe: 'jevKey', nanogpt: 'nanoDecisionsKey' };
const MODEL = 'gemini-embedding-001';
const TASK_TYPES = new Set(['RETRIEVAL_DOCUMENT', 'RETRIEVAL_QUERY']);

function failure(status, message) {
    return Object.assign(new Error(message), { status });
}

function register100logConnections(router, { pathsFor, load, save, storageHandler, typesafeUrl }) {
    async function credentials(request, provider) {
        const files = pathsFor(request);
        if (Object.hasOwn(JEV_KEYS, provider)) {
            const field = JEV_KEYS[provider];
            const data = await load(files.root, files.secret, {});
            const shared = provider === 'nanogpt' ? data.nanoJevKey : undefined;
            const fingerprint = shared && createHash('sha256').update(shared).digest('hex');
            return {
                key: data[field] || (fingerprint && data.nanoDecisionsShared === fingerprint ? shared : undefined),
                shared,
                write: key => {
                    const next = { ...data, [field]: key };
                    if (provider === 'nanogpt') {
                        delete next.nanoDecisionsShared;
                        if (!key || key === shared) {
                            delete next[field];
                            if (key) next.nanoDecisionsShared = fingerprint;
                        }
                    }
                    return save(files.root, files.secret, next);
                },
            };
        }
        if (!Object.hasOwn(GOOGLE_KEYS, provider)) throw failure(400, 'Unsupported provider.');
        const directories = request.user.directories;
        const secretsUrl = pathToFileURL(path.resolve('src/endpoints/secrets.js')).href;
        const { SECRET_KEYS, readSecret, writeSecret } = await import(secretsUrl);
        const field = SECRET_KEYS[GOOGLE_KEYS[provider]];
        if (!field || typeof writeSecret !== 'function') throw failure(503, 'SillyTavern secret storage is unavailable.');
        return { key: readSecret(directories, field), write: key => writeSecret(directories, field, key) };
    }

    async function upstream(provider, key, payload, signal) {
        if (!key) throw failure(401, 'API key is missing.');
        const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
        let url;
        if (provider === 'typesafe' || provider === 'nanogpt') {
            url = provider === 'typesafe' ? typesafeUrl : 'https://nano-gpt.com/api/v1/decisions';
            headers.Authorization = `Bearer ${key}`;
        } else if (provider === 'google-ai-studio') {
            url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:batchEmbedContents`;
            headers['x-goog-api-key'] = key;
        } else {
            url = new URL(`https://aiplatform.googleapis.com/v1/publishers/google/models/${MODEL}:predict`);
            url.searchParams.set('key', key);
        }
        const body = JSON.stringify(payload);
        if (Buffer.byteLength(body) > 1_000_000) throw failure(413, 'Request is too large.');
        try {
            return await fetch(url, { method: 'POST', headers, body, signal, redirect: 'error' });
        } catch (error) {
            if (signal.aborted) throw failure(504, 'Provider request timed out.');
            throw failure(502, 'Could not connect to the provider.');
        }
    }

    function decisionPayload(provider, { state, questions } = {}) {
        if (state == null || !questions || Array.isArray(questions) || typeof questions !== 'object') {
            throw failure(400, 'State and questions are required.');
        }
        return { model: provider === 'nanogpt' ? 'typesafe/jev-latest' : 'jev-latest', state, questions };
    }

    async function embeddingVectors(provider, key, texts, taskType, signal) {
        if (!TASK_TYPES.has(taskType) || !Array.isArray(texts) || !texts.length || texts.length > 128 ||
            texts.some(text => typeof text !== 'string' || !text.trim() || text.length > 6000)) {
            throw failure(400, 'Invalid embedding request.');
        }
        async function read(payload, select) {
            const response = await upstream(provider, key, payload, signal);
            if (!response.ok) throw failure(response.status, 'Embedding provider rejected the request.');
            const result = await response.json().catch(() => null);
            return select(result);
        }
        let vectors;
        if (provider === 'google-ai-studio') {
            vectors = await read({ requests: texts.map(text => ({ model: `models/${MODEL}`, content: { parts: [{ text }] },
                taskType, outputDimensionality: 768 })) }, result => result?.embeddings?.map(embedding => embedding.values));
        } else {
            vectors = [];
            for (let from = 0; from < texts.length; from += 4) {
                vectors.push(...await Promise.all(texts.slice(from, from + 4).map(content => read({
                    instances: [{ content, task_type: taskType }], parameters: { autoTruncate: true, outputDimensionality: 768 },
                }, result => result?.predictions?.[0]?.embeddings?.values))));
            }
        }
        if (!Array.isArray(vectors) || vectors.length !== texts.length ||
            vectors.some(vector => !Array.isArray(vector) || vector.length !== 768 || !vector.every(Number.isFinite))) {
            throw failure(502, 'Invalid embedding response.');
        }
        return vectors;
    }

    const prefix = '/100log/connections';
    router.post(`${prefix}/status`, storageHandler(async (request, response) => {
        const items = await Promise.all([...Object.keys(JEV_KEYS), ...Object.keys(GOOGLE_KEYS)].map(async provider => {
            try {
                const { key, shared } = await credentials(request, provider);
                return [provider, { saved: Boolean(key), shared: Boolean(shared) }];
            } catch (error) {
                if (!Object.hasOwn(GOOGLE_KEYS, provider)) throw error;
                return [provider, { saved: false, unavailable: true }];
            }
        }));
        response.json({ version: 1, providers: Object.fromEntries(items) });
    }));

    async function storeConnection(request, response, replace) {
        const { provider, key: input, remove } = request.body ?? {};
        if (replace && provider !== 'nanogpt') throw failure(400, 'Only the NanoGPT Decisions connection is managed here.');
        const key = typeof input === 'string' ? input.trim() : '';
        const current = await credentials(request, provider);
        if (replace && remove === true) {
            await current.write('');
            return response.json({ saved: false });
        }
        if (!replace && current.key) return response.json({ saved: true, imported: false, matches: current.key === key });
        const candidate = key || current.shared;
        if (!candidate || candidate.length > 4096 || /\s/.test(candidate)) throw failure(400, 'A valid API key is required.');
        const signal = AbortSignal.timeout(25000);
        if (Object.hasOwn(JEV_KEYS, provider)) {
            const payload = decisionPayload(provider, { state: 'The sky is blue.',
                questions: { test: { type: 'noul', instructions: 'Does the sentence state a color of the sky?' } } });
            const result = await upstream(provider, candidate, payload, signal);
            if (!result.ok) throw failure(result.status, 'JEV connection test failed.');
            const answer = (await result.json().catch(() => null))?.answers?.test;
            if (answer?.type !== 'noul' || !Number.isFinite(answer.noul)) throw failure(502, 'Invalid JEV test response.');
        } else {
            await embeddingVectors(provider, candidate, ['Connection test'], 'RETRIEVAL_QUERY', signal);
        }
        const latest = await credentials(request, provider);
        if (!replace && latest.key) return response.json({ saved: true, imported: false, matches: latest.key === candidate });
        await latest.write(candidate);
        const verified = await credentials(request, provider);
        const saved = verified.key === candidate;
        if (!saved) throw failure(503, 'Could not verify the stored key.');
        response.json({ saved, imported: true, matches: Boolean(key) });
    }
    router.post(`${prefix}/import`, storageHandler((request, response) => storeConnection(request, response, false)));
    router.post(`${prefix}/nanogpt`, storageHandler((request, response) => storeConnection(request, response, true)));

    // Requests read credentials without taking the storage write lock.
    function connectionHandler(handler) {
        return async (request, response) => {
            try { await handler(request, response); }
            catch (error) { response.status(error.status || 500).json({ error: error.status ? error.message : 'Connection unavailable.' }); }
        };
    }
    router.post(`${prefix}/jev`, connectionHandler(async (request, response) => {
        const { provider } = request.body ?? {};
        if (!Object.hasOwn(JEV_KEYS, provider)) throw failure(400, 'Unsupported JEV provider.');
        const { key } = await credentials(request, provider);
        const result = await upstream(provider, key, decisionPayload(provider, request.body), AbortSignal.timeout(120000));
        const retryAfter = result.headers.get('Retry-After');
        if (retryAfter) response.set('Retry-After', retryAfter);
        const body = await result.json().catch(() => null);
        if (!result.ok) return response.status(result.status).json({ error: 'JEV provider rejected the request.' });
        if (!body) throw failure(502, 'Invalid JEV response.');
        response.json(body);
    }));
    router.post(`${prefix}/embeddings`, connectionHandler(async (request, response) => {
        const { provider, texts, taskType } = request.body ?? {};
        if (!Object.hasOwn(GOOGLE_KEYS, provider)) throw failure(400, 'Unsupported embedding provider.');
        const { key } = await credentials(request, provider);
        const vectors = await embeddingVectors(provider, key, texts, taskType, AbortSignal.timeout(45000));
        response.json({ vectors });
    }));
}

module.exports = { register100logConnections };
