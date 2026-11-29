function register(router, safeRoot) {
    function route(name, validate, execute) {
        router.post('/execute/' + name, async (req, res) => {
            try {
                safeRoot(req);
                if (!validate(req.body)) return res.status(400).json({error: 'Invalid execution input'});
                if (Buffer.byteLength(JSON.stringify(req.body)) > 8 * 1024 * 1024)
                    return res.status(413).json({error: 'Execution input too large'});
                res.json(await execute(req.body));
            } catch {
                res.status(500).json({error: 'SceneLog execution failed'});
            }
        });
    }
    const record = value => value && typeof value === 'object' && !Array.isArray(value);
    route('scene-decisions', body => record(body?.questions) && record(body.answers), async body => {
        const {classifyAnswers} = await import('./runtime/decision/classify.js');
        return classifyAnswers(body);
    });
    route('backlog-injection', body => Array.isArray(body?.facts) && typeof body.recent === 'string', async body => {
        const {memoryInjection} = await import('./runtime/vendor/100log/memory-engine.js');
        return memoryInjection(body.facts, body.recent, body.limit, true);
    });
    route('backlog-review', body => Array.isArray(body?.tasks) && record(body.answers), async body => {
        const {readContradictions} = await import('./runtime/vendor/100log/core.js');
        const issues = readContradictions({tasks: body.tasks, state: {speaker: body.speaker}}, body.answers);
        const uncertain = body.tasks.filter((_task, index) => {
            const answer = body.answers['q' + index];
            return answer.choice === 'unclear' || (['contradiction', 'knowledge_leak'].includes(answer.choice) && Number(answer.confidence) < .78);
        }).length;
        return {issues, uncertain};
    });
    route('backlog-memory', body => typeof body?.raw === 'string' && typeof body.sourceChatId === 'string'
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
}
module.exports = {register};
