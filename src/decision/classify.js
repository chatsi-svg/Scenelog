import {fixedDecision, applyRecordRelevance, applyCharacterPolicy, applyPolicy} from './answers.js';
import {opportunityDetail} from '../scene/opportunity-policy.js';
import {applySexualChoice} from '../character/sexual-conduct.js';

export function classifyAnswers({questions, answers, judgmentStyle, offers}) {
    const details = {};
    for (const key of Object.keys(questions)) {
        const choices = Object.keys(questions[key]?.criteria || {});
        details[key] = key==='story_element'
            ? {...fixedDecision(choices.includes(answers[key]?.choice)?answers[key].choice:'none'),policy:'routing',fixed:false,fallbackApplied:!choices.includes(answers[key]?.choice),rule:'전개 방향 선택 · 추가 확신도 탈락 없음'}
            : key.startsWith('event_cast_')
            ? {...fixedDecision(choices.includes(answers[key]?.choice)?answers[key].choice:'invalid_selection'),policy:'routing',fixed:false,fallbackApplied:!choices.includes(answers[key]?.choice),rule:'사건 담당 인물·행동 선택 · 추가 확신도 탈락 없음'}
            : key.endsWith('_opportunity')
            ? opportunityDetail(answers[key],offers?.[key.split('_')[0]])
            : key.startsWith('sexual_')
            ? applySexualChoice(answers[key], choices)
            : questions[key]?.type === 'noul' && /^character_\d+_record_\d+$/.test(key)
            ? applyRecordRelevance(answers[key])
            : key.startsWith('character_') || key === 'npc_identity_route'
            ? applyCharacterPolicy(key, answers[key], judgmentStyle, choices)
            : applyPolicy(key, answers[key], judgmentStyle, choices);
    }
    return details;
}
