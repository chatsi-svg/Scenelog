const current = fact => fact.active && !fact.archived && !fact.supersededBy;
const protectedFact = fact => fact.pinned || fact.origin !== 'auto';
function lifetime(fact) {
    // Stable knowledge and ongoing consequences survive an unrelated scene.
    if (fact.retention === 'summary' || ['commitment', 'relationship', 'knowledge'].includes(fact.kind)) return 2;
    if (fact.resolvable === true) return 1;
    return 0;
}
export function compareMemory(a, b) {
    return Number(protectedFact(b)) - Number(protectedFact(a))
        || lifetime(b) - lifetime(a)
        || Number(b.evidenceStatus !== 'unverified') - Number(a.evidenceStatus !== 'unverified')
        || (Number(b.importance) || 3) - (Number(a.importance) || 3);
}
export function selectMemories(facts, limit, protectedIds = new Set()) {
    const active = facts.filter(current);
    const ranked = active.map((fact, index) => ({fact, index})).sort((a, b) =>
        Number(protectedIds.has(b.fact.id)) - Number(protectedIds.has(a.fact.id))
        || compareMemory(a.fact, b.fact)
        // Age is only the final tie-breaker, after lasting value and evidence.
        || b.index - a.index);
    const retained = new Set(ranked.slice(0, Math.max(0, limit)).map(row => row.fact.id));
    for (const fact of active) if (protectedFact(fact) || protectedIds.has(fact.id)) retained.add(fact.id);
    return {retained, removed: active.filter(fact => !retained.has(fact.id))};
}
export function projectMemories(facts) {
    return facts.filter(fact => !fact.archived && !fact.supersededBy).map(fact => ({
        id: fact.id, text: fact.text, kind: fact.kind, knowledge: fact.knowledge,
        ...(fact.commitment ? {commitment: {status: fact.commitment.status, originalText: fact.commitment.originalText}} : {}),
        pinned: Boolean(fact.pinned || fact.origin === 'manual'), paused: !fact.active,
        retention: fact.retention, importance: fact.importance, resolvable: fact.resolvable,
    }));
}
