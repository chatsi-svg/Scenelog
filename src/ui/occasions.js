import {normalizeOccasions,occasionPhase} from '../world/occasions.js';
import {validSceneDate} from '../world/scene-date.js';

const dateText=item=>`${String(item.year).padStart(4,'0')}-${String(item.month).padStart(2,'0')}-${String(item.day).padStart(2,'0')}`;
const shortDate=item=>item.repeat==='yearly'?`${String(item.month).padStart(2,'0')}-${String(item.day).padStart(2,'0')}`:dateText(item);
const button=(document,label,extra='')=>{const node=document.createElement('button');node.type='button';node.className=`menu_button${extra?' '+extra:''}`;node.textContent=label;return node;};
const ICON_EDIT='<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 2.5a1.4 1.4 0 0 1 2 2L5.5 12.5 2.5 13.5l1-3z"/></svg>';
const ICON_DELETE='<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>';
const iconButton=(document,svg,label,extra='')=>{const node=document.createElement('button');node.type='button';node.className=`menu_button sr-occasion-icon-btn${extra?' '+extra:''}`;node.innerHTML=svg;node.title=label;node.setAttribute('aria-label',label);return node;};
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
    const original=normalizeOccasions(prefs.worldOccasions);
    let items=original.filter(item=>item.worldId===worldId).map(item=>({...item}));
    let editingIndex=-1;
    const date=deps.seasonalDate?.read().date;

    const dialog=document.createElement('dialog');dialog.className='sr-date-confirm sr-occasion-editor';
    const header=document.createElement('div');header.className='sr-occasion-head';
    const title=document.createElement('strong');title.textContent='현재 세계관의 기념일';
    const meta=document.createElement('span');meta.className='sr-occasion-meta';
    header.append(title,meta);

    const help=document.createElement('p');help.className='sr-help';help.textContent='이 채팅에만 저장됩니다. 확인된 RP 날짜에 가까운 일정만 짧게 참고합니다.';
    const listView=document.createElement('div');listView.className='sr-occasion-list';
    const formView=document.createElement('div');formView.className='sr-occasion-form';formView.hidden=true;
    const status=document.createElement('p');status.className='sr-help';status.setAttribute('role','status');

    // 입력/수정 폼 구성
    const formTitle=document.createElement('strong');formTitle.className='sr-occasion-form-title';
    const fields=document.createElement('div');fields.className='sr-occasion-fields';
    // 0000-00-00 형식 고정: 숫자만 입력해도 자동으로 하이픈(-) 삽입
    const dateInput=document.createElement('input');dateInput.className='text_pole';dateInput.type='text';dateInput.inputMode='numeric';dateInput.maxLength=10;dateInput.placeholder='0000-00-00';dateInput.setAttribute('aria-label','기념일 날짜');
    dateInput.addEventListener('input',()=>{
        const digits=dateInput.value.replace(/\D/g,'').slice(0,8);
        dateInput.value=digits.length>6?`${digits.slice(0,4)}-${digits.slice(4,6)}-${digits.slice(6)}`:digits.length>4?`${digits.slice(0,4)}-${digits.slice(4)}`:digits;
    });
    const nameInput=document.createElement('input');nameInput.className='text_pole';nameInput.type='text';nameInput.maxLength=60;nameInput.placeholder='예: 생일, 축제일';nameInput.setAttribute('aria-label','이벤트 이름');
    fields.append(labeledField(document,'날짜',dateInput),labeledField(document,'이벤트 이름',nameInput));
    const noteInput=document.createElement('input');noteInput.className='text_pole';noteInput.type='text';noteInput.maxLength=160;noteInput.placeholder='예: 올해는 처음 함께 맞는 생일 (선택)';noteInput.setAttribute('aria-label','이벤트 특이사항');
    const noteField=labeledField(document,'특이사항 · 참고 메모',noteInput);
    const repeat=document.createElement('div');repeat.className='sr-occasion-repeat';repeat.setAttribute('role','radiogroup');repeat.setAttribute('aria-label','반복 방식');
    const group=`sr-occasion-${Math.random().toString(36).slice(2)}`;
    for(const [value,text] of [['yearly','매년 갱신'],['once','단기 이벤트']]){
        const option=document.createElement('label'),radio=document.createElement('input');radio.type='radio';radio.name=group;radio.value=value;radio.checked=value==='yearly';option.append(radio,document.createTextNode(text));repeat.append(option);
    }
    const formActions=document.createElement('div');formActions.className='sr-occasion-form-actions';
    const formCancel=button(document,'목록으로');
    const formApply=button(document,'확인','sr-btn-primary-tone');
    formActions.append(formCancel,formApply);
    formView.append(formTitle,fields,noteField,repeat,formActions);

    const actions=document.createElement('div');actions.className='sr-date-actions';
    const add=button(document,'+ 기념일 추가');
    const save=button(document,'저장','sr-btn-primary-tone');
    const close=button(document,'닫기');
    actions.append(add,save,close);

    const remove=()=>{dialog.close();dialog.remove();};
    const showList=()=>{formView.hidden=true;listView.hidden=false;actions.hidden=false;status.textContent='';renderList();};
    const openForm=(index=-1)=>{
        editingIndex=index;
        const target=index>=0?items[index]:null;
        formTitle.textContent=target?'기념일 수정':'새 기념일 추가';
        dateInput.value=target?dateText(target):'';
        nameInput.value=target?.name||'';
        noteInput.value=target?.note||'';
        const mode=target?.repeat||'yearly';
        for(const radio of repeat.querySelectorAll('input[type="radio"]'))radio.checked=radio.value===mode;
        status.textContent='';
        listView.hidden=true;actions.hidden=true;formView.hidden=false;
        dateInput.focus();
    };

    function renderList(){
        const rp=date?`RP 날짜 ${dateText(date)}`:'RP 날짜 미확인';
        meta.textContent=`${rp} · ${items.length}건`;
        listView.replaceChildren();
        if(!items.length){
            const empty=document.createElement('p');empty.className='sr-occasion-empty';empty.textContent='등록된 기념일이 없습니다. 아래 ‘+ 기념일 추가’를 눌러 등록해 보세요.';
            listView.append(empty);return;
        }
        const byDate=(a,b)=>(a.item.year-b.item.year)||(a.item.month-b.item.month)||(a.item.day-b.item.day);
        const indexed=items.map((item,index)=>({item,index,expired:item.repeat==='once'&&occasionPhase(item,date)==='expired'}));
        const active=indexed.filter(x=>!x.expired).sort(byDate);
        const expired=indexed.filter(x=>x.expired).sort(byDate);

        const buildCard=({item,index,expired:isExpired})=>{
            const card=document.createElement('div');card.className=`sr-occasion-item${isExpired?' is-expired':''}`;
            const info=document.createElement('div');info.className='sr-occasion-item-info';
            const mainLine=document.createElement('div');mainLine.className='sr-occasion-item-main';
            const dateTag=document.createElement('span');dateTag.className='sr-occasion-date-tag';dateTag.textContent=shortDate(item);
            const nameEl=document.createElement('strong');nameEl.className='sr-occasion-name';nameEl.textContent=item.name;
            const kindTag=document.createElement('span');kindTag.className=`sr-occasion-kind${item.repeat==='yearly'?' is-yearly':' is-once'}`;kindTag.textContent=item.repeat==='yearly'?'매년 갱신':'단기';
            mainLine.append(dateTag,nameEl,kindTag);
            info.append(mainLine);
            if(item.note){
                const noteEl=document.createElement('small');noteEl.className='sr-occasion-item-note';noteEl.textContent=item.note;
                info.append(noteEl);
            }
            const btns=document.createElement('div');btns.className='sr-occasion-item-actions';
            const editBtn=iconButton(document,ICON_EDIT,`${item.name} 수정`,'sr-occasion-edit');editBtn.addEventListener('click',()=>openForm(index));
            const delBtn=iconButton(document,ICON_DELETE,`${item.name} 삭제`,'sr-occasion-delete');
            delBtn.addEventListener('click',()=>{items.splice(index,1);renderList();});
            btns.append(editBtn,delBtn);
            card.append(info,btns);
            return card;
        };

        if(active.length){
            active.forEach(entry=>listView.append(buildCard(entry)));
        } else {
            const noneActive=document.createElement('p');noneActive.className='sr-occasion-empty';noneActive.textContent='진행 예정인 기념일이 없습니다.';
            listView.append(noneActive);
        }
        if(expired.length){
            const pastBox=document.createElement('section');pastBox.className='sr-occasion-past-section';
            const pastTitle=document.createElement('div');pastTitle.className='sr-occasion-past-title';
            pastTitle.textContent=`지나간 일정 · ${expired.length}건 (더 이상 주입 안 함)`;
            pastBox.append(pastTitle);
            expired.forEach(entry=>pastBox.append(buildCard(entry)));
            listView.append(pastBox);
        }
    }

    add.addEventListener('click',()=>{
        if(items.length>=50){status.textContent='한 세계관에 기념일은 최대 50개까지 저장할 수 있어요.';return;}
        openForm(-1);
    });
    formCancel.addEventListener('click',showList);
    formApply.addEventListener('click',()=>{
        const raw=dateInput.value.trim(),name=nameInput.value.trim(),note=noteInput.value.trim();
        const match=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
        if(!match||!validSceneDate(Number(match[1]),Number(match[2]),Number(match[3]))||!name){
            status.textContent='날짜와 이벤트 이름을 모두 입력해 주세요.';(match?nameInput:dateInput).focus();return;
        }
        const entry={id:(editingIndex>=0?items[editingIndex]?.id:'')||globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random()}`,worldId,year:Number(match[1]),month:Number(match[2]),day:Number(match[3]),name,note,repeat:repeat.querySelector('input:checked')?.value||'yearly'};
        if(editingIndex>=0)items[editingIndex]=entry;
        else items.push(entry);
        showList();
    });
    save.addEventListener('click',async()=>{
        if(chatKey!==deps.stateChatKey()||worldId!==deps.preferences().selectedWorldId){status.textContent='채팅이나 세계관이 바뀌었어요. 창을 닫고 다시 열어 주세요.';return;}
        save.disabled=true;status.textContent='저장 중…';
        try{await deps.savePreference('worldOccasions',normalizeOccasions([...original.filter(item=>item.worldId!==worldId),...items]));deps.seasonalDate?.refresh();remove();}
        catch{status.textContent='기념일을 저장하지 못했습니다.';save.disabled=false;}
    });
    close.addEventListener('click',remove);dialog.addEventListener('cancel',event=>{event.preventDefault();remove();});
    dialog.append(header,help,listView,formView,status,actions);document.body.append(dialog);
    renderList();dialog.showModal();
}
