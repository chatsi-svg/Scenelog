import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRecordBundle, importRecordBundle, castCompilerPrompt } from '../src/character/bundles.js';
import { singleCharacterCompilerPrompt } from '../src/character/compiler-prompt.js';
import { recordBankIsCurrent } from '../src/character/records.js';
import { bankOutput } from '../src/character/versions.js';
import { scopedRecordLine } from '../src/character/record-selection.js';

const baseStore = () => ({ enabled: true, characters: [], npcs: [], persona: null, recordGroups: [] });

test('character import preserves optional display_ko on records and intimacy_reference while keeping English RP injection', () => {
    const bilingual = {
        entity_type: 'character',
        entity_name: 'Aria',
        intimacy_reference: {
            text: 'Becomes quiet when embarrassed.',
            source_ids: ['S001'],
            display_ko: '당황하면 말이 줄어든다.',
        },
        records: [{
            type: 'reaction',
            target: 'user',
            when: ['sudden praise', 'public attention'],
            rule: 'Aria looks away and changes the subject when praised in public.',
            modality: 'tendency',
            basis: 'explicit',
            source_ids: ['S001'],
            knowledge_domain: 'none',
            knowledge_state: 'none',
            display_ko: {
                target: '유저',
                when: ['갑작스러운 칭찬', '공개적인 주목'],
                rule: '아리아는 사람들 앞에서 칭찬받으면 시선을 피하고 화제를 돌린다.',
            },
        }],
    };
    const { outputs } = validateRecordBundle(JSON.stringify(bilingual));
    assert.equal(outputs.length, 1);
    assert.equal(outputs[0].records[0].display_ko.rule, bilingual.records[0].display_ko.rule);
    assert.equal(outputs[0].intimacy_reference.display_ko, bilingual.intimacy_reference.display_ko);

    const imported = importRecordBundle(baseStore(), JSON.stringify(bilingual), 'Aria', { kind: 'character', importMode: 'single', name: 'Aria' });
    assert.equal(recordBankIsCurrent(imported.entry), true, 'imported bilingual recordBank must stay current');
    const exported = bankOutput(imported.entry.recordBank);
    assert.deepEqual(exported.records[0].display_ko, bilingual.records[0].display_ko);
    assert.equal(exported.intimacy_reference.display_ko, bilingual.intimacy_reference.display_ko);

    const injected = scopedRecordLine('Aria', imported.entry.recordBank.records[0]);
    assert.ok(injected.includes('Aria looks away and changes the subject'));
    assert.ok(!/[가-힣]/.test(injected), 'display_ko Korean text must never leak into RP injection');
});

test('legacy English-only character JSON remains fully compatible', () => {
    const legacy = {
        entity_type: 'npc',
        entity_name: 'Vance',
        intimacy_reference: { text: '', source_ids: [] },
        records: [{
            type: 'core',
            target: '',
            when: ['negotiation'],
            rule: 'Vance keeps his tone dry during negotiations.',
            modality: 'habit',
            basis: 'explicit',
            source_ids: ['S001'],
            knowledge_domain: 'none',
            knowledge_state: 'none',
        }],
    };
    const imported = importRecordBundle(baseStore(), JSON.stringify(legacy), 'Vance', { kind: 'npc', importMode: 'single', name: 'Vance', npcRole: 'mixed' });
    assert.equal(recordBankIsCurrent(imported.entry), true);
    assert.equal(imported.entry.recordBank.records[0].display_ko, undefined);
});

test('single and multi character compiler prompts instruct display_ko for Korean UI only', () => {
    const single = singleCharacterCompilerPrompt({ entity_type: 'npc', entity_name: 'Vance', npc_role: 'antagonist', sources: [] });
    assert.match(single, /display_ko/);
    assert.match(single, /excluded from embeddings, Jev judgment, and actual RP injection/);

    const multi = castCompilerPrompt({ kind: 'character', importMode: 'multi', castNames: 'Aria, Vance', name: '', source: '', selectedLore: [] });
    assert.match(multi, /display_ko/);
    assert.match(multi, /UI-only and never sent to embeddings, Jev, or RP injection/);
});
