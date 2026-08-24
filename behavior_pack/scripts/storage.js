import { world } from "@minecraft/server";

/**
 * Bedwars Configuration Constants & Dynamic Properties Persistence
 */
export const CONFIG = {
    PROP_KEY_MAP: "bw:map_config",
    PROP_KEY_STATS: "bw:stats",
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

export function getDefaultMapConfig() {
    const teams = {};
    for (const teamKey of Object.keys(CONFIG.TEAMS)) {
        teams[teamKey] = { spawn: null, bed: null, shop: null, upgrades: null, generator: null };
    }
    return { lobby: null, teams, generators: [] };
}

export function getMapConfig() {
    try {
        const raw = world.getDynamicProperty(CONFIG.PROP_KEY_MAP);
        if (typeof raw === "string" && raw.trim().length > 0) {
            const parsed = JSON.parse(raw);
            const def = getDefaultMapConfig();
            return {
                ...def,
                ...parsed,
                teams: { ...def.teams, ...(parsed.teams || {}) },
                generators: Array.isArray(parsed.generators) ? parsed.generators : []
            };
        }
    } catch (e) {
        console.warn(`[Bedwars] Error loading map config: ${e}`);
    }
    return getDefaultMapConfig();
}

export function saveMapConfig(config) {
    try {
        world.setDynamicProperty(CONFIG.PROP_KEY_MAP, JSON.stringify(config));
        return true;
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
        // If wrapped in quotes from chat or command args, unwrap
        if ((jsonStr.startsWith('"') && jsonStr.endsWith('"')) || (jsonStr.startsWith("'") && jsonStr.endsWith("'"))) {
            jsonStr = jsonStr.substring(1, jsonStr.length - 1);
        }

        const parsed = JSON.parse(jsonStr);
        if (!parsed || typeof parsed !== "object") {
            return { success: false, error: "JSON format is invalid." };
        }

        const def = getDefaultMapConfig();
        const validConfig = {
            lobby: parsed.lobby || null,
            teams: { ...def.teams, ...(parsed.teams || {}) },
            generators: Array.isArray(parsed.generators) ? parsed.generators : []
        };

        const ok = saveMapConfig(validConfig);
        if (!ok) return { success: false, error: "Failed to persist to dynamic properties." };

        return { success: true, config: validConfig };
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
    return saveMapConfig(config);
}
