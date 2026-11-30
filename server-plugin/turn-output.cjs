const fs = require('node:fs');
const {checkedRows}=require('./chat-file.cjs');
const path = require('node:path');
const crypto = require('node:crypto');
const {pathToFileURL} = require('node:url');

function projection(rows) {
    const fields = rows.map(m => [m.name,m.is_user,m.is_system,m.send_date,m.swipe_id??0,m.mes,m.is_hidden,m.extra?.isHidden,m.extra?.sceneLogTurnId]);
    return crypto.createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}

function fail(code) {
    return Object.assign(new Error(code), {code});
}

async function saveTurnOutput({file, expectedFile, captured, kind, group, prefix, jobId, user, character, backups, signal, stale, guardRows=checkedRows}, saveChat) {
    const [header, ...messages] = expectedFile.trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
    const lastSource = messages.at(-1);
    const replies = captured?.slice(prefix + 1);
    const originalPrefix=messages.slice(0,prefix),nextPrefix=captured?.slice(1,prefix+1);
    // Upstream substitutes a stored greeting again when user/character macros change.
    const comparable=nextPrefix?.map((message,index)=>index===0&&/\{\{/.test(originalPrefix[0]?.mes||'')?{...message,mes:originalPrefix[0].mes}:message);
    if (stale || !replies?.length || (!group && replies.length !== 1) ||
        projection(comparable||[]) !== projection(originalPrefix) ||
        replies.some(message => message.is_user || message.is_system || !message.mes?.trim()))
        throw fail('TURN_OUTPUT_NOT_CONFIRMED');
    const preparedSwipe=kind==='swipe'&&lastSource.swipe_id===lastSource.swipes?.length&&
        replies[0].swipe_id===lastSource.swipe_id&&replies[0].swipes?.length===lastSource.swipes.length+1;
    if (kind === 'swipe' && !preparedSwipe && (replies[0].swipe_id ?? 0) <= (lastSource.swipe_id ?? 0)) throw fail('TURN_OUTPUT_NOT_CONFIRMED');
    if (kind === 'continue' && replies[0].mes === lastSource.mes) throw fail('TURN_OUTPUT_NOT_CONFIRMED');
    if (header.chat_metadata?.integrity !== captured[0].chat_metadata?.integrity) throw fail('TURN_SOURCE_CHANGED');

    const result = [...captured.slice(0, prefix + 1), ...replies.map(reply => ({
        ...reply, extra: {...reply.extra, sceneLogTurnId: jobId},
    }))];
    const write = saveChat ?? (await import(pathToFileURL(path.resolve('src/endpoints/chats.js')).href)).trySaveChat;
    if (signal.aborted) throw fail('TURN_CANCELLED');
    await write(guardRows(file,expectedFile,result,prefix), file, true, user, character, backups);
    const saved = fs.readFileSync(file, 'utf8');
    const last = JSON.parse(saved.trimEnd().split('\n').at(-1));
    if (last.extra?.sceneLogTurnId !== jobId) throw fail('TURN_SAVE_NOT_CONFIRMED');
    return saved;
}

module.exports = {projection, saveTurnOutput};
