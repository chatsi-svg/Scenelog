export function activityQuestions(enabled) {
    if (!enabled) return {};
    return {
        world_npc_activity: {
            type:'choice',
            instructions:"Does this specific moment genuinely benefit from visible activity or practical reaction by surrounding people? Do not choose active merely because the scene is in a public place or has background people; choose none when the focus belongs to the main characters' dialogue or story.",
            criteria:{none:'Focus belongs to the main characters or private scene; no surrounding activity guidance needed.',active:'Surrounding people have a natural, fitting background or practical role in this specific moment.',unclear:'The setting or activity is not available.'},
        },
        world_physical_opposition: {
            type:'choice',
            instructions:"Does the characterization and current interaction support physical confrontation by a character or NPC? A fight need not have started; concrete anger, rivalry, hostility or escalating conflict can support it. No villain label or negative-bias setting is required. Do not turn ordinary disagreement into a compulsory fight. This is independent of the other selections.",
            criteria:{none:'The interaction does not call for physical confrontation.',active:'Physical confrontation fits the participants and present circumstances.',unclear:'Insufficient context for this direction.'},
        },
    };
}
