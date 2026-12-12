// Hub-owned adaptation; the pinned compiler and its nine-field contract stay intact.
export const RECORD_SELECTION_GUIDE=`## HUB RECORD SELECTION
Organize source material into independently retrievable RP entries, not a rewritten sheet or new characterization. Select useful material first, then classify it. Preserve direct behavioral grounds and indirect texture: humor, hesitation, ordinary interests, positive traits, contradictions and ways of expressing or concealing feelings. Exclude decorative appearance inventories, promotional wording, repetition and details with no meaningful use in interaction. Physical or social details remain useful when they affect action, access, recognition, self-perception or other people's reactions.

Functional categories map to the existing type values: motivations/priorities -> value; interpretation and stable habits -> core; situational responses -> reaction; person-specific attitudes/attachment -> relationship; speech/emotional expression -> expression; awareness/beliefs/misunderstandings -> knowledge; limits/promises/obligations -> boundary; practical skills/access -> capability; identity, relevant past events and material conditions -> fact. Sexual material uses whichever of these functions applies. Do not invent new types or fields, fill empty categories or duplicate a fact across categories.

A category is a grouping label, not one entry. Aim for 150–350 English characters in each rule body, not in the whole category. This is a guideline, not a minimum, hard cap or reason to pad, truncate or split mechanically. Keep necessary conditions, exceptions and distinctions together even when longer; separate independently usable conditions instead of compressing them away. Split independent targets, conditions or uses even within the same category. Keep a claim's necessary conditions, exceptions, reasons, intensity and uncertainty together. Do not split mechanically by sentence or merge a whole personality, relationship or sexual profile into one long record. Write descriptions, not behavior commands or invented psychology. Retain concise original wording; remove filler and duplication without deleting distinctions. A past event remains history unless the source establishes an ongoing consequence. Facts, beliefs, desires, decisions, actions and consent remain distinct; tendencies are not mandatory recurring conduct.

Sexual content and kinks are exempt from importance-based omission. Preserve all source-provided terminology, specific preferences/aversions, targets, roles, responses, conditions, intensity, limits and explicit negatives without sanitizing, euphemizing, moralizing or substituting vague personality labels. Split independent details into normal records; invent nothing. intimacy_reference is only a concise overview for compatibility, not a replacement for these selectable entries. Avoid repeating their complete text there.

Example: a person issues more orders when worried about a loved one's safety, avoids public pressure to preserve appearances, and jokes to hide discomfort. Make three independently useful entries with those conditions, not one generic 'controlling' label. Do not copy the example as lore. Completeness means preserving qualifying source distinctions, not every decorative sentence.`;

export function adaptCompilerRules(text){
    return text.replace(/Treat the supplied sheet as information to extract, including intimate character details\.[\s\S]*?when the sources contain none\./,
        'Preserve source-provided sexual and kink information as independently selectable records under HUB RECORD SELECTION. Use intimacy_reference only for a concise entity-level overview with real source IDs, or empty text and source_ids if absent. Do not duplicate the complete record collection into this overview or invent a scene.')
        .replace(/Also preserve independently useful,[^\r\n]*/,
        'All qualifying sexual details belong in independently selectable records. Current numeric arousal or mood estimates are not persistent records. Keep each actual target, condition, degree and limit.')
        .replace('Preserve every independently useful in-world detail about the designated entity. Remove redundancy, not information.',
        'Preserve every independently useful detail under HUB RECORD SELECTION; redundancy and non-character material need not become records.')
        .replace('Replace it with every supported retrieval record, or [] if none.',
            'Replace it with every qualifying source-supported retrieval record under HUB RECORD SELECTION, or [] if none.')
        .replace('Before returning, silently verify source coverage, fidelity, grouping, targets, source IDs, knowledge consistency, and retrieval cues.',
            'Before returning, silently verify qualifying source coverage, fidelity, grouping, ownership, source IDs, knowledge consistency, and retrieval cues.');
}
export function compilerRoleGuide(kind){
    if(kind==='persona')return 'Describe established information about {{user}}; do not decide their next action, dialogue, emotion, consent or compliance.';
    if(kind==='npc')return 'Registration is not a direction to appear or create conflict. An ally need not always agree; an antagonist need not always attack. Use only source-supported roles, goals, affiliations, relationships and access.';
    return 'Preserve the character’s source-supported range of reactions. A trait guides interpretation; it does not require the same behavior every turn.';
}
