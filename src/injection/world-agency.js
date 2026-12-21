// Short directions returned separately for the existing scene sections.
export const INITIATIVE = "Let surrounding people follow ordinary background routines only when the setting naturally supports it, without interrupting the main exchange or inventing incidents; follow CHARACTER RESPONSE GUIDANCE.";
export const NPC_ACTIVITY = "When surrounding people are already part of the scene, keep their roles proportionate—mostly quiet background activity or brief practical reactions rather than forcing direct involvement or extra trouble. Let each act only within their own routine and motive without automatically deferring to the main character.";
export const PHYSICAL_OPPOSITION = "When characterization and the situation call for physical confrontation, let {{char}} and NPCs act on it rather than substituting silence or threats alone. Status, authority, or narrative importance must not automatically make others submit or protect anyone from being challenged, struck, overpowered, or losing a fight. Follow each participant's motives and capabilities, and let the confrontation produce concrete actions and consequences.";
export const PROGRESS_BOOST = "The recent exchanges have returned to the same response pattern at least three times despite different surface details. Take the current input into account and give this person a different way of responding that fits their aim, circumstances and selected direction. A quiet shift in understanding or conduct can suffice. Keep unresolved feelings and problems where appropriate; do not force reconciliation, completion, escalation, a new incident or a scene change. Leave the user's response open.";
export const GROUP_ARRIVAL = "When the selected arrival naturally involves a party, team, or other connected group, let them arrive together with distinct roles. Keep it one coherent arrival, not several unrelated introductions; do not force a group where an individual fits.";

export function worldAgencyParts(settings = {}, decisions = {}) {
    if (!settings.worldAgencyEnabled) return {basic:'', npc:'', conflict:'', ids:[]};
    const npc = decisions.world_npc_activity === 'active';
    const physical = decisions.world_physical_opposition === 'active';
    return {
        basic: INITIATIVE,
        npc: npc ? NPC_ACTIVITY : '',
        conflict: physical ? PHYSICAL_OPPOSITION : '',
        ids: ['initiative', ...(npc ? ['npc_activity'] : []), ...(physical ? ['physical_opposition'] : [])],
    };
}

export function activityBlocks(summary = {}) {
    const prompts={initiative:INITIATIVE,npc_activity:NPC_ACTIVITY,physical_opposition:PHYSICAL_OPPOSITION};
    return [...new Set(summary.ids||[])].filter(id=>prompts[id]).map(id=>({id,text:prompts[id]}))
        .concat(summary.progressBoost?[{id:'progress_boost',text:PROGRESS_BOOST}]:[]);
}
