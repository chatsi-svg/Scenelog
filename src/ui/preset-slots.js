import {PRESET_ENTRIES,entryHasMacro} from '../injection/preset-entry-contract.js';
import {notifySceneReaderToast} from './toasts.js';
import {openPresetPositionDialog} from './preset-position-dialog.js';
const modes=id=>`<select id="${id}" class="text_pole"><option value="depth">기본 · 깊이 0 · system</option><option value="entry">프리셋에서 설정한 위치 사용</option><option value="legacy" disabled>이전 위치 유지 · 새 위치를 선택하세요</option></select>`;
export const presetSlotTemplate=`<details id="sr-injection-placement" class="sr-settings-card sr-settings-collapsible"><summary>주입 위치</summary>
<p class="sr-help sr-explanation">씬판독기 주입 프롬프트를 자동으로 만듭니다. 설정은 현재 프리셋별로 저장됩니다.</p>
<label for="sr-injection-mode">1. 기본 판정·전개 주입 (인물 분석의 기본 주입 위치)</label>${modes('sr-injection-mode')}
<p id="sr-scene-position-note" class="sr-help"></p>
<div id="sr-scene-slot-controls"><button id="sr-scene-position" type="button" class="menu_button">판정·전개 주입 위치 선택</button></div>
<label for="sr-world-injection-mode">2. 세계관 규칙·시즌 참고 주입</label>${modes('sr-world-injection-mode')}
<p id="sr-world-position-note" class="sr-help"></p>
<div id="sr-world-slot-controls"><button id="sr-world-position" type="button" class="menu_button">세계관·시즌 주입 위치 선택</button></div>
<label for="sr-character-mode">3. 인물 분석 주입</label><select id="sr-character-mode" class="text_pole"><option value="weave">위브 5.2 연동</option><option value="entry">프리셋에서 설정한 위치 사용</option><option value="depth">끄기 (기본 판정·전개 주입)</option></select>
<p id="sr-character-position-note" class="sr-help"></p>
<button id="sr-character-position" type="button" class="menu_button" hidden>인물 주입 위치 선택</button>
<div id="sr-character-macro-panel">
<div class="sr-action-row"><button id="sr-character-macro-copy" type="button" class="menu_button">매크로 복사</button><button id="sr-character-macro-preview" type="button" class="menu_button">전송 내용 보기</button></div>
<details class="sr-placement-help sr-help sr-explanation"><summary>설명 보기</summary><p><b>위브 5.2 연동</b> · 위브에 이미 들어 있는 인물 매크로로 전달합니다. 매크로를 찾지 못하면 기본 깊이 0에 합칩니다.</p><p><b>프리셋에서 설정한 위치 사용</b> · 아래 ‘위치 선택’ 버튼으로 🐵 전용 항목의 자리를 지정합니다. 프리셋에서 직접 이동하거나 켜고 끌 수 있습니다.</p><p><b>끄기 (기본 판정·전개 주입)</b> · 인물 판독은 계속하며 기본 깊이 0을 쓰는 내용들과 한 주입문으로 합칩니다. 다른 프리셋에서도 무난한 기본 방식입니다.</p><p>1번은 판정·전개, 2번은 세계관·시즌, 3번은 인물 내용입니다. 전용 위치를 쓰면 각각 분리하고 기본 위치를 쓰는 내용들만 합칩니다. 설정은 프리셋별로 저장됩니다.</p></details></div>
<button id="sr-preset-slots-refresh" type="button" class="menu_button">프리셋 목록 새로 읽기</button><p id="sr-preset-slots-status" class="sr-help" aria-live="polite"></p>
<button id="sr-clean-legacy-injection" type="button" class="menu_button">이전 임시 주입 정리</button><p class="sr-help sr-explanation">새 위치로 전환한 뒤 이전 방식의 위치 저장값과 임시 주입을 정리합니다. 이전 위치를 쓰는 프리셋이 남아 있으면 먼저 알려드립니다. 인물 자료·대화·판독 기록은 유지됩니다.</p></details>`;
function describePlacement(value,kind,mode){
    if(!value.available)return 'Chat Completion 프리셋을 선택하면 현재 적용 위치를 표시합니다.';
    if(mode==='depth')return kind==='character'?'적용 위치: 기본 판정·전개 주입 위치에 함께 포함':'적용 위치: 기본 · 깊이 0 · system';
    if(mode==='weave')return '적용 위치: 위브 5.2 인물 매크로 (미발견 시 기본 깊이 0)';
    if(mode==='legacy')return '적용 위치: 이전 방식 유지 중 · 새 위치를 선택해 주세요.';
    const prompts=value.preset.prompts||[];
    const index=prompts.findIndex(p=>p.identifier===PRESET_ENTRIES[kind].identifier);
    if(index<0||!entryHasMacro(prompts[index],kind))return '적용 위치: 아직 프리셋에 자리가 없습니다 · 아래 ‘위치 선택’ 버튼으로 자리를 골라 주세요.';
    const entry=prompts[index];
    const where=index===0?'프리셋 맨 위 (1번째)':`‘${prompts[index-1].name}’ 아래 (${index+1}번째)`;
    return `적용 위치: ${value.preset.name} · ${where}${entry.enabled?'':' · 프리셋에서 꺼짐'}`;
}
export function renderPresetSlots(deps){
    const el=id=>deps.document.getElementById(id),value=deps.placement?.read();
    if(!value)return;
    for(const kind of ['scene','world']){
        const select=el(kind==='scene'?'sr-injection-mode':'sr-world-injection-mode'),box=el(`sr-${kind}-slot-controls`),note=el(`sr-${kind}-position-note`);
        const shownMode=select?.dataset.pendingEntry==='1'?'entry':value[kind];
        if(select){select.value=shownMode;select.disabled=!value.available||deps.placement.isBusy();}
        if(box)box.hidden=shownMode!=='entry';
        if(note)note.textContent=describePlacement(value,kind,shownMode);
        const button=el(`sr-${kind}-position`);if(button)button.disabled=!value.available||deps.placement.isBusy();
    }
    const own=value.preset.prompts.filter(p=>Object.values(PRESET_ENTRIES).some(s=>s.identifier===p.identifier));
    const status=el('sr-preset-slots-status');if(status)status.textContent=value.available?`${value.preset.name} · ${value.preset.prompts.length}개 항목${own.length?' · 씬판독기 항목 '+own.length+'개':''}${value.pendingKind?' · 위치 저장 미완료: 해당 종류의 자리를 다시 선택해 주세요.':''}`:'저장된 Chat Completion 프리셋을 선택한 뒤 새로 읽어 주세요.';
    const macro=el('sr-character-mode'),charNote=el('sr-character-position-note');
    const charMode=macro?.dataset.pendingEntry==='1'?'entry':value.character;
    if(macro){macro.value=charMode;macro.disabled=!value.available||deps.placement.isBusy();}
    if(charNote)charNote.textContent=describePlacement(value,'character',charMode);
    const position=el('sr-character-position');if(position){position.hidden=charMode!=='entry';position.disabled=!value.available||deps.placement.isBusy();}
}
export function bindPresetSlots(deps){
    const el=id=>deps.document.getElementById(id);
    const hasEntry=(kind)=>{const value=deps.placement?.read();const prompt=value?.preset?.prompts?.find(p=>p.identifier===PRESET_ENTRIES[kind].identifier);return Boolean(prompt&&entryHasMacro(prompt,kind));};
    const openCharacter=()=>{const macro=el('sr-character-mode');return openPresetPositionDialog(deps,'character',{refresh:()=>{if(macro&&hasEntry('character'))delete macro.dataset.pendingEntry;renderPresetSlots(deps);}});};
    el('sr-character-mode')?.addEventListener('change',event=>{
        const select=event.target,mode=select.value;
        if(mode==='entry'){
            if(hasEntry('character')){delete select.dataset.pendingEntry;const save=deps.placement.character('entry');renderPresetSlots(deps);deps.runUiTask(save.finally(()=>renderPresetSlots(deps)),'인물 주입 방식을 저장하지 못했습니다.');}
            else{select.dataset.pendingEntry='1';renderPresetSlots(deps);}
        }else{
            delete select.dataset.pendingEntry;
            const save=deps.placement.character(mode);renderPresetSlots(deps);deps.runUiTask(save.finally(()=>renderPresetSlots(deps)),'인물 주입 방식을 저장하지 못했습니다.');
        }
    });
    el('sr-character-position')?.addEventListener('click',()=>deps.runUiTask(Promise.resolve().then(openCharacter),'위치 선택을 열지 못했습니다.'));
    for(const kind of ['scene','world']){
        const select=el(kind==='scene'?'sr-injection-mode':'sr-world-injection-mode');
        const open=()=>openPresetPositionDialog(deps,kind,{refresh:()=>{if(select&&hasEntry(kind))delete select.dataset.pendingEntry;renderPresetSlots(deps);}});
        el(`sr-${kind}-position`)?.addEventListener('click',()=>deps.runUiTask(Promise.resolve().then(open),'위치 선택을 열지 못했습니다.'));
        select?.addEventListener('change',()=>{
            if(select.value==='entry'){
                if(hasEntry(kind)){delete select.dataset.pendingEntry;const save=deps.placement.save(kind,'entry');renderPresetSlots(deps);deps.runUiTask(save.finally(()=>renderPresetSlots(deps)),'주입 위치를 저장하지 못했습니다.');}
                else{select.dataset.pendingEntry='1';renderPresetSlots(deps);}
            }else{
                delete select.dataset.pendingEntry;delete select.dataset.choose;
                const save=deps.placement.save(kind,'depth');renderPresetSlots(deps);deps.runUiTask(save.finally(()=>renderPresetSlots(deps)),'주입 위치를 저장하지 못했습니다.');
            }
        });
    }
    el('sr-preset-slots-refresh')?.addEventListener('click',()=>renderPresetSlots(deps));
    el('sr-clean-legacy-injection')?.addEventListener('click',()=>deps.runUiTask((async()=>{
        await deps.placement.cleanup();renderPresetSlots(deps);
        notifySceneReaderToast(deps.window,'success','이전 임시 주입을 정리했습니다. 인물 자료와 새 주입 위치는 유지됩니다.','씬판독기');
    })(),'이전 주입 설정을 정리하지 못했습니다.'));
}
