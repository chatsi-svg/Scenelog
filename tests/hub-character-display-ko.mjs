import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRecordBundle, importRecordBundle, castCompilerPrompt } from '../src/character/bundles.js';
import { singleCharacterCompilerPrompt } from '../src/character/compiler-prompt.js';
import { recordBankIsCurrent } from '../src/character/records.js';
import { bankOutput } from '../src/character/versions.js';
import { scopedRecordLine } from '../src/character/record-selection.js';
import { selectActiveEntries } from '../src/character/selection.js';
import { createCharacterView } from '../src/ui/results/character.js';
import { openPersonPreview } from '../src/ui/person-preview.js';
import { characterResultRecordLabels, localizeCharacterResultLine } from '../src/ui/results/character-localization.js';
import { buildCharacterInjection } from '../src/character/live.js';

const baseStore = () => ({ enabled: true, characters: [], npcs: [], persona: null, recordGroups: [] });

test('selectActiveEntries matches full-name NPCs by first name and unique surname case-insensitively', () => {
    const store = {
        enabled: true,
        characters: [{ id: 'c1', kind: 'character', name: 'Morgan Hawk', aliases: [] }],
        persona: { id: 'p1', kind: 'persona', name: 'Cecilia Ashbourne', aliases: [] },
        npcs: [
            { id: 'n1', kind: 'npc', name: 'Amy Sullivan', aliases: [] },
            { id: 'n2', kind: 'npc', name: 'Thomas Ashbourne', aliases: [] },
        ],
    };
    const byFirst = selectActiveEntries(store, 'AMY knocked on the door and brought tea.', 'Morgan Hawk');
    assert.ok(byFirst.some(e => e.id === 'n1'), 'Amy Sullivan must match by case-insensitive first name');
    assert.ok(!byFirst.some(e => e.id === 'n2'), 'unrelated NPC must not match');

    const byUniqueLast = selectActiveEntries(store, 'sullivan waited in the hallway.', 'Morgan Hawk');
    assert.ok(byUniqueLast.some(e => e.id === 'n1'), 'Amy Sullivan must match by unique surname');

    const bySharedLast = selectActiveEntries(store, 'The Ashbourne carriage arrived.', 'Morgan Hawk', [], { allowUserImpersonation: true });
    assert.ok(!bySharedLast.some(e => e.id === 'n2'), 'shared family surname must not falsely trigger another NPC');
});

test('character import preserves optional display_ko on records and intimacy_reference while keeping English RP injection', () => {
    const bilingual = {
        entity_type: 'character',
        entity_name: 'Aria Vance',
        aliases: ['Aria', '아리아'],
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

    const imported = importRecordBundle(baseStore(), JSON.stringify(bilingual), 'Aria Vance', { kind: 'character', importMode: 'single', name: 'Aria Vance' });
    assert.equal(recordBankIsCurrent(imported.entry), true, 'imported bilingual recordBank must stay current');
    assert.deepEqual(imported.entry.aliases, ['Aria', '아리아'], 'aliases in JSON must populate entry.aliases automatically');
    const matchedKo = selectActiveEntries(imported.store, '아리아가 조용히 고개를 끄덕였다.', 'Other');
    assert.ok(matchedKo.some(e => e.id === imported.entry.id), 'imported Korean alias must match in Korean RP');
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
    assert.match(single, /aliases/);
    assert.match(single, /excluded from embeddings, Jev judgment, and actual RP injection/);

    const multi = castCompilerPrompt({ kind: 'character', importMode: 'multi', castNames: 'Aria, Vance', name: '', source: '', selectedLore: [] });
    assert.match(multi, /display_ko/);
    assert.match(multi, /aliases/);
    assert.match(multi, /UI-only and never sent to embeddings, Jev, or RP injection/);
});

test('turn results view and person preview modal both render Korean display_ko', () => {
    const bilingual = {
        entity_type: 'character',
        entity_name: 'Morgan Hawk',
        intimacy_reference: { text: 'English ref', source_ids: ['S001'], display_ko: '한글 참고 정보' },
        records: [{
            type: 'fact', target: '', when: ['ranch ownership'],
            rule: 'Morgan Hawk is a 35-year-old rancher.',
            modality: 'fact', basis: 'explicit', source_ids: ['S001'],
            knowledge_domain: 'none', knowledge_state: 'none',
            display_ko: { when: ['목장 소유'], rule: '모건 호크는 35세 목장주다.' },
        }],
    };
    const imported = importRecordBundle(baseStore(), JSON.stringify(bilingual), 'Morgan Hawk', { kind: 'character', importMode: 'single', name: 'Morgan Hawk' });
    const entry = imported.entry;
    const mkEl = () => ({ innerHTML: '', textContent: '', hidden: false, classList: { toggle() {} }, prepend() {}, insertAdjacentHTML(_, html) { this.innerHTML += html; }, querySelectorAll: () => [] });
    const nodes = {
        'sr-character-turn-results': mkEl(),
        'sr-character-emotion-results': mkEl(),
        'sr-caption-character-turn': mkEl(),
        'sr-character-preview': mkEl(),
        'sr-character-preview-source-tab': mkEl(),
        'sr-character-preview-record-tab': mkEl(),
        'sr-character-preview-source': mkEl(),
        'sr-character-analysis-result': mkEl(),
        'sr-character-preview-title': mkEl(),
    };
    const doc = { getElementById: id => nodes[id] || null, createElement: () => ({ className: '', textContent: '', addEventListener() {}, append() {} }) };
    const esc = s => String(s || '');

    let ownerUnlocked = false;
    const view = createCharacterView({
        document: doc,
        escapeHtml: esc,
        CHARACTER_TURN_LABELS: { presence: { active: '참여' }, direction: {} },
        SEXUAL_TURN_LABELS: { pace: {}, restraint: {}, route: {}, target: {} },
        characterCardOpen: new Map(),
        getContext: () => ({ chatId: 'c1', chat: [] }),
        stableFingerprint: JSON.stringify,
        readState: () => ({ settings: { ownerUnlocked }, characterStore: imported.store }),
        record: () => ({
            lastJudgment: {
                characterInjectionChars: 400,
                characterDelivery: { text: '<CHARACTER_EXECUTION>\nMorgan Hawk: Morgan Hawk is a 35-year-old rancher.\n</CHARACTER_EXECUTION>' },
                characterTrace: [{
                    id: entry.id, name: entry.name, kind: 'character', index: 0, presence: 'active',
                    injected: true, recordMode: true, recordStatus: 'current', blockChars: 120, profileIds: [`record:${entry.id}:0`],
                    injectedLines: [
                        { id: '', text: 'Morgan Hawk: Keep prior presence, limits, and unfinished intent; silence neither removes them nor forces speech.' },
                        { id: '', text: "Morgan Hawk: may respond to Cecilia Ashbourne's msg 416 (observed access only)." },
                        { id: '', text: 'Morgan Hawk: Morgan Hawk is a 35-year-old rancher.' },
                        { id: `record:${entry.id}:0`, text: 'Morgan Hawk: Morgan Hawk is a 35-year-old rancher.' },
                    ],
                }],
            },
        }),
        selectCharacter: () => {},
    });
    view.renderCharacterTurnResults();
    const turnHtml = nodes['sr-character-turn-results'].innerHTML;
    assert.ok(turnHtml.includes('모건 호크는 35세 목장주다.'), 'turn results must render display_ko.rule');
    assert.ok(!turnHtml.includes('Keep prior presence'), 'system presence prompt must not clutter person record list');
    assert.ok(!turnHtml.includes('observed access only'), 'system message access prompt must not clutter person record list');
    assert.ok(!turnHtml.includes('전체 인물 주입문'), 'redundant full character injection preview must be removed');
    assert.doesNotMatch(turnHtml, /약 \d+토큰/, 'estimated tokens must stay hidden for regular users');
    assert.doesNotMatch(nodes['sr-caption-character-turn'].textContent, /약 \d+토큰/, 'caption tokens must stay hidden for regular users');

    ownerUnlocked = true;
    view.renderCharacterTurnResults();
    const unlockedHtml = nodes['sr-character-turn-results'].innerHTML;
    assert.match(unlockedHtml, /약 \d+토큰/, 'estimated token count must be shown when creator lock is unlocked');
    assert.match(nodes['sr-caption-character-turn'].textContent, /약 \d+토큰/, 'character turn caption must include estimated tokens when unlocked');

    openPersonPreview(doc, esc, { entry });
    const previewHtml = nodes['sr-character-analysis-result'].innerHTML;
    assert.ok(previewHtml.includes('모건 호크는 35세 목장주다.'), 'person preview must render display_ko.rule');
    assert.ok(previewHtml.includes('목장 소유'), 'person preview must render display_ko.when');
    assert.ok(previewHtml.includes('한글 참고 정보'), 'person preview must render intimacy_reference.display_ko');
});


test('character result labels use selected immutable record IDs ahead of current bank order', () => {
    const entry={
        id:'person-1',
        recordBank:{
            recordIndices:[2,9],
            recordIds:['old-a','old-b'],
            records:[
                {rule:'English anchor A',display_ko:{rule:'앵커 A'}},
                {rule:'English anchor B',display_ko:{rule:'앵커 B'}},
            ],
        },
    };
    const selected={recordSelections:[
        {id:'record:person-1:9',rule:'English selected',display_ko:{rule:'선택된 저장본의 한글'}},
        {id:'record:person-1:15',rule:'English paged',display_ko:{rule:'페이지 저장 기록의 한글'}},
    ]};
    const labels=characterResultRecordLabels(selected,entry);
    assert.equal(labels.get('record:person-1:2'),'앵커 A');
    assert.equal(labels.get('record:person-1:9'),'선택된 저장본의 한글');
    assert.equal(localizeCharacterResultLine({id:'record:person-1:15',text:'P: English paged'},labels), '페이지 저장 기록의 한글');
    assert.equal(localizeCharacterResultLine({id:'record:person-2:9',text:'P: English anchor B'},labels), 'P: English anchor B');
    assert.equal(localizeCharacterResultLine({id:'record:person-1:99',text:'P: English anchor B'},labels,entry.recordBank.records), 'P: English anchor B',
        'an unknown ID must never be guessed from similar text');
});

test('snapshot carries Korean only as UI metadata while actual injected text remains English', () => {
    const item={
        id:'record:char-test:7',type:'value',target:'self',when:['always'],
        rule:'Mara keeps her promises.',modality:'habit',
        source_ids:['S001'],knowledge_state:'none',display_ko:{rule:'마라는 약속을 지킨다.'},
    };
    const person={
        id:'char-test',name:'Mara',kind:'character',index:0,
        presence:'active',presenceUncertain:false,participationEvidence:'direct',
        profileIds:[item.id],jevSelectedRuleIds:[item.id],profileItems:[item],
        profileCandidates:[item],recordMode:true,recordStatus:'current',
        denied:[],contextIds:[],contextItems:[],direction:'none',
        sourceVisibleToMain:true,recordScores:{},volume:'generous',
    };
    const result=buildCharacterInjection([person]);
    assert.match(result.text,/Mara keeps her promises\./);
    assert.doesNotMatch(result.text,/마라는 약속을 지킨다/);
    assert.equal(result.traces[0].recordSelections[0].display_ko.rule,'마라는 약속을 지킨다.');
    assert.equal(result.traces[0].injectedLines.find(line=>line.id===item.id)?.text.includes('Mara keeps her promises'),true);
});
