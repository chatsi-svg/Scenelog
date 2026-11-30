// Render committed server messages through ST without emitting CHAT_CHANGED or
// message-generation events: those would reset toasts or run collection twice.
export async function applyServerChatView(ctx,frontend,view) {
    if(!Array.isArray(view?.messages)||!view.metadata||typeof view.metadata!=='object')throw new Error('TURN_CHAT_VIEW_INVALID');
    const messages=view.messages;
    const start=view.startIndex??0;
    if(!Number.isInteger(start)||start<0||start>ctx.chat.length)throw new Error('TURN_CHAT_VIEW_INVALID');
    let first=start;
    while(first<ctx.chat.length&&first-start<messages.length&&JSON.stringify(ctx.chat[first])===JSON.stringify(messages[first-start]))first++;
    const changed=first!==ctx.chat.length||first-start!==messages.length;
    frontend.updateChatMetadata(view.metadata,true);
    if(!changed)return;
    const previous=ctx.chat.splice(first);
    for(let index=first-start;index<messages.length;index++)ctx.chat.push(messages[index]);
    try {
        await frontend.redisplayChat({startIndex:Math.max(0,Math.min(first,ctx.chat.length-1)),fade:false});
    } catch(error) {
        ctx.chat.splice(first);
        for(const message of previous)ctx.chat.push(message);
        throw error;
    }
    frontend.scrollChatToBottom?.();
}

// A draft displayed before commit must never enter ctx.chat or trigger collection.
export function createTurnPreview(document){
    let node,body,name,covered,wasHidden;
    function clear(){
        node?.remove();node=undefined;
        if(covered)covered.hidden=wasHidden;
        covered=undefined;
    }
    function show(value){
        const chat=document.getElementById('chat');
        if(!chat||!value?.text){clear();return;}
        if(!node?.isConnected){
            clear();
            node=document.createElement('div');node.className='mes';
            node.setAttribute('is_user',String(Boolean(value.user)));
            name=document.createElement('strong');name.className='name_text';
            body=document.createElement('div');body.className='mes_text';
            const block=document.createElement('div');block.className='mes_block';
            block.append(name,body);node.append(block);chat.append(node);
            if(Number.isInteger(value.index)){
                covered=chat.querySelector('.mes[mesid="'+value.index+'"]');
                if(covered){wasHidden=covered.hidden;covered.hidden=true;}
            }
        }
        const following=chat.scrollHeight-chat.scrollTop-chat.clientHeight<100 || !body.textContent;
        name.textContent=value.name;body.textContent=value.text;
        if(following)chat.scrollTop=chat.scrollHeight;
    }
    return {show,clear};
}
