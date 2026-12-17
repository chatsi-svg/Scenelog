import { STATE_OPEN, STATE_CLOSE, extractStateBlock } from "./state-contract.js";

export function mainOutputStatePrompt(roster) {
    if (!roster.length) return '';
    const people = roster.map(person => `${person.code}=${person.name}${person.trackArousal ? ' (a,c,moods)' : ' (moods only)'}`).join('; ');
    const example = `${roster[0].code}|${roster[0].trackArousal ? 'a38|c60|' : ''}anger0|joy25|fear0|sadness0|shame0|interest10`;
    return `<SCENE_READER_STATE_CAPTURE>\nAfter the complete IC reply (and any preset info blocks), append exactly one metadata block. Example format only (replace values):\n${STATE_OPEN}\n${example}\n${STATE_CLOSE}\nOne line per participating person: ${people}. Evaluate each listed person independently (including 2nd/3rd speakers); never copy values or allowed fields across rows. Use C-number codes only (not names or "CODE"), | separators, integers 0-100, no %, JSON, or code fences. a=sexual arousal, c=self-control (only for a,c people). Rate all 6 moods independently: anger, joy, fear, sadness, shame (self-conscious embarrassment/wounded dignity), interest (curiosity/engagement, not automatic affection). Write 0 explicitly when evaluated with no evidence; omission counts as unreturned. Subtle speech/action/inner cues count without explicit emotion words; ordinary moods coexist with arousal/restraint. Never force nonzero values or copy preset Scene_Info percentages. Optional @Name per feeling only when target is clear (even offscene); never default to user. Incoming texts/calls count as participation; memories, imagined/predicted reactions, quoted past messages, or unanswered messages do not. Include only people who actually speak, act, or hold a viewpoint; omit the block if none. No prose after it. Percentages never establish action, consent, or relationship change.\n</SCENE_READER_STATE_CAPTURE>`;
}

export function collectMainOutputState(raw, roster) {
    return extractStateBlock(raw, roster,{completeMoods:true});
}
