import {normalizeOccasions,occasionPhase} from '../world/occasions.js';
import {validSceneDate} from '../world/scene-date.js';

const dateText=item=>`${item.year}-${String(item.month).padStart(2,'0')}-${String(item.day).padStart(2,'0')}`;
const button=(document,label)=>{const node=document.createElement('button');node.type='button';node.className='menu_button';node.textContent=label;return node;};
const labeledField=(document,labelText,input)=>{
    const wrap=document.createElement('label');wrap.className='sr-occasion-field';
    const caption=document.createElement('span');caption.textContent=labelText;
    wrap.append(caption,input);return wrap;
};

export function bindOccasionEditor(deps) {
    deps.document.getElementById('sr-occasion-open')?.addEventListener('click',()=>openOccasionEditor(deps));
}

function openOccasionEditor(deps) {
    const document=deps.document,prefs=deps.preferences(),worldId=prefs.selectedWorldId,chatKey=deps.stateChatKey();
    const original=normalizeOccasions(prefs.worldOccasions),current=original.filter(item=>item.worldId===worldId);
    const date=deps.seasonalDate?.read().date;
    const dialog=document.createElement('dialog');dialog.className='sr-date-confirm sr-occasion-editor';
    const header=document.createElement('div');header.className='sr-occasion-head';
    const title=document.createElement('strong');title.textContent='현재 세계관의 기념일';
    const meta=document.createElement('span');meta.className='sr-occasion-meta';
    header.append(title,meta);
    const help=document.createElement('p');help.className='sr-help';help.textContent='이 채팅에만 저장됩니다. 확인된 RP 날짜에 가까운 일정만 짧게 참고합니다.';
    const list=document.createElement('div');list.className='sr-occasion-list';
    const status=document.createElement('p');status.className='sr-help';status.setAttribute('role','status');
    const actions=document.createElement('div');actions.className='sr-date-actions';
    const add=button(document,'+ 기념일 추가'),save=button(document,'저장'),close=button(document,'닫기');
    const rows=[];
    const updateMeta=()=>{
        const rp=date?`RP 날짜 ${dateText(date)}`:'RP 날짜 미확인';
        meta.textContent=`${rp} · ${rows.length}건`;
        rows.forEach((entry,idx)=>{entry.badge.textContent=`기념일 #${idx+1}`;});
    };
    const remove=()=>{dialog.close();dialog.remove();};
    function appendRow(item={}) {
        const row=document.createElement('div');row.className='sr-occasion-row';
        const rowTop=document.createElement('div');rowTop.className='sr-occasion-row-top';
        const badgeWrap=document.createElement('div');badgeWrap.className='sr-occasion-badges';
        const badge=document.createElement('strong');badge.className='sr-occasion-index';
        badgeWrap.append(badge);
        if(item.repeat==='once'&&occasionPhase(item,date)==='expired'){
            const expired=document.createElement('small');expired.className='sr-occasion-expired';expired.textContent='지난 일정 · 주입 제외';badgeWrap.append(expired);
        }
        const del=button(document,'삭제');del.className='menu_button sr-occasion-delete';del.setAttribute('aria-label','기념일 삭제');
        del.addEventListener('click',()=>{row.remove();rows.splice(rows.findIndex(entry=>entry.row===row),1);updateMeta();});
        rowTop.append(badgeWrap,del);

        const fields=document.createElement('div');fields.className='sr-occasion-fields';
        // 달력 선택과 키보드 입력을 모두 지원하는 date 타입 사용
        const dateInput=document.createElement('input');dateInput.className='text_pole';dateInput.type='date';dateInput.setAttribute('aria-label','기념일 날짜');dateInput.value=item.year?dateText(item):'';
        const name=document.createElement('input');name.className='text_pole';name.type='text';name.maxLength=60;name.placeholder='예: 생일, 축제일';name.setAttribute('aria-label','이벤트 이름');name.value=item.name||'';
        fields.append(labeledField(document,'날짜',dateInput),labeledField(document,'이벤트 이름',name));

        const note=document.createElement('input');note.className='text_pole';note.type='text';note.maxLength=160;note.placeholder='예: 올해는 처음 함께 맞는 생일 (선택)';note.setAttribute('aria-label','이벤트 특이사항');note.value=item.note||'';
        const noteField=labeledField(document,'특이사항 · 참고 메모',note);

        const controls=document.createElement('div');controls.className='sr-occasion-controls';
        const repeat=document.createElement('div');repeat.className='sr-occasion-repeat';repeat.setAttribute('role','radiogroup');repeat.setAttribute('aria-label','반복 방식');
        const group=`sr-occasion-${Math.random().toString(36).slice(2)}`;
        for(const [value,text] of [['yearly','매년 갱신'],['once','단기 이벤트']]){
            const option=document.createElement('label'),radio=document.createElement('input');radio.type='radio';radio.name=group;radio.value=value;radio.checked=value===(item.repeat||'yearly');option.append(radio,document.createTextNode(text));repeat.append(option);
        }
        controls.append(repeat);
        row.append(rowTop,fields,noteField,controls);
        rows.push({row,badge,dateInput,name,note,repeat,id:item.id});list.append(row);
        updateMeta();
    }
    current.forEach(appendRow);
    if(!current.length)appendRow();
    add.addEventListener('click',()=>{appendRow();list.scrollTop=list.scrollHeight;});
    save.addEventListener('click',async()=>{
        if(chatKey!==deps.stateChatKey()||worldId!==deps.preferences().selectedWorldId){status.textContent='채팅이나 세계관이 바뀌었어요. 창을 닫고 다시 열어 주세요.';return;}
        const next=[];
        for(const entry of rows){
            const raw=entry.dateInput.value.trim(),name=entry.name.value.trim(),note=entry.note.value.trim();
            if(!raw&&!name&&!note)continue;
            const match=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
            if(!match||!validSceneDate(Number(match[1]),Number(match[2]),Number(match[3]))||!name){status.textContent='날짜와 이벤트 이름을 모두 입력해 주세요.';entry.dateInput.focus();return;}
            next.push({id:entry.id||globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random()}`,worldId,year:Number(match[1]),month:Number(match[2]),day:Number(match[3]),name,note,repeat:entry.repeat.querySelector('input:checked')?.value||'yearly'});
        }
        if(next.length>50){status.textContent='한 세계관에 기념일은 최대 50개까지 저장할 수 있어요.';return;}
        save.disabled=true;status.textContent='저장 중…';
        try{await deps.savePreference('worldOccasions',normalizeOccasions([...original.filter(item=>item.worldId!==worldId),...next]));deps.seasonalDate?.refresh();remove();}
        catch{status.textContent='기념일을 저장하지 못했습니다.';save.disabled=false;}
    });
    close.addEventListener('click',remove);dialog.addEventListener('cancel',event=>{event.preventDefault();remove();});
    actions.append(add,save,close);dialog.append(header,help,list,status,actions);document.body.append(dialog);dialog.showModal();
}
