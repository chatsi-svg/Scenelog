const fs = require('node:fs/promises');
const path = require('node:path');
const {createServerRequest} = require('./server-request.cjs');

const extensionKeys = [
    'sceneReader', 'hundredlog', 'memorybean', 'knowledge-vault',
    'variables', 'note', 'cfg', 'regex', 'disabledExtensions', 'connectionManager',
];
const presetFolders = {
    openai: 'openAI_Settings', textgenerationwebui: 'textGen_Settings',
    kobold: 'koboldAI_Settings', novel: 'novelAI_Settings',
    instruct: 'instruct', context: 'context', sysprompt: 'sysprompt', reasoning: 'reasoning',
};
const error = code => Object.assign(new Error(code), {code, status: 422});
const validName = name => typeof name === 'string' && name.length > 0 && name.length <= 240
    && !/[\\/\x00-\x1f:]/.test(name) && name !== '.' && name !== '..';

async function readJson(directory, filename) {
    const root = await fs.realpath(directory);
    const file = path.join(root, filename);
    if (await fs.realpath(file) !== file) throw error('TURN_CONFIG_INVALID');
    return JSON.parse(await fs.readFile(file, 'utf8'));
}

async function loadPresets(dirs, names, extensionSettings, settings) {
    const profiles = extensionSettings.connectionManager?.profiles || [];
    const presetNames = {};
    const presets = {};
    await Promise.all(Object.entries(presetFolders).map(async ([api, folder]) => {
        const selected = names?.[api];
        const references = api === 'openai' || api === 'textgenerationwebui'
            ? profiles.map(profile => profile.preset)
            : api === 'instruct' ? profiles.map(profile => profile.instruct) : [];
        const wanted = [...new Set([selected, ...references].filter(validName))];
        const entries = await Promise.all(wanted.map(async name => {
            try { return [name, await readJson(dirs[folder], name + '.json')]; }
            catch (cause) { if (cause.code !== 'ENOENT') throw cause; return null; }
        }));
        const found = entries.filter(Boolean);
        presetNames[api] = typeof selected === 'string' ? selected : undefined;
        presets[api] = {
            presets: found.map(([, value]) => value),
            preset_names: Object.fromEntries(found.map(([name], index) => [name, index])),
            settings: settings[api] || {},
        };
    }));
    return {presets, presetNames};
}

async function resolveTurnConfiguration(req, root, location, snapshot, {requestFactory=createServerRequest}={}) {
    const dirs = req.user.directories;
    const saved = await readJson(dirs.root, 'settings.json');
    const extensionSettings = Object.fromEntries(extensionKeys
        .filter(key => Object.hasOwn(saved.extension_settings || {}, key))
        .map(key => [key, saved.extension_settings[key]]));
    extensionSettings.disabledExtensions ??= [];
    extensionSettings.note ??= {};
    const group = location.group ? await readJson(dirs.groups, location.group + '.json') : null;
    const avatars = group ? [...new Set(group.members || [])] : [location.avatar];
    if (!avatars.length || avatars.some(avatar => !validName(avatar) || !avatar.endsWith('.png')))
        throw error('TURN_CARD_UNAVAILABLE');

    const request = requestFactory(req, {
        owner: root, signal: AbortSignal.timeout(20000), current: () => true,
    });

    const power = saved.power_user || {};
    const oai = saved.oai_settings || {};
    const text = saved.textgenerationwebui_settings || {};
    const presetSettings = {
        ...power, openai: oai, textgenerationwebui: text, kobold: saved.kai_settings, novel: saved.nai_settings,
    };
    const [characters,presets]=await Promise.all([loadCards(),loadPresets(dirs,snapshot.selectedPresets,extensionSettings,presetSettings)]);
    async function loadCards(){
        const characters = [];
        for (const avatar of avatars) {
            try {
                const cardRoot = await fs.realpath(dirs.characters);
                const file = path.join(cardRoot, avatar);
                if (await fs.realpath(file) !== file) throw error('TURN_CARD_UNAVAILABLE');
                const response = await request('/api/characters/get', {
                    method: 'POST', headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({avatar_url: avatar}),
                });
                if (!response.ok) throw error('TURN_CARD_UNAVAILABLE');
                const card = await response.json();
                if (card?.avatar !== avatar || !card.name) throw error('TURN_CARD_UNAVAILABLE');
                characters.push(card);
            } catch (cause) {
                // Group activation already skips card references removed from the account.
                if (!group || cause.code !== 'ENOENT') throw error('TURN_CARD_UNAVAILABLE');
            }
        }
        return characters;
    }
    if(!characters.length)throw error('TURN_CARD_UNAVAILABLE');
    const indexFor = avatar => characters.findIndex(card => card.avatar === avatar);
    const active = indexFor(group ? snapshot.currentAvatar : location.avatar);
    const characterId = active < 0 ? undefined : active;
    const generationOptions = {...snapshot.generationOptions};
    if (snapshot.forcedAvatar) {
        generationOptions.force_chid = indexFor(snapshot.forcedAvatar);
        if (generationOptions.force_chid < 0) throw error('TURN_CARD_UNAVAILABLE');
    } else {
        delete generationOptions.force_chid;
    }

    return {
        ...snapshot,
        ...presets,
        context: {...snapshot.context, chatId: location.chat, groupId: group ? location.group : null,
            characterId, name2: characters[characterId]?.name ?? snapshot.context.name2},
        characters, groups: group ? [{...group, id: location.group}] : [], generationOptions,
        extensionSettings, powerUserSettings: power, chatCompletionSettings: oai,
        textCompletionSettings: text, accountStorage: saved.accountStorage || {},
        proxies: saved.proxies || [], kaiSettings: saved.kai_settings,
        naiSettings: saved.nai_settings, hordeSettings: saved.horde_settings,
    };
}

module.exports = {resolveTurnConfiguration, extensionKeys};
