import { world, system, ItemStack } from "@minecraft/server";
import { CONFIG, getMapConfig } from "./storage.js";
import { getPlayerTeam } from "./gameState.js";
import { t } from "./i18n.js";

/**
 * Bedwars Resource Generators & Floating Display Text Engine
 */
let generatorIntervalId = null;
let teamTickCounter = 0;
let activePublicSpawners = [];

const DIAMOND_SPAWN_INTERVAL = 30;
const EMERALD_SPAWN_INTERVAL = 60;

export function startGenerators() {
    stopGenerators();
    const config = getMapConfig();
    activePublicSpawners = [];
    teamTickCounter = 0;

    for (const gen of config.generators || []) {
        const dim = world.getDimension(gen.dimension || "overworld");
        const maxSec = gen.type === CONFIG.GENERATOR_TYPES.DIAMOND ? DIAMOND_SPAWN_INTERVAL : EMERALD_SPAWN_INTERVAL;
        let textEntity = null;

        try {
            textEntity = dim.spawnEntity(CONFIG.FLOATING_TEXT_ID, { x: gen.x, y: gen.y + 1.8, z: gen.z });
            if (textEntity) {
                textEntity.addTag("bw_spawner_text");
                updateSpawnerNametag(textEntity, gen.type, maxSec);
            }
        } catch (e) {}

        activePublicSpawners.push({ gen, entity: textEntity, countdown: maxSec, maxSeconds: maxSec, type: gen.type, dim });
    }

    generatorIntervalId = system.runInterval(() => {
        teamTickCounter++;
        handleTeamGenerators(config, teamTickCounter);
        handlePublicSpawners();
    }, 20);
}

function handleTeamGenerators(config, currentTick) {
    for (const [key, tInfo] of Object.entries(CONFIG.TEAMS)) {
        const genPos = config.teams[key]?.generator;
        if (!genPos) continue;

        const dim = world.getDimension(genPos.dimension || "overworld");
        const dropLoc = { x: genPos.x, y: genPos.y + 0.3, z: genPos.z };

        // Smart Resource Splitting: Detect teammates inside generator pad boundary (radius <= 2.5m)
        const nearbyTeammates = [];
        try {
            const players = dim.getPlayers({ location: dropLoc, maxDistance: 2.5 });
            for (const p of players) {
                if (getPlayerTeam(p) === key) nearbyTeammates.push(p);
            }
        } catch (e) {}

        // If >= 2 teammates are standing together on the generator, distribute directly to each
        if (nearbyTeammates.length >= 2) {
            for (const mate of nearbyTeammates) {
                const inv = mate.getComponent("minecraft:inventory")?.container;
                if (inv) {
                    try {
                        inv.addItem(new ItemStack("minecraft:iron_ingot", 1));
                        if (currentTick % 5 === 0) {
                            inv.addItem(new ItemStack("minecraft:gold_ingot", 1));
                        }
                    } catch (e) {}
                }
            }
        } else {
            // Otherwise drop normally onto the generator pad
            try { dim.spawnItem(new ItemStack("minecraft:iron_ingot", 1), dropLoc); } catch (e) {}
            if (currentTick % 5 === 0) {
                try { dim.spawnItem(new ItemStack("minecraft:gold_ingot", 1), dropLoc); } catch (e) {}
            }
        }
    }
}

function handlePublicSpawners() {
    for (const sp of activePublicSpawners) {
        sp.countdown--;

        if (sp.countdown <= 0) {
            try {
                const itemType = sp.type === CONFIG.GENERATOR_TYPES.DIAMOND ? "minecraft:diamond" : "minecraft:emerald";
                sp.dim.spawnItem(new ItemStack(itemType, 1), { x: sp.gen.x, y: sp.gen.y + 0.5, z: sp.gen.z });
            } catch (e) {}
            sp.countdown = sp.maxSeconds;
        }

        if (sp.entity?.isValid) {
            updateSpawnerNametag(sp.entity, sp.type, sp.countdown);
        } else {
            try {
                sp.entity = sp.dim.spawnEntity(CONFIG.FLOATING_TEXT_ID, { x: sp.gen.x, y: sp.gen.y + 1.8, z: sp.gen.z });
                if (sp.entity) {
                    sp.entity.addTag("bw_spawner_text");
                    updateSpawnerNametag(sp.entity, sp.type, sp.countdown);
                }
            } catch (e) {}
        }
    }
}

function updateSpawnerNametag(entity, type, seconds) {
    const isDiamond = type === CONFIG.GENERATOR_TYPES.DIAMOND;
    entity.nameTag = `${isDiamond ? t("diamond_tier1") : t("emerald_tier1")}\n${t("tier1_label")}\n${t("spawner_timer", seconds)}`;
}

export function stopGenerators() {
    if (generatorIntervalId !== null) {
        system.clearRun(generatorIntervalId);
        generatorIntervalId = null;
    }

    for (const sp of activePublicSpawners) {
        if (sp.entity?.isValid) try { sp.entity.remove(); } catch (e) {}
    }
    activePublicSpawners = [];
    despawnAllFloatingTexts();
}

export function despawnAllFloatingTexts() {
    for (const dimId of ["overworld", "nether", "the_end"]) {
        try {
            const dim = world.getDimension(dimId);
            for (const ent of dim.getEntities({ type: CONFIG.FLOATING_TEXT_ID })) {
                try { ent.remove(); } catch (e) {}
            }
        } catch (e) {}
    }
}
