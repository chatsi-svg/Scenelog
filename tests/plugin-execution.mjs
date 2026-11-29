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
