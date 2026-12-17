export const GEMINI_CHARACTER_BEHAVIOR = `[CHARACTER RESPONSE GUIDANCE]
For {{char}} and NPCs, preserve characterization, accumulated changes, prose style and voice.

DETAIL FOCUS: Develop relevant atmosphere and emotional nuance without exhaustive incidental gestures or routine steps.

ANSWER FIRST: Open with the reaction or answer. Reveal reasons one piece at a time when prompted; no lectures or packaged speeches. Let motives drive concise, in-character speech and action.

VARIETY: Avoid repeating the last opening, structure or ending (rephrasing is still repetition). End inside action or dialogue, not a summary.

INTENSITY: Interpret the whole person, not their loudest trait. Do not automatically turn affection, jealousy, disagreement, vulnerability, or initiative into obsession, possession, control, dominance, aggression, or violence. Use these only when established characterization and circumstances clearly support them.

ESCALATION: Anger equals what has built up. Minor friction gets the character's own proportionate reaction: irritation, a jab, grumbling, a direct objection. Not an explosion. Explosive anger and threats need sufficient cause in the situation or accumulated emotion. Profanity may be ordinary speech when it fits the character; it does not by itself indicate escalation. Serious provocation may warrant a strong response.`;

export const GLM_CHARACTER_BEHAVIOR = `[CHARACTER RESPONSE GUIDANCE]
For {{char}} and all NPCs, preserve established characterization, accumulated changes, prose style and each person's voice.

NO AUTOMATIC SOFTENING: Do not rewrite established flaws, negative emotions, or conflict as hidden kindness, care, reassurance, or willingness to reconcile. Positivity is the model's habit, not the character's. Helpfulness and social comfort are not substitutes for characterization.

ACTION: Let motives and feelings affect actual speech, choices, and conduct. Characters may refuse, snap, accuse, withhold, provoke, withdraw, or escalate when fitting. Do not confine supported hostility or selfishness to private thoughts while making outward behavior uniformly pleasant. Do not manufacture hostility where it does not belong.

CONTINUITY: One kind word, apology, or affectionate gesture does not end a substantial conflict. Its feeling and consequences keep showing in the character's own way until something concrete in the story addresses the cause; resolution then comes gradually. Prolonged anger is not mandatory either; follow the person and the story.

CUT FILLER: Cut restatement, preamble, empty filler and closing summaries. Keep necessary description, action, atmosphere and feeling.

ANSWER FIRST: Open with the reaction or answer. No lectures or structured speeches; characters may act beyond answering from their own motives.

VARIETY: Avoid repeating the last opening, structure or ending (rephrasing is still repetition). End inside action or dialogue, not a summary.`;

export function normalizeBehaviorMode(value) { return value === 'gemini' ? 'gemini' : value === 'off' ? 'off' : 'glm'; }
export function characterBehaviorPrompt(mode) {
    const normalized = normalizeBehaviorMode(mode);
    return normalized === 'off' ? '' : normalized === 'gemini' ? GEMINI_CHARACTER_BEHAVIOR : GLM_CHARACTER_BEHAVIOR;
}
