import { world } from "@minecraft/server";

/**
 * Bedwars Configuration Constants & Dynamic Properties Persistence
 */
export const CONFIG = {
    PROP_KEY_MAP: "bw:map_config",
    PROP_KEY_STATS: "bw:stats",
    PROP_KEY_KILL_EFFECT: "bw:kill_effect",
    PROP_KEY_VICTORY_DANCE: "bw:victory_dance",
    SETUP_WAND_ID: "bw:setup_wand",
    SHOPKEEPER_ID: "bw:shopkeeper",
    UPGRADES_NPC_ID: "bw:upgrades_npc",
    FLOATING_TEXT_ID: "bw:floating_text",
    LOBBY_HUB_ID: "bw:hub_device",
    
    TEAMS: {
        red: { id: "red", name: "Red", colorCode: "§c", woolBlock: "minecraft:red_wool" },
        blue: { id: "blue", name: "Blue", colorCode: "§9", woolBlock: "minecraft:blue_wool" },
        green: { id: "green", name: "Green", colorCode: "§a", woolBlock: "minecraft:lime_wool" },
        yellow: { id: "yellow", name: "Yellow", colorCode: "§e", woolBlock: "minecraft:yellow_wool" }
    },

    GENERATOR_TYPES: {
        TEAM: "team",
        DIAMOND: "diamond",
        EMERALD: "emerald"
    }
};

export const KILL_EFFECTS = {
    lightning: { id: "lightning", name: "⚡ Lightning Strike", icon: "textures/items/amethyst_shard", sound: "ambient.weather.thunder" },
    fireworks: { id: "fireworks", name: "🎆 Firework Burst", icon: "textures/items/fireworks", sound: "firework.blast" },
    blood_explosion: { id: "blood_explosion", name: "💥 Blood Splatter", icon: "textures/items/redstone_dust", sound: "random.explode" },
    heart_pop: { id: "heart_pop", name: "💖 Heart Explosion", icon: "textures/items/apple_golden", sound: "chime.amethyst_block" },
    totem_pop: { id: "totem_pop", name: "🌟 Totem of Undying", icon: "textures/items/totem", sound: "random.totem" }
};

export const VICTORY_DANCES = {
    firework_finale: { id: "firework_finale", name: "🎆 Firework Finale", icon: "textures/items/fireworks" },
    floor_is_lava: { id: "floor_is_lava", name: "🌋 Floor is Lava (Levitation)", icon: "textures/items/magma_cream" },
    meteor_shower: { id: "meteor_shower", name: "☄️ Meteor Shower", icon: "textures/items/fireball" },
    anvil_rain: { id: "anvil_rain", name: "🔨 Anvil Cascade", icon: "textures/items/anvil" }
};

export function getPlayerKillEffect(player) {
    try {
        const val = player.getDynamicProperty(CONFIG.PROP_KEY_KILL_EFFECT);
        if (typeof val === "string" && val in KILL_EFFECTS) return val;
    } catch (e) {}
    return "lightning";
}

export function setPlayerKillEffect(player, effectId) {
    try {
        if (effectId in KILL_EFFECTS) {
            player.setDynamicProperty(CONFIG.PROP_KEY_KILL_EFFECT, effectId);
            return true;
        }
    } catch (e) {}
    return false;
}

export function getPlayerVictoryDance(player) {
    try {
        const val = player.getDynamicProperty(CONFIG.PROP_KEY_VICTORY_DANCE);
        if (typeof val === "string" && val in VICTORY_DANCES) return val;
    } catch (e) {}
    return "firework_finale";
}

export function setPlayerVictoryDance(player, danceId) {
    try {
        if (danceId in VICTORY_DANCES) {
            player.setDynamicProperty(CONFIG.PROP_KEY_VICTORY_DANCE, danceId);
            return true;
        }
    } catch (e) {}
    return false;
}

/**
 * In-memory match statistics and session snapshots (flushed on match end / disconnect)
 */
const matchStatsCache = new Map(); // player.id -> { wins: 0, finalKills: 0, bedsBroken: 0, damageDealt: 0, kills: 0 }
const playerSessionCache = new Map(); // player.id or name -> { teamId, upgrades, inventory: Array, disconnectTime }

export function getMatchStats(playerId) {
    if (!matchStatsCache.has(playerId)) {
        matchStatsCache.set(playerId, { wins: 0, finalKills: 0, bedsBroken: 0, damageDealt: 0, kills: 0 });
    }
    return matchStatsCache.get(playerId);
}

export function recordMatchStat(playerId, statKey, amount = 1) {
    const stats = getMatchStats(playerId);
    if (statKey in stats) {
        stats[statKey] += amount;
    }
}

export function resetMatchStats() {
    matchStatsCache.clear();
}

export function getPlayerLifetimeStats(player) {
    try {
        const raw = player.getDynamicProperty(CONFIG.PROP_KEY_STATS);
        if (typeof raw === "string" && raw.length > 0) {
            return JSON.parse(raw);
        }
    } catch (e) {}
    return { wins: 0, finalKills: 0, bedsBroken: 0, damageDealt: 0, kills: 0, deaths: 0, gamesPlayed: 0, winStreak: 0, bestWinStreak: 0 };
}

export function commitPlayerLifetimeStats(player, wonMatch = false) {
    try {
        const currentLifetime = getPlayerLifetimeStats(player);
        const match = getMatchStats(player.id);
        const newWins = (currentLifetime.wins || 0) + (match.wins || 0);
        const currentStreak = wonMatch ? ((currentLifetime.winStreak || 0) + 1) : 0;
        const bestStreak = Math.max(currentLifetime.bestWinStreak || 0, currentStreak);

        const updated = {
            wins: newWins,
            finalKills: (currentLifetime.finalKills || 0) + (match.finalKills || 0),
            bedsBroken: (currentLifetime.bedsBroken || 0) + (match.bedsBroken || 0),
            damageDealt: Math.round((currentLifetime.damageDealt || 0) + (match.damageDealt || 0)),
            kills: (currentLifetime.kills || 0) + (match.kills || 0),
            deaths: (currentLifetime.deaths || 0) + (match.deaths || 0),
            gamesPlayed: (currentLifetime.gamesPlayed || 0) + 1,
            winStreak: currentStreak,
            bestWinStreak: bestStreak
        };
        player.setDynamicProperty(CONFIG.PROP_KEY_STATS, JSON.stringify(updated));
        return updated;
    } catch (e) {
        console.warn(`[Bedwars] Error saving lifetime stats for ${player.name}: ${e}`);
        return null;
    }
}

export function savePlayerSession(player, teamId) {
    try {
        const inv = player.getComponent("minecraft:inventory")?.container;
        const items = [];
        if (inv) {
            for (let i = 0; i < inv.size; i++) {
                const item = inv.getItem(i);
                if (item) items.push({ slot: i, typeId: item.typeId, amount: item.amount });
            }
        }
        playerSessionCache.set(player.name, {
            teamId,
            items,
            disconnectTime: Date.now()
        });
    } catch (e) {}
}

export function getPlayerSession(playerName) {
    return playerSessionCache.get(playerName) || null;
}

export function clearPlayerSession(playerName) {
    playerSessionCache.delete(playerName);
}

const CHUNK_SIZE = 30000;

export function saveChunkedDynamicProperty(target, baseKey, dataString) {
    try {
        if (typeof dataString !== "string") dataString = JSON.stringify(dataString);
        if (dataString.length <= CHUNK_SIZE) {
            target.setDynamicProperty(baseKey, dataString);
            const prevChunks = target.getDynamicProperty(`${baseKey}_chunks`);
            if (typeof prevChunks === "number") {
                for (let i = 0; i < prevChunks; i++) {
                    target.setDynamicProperty(`${baseKey}_${i}`, undefined);
                }
                target.setDynamicProperty(`${baseKey}_chunks`, undefined);
            }
            return true;
        }

        const totalChunks = Math.ceil(dataString.length / CHUNK_SIZE);
        for (let i = 0; i < totalChunks; i++) {
            const chunk = dataString.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
            target.setDynamicProperty(`${baseKey}_${i}`, chunk);
        }
        target.setDynamicProperty(`${baseKey}_chunks`, totalChunks);
        target.setDynamicProperty(baseKey, undefined);
        return true;
    } catch (e) {
        console.error(`[Bedwars] Error in saveChunkedDynamicProperty (${baseKey}): ${e}`);
        return false;
    }
}

export function loadChunkedDynamicProperty(target, baseKey) {
    try {
        const totalChunks = target.getDynamicProperty(`${baseKey}_chunks`);
        if (typeof totalChunks === "number" && totalChunks > 0) {
            let combined = "";
            for (let i = 0; i < totalChunks; i++) {
                const chunk = target.getDynamicProperty(`${baseKey}_${i}`);
                if (typeof chunk === "string") combined += chunk;
            }
            return combined;
        }
        const single = target.getDynamicProperty(baseKey);
        return typeof single === "string" ? single : null;
    } catch (e) {
        if (!e?.toString().includes("early execution")) {
            console.error(`[Bedwars] Error in loadChunkedDynamicProperty (${baseKey}): ${e}`);
        }
        return null;
    }
}

export function validateMapConfig(parsed) {
    if (!parsed || typeof parsed !== "object") return { valid: false, error: "Configuration must be an object." };
    
    const checkPoint = (pt) => {
        if (!pt || typeof pt !== "object") return null;
        if (typeof pt.x !== "number" || isNaN(pt.x) || Math.abs(pt.x) > 30000000) return null;
        if (typeof pt.y !== "number" || isNaN(pt.y) || pt.y < -128 || pt.y > 512) return null;
        if (typeof pt.z !== "number" || isNaN(pt.z) || Math.abs(pt.z) > 30000000) return null;
        return {
            x: Number(pt.x.toFixed(2)),
            y: Number(pt.y.toFixed(2)),
            z: Number(pt.z.toFixed(2)),
            dimension: typeof pt.dimension === "string" ? pt.dimension : "overworld"
        };
    };

    const cleanTeams = {};
    for (const teamKey of Object.keys(CONFIG.TEAMS)) {
        const inTeam = parsed.teams?.[teamKey] || {};
        cleanTeams[teamKey] = {
            spawn: checkPoint(inTeam.spawn),
            bed: checkPoint(inTeam.bed),
            chest: checkPoint(inTeam.chest),
            shop: checkPoint(inTeam.shop),
            upgrades: checkPoint(inTeam.upgrades),
            generator: checkPoint(inTeam.generator)
        };
    }

    const cleanGens = [];
    if (Array.isArray(parsed.generators)) {
        for (const gen of parsed.generators) {
            const pt = checkPoint(gen);
            if (pt && typeof gen.type === "string") {
                cleanGens.push({
                    id: gen.id || `${gen.type}_${Math.random().toString(36).substring(2, 7)}`,
                    type: gen.type,
                    ...pt
                });
            }
        }
    }

    return {
        valid: true,
        config: {
            lobby: checkPoint(parsed.lobby),
            teams: cleanTeams,
            generators: cleanGens
        }
    };
}

export function getDefaultMapConfig() {
    const teams = {};
    for (const teamKey of Object.keys(CONFIG.TEAMS)) {
        teams[teamKey] = { spawn: null, bed: null, chest: null, shop: null, upgrades: null, generator: null };
    }
    return { lobby: null, teams, generators: [] };
}

export function getMapConfig() {
    try {
        const raw = loadChunkedDynamicProperty(world, CONFIG.PROP_KEY_MAP);
        if (typeof raw === "string" && raw.trim().length > 0) {
            const parsed = JSON.parse(raw);
            const validated = validateMapConfig(parsed);
            if (validated.valid) return validated.config;
        }
    } catch (e) {
        console.warn(`[Bedwars] Error loading map config: ${e}`);
    }
    return getDefaultMapConfig();
}

export function saveMapConfig(config) {
    try {
        const validated = validateMapConfig(config);
        const toSave = validated.valid ? validated.config : config;
        return saveChunkedDynamicProperty(world, CONFIG.PROP_KEY_MAP, JSON.stringify(toSave));
    } catch (e) {
        console.error(`[Bedwars] Failed to save map config: ${e}`);
        return false;
    }
}

export function exportMapConfig() {
    const config = getMapConfig();
    return JSON.stringify(config);
}

export function importMapConfig(serializedString) {
    try {
        if (!serializedString || typeof serializedString !== "string") {
            return { success: false, error: "Empty or invalid configuration string." };
        }

        let jsonStr = serializedString.trim();
        if ((jsonStr.startsWith('"') && jsonStr.endsWith('"')) || (jsonStr.startsWith("'") && jsonStr.endsWith("'"))) {
            jsonStr = jsonStr.substring(1, jsonStr.length - 1);
        }

        const parsed = JSON.parse(jsonStr);
        const validation = validateMapConfig(parsed);
        if (!validation.valid) {
            return { success: false, error: validation.error || "Invalid map schema structure." };
        }

        const ok = saveMapConfig(validation.config);
        if (!ok) return { success: false, error: "Failed to persist to dynamic properties." };

        return { success: true, config: validation.config };
    } catch (e) {
        return { success: false, error: `${e}` };
    }
}

export function setLobbySpawn(location, dimensionId = "overworld") {
    const config = getMapConfig();
    config.lobby = {
        x: Math.floor(location.x) + 0.5,
        y: Math.floor(location.y),
        z: Math.floor(location.z) + 0.5,
        dimension: dimensionId
    };
    return saveMapConfig(config);
}

export function setTeamPoint(teamId, pointType, location, dimensionId = "overworld") {
    const config = getMapConfig();
    if (!config.teams[teamId]) config.teams[teamId] = { spawn: null, bed: null, shop: null, upgrades: null, generator: null };

    config.teams[teamId][pointType] = {
        x: Math.floor(location.x) + 0.5,
        y: Math.floor(location.y),
        z: Math.floor(location.z) + 0.5,
        dimension: dimensionId
    };
    return saveMapConfig(config);
}

export function addGenerator(type, location, dimensionId = "overworld") {
    const config = getMapConfig();
    const newGen = {
        id: `${type}_${Date.now().toString(36)}`,
        type,
        x: Math.floor(location.x) + 0.5,
        y: Math.floor(location.y),
        z: Math.floor(location.z) + 0.5,
        dimension: dimensionId
    };
    config.generators.push(newGen);
    saveMapConfig(config);
    return newGen;
}

export function removeGenerator(index) {
    const config = getMapConfig();
    if (index >= 0 && index < config.generators.length) {
        config.generators.splice(index, 1);
        return saveMapConfig(config);
    }
    return false;
}

export function resetMapConfig() {
    return saveMapConfig(getDefaultMapConfig());
}

export function saveScannedIsland(islandData) {
    if (!islandData || !islandData.teamId) return false;
    try {
        world.setDynamicProperty(`bw_island_${islandData.teamId}`, JSON.stringify(islandData));
    } catch (e) {
        console.warn(`[Bedwars] Error saving island property: ${e}`);
    }

    const config = getMapConfig();
    if (!config.teams[islandData.teamId]) config.teams[islandData.teamId] = { spawn: null, bed: null, shop: null, upgrades: null, generator: null };
    config.teams[islandData.teamId].spawn = islandData.spawn;
    config.teams[islandData.teamId].bed = islandData.bed;
    config.teams[islandData.teamId].generator = islandData.generator;
    if (islandData.shop) config.teams[islandData.teamId].shop = islandData.shop;
    if (islandData.upgrades) config.teams[islandData.teamId].upgrades = islandData.upgrades;
    return saveMapConfig(config);
}

/**
 * Highly Customizable Match & Host Game Rules
 */
export const DEFAULT_GAME_RULES = {
    // 1. Presets & Mode
    preset: "normal", // "normal", "rush", "hardcore", "chaos", "sudden_death"

    // 2. Economy & Spawner Speeds
    generatorSpeed: 1.0, // 0.5, 1.0, 1.5, 2.0, 3.0
    generatorItemCap: 64, // 32, 64, 128, 999
    teammateSharing: true, // Duplicate coins on team gens
    killRewardMultiplier: 1.0, // 1.0, 1.5, 2.0

    // 3. Combat, Health & Movement
    maxHealth: 20, // 20 (10 hearts), 30 (15 hearts), 40 (20 hearts)
    noHunger: true, // true = infinite saturation, false = standard hunger
    fallDamage: true,
    respawnSeconds: 5, // 1 to 10
    respawnProtectionSeconds: 3, // 0 to 8
    guardianFeatherEnabled: true, // void rescue feather

    // 4. Shop Items Toggles
    bridgeWand: true,
    windPearl: true,
    popupTower: true,
    pocketWall: true,
    fireball: true,
    tnt: true,
    trapsEnabled: true,
    bowEnabled: true,

    // 5. Match Timers & Sudden Death
    countdownSeconds: 10, // 5 to 30
    diamondUpgradeMinutes: 5, // Minutes until Diamond II
    emeraldUpgradeMinutes: 10, // Minutes until Emerald II
    autoBedBreakMinutes: 0, // 0 = off, 15, 20, 25
    dragonSuddenDeathMinutes: 0, // 0 = off, 20, 25, 30

    // 6. Audio & Effects
    killSound: "random.levelup", // "random.levelup", "random.totem", "mob.villager.idle", "random.anvil_land", "ambient.weather.thunder"
    friendlyFire: false
};

const PROP_KEY_RULES = "bw:game_rules";

export function getGameRules() {
    try {
        const raw = world.getDynamicProperty(PROP_KEY_RULES);
        if (typeof raw === "string" && raw.trim().length > 0) {
            const parsed = JSON.parse(raw);
            return { ...DEFAULT_GAME_RULES, ...parsed };
        }
    } catch (e) {}
    return { ...DEFAULT_GAME_RULES };
}

export function saveGameRules(rules) {
    try {
        world.setDynamicProperty(PROP_KEY_RULES, JSON.stringify(rules));
        return true;
    } catch (e) {
        console.warn(`[Bedwars] Error saving game rules: ${e}`);
        return false;
    }
}

export function resetGameRules() {
    return saveGameRules({ ...DEFAULT_GAME_RULES });
}
