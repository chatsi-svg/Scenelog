import {GROUP_ARRIVAL} from './world-agency.js';
export const COMMON_EXECUTION = `Silent directions: output the IC continuation without quoting, naming or discussing them.
Respond through character-consistent speech, thought, choice or action without recapping the established input, while executing every selected addition.
EXECUTE_NOW means an observable action, interaction or changed condition starts this response, not intention, vague signs, atmosphere, a possible future event or an invitation to decide whether it exists. Starting implies neither success nor resolution.
Keep one coherent scene. Connect an event and person only through a supported common cause; otherwise keep both proportionate. No invented connection, extra subplot, forced cut or time skip. Relationship expression accompanies rather than replaces the actions.
Do not decide {{user}}'s speech, actions, thoughts, feelings, consent or choices. After the non-user action or environmental change, stop where their response is needed. Preserve characterization, world rules, access, knowledge, injuries and consequences; no generic directive overrides a hard fact.
Keep the main prompt's language, genre, prose, pacing and boundaries. These are scene actions, not a style change or checklist.`;

export const BASE_RESPONSE = `Respond without restating the input. A meaningful direct response suffices when no addition is selected; otherwise respond and execute the addition together. Direct response does not forbid additions.`;
export const DEVELOPMENT = {
  static:'Keep selected additions small and close to the current exchange. Show one definite change and the relevant reaction; do not reduce the addition to a warning or omit it. Give room to character-specific feelings without imposing relationship change.',
  balanced:'Weave selected additions into the current exchange with one definite action and its immediate effect. Preserve room for the other participant without losing the selected action.',
  dynamic:'Make the selected addition produce a clear immediate action, changed access or practical consequence. Do not inflate stakes, finish the whole matter or force travel simply to appear dynamic.',
};
export const DIRECTIONS = {
  natural:'Use a plausible favorable, neutral, mixed or adverse outcome shaped by the current setting. Do not attach a price, threat or hidden betrayal to every small opportunity.',
  positive:'Prefer a fitting practical benefit, pleasant discovery, welcome contact or small success. Preserve established conflict and independent motives; do not guarantee success, trust or romance.',
  hostile:'Use a proportionate adverse choice, obstacle or practical consequence where the enabled setting calls for it. Do not make every arrival violent, omniscient or arbitrarily powerful.',
  negativePriority:'Where individually enabled negative constraints conflict with a favorable option, use the compatible adverse or mixed form. Priority alone enables no new constraint. Preserve explicit boundaries and factual limits.',
};
export const KEEP_ONGOING_EVENT = `The stored central event continues. Change one local circumstance within it or the current interaction; do not replace its goal, erase consequences or create a second persistent central event.`;
export const COMBINE_ADDITIONS = `Execute both additions in one scene. Let the person perform or respond to the event only when access, setting and purpose fit. Otherwise execute each briefly, without invented shared history or omitting either. Neither needs immediate resolution.`;
export const PERSON_EXECUTION = `Introduce the selected person through the valid route and an actual interaction, with their own purpose and consequential speech or action. Brevity is not an unseen mention or asking the user to invent the entrance. Limit knowledge to direct perception and established competence. Preserve verified identity; do not recreate an existing person.`;
export const ANTAGONIST_EXECUTION = `The selected arrival is an antagonist. Express the selected immediate interest through one concrete, proportionate opposed move. Resistance may be social, practical or procedural; it need not be violence. Use only available access and means. Do not create prior fixation, attraction, intimacy, secret knowledge, automatic success or user helplessness. A private room is not permission to materialize inside it.`;
export const NORMAL_EVENT_EXECUTION = `Begin the selected action's first material step through current activity, an established objective, world condition or unresolved consequence. Urgency is unnecessary; do not invent a past cause.`;
export const SPONTANEOUS_EVENT_EXECUTION = `The selected small happening may begin by plausible chance without foreshadowing. Execute its action or changed condition now, with an immediate non-user response where fitting. Use the selected package and established setting, not generic unease, a phone, unexplained knock or arrival substituted for it.`;
export const PERSON_MODE = {
  normal:'Connect this entrance to the ongoing activity or a person with a present practical reason to be here. An ordinary role and access are enough; the arrival need not solve the story.',
  spontaneous:'A plausible coincidental encounter or routine arrival is permitted even without prior narrative setup. Establish the new interaction now without inventing a past relationship.',
};

export function renderAddition(candidate,{kind,spontaneous=false,style='balanced',direction='natural',ongoing=false,antagonist=false,groupAllowed=false}={}) {
  if(!candidate || !['event','person'].includes(kind))throw new Error('INVALID_ADDITION');
  const local=kind==='event'?(spontaneous?SPONTANEOUS_EVENT_EXECUTION:NORMAL_EVENT_EXECUTION):`${PERSON_EXECUTION}\n${PERSON_MODE[spontaneous?'spontaneous':'normal']}\n${antagonist?ANTAGONIST_EXECUTION:''}`;
  return [`<SCENE_ADDITION kind="${kind}" action="EXECUTE_NOW">`,local,kind==='person'&&groupAllowed?GROUP_ARRIVAL:'',
    `Access and prerequisites: ${candidate.condition}`,
    `Selected action: ${candidate.action}`,`Required immediate effect: ${candidate.effect}`,
    DEVELOPMENT[style]||DEVELOPMENT.balanced,DIRECTIONS[direction]||DIRECTIONS.natural,
    ongoing&&kind==='event'?KEEP_ONGOING_EVENT:'','Leave the user-dependent response and the later outcome open.','</SCENE_ADDITION>'].filter(Boolean).join('\n');
}

export function renderAdvancedEvent(profile,{move='seed',ongoing=false,style='balanced',direction='natural'}={}) {
  // profile is a validated trusted catalog/profile value, not arbitrary model text.
  const actions={seed:'Execute the first concrete occurrence of this event now; it must change an immediate circumstance. The entire objective remains open.',advance:'Execute one causal step toward or against the active objective.',obstacle:'Make one bounded obstacle actually affect the available approach.',reveal:'Reveal one limited actionable fact through an available source.',contact:'Make actual contact through established means and access.',attack:'Execute one supported hostile move with available means; do not dictate the user response or its success.',aftermath:'Show one actual consequence of the established result without fabricating closure.'};
  if(move==='quiet')return '';
  return ['<ADVANCED_PROGRESSION action="EXECUTE_NOW">',`Event direction: ${profile.prompt}`,
    `Use this trigger only if its prerequisites are supported: ${profile.trigger}`,
    `Open objective: ${profile.goal}`,`Bounded practical stake: ${profile.pressure}`,
    actions[move]||actions.advance,DEVELOPMENT[style]||DEVELOPMENT.balanced,DIRECTIONS[direction]||DIRECTIONS.natural,ongoing?KEEP_ONGOING_EVENT:'',
    'Keep unsupported details unspecified. Do not invent a missing prerequisite, new private knowledge, or a new featured person to force the template. Use established actors, environmental causes or anonymous background; background people do not become recurring NPCs. Only the separately selected person addition authorizes one new featured arrival.','</ADVANCED_PROGRESSION>'].filter(Boolean).join('\n');
}
