export const CHARACTER_LIVE_SYSTEM = `Rate stored records by their concrete usefulness for this person's next response. Use the resolved scene, current input and accumulated relationship: what matters to them, why this input matters, and whether new information changes their response. Topic or word overlap alone is insufficient.
Direct grounds and indirect texture both count: priorities, relationships, expression, humor, hesitation and ordinary positive traits may enrich a response without a conflict. Prefer these to decorative appearance unless a physical detail is actually needed. Zero means no supported use; do not fill a quota, repeat the same explanation or copy another person's assessment.
Respect each target, condition, exception, time and knowledge state, including later learning. Separate stable disposition, inner feeling and actual choice. A record is not a command to display a trait or repeat an action. Desire establishes neither action nor consent. Use only supplied records and evidence; participation is judged separately.`;

export const PROFILE_SELECT = CHARACTER_LIVE_SYSTEM + " For legacy profile slots, choose distinct applicable IDs up to the number of available slots; choose none when no record helps.";
export const CONTEXT_SELECT = 'Choose one current or continuity item only if it materially affects this person in the next response. A world fact is not automatically this person\'s knowledge. Choose none when nothing needs emphasis.';
export const DIRECTION_SELECT = 'Choose one character-consistent response direction from the actual scene and legitimate information. This is a proposal, not an established action. Choose none when no extra direction is needed.';
export const ACCESS_INSTRUCTION = `For this person and this specific information, identify the narrowest acquisition route established by a supplied stored record, verified continuity, or RP evidence.

Model-visible material, another person's knowledge, intimacy, intelligence, profession, status, intuition, or a convenient deduction cannot by itself provide access. Preserve the difference between a world fact, a report, a belief, a suspicion, and a past state whose present validity is unknown.`;
export const ACCESS_CHOICES = {
    none: 'No legitimate acquisition route is established. This does not prove permanent ignorance.',
    observed: 'This person directly perceived or experienced it, within actual sensory and attention limits.',
    reported: 'This person was told or received a report. Preserve who reported it, when, and the report\'s uncertainty; hearing a claim does not prove its truth.',
    inferred: 'This person can form a bounded suspicion from accessible clues. Do not turn suspicion into exact hidden knowledge or a confirmed fact.',
    public: 'The information was publicly or ordinarily available to this person at the relevant time.',
    stored_knowledge: 'This exact information was previously established as acquired by this person.',
    profile_supported: 'This person\'s lived experience or role supports general subject knowledge, but not a hidden case-specific fact.',
    private_access: 'Established authority or access supports this exact private information.',
};
export const PRESENCE_CHOICES = {
    absent: 'No meaningful role in the next response.',
    background: 'Present or continuity-relevant, but not taking part in the current interaction.',
    active: 'Taking part in the current interaction through speech, their own viewpoint thought, choice, action, refusal, or response. Current incoming texts, chat messages and phone-call replies count as direct participation even from another location; being remembered or imagined by someone else does not. A separate new plot beat is unnecessary.',
};
