const stages = new Map();
function define(name, validate, execute) {
    stages.set(name, {validate, execute});
}
async function executeStage(name, input) {
    const stage = stages.get(name);
    if (!stage || !stage.validate(input))
        throw Object.assign(new Error('Invalid execution input'), {status:400});
    if (Buffer.byteLength(JSON.stringify(input)) > 8 * 1024 * 1024)
        throw Object.assign(new Error('Execution input too large'), {status:413});
    return stage.execute(input);
}
const record = value => value && typeof value === 'object' && !Array.isArray(value);
define('scene-injection', body => record(body?.settings) && record(body.decisions), async input => {
    const {buildInjection} = await import('./runtime/injection/assemble.js');
    const delivery = {};
    const payload = buildInjection({...input,delivery});
    return {payload,delivery};
});
define('scene-paused-injection', body => record(body?.settings) && Array.isArray(body.referenceLines), async input => {
    const {buildPausedInjection} = await import('./runtime/injection/paused.js');
    return buildPausedInjection(input);
});
define('backlog-checks', body => typeof body?.draft === 'string' && Array.isArray(body.facts), async input => {
    const {buildChecks} = await import('./runtime/vendor/100log/core.js');
    return buildChecks(input.draft, input.facts, '', input.speaker);
});
define('backlog-correction', body => typeof body?.draft === 'string' && Array.isArray(body.flagged), async input => {
    const {correctionPrompt} = await import('./runtime/vendor/100log/review-prompt.js');
    return correctionPrompt(input.draft, input.flagged, input.activeContext);
});
define('scene-decisions', body => record(body?.questions) && record(body.answers), async body => {
    const {classifyAnswers} = await import('./runtime/decision/classify.js');
    return classifyAnswers(body);
});
define('backlog-injection', body => Array.isArray(body?.facts) && typeof body.recent === 'string', async body => {
    const {memoryInjection} = await import('./runtime/vendor/100log/memory-engine.js');
    return memoryInjection(body.facts, body.recent, body.limit, true);
});
define('backlog-review', body => Array.isArray(body?.tasks) && record(body.answers), async body => {
    const {readContradictions} = await import('./runtime/vendor/100log/core.js');
    const issues = readContradictions({tasks: body.tasks, state: {speaker: body.speaker}}, body.answers);
    const uncertain = body.tasks.filter((_task, index) => {
        const answer = body.answers['q' + index];
        return answer.choice === 'unclear' || (['contradiction', 'knowledge_leak'].includes(answer.choice) && Number(answer.confidence) < .78);
    }).length;
    return {issues, uncertain};
});
define('backlog-memory', body => typeof body?.raw === 'string' && typeof body.sourceChatId === 'string'
    && [body.rows, body.contextRows, body.facts].every(Array.isArray), async body => {
    const {parseMemoryOperations, applyMemoryOperations} = await import('./runtime/vendor/100log/memory-engine.js');
    const {resolveFactNames} = await import('./runtime/vendor/100log/continuity-tools.js');
    const {raw, rows, contextRows, sourceChatId, facts, nameAliases, rejectedMemories, autoEvict, memoryLimit} = body;
    const parsed = rows.length ? parseMemoryOperations(raw, rows, facts.map(f => resolveFactNames(f, nameAliases)),
        sourceChatId, contextRows, {collectorOnly: true}) : {operations: [], rejected: 0};
    const receipts = [];
    const result = applyMemoryOperations({facts, nameAliases, rejectedMemories}, parsed.operations,
        sourceChatId, {autoEvict, memoryLimit, sourceChanges: receipts});
    const {operations, ...report} = parsed;
    return {parsed: report, facts, receipts, result};
});
function register(router, safeRoot) {
    for (const name of stages.keys()) {
        router.post('/execute/' + name, async (req,res) => {
            try {
                safeRoot(req);
                res.json(await executeStage(name,req.body));
            } catch(error) {
                const status = [400,413].includes(error.status) ? error.status : 500;
                res.status(status).json({error:status === 500 ? 'SceneLog execution failed' : error.message});
            }
        });
    }
}
module.exports = {register, executeStage};
