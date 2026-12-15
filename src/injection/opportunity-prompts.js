import {GROUP_ARRIVAL} from './world-agency.js';
export const COMMON_EXECUTION = `Silent directions: output only the IC continuation without quoting or discussing them.
Respond in character without recapping input while executing every selected addition.
EXECUTE_NOW means an observable action, interaction or changed condition starts this response—not vague signs, future plans or asking whether it happens. Starting implies neither success nor resolution.
Keep one coherent scene. Connect event and person only with a supported common cause; no invented tie, extra subplot, forced cut or time skip. Relationship expression accompanies actions rather than replacing them.
Never decide {{user}}'s speech, actions, thoughts, feelings, consent or choices. Preserve characterization, world rules, access, knowledge, injuries and consequences; no directive overrides a hard fact.`;

export const BASE_RESPONSE = `A direct response suffices when no addition is selected; otherwise execute the addition alongside it.`;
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
export const KEEP_ONGOING_EVENT = `Continue the stored central event by changing one local circumstance; do not replace its goal, erase consequences or create a second persistent event.`;
export const COMBINE_ADDITIONS = `Execute both additions in one scene. Connect person and event only when access, setting and purpose fit; otherwise run each briefly without invented history or omitting either.`;
export const PERSON_EXECUTION = `Introduce the selected person via the valid route with an actual interaction, own purpose and concrete speech or action—not an offscreen mention or asking the user to invent them. Limit knowledge to direct perception and competence; do not recreate an existing person.`;
export const ANTAGONIST_EXECUTION = `The selected arrival is an antagonist. Express the selected immediate interest through one concrete, proportionate opposed move. Resistance may be social, practical or procedural; it need not be violence. Use only available access and means. Do not create prior fixation, attraction, intimacy, secret knowledge, automatic success or user helplessness. A private room is not permission to materialize inside it.`;
export const NORMAL_EVENT_EXECUTION = `Start the selected action's first concrete step from current activity, objective, world condition or consequence. No artificial urgency or invented past cause.`;
export const SPONTANEOUS_EVENT_EXECUTION = `Start this small happening now by plausible chance with an immediate non-user reaction where fitting. Use the selected package and setting—never substitute generic unease, a phone call or an unexplained knock.`;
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
