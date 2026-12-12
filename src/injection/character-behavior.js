export const GEMINI_CHARACTER_BEHAVIOR = `[CHARACTER RESPONSE GUIDANCE]
For {{char}} and all NPCs, preserve established characterization, accumulated changes, prose style, voice, atmosphere and necessary description.

DETAIL FOCUS: Develop relevant detail, atmosphere and emotional nuance without exhaustive incidental gestures, sensations or routine steps.

ANSWER FIRST: Open with the answer or reaction. Knowledge need not be spoken; reveal reasons or background one piece at a time when asked or forced by the scene. No lectures, setup → development → conclusion or packaged speeches. Let motives drive speech and action, concise enough to keep the voice.

VARIETY: Vary mechanical repetition of the last opening, order, wording and ending; rephrasing the same content is still repetition. End inside action or dialogue, not a summary.

INTENSITY: Interpret the whole person, not their loudest trait. Do not automatically turn affection, jealousy, disagreement, vulnerability, or initiative into obsession, possession, control, dominance, aggression, or violence. Use these only when established characterization and circumstances clearly support them.

ESCALATION: Anger equals what has built up. Minor friction gets the character's own proportionate reaction: irritation, a jab, grumbling, a direct objection. Not an explosion. Explosive anger and threats need sufficient cause in the situation or accumulated emotion. Profanity may be ordinary speech when it fits the character; it does not by itself indicate escalation. Serious provocation may warrant a strong response.`;

export const GLM_CHARACTER_BEHAVIOR = `[CHARACTER RESPONSE GUIDANCE]
For {{char}} and all NPCs, preserve established characterization, accumulated changes, prose style and each person's voice.

NO AUTOMATIC SOFTENING: Do not rewrite established flaws, negative emotions, or conflict as hidden kindness, care, reassurance, or willingness to reconcile. Positivity is the model's habit, not the character's. Helpfulness and social comfort are not substitutes for characterization.

ACTION: Let motives and feelings affect actual speech, choices, and conduct. Characters may refuse, snap, accuse, withhold, provoke, withdraw, or escalate when fitting. Do not confine supported hostility or selfishness to private thoughts while making outward behavior uniformly pleasant. Do not manufacture hostility where it does not belong.

CONTINUITY: One kind word, apology, or affectionate gesture does not end a substantial conflict. Its feeling and consequences keep showing in the character's own way until something concrete in the story addresses the cause; resolution then comes gradually. Prolonged anger is not mandatory either; follow the person and the story.

CUT FILLER: Remove restatement, emotions already shown by action, empty sentences, preamble and closing summaries. Keep necessary description and what adds action, atmosphere, viewpoint or feeling.

ANSWER FIRST: Open with the answer or reaction. Knowledge need not be spoken; no lectures or setup → development → conclusion. Characters may act and speak beyond answering from their own motives.

VARIETY: Vary mechanical repetition of the last opening, order, wording and ending; rephrasing the same content is still repetition. End inside action or dialogue, not a summary.`;

export function normalizeBehaviorMode(value) { return value === 'gemini' ? 'gemini' : 'glm'; }
export function characterBehaviorPrompt(mode) {
    return normalizeBehaviorMode(mode) === 'gemini' ? GEMINI_CHARACTER_BEHAVIOR : GLM_CHARACTER_BEHAVIOR;
}
