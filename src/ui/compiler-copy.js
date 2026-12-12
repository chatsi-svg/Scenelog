export function characterCopyNotice(document, lore = []) {
    const sheet=Boolean(document.getElementById('sr-character-source')?.value?.trim());
    const count=lore.filter(item=>String(item.content || '').trim()).length;
    const included=[sheet?'시트 원문':'',count?`선택한 로어북 ${count}개`:''].filter(Boolean);
    const text=included.length ? `${included.join('과 ')}를 포함해 분석 명령문이 복사됩니다.` : '기본 분석 명령문만 복사됩니다. 사용할 시트·로어북 원문을 함께 넣어 주세요.';
    const node=document.getElementById('sr-character-copy-note');
    if(node)node.textContent=text;
    return {text,included:included.length>0};
}
