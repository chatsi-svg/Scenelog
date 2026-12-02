import {httpEvidence,boundedResponse} from '../../debug/http-evidence.js';
import {withRequestLifetime} from '../../adapters/request-lifetime.js';

const STORE = '/api/plugins/scene-reader-jev/100log/store';
const SERVER_CODES = new Set(['BACKLOG_INVALID_FILE','BACKLOG_INVALID_INDEX','BACKLOG_MISSING_CHARACTER','BACKLOG_VERIFY_FAILED','BACKLOG_CONFLICT','STORAGE_ERROR','STORAGE_BUSY','STORAGE_INVALID_PATH','ENOENT','EACCES','EPERM','ENOSPC','EIO','EROFS']);
export const storageServerCode = value => SERVER_CODES.has(value) ? value : null;
const clone = value => JSON.parse(JSON.stringify(value));
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const serial = value => JSON.stringify(value);
const fail = code => Object.assign(new Error(code), { storageCode: code });
function decode(value) {
    if (!object(value) || value.format !== '100LOG' || value.schema !== 1 || typeof value.revision !== 'string'
        || !object(value.data) || !object(value.data.characterStores ?? {})) throw fail('invalid_file');
    return value;
}
function replace(target, source) {
    // Keep references held by the UI/current collection alive.
    for (const key of Object.keys(target)) if (!Object.hasOwn(source, key)) delete target[key];
    for (const [key, value] of Object.entries(source)) {
        if (Object.hasOwn(target, key) && object(value) && object(target[key])) replace(target[key], value);
        else Object.defineProperty(target, key, { value: clone(value), enumerable: true, writable: true, configurable: true });
    }
}


export function createFileStorage({ request = fetch, headers = () => ({}), compact = () => {}, prepare = async () => {}, changed = () => {}, wasMigrated = () => false, markMigrated = () => {}, timeoutMs = 30000 } = {}) {
    let data = null, baseline = '', revision = null, tail = Promise.resolve(), failure = null, unverified = null;
    const notify = error => { failure = error || null; changed(failure); };
    function timedRequest(url, options, consume) {
        let evidence;
        return withRequestLifetime(async signal => {
            const response=await request(url,{...options,signal});
            evidence={method:'POST',operation:url.endsWith('/read')?'read':'write',...httpEvidence(response,url)};
            return consume(response);
        },{timeoutMs,timeoutMessage:'100로그 저장소 응답 시간이 초과되었습니다.'}).catch(error=>{
            if(evidence&&!error.storageEvidence)error.storageEvidence=evidence;
            throw error;
        });
    }
    async function responseError(response, code, url) {
        const storageEvidence={method:'POST',operation:url.endsWith('/read')?'read':'write',...httpEvidence(response,url)};
        let serverCode=null;
        try {const body=await boundedResponse(response);serverCode=storageServerCode(body.data?.code);storageEvidence.bodyKind=body.bodyKind;} catch {storageEvidence.bodyKind='unreadable';}
        return Object.assign(fail(code),{status:response.status,serverCode,storageEvidence});
    }
    async function read() {
        return timedRequest(STORE + '/read', {method:'POST', headers:headers(), body:'{}', credentials:'same-origin'},async response=>{
            if (!response.ok) throw await responseError(response,'read_failed',STORE+'/read');
            let body;
            try { body = await response.json(); } catch { throw fail('invalid_file'); }
            return body === null ? null : decode(body);
        });
    }
    async function write(candidate, expected) {
        // Never silently overwrite a revision from a different browser/device.
        const before = await read();
        if (unverified && serial(before) === serial(unverified)) {
            // Upload succeeded but its read-back was interrupted. Recognize only our exact write.
            revision = before.revision; baseline = serial(before.data); expected = revision; unverified = null;
            if (serial(candidate) === baseline) return;
        }
        if ((before?.revision ?? null) !== expected) throw fail('conflict');
        const envelope = { format: '100LOG', schema: 1,
            revision: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, data: candidate };
        unverified = envelope;
        await timedRequest(STORE + '/write', { method: 'POST', credentials: 'same-origin', headers: headers(),
            body: JSON.stringify({expected, document:envelope}) },async response=>{
            if (response.status === 409) throw await responseError(response,'conflict',STORE+'/write');
            if (!response.ok) throw await responseError(response,'write_failed',STORE+'/write');
        });
        // A 200 alone is not a completed migration. Verify the actual stored bytes/data.
        const verified = await read();
        if (!verified || serial(verified) !== serial(envelope)) throw fail('verify_failed');
        revision = verified.revision; baseline = serial(candidate); unverified = null;
    }
    const enqueue = action => {
        const pending = tail.then(action).then(result => { notify(null); return result; }, error => { notify(error); throw error; });
        tail = pending.catch(() => {});
        return pending;
    };
    return {
        get value() { if (!data) throw fail('not_ready'); return data; },
        get error() { return failure; },
        get ready() { return data !== null; },
        get dirty() { return data !== null && serial(data) !== baseline; },
        init(legacy) { return enqueue(async () => {
            if (data) return data;
            const remote = await read();
            if (!remote && wasMigrated()) throw fail('missing_file');
            const candidate = clone(remote?.data ?? legacy ?? { enabled: false });
            await prepare(candidate); compact(candidate);
            if (!remote || serial(candidate) !== serial(remote.data)) await write(candidate, remote?.revision ?? null);
            else { revision = remote.revision; baseline = serial(candidate); }
            data = candidate;
            try { markMigrated(); } catch { /* Optional account-local missing-file guard. */ }
            return data;
        }); },
        save() { return enqueue(async () => {
            if (!data) throw fail('not_ready');
            compact(data);
            const serialized = serial(data);
            if (serialized === baseline) {
                if (failure) {
                    const remote = await read();
                    if (!remote) throw fail('missing_file');
                    if (remote.revision !== revision || serial(remote.data) !== baseline) throw fail('conflict');
                }
                return;
            }
            await write(JSON.parse(serialized), revision);
        }); },
        refresh() { return enqueue(async () => {
            if (!data) throw fail('not_ready');
            compact(data);
            if (serial(data) !== baseline) await write(clone(data), revision);
            const remote = await read();
            if (!remote) throw fail('missing_file');
            if (remote.revision !== revision) {
                if (serial(data) !== baseline) throw fail('conflict'); // UI edited while the read was in flight.
                replace(data, remote.data); revision = remote.revision; baseline = serial(data);
                compact(data);
            }
        }); },
    };
}
