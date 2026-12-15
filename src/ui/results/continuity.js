export function createContinuityView(deps) {
function renderReasonerProfiles() {
    const {settings, characterStore, backupList, reasonerProfiles, reasonerProfileError, characterAnalysisSelection, activeInjectionPayload} = deps.readState();
    renderContinuity();
    const select = deps.document.getElementById('sr-reasoner-profile');
    if (!select) return;
    select.innerHTML = `<option value="">연결 프로필 선택</option>${reasonerProfiles.map((item) => `<option value="${deps.escapeHtml(item.id)}">${deps.escapeHtml(item.name)} · ${deps.escapeHtml(item.model)}</option>`).join('')}`;
    const active = reasonerProfiles.find((item) => item.id === settings.reasonerProfileId);
    select.value = active?.id || '';
    const status = deps.document.getElementById('sr-reasoner-status');
    if (status) status.textContent = active
        ? `${active.name} · ${active.model} · SillyTavern 연결 설정 사용`
        : reasonerProfileError || (settings.reasonerProfileId ? '선택했던 SillyTavern 연결 프로필을 찾을 수 없습니다.' : 'SillyTavern의 API 연결 메뉴에서 프로필을 만든 뒤 선택하세요.');
}

function renderContinuity() {
    const root=deps.document.getElementById('sr-continuity-results');if(!root)return;
    const caption=deps.document.getElementById('sr-caption-continuity');
    const preview=deps.readState().backlogPreview?.()||{text:'',phase:'loading'};
    if(caption){
        caption.textContent=preview.phase==='disabled'?'사용 안 함':preview.phase==='loading'?'연결 대기':preview.text?`${preview.text.length.toLocaleString()}자 준비`:'주입 기억 없음';
    }
    const note=deps.document.createElement('p');note.className='sr-help';
    note.textContent=preview.phase==='disabled'?'100로그 사용이 꺼져 있습니다.':preview.phase==='loading'?'100로그 연결 대기 중입니다.':preview.phase==='prepared'?'최근 주입 준비 내용입니다. 실제 전송 포함 여부는 주입 상태에서 확인하세요. 수정은 백로그 탭에서 할 수 있습니다.':'현재 기억의 주입 미리보기입니다. 수정은 백로그 탭에서 할 수 있습니다.';
    const content=deps.document.createElement('pre');content.className='sr-help';
    content.style.whiteSpace='pre-wrap';content.style.overflowWrap='anywhere';
    content.textContent=preview.text||(['disabled','loading'].includes(preview.phase)?'':'주입할 100로그 기억이 없습니다.');
    root.replaceChildren(note,content);
}
return {renderReasonerProfiles,renderContinuity};
}
