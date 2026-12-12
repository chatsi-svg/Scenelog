// Curated boundaries in the existing source, never automatic sentence splitting.
// The first entry retains its paragraph ID; additional entries receive a suffix.
const SEGMENTS = {
    'custom-harry-potter': {
        7: [
            ['', 'mechanism', 'Magical education, age-dependent ability or professional competence matters.', 'education,school,ability,학교,수업,능력'],
            ['Do not grant spells,', 'scope', 'Access to spells, resources, knowledge or institutional authority is at issue.', 'access,authority,spell,권한,마법,자원'],
        ],
    },
    'custom-omegaverse': {
        2: [
            ['', 'mechanism', 'Alpha pheromones, rut or reproductive compatibility matters.', 'alpha,pheromone,rut,알파,페로몬,러트'],
            ['Female Alphas', 'mechanism', 'Pregnancy involving a female Alpha is relevant.', 'alpha,pregnancy,female,알파,임신,여성'],
        ],
        4: [
            ['', 'mechanism', 'Omega fertility or reproductive compatibility matters.', 'omega,fertility,pregnancy,오메가,임신,생식'],
            ['Their scent', 'mechanism', 'An Omega’s scent, heat or its effect on Alpha rut matters.', 'scent,heat,rut,향,히트,러트'],
        ],
        6: [
            ['', 'active_state', 'An Alpha is actually in rut.', 'rut,alpha,러트,알파'],
            ['Near its peak,', 'active_state', 'An established Alpha rut is approaching its peak.', 'rut,peak,instinct,러트,정점,본능'],
            ['At full peak,', 'active_state', 'An established Alpha rut is at its full peak or requires management.', 'rut,isolation,suppressants,러트,격리,억제제'],
            ['Prime dominant Alphas', 'active_state', 'Restraint during an established rut in a prime dominant Alpha matters.', 'prime,dominant,restraint,극우성,우성,자제'],
            ['Ordinary ejaculation', 'mechanism', 'Relief or suppression of an established Alpha rut matters.', 'rut,relief,ejaculation,suppressants,러트,사정,억제제'],
            ['The aftermath', 'consequence', 'A person is recovering from an established Alpha rut.', 'rut,aftermath,dehydration,러트,회복,탈수'],
        ],
        9: [
            ['', 'mechanism', 'An Alpha–Omega claiming bite or marking and its permanence matters.', 'claiming,marking,bond,각인,본딩'],
            ['Both partners', 'consequence', 'An established claiming bond or separation of its partners matters.', 'bond,separation,pheromone,본딩,분리,페로몬'],
            ['Nonconsensual claiming', 'society', 'Nonconsensual claiming or its legal consequences is at issue.', 'claiming,illegal,consent,각인,불법,동의'],
        ],
        // Keep the claimed experiences and their disputed status in one entry.
        12: [
            ['', 'society', 'Alpha status affects social privilege or expectations.', 'alpha,status,leadership,알파,지위,리더십'],
            ['Omegas have', 'society', 'Omega legal rights, prejudice or social treatment matters.', 'omega,rights,prejudice,오메가,권리,차별'],
            ['Public heat', 'society', 'Public heat, privacy or suppressants are relevant.', 'heat,public,suppressants,히트,공공,억제제'],
        ],
    },
    'custom-werewolf': {
        2: [
            ['', 'society', 'Pack membership, allegiance, protection or community matters.', 'pack,allegiance,protection,팩,무리,보호'],
            ['Treat Alpha and Luna', 'society', 'Alpha, Luna or another Pack position matters.', 'alpha,luna,rank,알파,루나,서열'],
        ],
        3: [
            ['', 'mechanism', 'Mate recognition, rejection or marking matters.', 'mate,bond,짝,본드'],
            ['Fated mates', 'mechanism', 'Fated-mate recognition, rejection or marking matters.', 'recognition,rejection,marking,인식,거부,각인'],
        ],
        5: [
            ['', 'mechanism', 'Shifting or control of transformation matters.', 'shift,transformation,control,변신,통제'],
            ['Do not assume compulsory', 'scope', 'The moon or a proposed compulsory transformation is relevant.', 'moon,transformation,보름달,변신'],
        ],
        8: [
            ['', 'active_state', 'Established Lycan instinct is close to the surface.', 'instinct,body,territorial,본능,신체,영역'],
            ['Favor reflex', 'active_state', 'Established intense Lycan instinct affects expression or self-control.', 'instinct,agency,aggression,본능,자율성,공격성'],
        ],
    },
    fantasy: {
        1: [
            ['', 'society', 'Fantasy daily life, trades, institutions or customs can inform this interaction.', 'guild,market,inn,religion,길드,시장,여관,종교'],
            ['Let distance,', 'scope', 'Distance, weather, resources, rank or reputation affects ordinary choices.', 'distance,weather,rank,reputation,거리,날씨,신분,평판'],
        ],
        2: [
            ['', 'mechanism', 'Magic, unusual peoples or creatures are relevant.', 'magic,creature,cost,마법,종족,생물,대가'],
            ['Show relevant consequences', 'scope', 'Presenting fantasy consequences or continuing a quiet interaction matters.', 'consequence,quiet,quest,결과,일상,퀘스트'],
        ],
    },
    'urban-supernatural': {
        1: [
            ['', 'society', 'Modern daily infrastructure or supernatural communities can inform the interaction.', 'transport,work,housing,community,교통,직장,주거,공동체'],
            ['Hidden and publicly', 'scope', 'The established secrecy or public visibility of the supernatural matters.', 'hidden,public,secrecy,비밀,공개,초자연'],
        ],
        2: [
            ['', 'consequence', 'An unusual incident has left witnesses, evidence, damage or disrupted routines.', 'witness,recording,injury,목격,녹화,부상'],
            ["A character's", 'knowledge', 'A supernatural identity is being treated as authority, expertise or hidden-group knowledge.', 'identity,authority,knowledge,정체,권위,지식'],
        ],
    },
    'science-fiction': {
        1: [
            ['', 'society', 'Science-fiction habitats, institutions or daily life can inform this interaction.', 'habitat,spacecraft,trade,medicine,거주지,우주선,무역,의료'],
            ['Determine whether', 'mechanism', 'Travel, communication, automation or AI availability matters.', 'travel,information,automation,이동,통신,자동화,인공지능'],
        ],
        2: [
            ['', 'mechanism', 'Equipment availability, permissions, limits, maintenance or failure matters.', 'equipment,permission,maintenance,장비,권한,정비'],
            ['Let advanced technology', 'scope', 'Advanced technology changes choices without granting universal expertise.', 'technology,expertise,기술,전문성'],
        ],
    },
    superhero: {
        1: [
            ['', 'society', 'Hero culture, civilian life, institutions or relationships can inform this interaction.', 'hero,civilian,journalism,reputation,히어로,민간인,언론,평판'],
            ['Publicly licensed', 'society', 'Licensing, vigilantism or a hidden powered identity affects expectations.', 'licensed,vigilante,hidden,면허,자경단,비밀'],
        ],
        2: [
            ['', 'mechanism', 'Powers are used and their reach, limits, witnesses or damage matters.', 'powers,reach,damage,witness,능력,범위,피해,목격'],
            ['Recognition or fear', 'scope', 'Recognition or fear of a powered person affects an encounter.', 'recognition,fear,combat,인지,공포,전투'],
        ],
    },
    zombie: {
        1: [
            ['', 'mechanism', 'The collapse stage or infected behavior affects the situation.', 'infected,speed,incubation,감염자,속도,잠복기'],
            ['A quiet route,', 'scope', 'Survival planning involves routes, shelter, transport or supplies.', 'route,shelter,water,경로,은신처,물'],
        ],
        2: [
            ['', 'scope', 'Shelter, recovery or ordinary interactions between threats can continue.', 'shelter,recovery,conversation,은신처,회복,대화'],
            ['Carry established', 'consequence', 'Earlier injuries, resources, trust or exposure risks remain relevant.', 'injury,resources,exposure,부상,자원,노출'],
        ],
    },
    'post-apocalypse': {
        1: [
            ['', 'society', 'Post-collapse work, trade, repair or daily routines can inform this interaction.', 'salvage,repair,trade,회수,수리,거래'],
            ['Different settlements', 'scope', 'Settlement capabilities, institutions or law differ by location.', 'settlement,capabilities,law,정착지,기능,법'],
        ],
        2: [
            ['', 'scope', 'Environment, networks, ownership, reputation or agreements affect access.', 'network,ownership,reputation,망,소유권,평판'],
            ['Recovery, stable', 'consequence', 'Recovery, stable routines or accumulated consequences matter.', 'recovery,routine,consequences,회복,일상,결과'],
        ],
    },
    occult: {
        1: [
            ['', 'scope', 'Religious, folkloric or occult traditions determine an interpretation.', 'religion,folklore,tradition,종교,민속,전통'],
            ['Separate observed', 'knowledge', 'Testimony, belief, fraud or a specialist’s claim is being evaluated.', 'testimony,belief,fraud,증언,믿음,사기'],
        ],
        2: [
            ['', 'mechanism', 'An established phenomenon acts or leaves traces.', 'phenomenon,pattern,trace,현상,패턴,흔적'],
            ['Investigation and response', 'knowledge', 'Investigation, aftermath or unresolved uncertainty matters.', 'investigation,evidence,uncertainty,조사,증거,불확실성'],
        ],
    },
    creature: {
        1: [
            ['', 'mechanism', 'Creature ecology, habits or relations to human activity matter.', 'habitat,feeding,communication,서식지,먹이,의사소통'],
            ['Tracks, sounds,', 'knowledge', 'Indirect signs may establish a creature’s presence.', 'tracks,sounds,timing,발자국,소리,시점'],
        ],
        2: [
            ['', 'scope', 'Distance, barriers, weather or visibility affects an encounter.', 'distance,barrier,visibility,거리,장벽,시야'],
            ['A creature may', 'mechanism', 'A creature’s possible response or motivation matters.', 'avoid,observe,pursue,withdraw,회피,관찰,추적,철수'],
        ],
    },
    historical: {
        1: [
            ['', 'society', 'Period household life, work, customs or institutions can inform this interaction.', 'household,work,customs,가사,직업,관습'],
            ['Class, gender,', 'scope', 'Class, gender, occupation, nationality or location affects access or expectations.', 'class,gender,profession,계급,성별,직업'],
        ],
        2: [
            ['', 'knowledge', 'Contemporary means or a person’s access to later historical knowledge matters.', 'knowledge,contemporary,지식,당대'],
            ['Show practical differences', 'scope', 'Period differences affect choices or consequences.', 'choices,consequences,exposition,선택,결과,설명'],
        ],
    },
};

export function segmentBundledParagraph(worldId, index, text) {
    const spec = SEGMENTS[worldId]?.[index];
    if (!spec) return null;
    const offsets = spec.map(([start]) => start ? text.indexOf(start) : 0);
    // Changed source paragraphs fall back intact instead of losing text.
    if (offsets.some((offset, at) => offset < 0 || at && (offset <= offsets[at - 1] || text.slice(offset - 2, offset) !== '. '))) return null;
    return spec.map(([, category, when, keywords], at) => ({
        category, when, keywords: keywords.split(','),
        rule: text.slice(offsets[at], offsets[at + 1] ?? text.length).trim(),
    }));
}
