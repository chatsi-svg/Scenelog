import assert from 'node:assert/strict';
import test from 'node:test';
import plugin from '../server-plugin/execution.cjs';

const routes = new Map();
plugin.register({post: (path, fn) => routes.set(path, fn)}, req => assert.ok(req.user));
async function execute(stage, body) {
    const response = {code: 200, status(code) {this.code = code; return this;}, json(value) {this.value = value;}};
    await routes.get('/execute/' + stage)({body, user: {}}, response);
    return response;
}

test('plugin classifies decisions and rejects invalid input', async () => {
    const response = await execute('scene-decisions', {questions: {story_element: {criteria: {none: {}, event: {}}}},
        answers: {story_element: {choice: 'event'}}});
    assert.equal(response.value.story_element.effective, 'event');
    assert.equal((await execute('scene-decisions', {})).code, 400);
});

test('collection, injection and review share the packaged memory rules', async () => {
    const source = 'Dana promises to visit the library on Friday.';
    const rows = [{id: 3, text: source, signature: 'fixture'}];
    const operation = {action: 'add', kind: 'commitment', progress: 'planned', text: source, sourceId: 3, evidence: source,
        evidenceType: 'explicit_statement', confidence: 1, knowledge: {}, reason: 'Direct statement.'};
    const collected = await execute('backlog-memory', {raw: JSON.stringify({operations: [operation]}), rows,
        facts: [], sourceChatId: 'room', contextRows: [], nameAliases: [], rejectedMemories: []});
    assert.equal(collected.code, 200);
    assert.equal(collected.value.result.added, 1);
    const [fact] = collected.value.facts;
    assert.equal(fact.sourceId, 3);
    assert.equal(fact.sourceChatId, 'room');
    const injection = await execute('backlog-injection', {facts: [fact], recent: source, limit: 3});
    assert.equal(injection.code, 200);
    assert.ok(injection.value.includes(source));
    const review = await execute('backlog-review', {speaker: 'Dana', tasks: [{fact, segment: 'test', segmentIndex: 0}],
        answers: {q0: {type: 'choice', choice: 'contradiction', confidence: 1}}});
    assert.equal(review.value.issues[0].fact.id, fact.id);
    assert.equal(review.value.uncertain, 0);
});
import {buildChecks} from '../src/vendor/100log/core.js';
// The optional server runtime is a separately packaged compatibility snapshot.
// Browser-only prompt updates must not silently rewrite that shipped runtime.
import {buildPausedInjection} from '../server-plugin/runtime/injection/paused.js';
import {buildInjection} from '../server-plugin/runtime/injection/assemble.js';
import {correctionPrompt} from '../src/vendor/100log/review-prompt.js';

test('server scene assembly preserves its packaged prompt and character delivery', async () => {
    const input = {settings: {}, decisions: {}, privatePrompt: 'owner instruction', characterBlock: 'Dana', activeWorldName: 'Library'};
    const delivery = {};
    const expected = buildInjection({...input, delivery});
    const actual = await execute('scene-injection', input);
    assert.equal(actual.code, 200);
    assert.deepEqual(actual.value, {payload: expected, delivery});
    const paused = {...input, referenceLines: ['Remember Dana']};
    assert.equal((await execute('scene-paused-injection', paused)).value, buildPausedInjection(paused));
});

test('server review preserves questions, knowledge boundaries and rewrite context', async () => {
    const draft = 'Dana reads the sealed letter.';
    const facts = [{id: 'letter', text: 'The letter is missing.', active: true, knowledge: {Dana: 'unknown'}}];
    const speaker = 'Dana';
    const batches = await execute('backlog-checks', {draft, facts, speaker});
    assert.deepEqual(batches.value, buildChecks(draft, facts, '', speaker));
    const flagged = [{kind: 'knowledge_leak', fact: facts[0]}];
    const activeContext = 'The letter was taken last night.';
    const result = await execute('backlog-correction', {draft, flagged, activeContext});
    assert.equal(result.value, correctionPrompt(draft, flagged, activeContext));
    assert.ok(result.value.includes(activeContext) && result.value.includes(draft));
});
