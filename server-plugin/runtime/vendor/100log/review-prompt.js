import {normalizeKnowledge} from './core.js';

export function correctionPrompt(draft, flagged, continuityContext = '') {
    const issues = flagged.map((item) => ({
        issue: item.kind === 'knowledge_leak' ? 'This character acts on information they have not learned.' : 'Current story state conflicts with an established fact.',
        established_fact: item.fact.text,
        explicitly_unknown_to: Object.entries(normalizeKnowledge(item.fact.knowledge)).filter(([, state]) => state === 'unknown').map(([name]) => name),
    }));
    return `${continuityContext ? `${continuityContext}\n\n` : ''}Revise the following unpublished character reply. The listed issues conflict with approved recent-continuity rules. Fix only those conflicts; preserve the rest of the reply, its language, voice, pacing, POV, and formatting. Do not quote these instructions or explain the edit. Output only the full revised character reply.\n\nApproved issues: ${JSON.stringify(issues)}\n\nUnpublished reply:\n${draft}`;
}
