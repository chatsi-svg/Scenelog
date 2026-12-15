// Model-facing labels only. Display names and stored world data stay unchanged.
const NAMES = new Map([
    ['사용 안 함','Preset world'],
    ['사용 안 함 (프리셋 기본 세계관)','Preset world'],
    ['프리셋 기본 세계관 사용','Preset world'],
    ['현재 설정 따름','Current setting'],
    ['범용 판타지','General fantasy'],
    ['현대 판타지·초자연','Modern fantasy and the supernatural'],
    ['SF·미래','Science fiction and the future'],
    ['슈퍼히어로','Superhero'],
    ['좀비·감염','Zombies and infection'],
    ['좀비물','Zombie survival'],
    ['포스트아포칼립스','Post-apocalyptic'],
    ['심령·퇴마','Hauntings and exorcism'],
    ['크리처·괴물','Creatures and monsters'],
    ['시대·역사 배경','Historical setting'],
    ['현대 대학·캠퍼스 (국가 미지정)','Modern university and campus (country unspecified)'],
    ['미국 대학·캠퍼스','US university and campus'],
    ['영국 대학·캠퍼스','UK university and campus'],
    ['로판 — 비마법','Romance fantasy (non-magic)'],
    ['로판 — 마법','Romance fantasy (magic)'],
    ['수인물','Shapeshifter'],
    ['콜 오브 듀티','Call of Duty'],
    ['헝거게임','The Hunger Games'],
    ['일반세계','General world'],
    ['해리포터','Harry Potter'],
    ['메이저장르 통으로','Established franchise'],
    ['웨어울프','Werewolf'],
    ['오메가버스','Omegaverse'],
]);

const BUNDLED_IDS = new Set(['current','fantasy','urban-supernatural','science-fiction','superhero','zombie','post-apocalypse','occult','creature','historical','campus','campus-us','campus-uk','romance-fantasy','romance-fantasy-magic','omegaverse','shapeshifter','call-of-duty','harry-potter','hunger-games','custom-general-world','custom-harry-potter','custom-canon','custom-werewolf','custom-omegaverse']);

export function worldPromptName(name, worldId = '') {
    const value=String(name || '').replace(/\s+/g,' ').trim();
    if(!value)return '';
    // An added world keeps its own title, even if it matches a bundled label.
    if(worldId && !BUNDLED_IDS.has(worldId))return value;
    return NAMES.get(value) || value;
}
