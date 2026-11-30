// Render committed server messages through ST without emitting CHAT_CHANGED or
// message-generation events: those would reset toasts or run collection twice.
export async function applyServerChatView(ctx,frontend,view) {
    if(!Array.isArray(view?.messages)||!view.metadata||typeof view.metadata!=='object')throw new Error('TURN_CHAT_VIEW_INVALID');
    const messages=view.messages;
    let first=0;
    while(first<ctx.chat.length&&first<messages.length&&JSON.stringify(ctx.chat[first])===JSON.stringify(messages[first]))first++;
    const changed=first!==ctx.chat.length||first!==messages.length;
    frontend.updateChatMetadata(view.metadata,true);
    if(!changed)return;
    const previous=ctx.chat.splice(first);
    for(let index=first;index<messages.length;index++)ctx.chat.push(messages[index]);
    try {
        await frontend.redisplayChat({startIndex:Math.max(0,Math.min(first,messages.length-1)),fade:false});
    } catch(error) {
        ctx.chat.splice(first);
        for(const message of previous)ctx.chat.push(message);
        throw error;
    }
    frontend.scrollChatToBottom?.();
}
