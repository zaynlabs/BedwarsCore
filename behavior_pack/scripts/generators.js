import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { CONFIG, getMapConfig } from "./storage.js";
import * as storage from "./storage.js";
import { getPlayerTeam } from "./gameState.js";
import { countCurrency, deductCurrency } from "./shop.js";
import { t } from "./i18n.js";

/**
 * Bedwars Resource Generators & Floating Display Text Engine
 */
let generatorIntervalId = null;
let teamTickCounter = 0;
let activePublicSpawners = [];

const DIAMOND_SPAWN_INTERVAL = 30;
const EMERALD_SPAWN_INTERVAL = 60;

/**
 * Dynamic Spawner Tiers & Upgrades System
 */
let publicSpawnerTiers = {
    diamond: 1, // Tier 1 (30s), Tier 2 (20s), Tier 3 (12s)
    emerald: 1  // Tier 1 (60s), Tier 2 (40s), Tier 3 (25s)
};

let teamSpawnerTiers = {}; // teamId -> 1 (Normal), 2 (Fast), 3 (Super)

const PUBLIC_TIER_INTERVALS = {
    diamond: { 1: 30, 2: 20, 3: 12 },
    emerald: { 1: 60, 2: 40, 3: 25 }
};

const PUBLIC_UPGRADE_COSTS = {
    diamond: { 1: 4, 2: 8 }, // Costs Diamonds to upgrade Tier 1->2, 2->3
    emerald: { 1: 4, 2: 8 }  // Costs Emeralds to upgrade Tier 1->2, 2->3
};

const TEAM_UPGRADE_COSTS = {
    1: { ironCost: 0, diaCost: 2 }, // Tier 1 -> 2 (Iron 50% faster)
    2: { ironCost: 0, diaCost: 4 }  // Tier 2 -> 3 (Iron + Gold + Emerald Forge)
};

export function getPublicSpawnerTier(type) {
    return publicSpawnerTiers[type] || 1;
}

export function getTeamSpawnerTier(teamId) {
    return teamSpawnerTiers[teamId] || 1;
}

export function resetSpawnerTiers() {
    publicSpawnerTiers = { diamond: 1, emerald: 1 };
    teamSpawnerTiers = {};
    for (const key of Object.keys(CONFIG.TEAMS)) {
        teamSpawnerTiers[key] = 1;
    }
}

export function startGenerators() {
    stopGenerators();
    resetSpawnerTiers();
    const config = getMapConfig();
    activePublicSpawners = [];
    teamTickCounter = 0;

    for (const gen of config.generators || []) {
        const dim = world.getDimension(gen.dimension || "overworld");
        const baseInterval = PUBLIC_TIER_INTERVALS[gen.type]?.[publicSpawnerTiers[gen.type]] || (gen.type === CONFIG.GENERATOR_TYPES.DIAMOND ? 30 : 60);
        let textEntity = null;

        try {
            textEntity = dim.spawnEntity(CONFIG.FLOATING_TEXT_ID, { x: gen.x, y: gen.y + 1.8, z: gen.z });
            if (textEntity) {
                textEntity.addTag("bw_spawner_text");
                updateSpawnerNametag(textEntity, gen.type, baseInterval, publicSpawnerTiers[gen.type]);
            }
        } catch (e) {}

        activePublicSpawners.push({ gen, entity: textEntity, countdown: baseInterval, maxSeconds: baseInterval, type: gen.type, dim });
    }

    generatorIntervalId = system.runInterval(() => {
        teamTickCounter++;
        handleTeamGenerators(config, teamTickCounter);
        handlePublicSpawners();
    }, 20);
}

function handleTeamGenerators(config, currentTick) {
    const rules = storage.getGameRules ? storage.getGameRules() : { generatorSpeed: 1.0, teammateSharing: true };
    const globalSpeed = rules.generatorSpeed || 1.0;
    const itemCap = rules.generatorItemCap || 64;
    const canShare = rules.teammateSharing !== false;

    for (const [key, tInfo] of Object.entries(CONFIG.TEAMS)) {
        const genPos = config.teams[key]?.generator;
        if (!genPos) continue;

        const tier = getTeamSpawnerTier(key);
        // Tier 1: normal speed, Tier 2: +50% speed, Tier 3: +100% speed + occasional emerald
        const tierMultiplier = tier === 1 ? 1.0 : tier === 2 ? 1.5 : 2.0;
        const effectiveSpeed = globalSpeed * tierMultiplier;

        const ironRate = Math.max(1, Math.round(1 / effectiveSpeed));
        const goldRate = Math.max(2, Math.round(5 / effectiveSpeed));
        const spawnEmerald = tier >= 3 && (currentTick % 25 === 0);

        const dim = world.getDimension(genPos.dimension || "overworld");
        const dropLoc = { x: genPos.x, y: genPos.y + 0.3, z: genPos.z };

        // Smart Resource Splitting: Detect teammates inside generator pad boundary (radius <= 2.5m)
        const nearbyTeammates = [];
        if (canShare) {
            try {
                const players = dim.getPlayers({ location: dropLoc, maxDistance: 2.5 });
                for (const p of players) {
                    if (getPlayerTeam(p) === key) nearbyTeammates.push(p);
                }
            } catch (e) {}
        }

        // If >= 2 teammates are standing together on the generator and sharing is active, distribute directly to each
        if (canShare && nearbyTeammates.length >= 2) {
            for (const mate of nearbyTeammates) {
                const inv = mate.getComponent("minecraft:inventory")?.container;
                if (inv) {
                    try {
                        if (currentTick % ironRate === 0) inv.addItem(new ItemStack("minecraft:iron_ingot", 1));
                        if (currentTick % goldRate === 0) inv.addItem(new ItemStack("minecraft:gold_ingot", 1));
                        if (spawnEmerald) inv.addItem(new ItemStack("minecraft:emerald", 1));
                    } catch (e) {}
                }
            }
        } else {
            // Check item cap on ground around spawner
            try {
                const existingItems = dim.getEntities({ location: dropLoc, maxDistance: 2.0, type: "minecraft:item" });
                if (existingItems.length < itemCap) {
                    if (currentTick % ironRate === 0) dim.spawnItem(new ItemStack("minecraft:iron_ingot", 1), dropLoc);
                    if (currentTick % goldRate === 0) dim.spawnItem(new ItemStack("minecraft:gold_ingot", 1), dropLoc);
                    if (spawnEmerald) dim.spawnItem(new ItemStack("minecraft:emerald", 1), dropLoc);
                }
            } catch (e) {}
        }
    }
}

function handlePublicSpawners() {
    for (const sp of activePublicSpawners) {
        const curTier = publicSpawnerTiers[sp.type] || 1;
        const maxSec = PUBLIC_TIER_INTERVALS[sp.type]?.[curTier] || 30;
        sp.maxSeconds = maxSec;

        sp.countdown--;

        if (sp.countdown <= 0) {
            try {
                const itemType = sp.type === CONFIG.GENERATOR_TYPES.DIAMOND ? "minecraft:diamond" : "minecraft:emerald";
                sp.dim.spawnItem(new ItemStack(itemType, 1), { x: sp.gen.x, y: sp.gen.y + 0.5, z: sp.gen.z });
            } catch (e) {}
            sp.countdown = sp.maxSeconds;
        }

        if (sp.entity?.isValid) {
            updateSpawnerNametag(sp.entity, sp.type, sp.countdown, curTier);
        } else {
            try {
                sp.entity = sp.dim.spawnEntity(CONFIG.FLOATING_TEXT_ID, { x: sp.gen.x, y: sp.gen.y + 1.8, z: sp.gen.z });
                if (sp.entity) {
                    sp.entity.addTag("bw_spawner_text");
                    updateSpawnerNametag(sp.entity, sp.type, sp.countdown, curTier);
                }
            } catch (e) {}
        }
    }
}

function updateSpawnerNametag(entity, type, seconds, tier = 1) {
    const isDiamond = type === CONFIG.GENERATOR_TYPES.DIAMOND;
    const tierRoman = tier === 3 ? "III" : tier === 2 ? "II" : "I";
    const header = isDiamond ? `§b§lDIAMOND SPAWNER` : `§a§lEMERALD SPAWNER`;
    entity.nameTag = `${header}\n§eTier ${tierRoman} §7(${PUBLIC_TIER_INTERVALS[type]?.[tier] || seconds}s)\n${t("spawner_timer", seconds)}\n§8[Right-Click to Upgrade]`;
}

/**
 * Open Interactive Spawner Upgrade UI (when clicking any spawner block or floating text)
 */
export function openSpawnerUpgradeMenu(player, spawnerType, teamKey = null) {
    const isPublic = spawnerType === CONFIG.GENERATOR_TYPES.DIAMOND || spawnerType === CONFIG.GENERATOR_TYPES.EMERALD;

    if (isPublic) {
        openPublicSpawnerUpgradeModal(player, spawnerType);
    } else if (teamKey) {
        openTeamSpawnerUpgradeModal(player, teamKey);
    }
}

/**
 * Public Diamond/Emerald Spawner Upgrade Modal
 */
function openPublicSpawnerUpgradeModal(player, type) {
    const isDia = type === CONFIG.GENERATOR_TYPES.DIAMOND;
    const curTier = publicSpawnerTiers[type] || 1;
    const currencyType = isDia ? "minecraft:diamond" : "minecraft:emerald";
    const currencyName = isDia ? "Diamonds" : "Emeralds";
    const balance = countCurrency(player, currencyType);

    if (curTier >= 3) {
        player.sendMessage(`§a[Spawners] All ${isDia ? "Diamond" : "Emerald"} spawners are already at §lMAX TIER (Tier III)§r§a!`);
        player.playSound("random.levelup");
        return;
    }

    const nextTier = curTier + 1;
    const cost = PUBLIC_UPGRADE_COSTS[type]?.[curTier] || 4;
    const nextInterval = PUBLIC_TIER_INTERVALS[type]?.[nextTier];
    const canAfford = balance >= cost;

    const body =
        `§7Upgrade §lALL ${isDia ? "§bDiamond" : "§aEmerald"} Spawners§r§7 across the map!\n\n` +
        `§f• Current Level: §eTier ${curTier === 2 ? "II" : "I"} §7(${PUBLIC_TIER_INTERVALS[type][curTier]}s per spawn)\n` +
        `§f• Next Level: §a§lTier ${nextTier === 3 ? "III" : "II"} §r§7(§e${nextInterval}s§7 per spawn)\n\n` +
        `§f• Upgrade Cost: ${canAfford ? "§a" : "§c"}${cost} ${currencyName} §7(You have §f${balance}§7)`;

    const form = new ActionFormData()
        .title(`§l${isDia ? "§bDiamond" : "§aEmerald"} Spawner Upgrade`)
        .body(body);

    if (canAfford) {
        form.button(`§a§l✔ UPGRADE TO TIER ${nextTier === 3 ? "III" : "II"}\n§7Pay ${cost} ${currencyName}`, isDia ? "textures/items/diamond" : "textures/items/emerald");
    } else {
        form.button(`§c§l✘ NEED ${cost - balance} MORE ${currencyName.toUpperCase()}`, "textures/items/barrier");
    }
    form.button("§7« Close");

    form.show(player).then((res) => {
        if (res.canceled || res.selection !== 0 || !canAfford) return;

        if (deductCurrency(player, currencyType, cost)) {
            publicSpawnerTiers[type] = nextTier;
            // Update all active timers
            for (const sp of activePublicSpawners) {
                if (sp.type === type) {
                    sp.maxSeconds = PUBLIC_TIER_INTERVALS[type][nextTier];
                    sp.countdown = Math.min(sp.countdown, sp.maxSeconds);
                }
            }

            const banner = isDia ? "§b§lDIAMOND SPAWNERS" : "§a§lEMERALD SPAWNERS";
            world.sendMessage("§6========================================");
            world.sendMessage(`§e★ §f${player.name} §eupgraded ${banner} §eto §a§lTier ${nextTier === 3 ? "III" : "II"}§e!`);
            world.sendMessage(`§7Spawning speed increased to §f1 item every ${nextInterval} seconds§7.`);
            world.sendMessage("§6========================================");

            for (const p of world.getAllPlayers()) {
                p.playSound("random.levelup");
            }
        }
    });
}

/**
 * Team Island Generator Upgrade Modal
 */
function openTeamSpawnerUpgradeModal(player, teamKey) {
    const curTier = getTeamSpawnerTier(teamKey);
    const tInfo = CONFIG.TEAMS[teamKey] || { name: teamKey, colorCode: "§f" };
    const balance = countPlayerItem(player, "minecraft:diamond");

    if (curTier >= 3) {
        player.sendMessage(`${tInfo.colorCode}[Forge] Team ${tInfo.name} Forge is at §a§lMAX TIER (Emerald Forge)§r!`);
        player.playSound("random.levelup");
        return;
    }

    const nextTier = curTier + 1;
    const cost = TEAM_UPGRADE_COSTS[curTier]?.diaCost || 2;
    const canAfford = balance >= cost;
    const perkDesc = nextTier === 2 ? "§f+50% faster Iron & Gold generation" : "§f+100% speed & §aSpawns Emeralds on base!";

    const body =
        `${tInfo.colorCode}§lTeam ${tInfo.name} Forge Upgrade\n\n` +
        `§f• Current Level: §eTier ${curTier === 2 ? "II (Iron Forge)" : "I (Normal)"}\n` +
        `§f• Next Level: §a§lTier ${nextTier === 3 ? "III (Emerald Forge)" : "II (Iron Forge)"}\n` +
        `§7• Benefit: ${perkDesc}\n\n` +
        `§f• Cost: ${canAfford ? "§a" : "§c"}${cost} Diamonds §7(You have §b${balance}§7)`;

    const form = new ActionFormData()
        .title(`${tInfo.colorCode}§lTeam ${tInfo.name} Generator Upgrade`)
        .body(body);

    if (canAfford) {
        form.button(`§a§l✔ UPGRADE FORGE (Tier ${nextTier === 3 ? "III" : "II"})\n§7Pay ${cost} Diamonds`, "textures/items/diamond");
    } else {
        form.button(`§c§l✘ NEED ${cost - balance} MORE DIAMONDS`, "textures/items/barrier");
    }
    form.button("§7« Close");

    form.show(player).then((res) => {
        if (res.canceled || res.selection !== 0 || !canAfford) return;

        if (deductCurrency(player, "minecraft:diamond", cost)) {
            teamSpawnerTiers[teamKey] = nextTier;

            for (const p of world.getAllPlayers()) {
                if (getPlayerTeam(p) === teamKey) {
                    p.sendMessage(`${tInfo.colorCode}§l[FORGE UPGRADE] §r§f${player.name} §eupgraded your Team Generator to §a§lTier ${nextTier === 3 ? "III (Emerald Forge)" : "II"}§r!`);
                    p.playSound("random.levelup");
                }
            }
        }
    });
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
