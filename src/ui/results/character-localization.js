// UI-only localization: never change Jev decisions or the English injection payload.
export function characterResultRecordLabels(person, entry) {
    const labels = new Map();
    const bank = entry?.recordBank;
    for (const [localIndex, record] of (bank?.records || []).entries()) {
        const korean = record?.display_ko?.rule;
        if (!korean) continue;
        const originalIndex = bank?.recordIndices?.[localIndex] ?? localIndex;
        if (entry?.id) labels.set('record:' + entry.id + ':' + originalIndex, korean);
        if (bank?.recordIds?.[localIndex]) labels.set(bank.recordIds[localIndex], korean);
    }
    // The actual selected candidates carry their authoritative original IDs.
    // Store their UI display values alongside the trace so paged bank anchors,
    // subsequent file replacements and cross-room refreshes cannot mislabel them.
    for (const record of person?.recordSelections || []) {
        if (record?.id && record?.display_ko?.rule) labels.set(record.id, record.display_ko.rule);
    }
    return labels;
}

export function localizeCharacterResultLine(line, labels, legacyRecords = []) {
    let text = String(line?.text || '').trim();
    const uncertain = text.match(/^If .+? participates, apply the following stored constraint; this does not introduce or summon them\.\s*/);
    const prefix = uncertain ? '[참여 시 적용] ' : '';
    if (uncertain) text = text.slice(uncertain[0].length).trim();
    const ko = line?.id && labels.get(line.id);
    if (ko) return prefix + ko;

    // These are generated access guards, not stored records, and have no record ID.
    const message = text.match(/^(.+?): may respond to (.+)'s message (\d+) only through ([a-z_]+) access; a statement, claim, question, suspicion, or plan is not automatically a world fact or completed action\.$/);
    if (message) {
        const access = {
            observed: '직접 관찰한', reported: '전해 들은', public: '공개적으로 확인 가능한',
            stored_knowledge: '기존에 알고 있던', profile_supported: '확인된 경험·역할에 근거한',
            private_access: '확인된 비공개 접근 권한으로 얻은',
        }[message[4]] || '실제로 접근할 수 있는';
        return prefix + message[1] + ': ' + message[2] + '의 ' + message[3] +
            '번 메시지에는 ' + access + ' 정보 범위에서만 반응 가능. 발언·주장·질문·의심·계획 자체가 세계의 확정 사실이나 완료된 행동을 뜻하지는 않음.';
    }
    if (/Apply stored characterization through the established remote contact/i.test(text))
        return prefix + '원격 연락(메시지·통화) 상황 · 기존 성격 유지, 직접 보지 않은 정보는 알지 못함';
    if (/Preserve established presence, constraints and unfinished intent/i.test(text))
        return prefix + '이전 장면의 참여 상태·제약·남은 의도 유지 (침묵해도 사라지거나 억지 발언 강제 안 함)';
    if (/Do not treat unshared scene or reference material as this person's knowledge/i.test(text))
        return prefix + '공유되지 않은 장면·참고 자료를 이 인물의 지식으로 취급하지 않음';
    if (/Use only established identity and current RP; do not invent missing traits or knowledge/i.test(text))
        return prefix + '등록 인물 기본 유지 · 확인된 정체성과 현재 대화만 사용 (없는 설정·지식 창작 금지)';
    if (/Opposition follows established motives and limits/i.test(text))
        return prefix + '갈등·대립 시 확인된 동기와 한계 안에서 행동';
    const role = text.match(/\b(ally|villain|mixed) role: let established motives and limits color relevant conduct/i);
    if (role) return prefix + 'NPC 역할 참고 (' + ({ally:'선역',villain:'악역',mixed:'양면'}[role[1].toLowerCase()] || role[1]) + ') · 기존 동기와 한계 안에서 행동';

    // Only support historical traces whose system-generated core had no ID.
    // Never guess the meaning of a line carrying a different record ID.
    if (!line?.id) {
        const legacy = legacyRecords.find(record => record?.rule && record?.display_ko?.rule && text.includes(record.rule));
        if (legacy) return prefix + legacy.display_ko.rule;
    }
    return prefix + text;
}
