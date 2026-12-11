const fs = require('node:fs/promises');
const path = require('node:path');
const {isDeepStrictEqual} = require('node:util');
const { atomic, safeDirectory, writer } = require('./storage/paths.cjs');

const missing = err => err.code === 'ENOENT';
function fail(code, status = 422) { throw Object.assign(new Error(code), {code,status}); }
async function bytes(file) {
    try {
        const stat = await fs.lstat(file);
        if (!stat.isFile()) fail('BACKLOG_INVALID_FILE');
        return stat.size;
    } catch (err) { if (missing(err)) return null; throw err; }
}
function valid(doc) {
    const record = value => value && typeof value === 'object' && !Array.isArray(value);
    if (!record(doc) || doc.format !== '100LOG' || doc.schema !== 1 || !doc.revision ||
        typeof doc.revision !== 'string' || !record(doc.data) || !record(doc.data.characterStores ?? {})) fail('BACKLOG_INVALID_FILE');
    return doc;
}
const {hash} = require('./storage/paths.cjs');
const characterFile = /^[a-f0-9]{64}_[a-f0-9]{64}\.json$/;

async function loadJson(file) {
    if (await bytes(file) === null) return null;
    const value = JSON.parse(await fs.readFile(file,'utf8'));
    if (!value) fail('BACKLOG_INVALID_FILE');
    return value;
}
async function loadIndex(ctx) {
    const index = await loadJson(ctx.index);
    if (!index) return null;
    if (index.version !== 1 || !Array.isArray(index.characters)) fail('BACKLOG_INVALID_INDEX');
    valid(index.document);
    for (const {key,file} of index.characters) {
        if (typeof key !== 'string' || !characterFile.test(file) || !file.startsWith(hash(key)+'_')) fail('BACKLOG_INVALID_INDEX');
    }
    return index;
}
async function collectUnused(ctx, index) {
    const active = new Set(index.characters.map(row=>row.file));
    for (const file of await fs.readdir(ctx.characters)) {
        if (characterFile.test(file) && !active.has(file)) await fs.unlink(path.join(ctx.characters,file));
    }
}
async function commit(ctx,document) {
    const {characterStores} = document.data;
    const settings = {...document.data};
    if (characterStores !== undefined) settings.characterStores = {};
    const index = {version:1,document:{...document,data:settings},hasStores:characterStores!==undefined,characters:[]};
    for (const [key,store] of Object.entries(characterStores ?? {})) {
        const raw = JSON.stringify(store);
        const file = hash(key)+'_'+hash(raw)+'.json';
        const target = path.join(ctx.characters,file);
        if (await bytes(target) === null || await fs.readFile(target,'utf8') !== raw) {
            await atomic(ctx.root,target,raw);
            if (await fs.readFile(target,'utf8') !== raw) fail('BACKLOG_VERIFY_FAILED',500);
        }
        index.characters.push({key,file});
    }
    // Publish all changes together before retiring previous character files.
    await atomic(ctx.root,ctx.index,JSON.stringify(index));
    const published = await loadIndex(ctx);
    if (!published || !isDeepStrictEqual(await restore(ctx,published), document))
        fail('BACKLOG_VERIFY_FAILED',500);
    await collectUnused(ctx,published);
    return published;
}
async function ensureIndex(ctx) {
    let index = await loadIndex(ctx);
    const hasSingle = await bytes(ctx.single) !== null;
    if (!hasSingle && index) return index;
    let single;
    try { single = hasSingle ? await loadJson(ctx.single) : null; }
    catch (error) { if (!index || !(error instanceof SyntaxError)) throw error; }
    if (!index) {
        const previous = single ?? await loadJson(ctx.legacy);
        if (!previous) return null;
        index = await commit(ctx, valid(previous));
    }
    // Only retire the plugin's own snapshot, after verifying the published data.
    // The standalone extension owns ctx.legacy and can still write there.
    if (single && isDeepStrictEqual(single, await restore(ctx,index))) await fs.unlink(ctx.single);
    return index;
}
async function restore(ctx,index) {
    const stores = [];
    for (const {key,file} of index.characters) {
        const target=path.join(ctx.characters,file);
        if (await bytes(target) === null) fail('BACKLOG_MISSING_CHARACTER');
        const raw=await fs.readFile(target,'utf8');
        if (!file.endsWith('_'+hash(raw)+'.json')) fail('BACKLOG_INVALID_FILE');
        stores.push([key,JSON.parse(raw)]);
    }
    const doc=index.document;
    return index.hasStores ? {...doc,data:{...doc.data,characterStores:Object.fromEntries(stores)}} : doc;
}
function openBacklogStore(root, directories) {
    const folder = path.join(root, 'backlog');
    const characters = path.join(folder, 'characters');
    const files = directories.files || path.join(directories.root, 'files');
    const ctx = {root, characters, index:path.join(folder,'index.json'), single:path.join(folder,'current.json'), legacy:path.join(files,'100log-data-v1.json')};
    const locked = action => writer(root, async () => {
        await safeDirectory(root,characters);
        return action();
    });
    return {
        read: () => locked(async () => {
            const index=await ensureIndex(ctx);
            return index ? restore(ctx,index) : null;
        }),
        write: body => locked(async () => {
            const next=valid(body.document), previous=await ensureIndex(ctx);
            if (previous?.document.revision === next.revision && isDeepStrictEqual(await restore(ctx,previous),next)) return {ok:true};
            if (body.expected !== (previous?.document.revision ?? null) || next.revision === previous?.document.revision) fail('BACKLOG_CONFLICT',409);
            await commit(ctx,next);
            return {ok:true};
        }),
        usage: () => locked(async () => {
            const index=await ensureIndex(ctx);
            const records=index?.document.data.characterIdentityRegistry?.records;
            const characters=[];
            for(const {key,file} of index?.characters ?? []) {
                const id=key.replace(/^uuid:/,'');
                const count=await bytes(path.join(ctx.characters,file));
                if(count===null)fail('BACKLOG_MISSING_CHARACTER');
                characters.push({id:key,name:records?.[id]?.name || key,bytes:count});
            }
            const settingsBytes=await bytes(ctx.index) ?? 0;
            return {characters,settingsBytes,bytes:settingsBytes+characters.reduce((n,row)=>n+row.bytes,0),
                legacyBytes:(await bytes(ctx.single) ?? 0)+(await bytes(ctx.legacy) ?? 0)};
        }),
    };
}
// Internal room deletion participant; the caller already owns writer(root).
async function eraseBacklogRoom(root,directories,chatKey){
    const folder=path.join(root,'backlog'),ctx={root,characters:path.join(folder,'characters'),index:path.join(folder,'index.json'),single:path.join(folder,'current.json'),legacy:path.join(directories.files||path.join(directories.root,'files'),'100log-data-v1.json')};
    await safeDirectory(root,ctx.characters);
    const index=await ensureIndex(ctx);if(!index)return {backlogDeleted:false};
    const document=await restore(ctx,index);
    if(!require('./backlog-room-cleanup.cjs').prune(document,chatKey))return {backlogDeleted:false};
    document.revision=require('node:crypto').randomUUID();
    await commit(ctx,document);
    return {backlogDeleted:true};
}
function registerBacklogStore(router, {safeRoot, storageHandler}) {
    for (const name of ['read', 'write', 'usage']) {
        router.post('/100log/store/' + name, storageHandler(async (req, res) => {
            const store = openBacklogStore(safeRoot(req), req.user.directories);
            return res.json(await store[name](req.body || {}));
        }));
    }
}
module.exports = {registerBacklogStore, openBacklogStore,eraseBacklogRoom};
