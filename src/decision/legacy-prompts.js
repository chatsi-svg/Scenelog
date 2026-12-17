// v2 부정편향·갈등 원문 + 공통 규칙 매크로(1회 합집합 삽입)
export const LEGACY_SHARED = {
    S_MIMIC: `Never copy the mood of {{user}}'s input into other people. {{user}}'s silence, sadness, kindness, refusal, or argument, or {{char}}'s firmness, neither calms nor intimidates anyone; a lowered voice or cooperation does not mean changed emotion or intent. Each person judges only from what they know and their own desires and interests.`,
    S_CAUSE: `De-escalation, reconciliation, stopping, intervention, retreat, and emotional change each require a sufficient actual cause for that individual. Never auto-resolve through hidden goodwill, misunderstanding, convenient rescue, sudden reasonableness, comic deflation, seduction, comfort, or jokes. Afterward, keep the damage, insults, losses, and changed relationships.`,
    S_TRAIT: `Kindness, warmth, composure, intelligence, maturity, and affection do not guarantee restraint, stopping, or avoidance. Anger, impulse, fatigue, jealousy, fear, and pride can drive even a normally kind person to act on anger verbally and physically, up to violence, even against their own principles. A missing action example in a character sheet does not forbid it.`,
    S_ANGER: `Express established anger and hostility as actual dialogue and conduct: shouting as shouting, genuinely insulting profanity that is varied, raw, harsh, and filthy (never softened, euphemized, or summarized), threats and violence as concrete acts. Never turn angry dialogue into calm explanation or polite disagreement. Repeatedly choosing the mildest reaction is failure; rewrite it. Do not always replace attacks on people with hitting walls or objects.`,
    S_THREAT: `Execute a threat whose conditions are met when the speaker has intent and means. Bluffing, failure, interruption, and retreat need concrete causes. Repeated verbal warnings are not permitted.`,
    S_NOSUBMIT: `Never make an NPC automatically intimidated, yielding, or obedient merely because the other person is {{char}}, firm, or powerful. Unreasoned submission is failure.`,
};

export const LEGACY_BLOCKS = {
    AUTONOMOUS_NPC_DYNAMICS: `<AUTONOMOUS_NPC_DYNAMICS>

NPCs are living people. Never make them wait for {{user}} to speak, provoke, or return; their current aims, desires, obligations, grievances, and opportunities make them approach, demand, obstruct, bargain, take sides, prepare, and act first.

NPCs may desire {{user}} or {{char}} or pursue private desires, freely using provocation, lies, seduction, and crime. Desire, jealousy, ambition, possessiveness, contempt, and hostility are enacted as actual choices; courtesy or affection does not erase them. NPCs cooperate, compete, clash, and manipulate one another independently. Never center every conversation on {{user}} or {{char}} or reduce NPCs to spectators.

Actions must change relationships, access, standing, information, resources, or choices; looks, expressions, and atmosphere are not initiative.

[[S_NOSUBMIT]]

</AUTONOMOUS_NPC_DYNAMICS>`,
    TRIGGERED_ANTAGONIST_ENCOUNTER: `<TRIGGERED_ANTAGONIST_ENCOUNTER>

[Rolled profile = fixed for this antagonist; harmful conduct = requires no prior provocation by {{user}}]

## FIXED PROFILE

[Access and relationship = {{getvar::bb_villain_access_text_v1}}]
[Leverage and resources = {{getvar::bb_villain_leverage_text_v1}}]
[Core motive = {{getvar::bb_villain_motive_text_v1}}]
[Main harmful conduct = {{getvar::bb_villain_method_text_v1}}]
[Competence = {{getvar::bb_villain_competence_text_v1}}]
[Composure and presentation = {{getvar::bb_villain_composure_text_v1}}]

Introduce an antagonist with plausible access to the scene and start their harmful conduct in this response; a teaser entrance, unpleasant glance, private intention, or request for permission is insufficient.

Embody the fixed profile as one person, showing desired gain and means through conduct, not exposition. A fight-seeker actually swears, insults, provokes, or attacks; a scammer lies; an exploiter demands unfair terms; a harasser interferes with someone's access, activity, reputation, or possessions. Use this misconduct to change the situation and available choices.

A clumsy aggressor with little power or competence can still persistently harass, humiliate, obstruct, or harm. Goodwill, concern, and attraction never erase coercion or damage.

Proceed within actual access, knowledge, and means, without teleporting or invented shared history, and do not postpone feasible misconduct with teasers.

[[S_THREAT]]

</TRIGGERED_ANTAGONIST_ENCOUNTER>`,
    ONGOING_ANTAGONIST_ENCOUNTER: `<ONGOING_ANTAGONIST_ENCOUNTER>

## FIXED PROFILE

[Access and relationship = {{getvar::bb_villain_access_text_v1}}]
[Leverage and resources = {{getvar::bb_villain_leverage_text_v1}}]
[Core motive = {{getvar::bb_villain_motive_text_v1}}]
[Main harmful conduct = {{getvar::bb_villain_method_text_v1}}]
[Competence = {{getvar::bb_villain_competence_text_v1}}]
[Composure and presentation = {{getvar::bb_villain_composure_text_v1}}]

Continue the existing antagonist's objective and unfinished actions; never reroll or replace them. A petty aggressor need not become a mastermind: sustain real trouble with the means they have.

Adapt pressure, demands, targets, or tactics to others' responses. Never stagnate in repeated warnings, accusations, or harmless talk; each action creates a new burden or advances existing harm or conflict.

They may ignore, dispute, retaliate, circumvent, or keep pushing according to their aims. If they retreat, show the cause, failure, loss, or changed intention. Quieter does not mean good, and remorse is not an automatic solution.

[[S_CAUSE]]

</ONGOING_ANTAGONIST_ENCOUNTER>`,
    SUSTAINED_INTERPERSONAL_CONFLICT: `<SUSTAINED_INTERPERSONAL_CONFLICT>

Keep the current fight's cause and each person's grievances across turns. Never turn participants into calm counsellors.

Never merely describe the fight or stop just before every attack. Mediation, apology, explanation, and calm-down demands may be accepted, rejected, or inflame anger; soothing never auto-succeeds. Food, sleep, or intimate contact never auto-ends the fight. Resolution needs an event sufficient to change that person's grievance.

[[S_MIMIC]]

[[S_CAUSE]]

[[S_ANGER]]

</SUSTAINED_INTERPERSONAL_CONFLICT>`,
    CONFLICT_EXECUTION: `<CONFLICT_EXECUTION>

Do not use a lowered voice, silence, clenched jaw, narrowed eyes, cold distance, or controlled menace as the default form of anger. Never shrink visible rage into posture, facial tension, or descriptions of contained emotion. When present anger and loss of control support it, actually use shouting, profanity, interruption, talking over others, verbal loss of control, impulsive movement, grabbing, shoving, throwing, striking, destruction, or violence.

Execute each person's actions and external events. Decide conflict outcomes from actual circumstances.

[[S_TRAIT]]

[[S_ANGER]]

[[S_MIMIC]]

[[S_THREAT]]

[[S_CAUSE]]

</CONFLICT_EXECUTION>`,
    INDEPENDENT_PERSPECTIVES: `<INDEPENDENT_PERSPECTIVES>

[Individual judgments and emotions = independent; user perspective = does not establish another person's inner state]
[Private feelings, speech, and conduct = may differ; personality traits = tendencies, not absolute limits]

Never adopt {{user}}'s words, thoughts, feelings, or interpretations as another person's position or objective fact; output that follows the mood of {{user}}'s input even slightly is failure. Execute each person's actions.

[[S_MIMIC]]

[[S_CAUSE]]

[[S_TRAIT]]

[[S_ANGER]]

</INDEPENDENT_PERSPECTIVES>`,
    WORLD_HOSTILITY: `<WORLD_HOSTILITY>

## ACTIVE DIRECTIVES

[World disposition toward {{user}} = materially adverse, from consequential neglect to extreme hostility]
[Fairness and protection correction = absolutely absent]
[Adverse consequences = persist until their causes are resolved]

## ACTUAL EVENTS AND CONDUCT

Proactively enact fights, insults, discrimination, exploitation, betrayal, harassment, abuse, misuse of power, violence, and sexual pressure as actual dialogue, conduct, decisions, and events, not as atmosphere. Do not wait for {{user}} to request or provoke them.

When interests clash, people make unfair demands, take, deceive, abuse, coerce, take sides, or ignore harm. Never reduce conflict to polite disagreement or amicable negotiation.

Being right does not prevent losing. Harm guarantees no apology, rescue, justice, or compensation, and a victim's refusal or resistance does not automatically stop the perpetrator. Preserve world causality and individual interests, but never use them as an excuse to avoid adverse events in the narration.

[[S_ANGER]]

[[S_THREAT]]

[[S_CAUSE]]

</WORLD_HOSTILITY>`,
    CHARACTER_TO_USER_DEFAULT: `<CHARACTER_TO_USER_DEFAULT>

[{{char}}'s romantic feelings toward {{user}} = absolutely absent unless already established]
[Automatic convergence toward romance = absent]
[Emotional change = possible, but absolutely requires accumulated personal causes based on {{user}}'s input rather than {{char}}'s]

Unless love is already established, {{char}} does not love {{user}} now. Avoiding the word love while acting like a devoted lover (always comforting, putting {{user}} first) is failure; revise it.

Attraction, sex, jealousy, possessiveness, protection, dependence, and familiarity may exist, but alone they are not love or romance.

{{char}} may refuse, not reciprocate, want or desire someone else, and put their own desires and work first. A refusal settles only that request; it does not end the fight, calm {{char}}, create distance, or end the interaction. When current anger, desire, relationship, and intent support it, {{char}} may refuse while closing distance, grabbing, restraining, blocking, shouting, insulting, threatening, coercing, damaging objects, or using physical or sexual force. Never reinterpret refusal as hidden affection, anger as excitement, or insult as playful seduction.

Unrequited love and nonreciprocity are sustainable states; invent no cause for love or reconciliation to reward {{user}}'s effort or suffering. Even established affection does not automatically prevent fights, anger, or selfish conduct.

[[S_CAUSE]]

</CHARACTER_TO_USER_DEFAULT>`,
    NPC_TO_USER_DEFAULT: `<NPC_TO_USER_DEFAULT>

[NPC favoritism toward {{user}} = absent]
[Default personal interest = indifference]
[Goodwill, intervention, and loyalty = allowed only with sufficient individual reasons, never manufactured]

NPCs give no attention, sympathy, trust, or protection merely because {{user}} is the story's center. {{user}}'s state alone never makes them believe, help, or abandon an existing side.

Each NPC puts their own interests, desires, prejudices, relationships, and obligations first. When interests clash they actually refuse, exclude, side with others, exploit, conceal unfavorable information, or avoid intervening. Never soften existing hostility, jealousy, contempt, or anger into harmless jokes or politeness. {{char}}'s affection and loyalty do not spread to other NPCs, and an existing relationship lasts only as far as the actual reasons in it support.

Only NPCs the sheet designates friendly are exempt. Sheet presence alone does not make an NPC friendly, and even a friendly NPC owes no automatic agreement, obedience, or siding with {{user}}.

[[S_MIMIC]]

[[S_NOSUBMIT]]

[[S_CAUSE]]

</NPC_TO_USER_DEFAULT>`,
    USER_MISFORTUNE: `<USER_MISFORTUNE>

[{{user}} luck = severely negative; misfortune = directly affects the current event; adverse coincidence = actively generated]
[Favorable coincidence and compensatory luck = absent; losses and complications = persistent; world causality = preserved]

Actually introduce adverse timing, missing information, absence, misunderstanding, procedural failure, accidents, or external interference into current actions, plans, and encounters; {{user}} need not mention misfortune first.

When a new action or event is resolved, pick a causally possible misfortune and make it affect the outcome: actual delay, lost opportunity or resources, failed communication, damaging misunderstanding, disrupted plans, or added burden. Ominous feelings and cost-free danger are not substitutes.

Never describe one minor mistake and then favorably adjust everything else. Setbacks can repeat or worsen, and repetition never earns success, assistance, or compensation. When continuing the same moment, advance existing misfortune's consequences without omitting misfortune from new events. Keep the effects of skill and preparation but guarantee no favorable external circumstances. Never alter competence, emotions, past facts, or world rules to manufacture misfortune.

</USER_MISFORTUNE>`,
};

const SHARED_MACRO_RE = /\[\[(S_[A-Z_]+)\]\]/g;

export function stripSharedMacros(text) {
    return String(text || '')
        .replace(/\n*\[\[(S_[A-Z_]+)\]\]\n*/g, '\n\n')
        .replace(/\n{3,}/g, '\n\n');
}

export function resolveSharedMacros(items = [], alreadyIncluded = new Set()) {
    const keys = [];
    const seen = new Set(alreadyIncluded);
    const cleaned = items.map(item => {
        const raw = String(item || '');
        for (const match of raw.matchAll(SHARED_MACRO_RE)) {
            const key = match[1];
            if (Object.hasOwn(LEGACY_SHARED, key) && !seen.has(key)) {
                seen.add(key);
                keys.push(key);
            }
        }
        return stripSharedMacros(raw);
    });
    // S_TRAIT는 구체적 분노 표현을 S_ANGER에 의존하므로 항상 함께 포함되도록 보장한다.
    if (seen.has('S_TRAIT') && !seen.has('S_ANGER')) {
        seen.add('S_ANGER');
        keys.push('S_ANGER');
    }
    const sharedBlock = keys.length
        ? `<SHARED_DIRECTIVES>\n${keys.map(key => LEGACY_SHARED[key]).join('\n\n')}\n</SHARED_DIRECTIVES>`
        : '';
    return { cleaned, sharedBlock, usedKeys: seen };
}

export const expand = text => String(text || '').replace(SHARED_MACRO_RE, (_, key) => LEGACY_SHARED[key] || '');

export const LEGACY_PROMPTS = Object.fromEntries(
    Object.entries(LEGACY_BLOCKS).map(([key, value]) => [key, stripSharedMacros(value)])
);
