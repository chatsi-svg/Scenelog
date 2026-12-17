// Display-only descriptions. These never change a decision or call a model.
const COMMON = { fulfilled:'실행 확인', partial:'일부 실행', missed:'미이행', none: '해당 변화 없음', unclear: '근거가 부족해 판단 보류', not_applicable: '이번 장면의 판정 대상 아님', yes: '감지됨', no: '감지되지 않음', hold: '현재 흐름 유지', unknown: '확인되지 않음' };
export function displayValue(labels, key, value) {
    if (value == null || value === '') return '판독 결과 없음';
    return labels[key]?.[value] || COMMON[value] || '표시 설명 미등록 · 상세 확인 필요';
}

export function verificationText(verification) {
    if (!verification) return '확인할 이전 출력 없음';
    const labels = { relationship: '관계', event: '사건', npc: '인물', conflict: '갈등', direct: '직접 반응', progress: '실질 진행' };
    const status = { fulfilled: '실행 확인', executed: '실행 확인', partial: '일부 실행', missed: '미이행', unclear: '확인 보류', not_applicable: '해당 없음', meaningful: '변화 확인', none: '변화 없음', stalled: '정체', yes: '확인', no: '미확인' };
    return Object.entries(verification.verification || {}).map(([key, value]) => `${labels[key.replace('verification_', '')] || '이전 계획'}: ${status[value] || '확인 보류'}`).join(' · ') || '검증 완료 · 적용 가능한 변화만 저장';
}

// 영문/한글 혼합 비율을 반영해 글자수와 추정 토큰을 표시한다(제작자 잠금 해제 시 사용).
export function estimateTokens(textOrChars) {
    if (typeof textOrChars === 'number') {
        const n = Math.max(0, Number(textOrChars) || 0);
        return n ? Math.max(1, Math.round(n / 4)) : 0;
    }
    const text = String(textOrChars || '');
    if (!text) return 0;
    const nonAscii = (text.match(/[^\x00-\x7F]/g) || []).length;
    const ascii = text.length - nonAscii;
    return Math.max(1, Math.round(nonAscii * 0.65 + ascii * 0.25));
}

export function fmtCharsTokens(chars, text = '') {
    const n = Number(chars) || 0;
    if (!n) return '0자';
    const tok = text ? estimateTokens(text) : estimateTokens(n);
    return `${n.toLocaleString()}자 (약 ${tok.toLocaleString()}토큰)`;
}
