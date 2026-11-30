// Take ownership before SillyTavern evaluates card/preset macros. The server
// receives raw input and uses the original user-message builder exactly once.
export async function bindServerInput({context,enabled,submit,cancel,watching,lock,notice}) {
    const [native,chats,hotkeys,slash,popup]=await Promise.all([
        import('/script.js'),import('/scripts/chats.js'),import('/scripts/RossAscends-mods.js'),
        import('/scripts/slash-commands.js'),import('/scripts/popup.js'),
    ]);
    let sending=false,pendingExtra=null,pendingRoom='';
    const canSend=()=>enabled()&&!sending&&!native.is_send_press&&!slash.isExecutingCommandsFromChatInput&&
        (!native.swipeState||native.swipeState==='none')&&Boolean(context().chatId)&&context().onlineStatus!=='no_connection'&&
        !document.querySelector('.last_mes .edit_textarea');
    async function send() {
        if(!canSend())return;
        sending=true;
        try {
            let ctx=context(),textarea=document.getElementById('send_textarea');
            const continueSend=ctx.powerUserSettings?.continue_on_send&&!chats.hasPendingFileAttachment()&&!textarea.value&&!ctx.groupId&&
                ctx.chat.length&&!ctx.chat.at(-1).is_user&&!ctx.chat.at(-1).is_system;
            const kind=continueSend?'continue':'normal';
            await ctx.eventSource.emit(ctx.eventTypes.GENERATION_STARTED,kind,{},false);
            if(await native.processCommands(String(textarea.value)))return;
            ctx=context();
            await ctx.eventSource.emit(ctx.eventTypes.GENERATION_AFTER_COMMANDS,kind,{},false);
            const text=String(textarea.value),key=JSON.stringify([ctx.groupId,ctx.chatId]);
            if(pendingRoom!==key){pendingExtra=null;pendingRoom=key;}
            if(chats.hasPendingFileAttachment()) {
                const temporary={is_user:true,mes:text,extra:structuredClone(pendingExtra||{})};
                await chats.populateFileAttachment(temporary);
                pendingExtra=temporary.extra;
            }
            lock(true);
            // Flush the browser-owned settings boundary before native macro writes.
            await native.saveSettings();
            const result=await submit(ctx,kind,undefined,{rawInput:kind==='normal',input:text,pendingAttachments:pendingExtra||{}});
            if(result?.accepted) {
                if(textarea.value===text){textarea.value='';textarea.dispatchEvent(new Event('input',{bubbles:true}));}
                pendingExtra=null;
            }
        }catch(error){notice('서버 전송을 준비하지 못했어요 · '+error.message);}
        finally{sending=false;if(!watching())lock(false);}
    }
    document.addEventListener('click',event=>{
        if(watching()&&event.target?.closest?.('#mes_stop')) {
            event.preventDefault();event.stopImmediatePropagation();void cancel();return;
        }
        if(!event.target?.closest?.('#send_but'))return;
        if(enabled()&&(sending||watching())){event.preventDefault();event.stopImmediatePropagation();return;}
        if(!canSend())return;
        event.preventDefault();event.stopImmediatePropagation();void send();
    },true);
    document.addEventListener('keydown',event=>{
        if(popup.Popup.util.isPopupOpen())return;
        if(watching()&&event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();void cancel();return;}
        if(event.target?.id!=='send_textarea'||event.isComposing||event.shiftKey||event.ctrlKey||event.altKey||event.key!=='Enter'||!hotkeys.shouldSendOnEnter())return;
        if(enabled()&&(sending||watching())){event.preventDefault();event.stopImmediatePropagation();return;}
        if(!canSend())return;
        event.preventDefault();event.stopImmediatePropagation();void send();
    },true);
    return native;
}
