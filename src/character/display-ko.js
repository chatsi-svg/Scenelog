import { validateImport } from '../vendor/character-reasoner/index.js';

const optionalString = (value, label, limit) => {
    if (value === undefined || value === null || value === '') return '';
    if (typeof value !== 'string' || value.length > limit) throw new Error(`${label} 항목이 올바르지 않거나 너무 깁니다.`);
    return value.trim();
};

export function parseCharacterRecordDisplayKo(raw, index = 0) {
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${index + 1}번 기록의 한글 표시 정보(display_ko) 형식이 잘못되었습니다.`);
    const rule = optionalString(raw.rule, `${index + 1}번 기록 한글 규칙`, 3600);
    const target = optionalString(raw.target, `${index + 1}번 기록 한글 대상`, 160);
    let when;
    if (raw.when !== undefined && raw.when !== null && raw.when !== '') {
        if (typeof raw.when === 'string') {
            const text = optionalString(raw.when, `${index + 1}번 기록 한글 적용 조건`, 400);
            if (text) when = [text];
        } else if (Array.isArray(raw.when)) {
            if (raw.when.length > 8) throw new Error(`${index + 1}번 기록의 한글 적용 조건이 너무 많습니다.`);
            const items = raw.when.map(item => optionalString(item, `${index + 1}번 기록 한글 적용 조건`, 200)).filter(Boolean);
            if (items.length) when = items;
        } else {
            throw new Error(`${index + 1}번 기록의 한글 적용 조건 형식이 잘못되었습니다.`);
        }
    }
    if (!rule && !target && !when) return undefined;
    return { ...(rule ? { rule } : {}), ...(target ? { target } : {}), ...(when ? { when } : {}) };
}

export function parseIntimacyDisplayKo(raw) {
    return optionalString(raw, '추가 참고 정보 한글 표시(display_ko)', 4000) || undefined;
}

export function parseCharacterAliases(raw) {
    if (raw === undefined || raw === null || raw === '') return undefined;
    const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,\n]/) : null;
    if (!list) throw new Error('인물 별명(aliases)은 문자열 배열이어야 합니다.');
    if (list.length > 24) throw new Error('인물 별명(aliases)은 최대 24개까지 입력할 수 있습니다.');
    const seen = new Set();
    const out = [];
    for (const item of list) {
        const value = optionalString(item, '인물 별명(aliases)', 80);
        if (!value) continue;
        const key = value.toLocaleLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(value);
    }
    return out.length ? out : undefined;
}

// 핀 고정된 코어 검증기(9개 영문 필드 계약)를 깨지 않도록 display_ko와 aliases를 분리해 보관한다.
export function stripCharacterDisplayKo(input) {
    let parsed = input;
    let wasString = false;
    if (typeof input === 'string') {
        const text = input.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
        try { parsed = JSON.parse(text); wasString = true; }
        catch { return { cleanInput: input, recordKo: [], intimacyKo: undefined, aliases: undefined }; }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { cleanInput: input, recordKo: [], intimacyKo: undefined, aliases: undefined };
    }
    const clean = structuredClone(parsed);
    let aliases;
    if (Object.hasOwn(clean, 'aliases')) {
        aliases = parseCharacterAliases(clean.aliases);
        delete clean.aliases;
    }
    const recordKo = [];
    if (Array.isArray(clean.records)) {
        clean.records = clean.records.map((record, index) => {
            if (!record || typeof record !== 'object' || Array.isArray(record)) return record;
            if (Object.hasOwn(record, 'display_ko')) {
                recordKo[index] = parseCharacterRecordDisplayKo(record.display_ko, index);
                const copy = { ...record };
                delete copy.display_ko;
                return copy;
            }
            return record;
        });
    }
    let intimacyKo;
    if (clean.intimacy_reference && typeof clean.intimacy_reference === 'object' && !Array.isArray(clean.intimacy_reference) && Object.hasOwn(clean.intimacy_reference, 'display_ko')) {
        intimacyKo = parseIntimacyDisplayKo(clean.intimacy_reference.display_ko);
        clean.intimacy_reference = { ...clean.intimacy_reference };
        delete clean.intimacy_reference.display_ko;
    }
    return { cleanInput: wasString ? JSON.stringify(clean) : clean, recordKo, intimacyKo, aliases };
}

export function attachCharacterDisplayKo(output, recordKo = [], intimacyKo = undefined) {
    if (!output || typeof output !== 'object') return output;
    const records = Array.isArray(output.records) ? output.records.map((record, index) => (
        recordKo[index] ? { ...record, display_ko: recordKo[index] } : record
    )) : output.records;
    const intimacy_reference = output.intimacy_reference && intimacyKo
        ? { ...output.intimacy_reference, display_ko: intimacyKo }
        : output.intimacy_reference;
    return { ...output, records, ...(intimacy_reference ? { intimacy_reference } : {}) };
}

export function validateImportWithDisplayKo(input) {
    const { cleanInput, recordKo, intimacyKo, aliases } = stripCharacterDisplayKo(input);
    const validated = validateImport(cleanInput);
    return { ...validated, ...(aliases ? { aliases } : {}), output: attachCharacterDisplayKo(validated.output, recordKo, intimacyKo) };
}
