import {splitOocText} from '../context/messages.js';

// Retrieval material contains observed text and already-known context, never a future route.
export function characterTurnContext({transcript='',pendingUserText='',selected=[],categoryHints=[],sceneGate=null,worldRecords=[]}={}){
    const latest=splitOocText(pendingUserText||[...selected].reverse().find(m=>m.is_user&&!m.is_system)?.mes||'').rpText.trim();
    const prior=String(transcript).trim();
    const worldCue=worldRecords.slice(0,3).map(record=>`${record.category}: ${record.when}`).join(' | ').slice(0,600);
    const scene=sceneGate&&!sceneGate.error&&sceneGate.confirmation!=='unresolved'
        ? [sceneGate.route,sceneGate.phase].filter(value=>typeof value==='string').join('/') : '';
    // Embedding input is tail-bounded. Keep the latest input and resolved context at
    // the end instead of letting older RP push them out of the request.
    const query=[prior?'Recent RP:\n'+prior:'',
        scene?'Resolved scene classification (not a proposed event): '+scene:'',
        worldCue?'Applicable world conditions (not character knowledge): '+worldCue:'',
        categoryHints.length?'Interpretive context: '+categoryHints.join(' '):'',
        latest?'Latest interaction input:\n'+latest:''].filter(Boolean).join('\n\n');
    return {query,latestInput:latest};
}
