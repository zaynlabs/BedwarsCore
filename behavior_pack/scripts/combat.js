import { world, system, GameMode, ItemStack } from "@minecraft/server";
import { CONFIG, getMapConfig, recordMatchStat, getPlayerKillEffect } from "./storage.js";
import { getPlayerTeam, getGameState, GAME_STATES, endMatchWithWinner } from "./gameState.js";
import { addItemWithSlotRouting, getPlayerTier, setPlayerTier, SWORD_TIERS, ARMOR_TIERS, TOOL_TIER_CONFIG, createEnchantedTool } from "./shop.js";
import { t } from "./i18n.js";
import { clearPlayerFull } from "./utils.js";
import { extractTeamColorFromBed } from "./setupWand.js";

/**
 * Bedwars Arena Engine: Combat, Beds, Rollback & Cleanup
 */

let teamBeds = {};
let eliminatedPlayers = new Set();
let respawningPlayers = new Set();
const placedBlocks = new Map();
const brokenBlocks = new Map();

// Combat tracking: victimId -> { damagerPlayer, timestamp, damage }
const combatHistory = new Map();

const makeKey = (dim, x, y, z) => `${dim}:${x},${y},${z}`;

export function isTeamBedIntact(teamId) {
    return !!teamBeds[teamId];
}

export function isPlayerEliminated(playerId) {
    return eliminatedPlayers.has(playerId);
}

export function isPlacedBlock(pos, dimId) {
    return placedBlocks.has(makeKey(dimId, pos.x, pos.y, pos.z));
}

export function trackBlockPlaced(pos, dimId) {
    const key = makeKey(dimId, pos.x, pos.y, pos.z);
    if (!brokenBlocks.has(key)) {
        placedBlocks.set(key, { x: pos.x, y: pos.y, z: pos.z, dimId });
    }
}

export function resetTracking() {
    placedBlocks.clear();
    brokenBlocks.clear();
    combatHistory.clear();
}

export function initBeds(restorePhysicalBeds = true) {
    teamBeds = {};
    eliminatedPlayers.clear();
    respawningPlayers.clear();
    combatHistory.clear();
    for (const key of Object.keys(CONFIG.TEAMS)) teamBeds[key] = true;
    if (restorePhysicalBeds) restoreTeamBeds();
}

export function initArena() {
    initBeds(false);

    // 1. Track Player Placed Blocks & Spectator Place Lock
    world.beforeEvents.playerPlaceBlock?.subscribe((event) => {
        if (getGameState() !== GAME_STATES.PLAYING) return;
        if (eliminatedPlayers.has(event.player.id)) {
            event.cancel = true;
        }
    });

    world.afterEvents.playerPlaceBlock.subscribe((event) => {
        if (getGameState() !== GAME_STATES.PLAYING) return;
        const b = event.block;
        trackBlockPlaced(b.location, b.dimension.id);
    });

    // 2. Spectator Block & Entity Interaction Lock, Workstations & Team Chest Security
    world.beforeEvents.playerInteractWithBlock?.subscribe((event) => {
        if (getGameState() !== GAME_STATES.PLAYING) return;
        const player = event.player;
        if (eliminatedPlayers.has(player.id)) {
            event.cancel = true;
            return;
        }

        const block = event.block;
        const bType = block.typeId;

        // Workstation Lock: crafting tables, furnaces, anvils, brewing stands
        const workstations = [
            "minecraft:crafting_table",
            "minecraft:furnace",
            "minecraft:blast_furnace",
            "minecraft:smoker",
            "minecraft:anvil",
            "minecraft:chipped_anvil",
            "minecraft:damaged_anvil",
            "minecraft:brewing_stand",
            "minecraft:enchanting_table"
        ];
        if (workstations.includes(bType)) {
            event.cancel = true;
            system.run(() => {
                player.sendMessage(t("workstation_locked"));
                player.playSound("note.bass");
            });
            return;
        }

        // Team Chest / Base Vault Protection
        const isChest = bType === "minecraft:chest" || bType === "minecraft:trapped_chest" || bType === "minecraft:barrel";
        if (isChest) {
            const teamOwner = findTeamByIslandLocation(block.location, block.dimension.id);
            const playerTeam = getPlayerTeam(player);
            if (teamOwner && teamOwner !== playerTeam) {
                // If defending team's bed is intact, block enemy access
                if (isTeamBedIntact(teamOwner)) {
                    event.cancel = true;
                    const ownerInfo = CONFIG.TEAMS[teamOwner] || { name: teamOwner, colorCode: "§c" };
                    system.run(() => {
                        player.sendMessage(t("chest_enemy_locked", ownerInfo.colorCode, ownerInfo.name));
                        player.playSound("note.bass");
                    });
                    return;
                }
            }
        }
    });

    world.beforeEvents.playerInteractWithEntity?.subscribe((event) => {
        if (getGameState() === GAME_STATES.PLAYING && eliminatedPlayers.has(event.player.id)) {
            event.cancel = true;
        }
    });

    // 3. Combat Damage History
    world.afterEvents.entityHurt.subscribe((event) => {
        if (getGameState() !== GAME_STATES.PLAYING) return;
        const victim = event.hurtEntity;
        const attacker = event.damageSource?.damagingEntity;

        if (victim.typeId === "minecraft:player" && attacker?.typeId === "minecraft:player" && victim.id !== attacker.id) {
            combatHistory.set(victim.id, {
                damager: attacker,
                damagerName: attacker.name,
                damagerId: attacker.id,
                time: Date.now(),
                damage: event.damage
            });
            recordMatchStat(attacker.id, "damageDealt", event.damage);
        }
    });

    // 4. Block Break Prevention & Tracking
    world.beforeEvents.playerBreakBlock.subscribe((event) => {
        if (getGameState() !== GAME_STATES.PLAYING) return;

        const player = event.player;
        if (eliminatedPlayers.has(player.id)) {
            event.cancel = true;
            return;
        }

        const block = event.block;
        const blockPos = block.location;
        const dimId = block.dimension.id;
        const playerTeam = getPlayerTeam(player);
        const isBed = (block.typeId || "").includes("bed");

        // Bed destruction checks
        if (isBed) {
            const targetTeamId = findTeamByBedLocation(blockPos, dimId, block);
            if (targetTeamId) {
                // If own bed, prevent friendly griefing
                if (targetTeamId === playerTeam) {
                    event.cancel = true;
                    system.run(() => {
                        player.sendMessage(t("bed_own_warning"));
                        player.playSound("note.bass");
                    });
                    return;
                }
                // If enemy bed is already destroyed, prevent breaking ghost block
                if (!teamBeds[targetTeamId]) {
                    event.cancel = true;
                    return;
                }
            }
            // Allow breaking enemy bed
            return;
        }

        // Restrict breaking other blocks to player-placed blocks
        const key = makeKey(dimId, blockPos.x, blockPos.y, blockPos.z);
        if (placedBlocks.has(key)) {
            placedBlocks.delete(key);
        } else {
            event.cancel = true;
            system.run(() => {
                player.sendMessage(t("break_map_block_warning"));
                player.playSound("note.bass");
            });
        }
    });

    // 4. Detect Enemy Bed Destruction
    world.afterEvents.playerBreakBlock.subscribe((event) => {
        if (getGameState() !== GAME_STATES.PLAYING) return;

        const player = event.player;
        const blockPos = event.block.location;
        const playerTeam = getPlayerTeam(player);
        const brokenTypeId = event.brokenBlockPermutation?.type?.id || "";
        const isBed = brokenTypeId.includes("bed");

        const targetTeamId = findTeamByBedLocation(blockPos, event.dimension.id, isBed ? brokenTypeId : null);

        if (isBed || targetTeamId) {
            if (targetTeamId && targetTeamId !== playerTeam && teamBeds[targetTeamId]) {
                teamBeds[targetTeamId] = false;
                handleBedDestroyed(targetTeamId, player, playerTeam);
            }
        }
    });

    // 5. Handle Player Death, Combat Attribution, Siphoning, Respawn & Final Kills
    world.afterEvents.entityDie.subscribe((event) => {
        if (getGameState() !== GAME_STATES.PLAYING) return;

        const deadPlayer = event.deadEntity;
        if (deadPlayer.typeId !== "minecraft:player") return;

        const teamId = getPlayerTeam(deadPlayer);
        if (!teamId) return;

        // Resolve killer via combat history (within 10 seconds)
        let killer = null;
        const history = combatHistory.get(deadPlayer.id);
        if (history && Date.now() - history.time <= 10000) {
            for (const p of world.getAllPlayers()) {
                if (p.id === history.damagerId && p.isValid) {
                    killer = p;
                    break;
                }
            }
        }

        // Direct Resource Siphoning from victim to killer
        siphonResources(deadPlayer, killer);

        // Broadcast sassy death message
        broadcastDeathMessage(deadPlayer, killer, teamBeds[teamId]);

        // Record victim deaths
        recordMatchStat(deadPlayer.id, "deaths", 1);
        if (!teamBeds[teamId]) recordMatchStat(deadPlayer.id, "finalDeaths", 1);

        if (killer) {
            recordMatchStat(killer.id, "kills", 1);
            if (!teamBeds[teamId]) {
                recordMatchStat(killer.id, "finalKills", 1);
                playKillEffect(killer, deadPlayer.location, deadPlayer.dimension);
            } else {
                playKillEffect(killer, deadPlayer.location, deadPlayer.dimension);
            }
            try {
                killer.playSound("random.orb");
                killer.addExperience(50);
            } catch (e) {}
        }

        if (teamBeds[teamId]) {
            handlePlayerRespawn(deadPlayer, teamId);
        } else {
            handleFinalKill(deadPlayer, teamId, killer);
        }

        combatHistory.delete(deadPlayer.id);
    });
}

export function playKillEffect(killer, location, dimension) {
    if (!dimension || !location) return;
    const effectId = killer ? getPlayerKillEffect(killer) : "lightning";
    const loc = { x: location.x, y: location.y + 0.5, z: location.z };

    try {
        if (effectId === "lightning") {
            dimension.spawnEntity("minecraft:lightning_bolt", loc);
            return;
        }

        const map = {
            fireworks: { p: "minecraft:sparkler_particle", count: 15, sound: "firework.blast", dy: 2 },
            blood_explosion: { p: "minecraft:redstone_dust_particle", count: 25, sound: "random.explode", dy: 1.8 },
            heart_pop: { p: "minecraft:heart_particle", count: 12, sound: "chime.amethyst_block", dy: 1.5 },
            totem_pop: { p: "minecraft:totem_particle", count: 20, sound: "random.totem", dy: 2 }
        };

        const cfg = map[effectId] || map.fireworks;
        for (let i = 0; i < cfg.count; i++) {
            dimension.spawnParticle(cfg.p, {
                x: loc.x + (Math.random() - 0.5) * 2,
                y: loc.y + Math.random() * cfg.dy,
                z: loc.z + (Math.random() - 0.5) * 2
            });
        }
        for (const p of world.getAllPlayers()) {
            try { p.playSound(cfg.sound, { location: loc }); } catch (e) {}
        }
    } catch (e) {}
}

function siphonResources(victim, killer) {
    const inv = victim.getComponent("minecraft:inventory")?.container;
    if (!inv) return;

    const currencies = ["minecraft:iron_ingot", "minecraft:gold_ingot", "minecraft:diamond", "minecraft:emerald"];
    const siphoned = [];

    for (let i = 0; i < inv.size; i++) {
        const item = inv.getItem(i);
        if (item && currencies.includes(item.typeId)) {
            siphoned.push(new ItemStack(item.typeId, item.amount));
            inv.setItem(i, undefined);
        }
    }

    if (killer && siphoned.length > 0) {
        const killerInv = killer.getComponent("minecraft:inventory")?.container;
        if (killerInv) {
            for (const stack of siphoned) {
                try { killerInv.addItem(stack); } catch (e) {}
            }
            killer.sendMessage("§6§l[+] Siphoned enemy resources into your inventory!");
            killer.playSound("random.levelup");
        }
    }
}

function broadcastDeathMessage(victim, killer, bedIntact) {
    const vTeam = CONFIG.TEAMS[getPlayerTeam(victim)] || { colorCode: "§f" };
    const kTeam = killer ? (CONFIG.TEAMS[getPlayerTeam(killer)] || { colorCode: "§e" }) : null;

    let msg = "";
    if (killer) {
        if (victim.location.y < 0) {
            msg = t("death_void_combat", vTeam.colorCode, victim.name, kTeam.colorCode, killer.name);
        } else {
            msg = t("death_pvp", vTeam.colorCode, victim.name, kTeam.colorCode, killer.name);
        }
    } else {
        if (victim.location.y < 0) {
            msg = t("death_void_solo", vTeam.colorCode, victim.name);
        } else {
            msg = t("death_generic", vTeam.colorCode, victim.name);
        }
    }

    if (!bedIntact) {
        msg += " §c§l[FINAL KILL]";
    }
    world.sendMessage(msg);
}

export function findTeamByBedLocation(loc, dimensionId, block = null) {
    const config = getMapConfig();
    
    // 1. Direct match against saved bed coordinates (generous 4-block radius)
    for (const [key, tData] of Object.entries(config.teams || {})) {
        if (!tData?.bed) continue;
        const b = tData.bed;
        if (b.dimension && b.dimension !== dimensionId) continue;
        const distSq = (loc.x - b.x) ** 2 + (loc.y - b.y) ** 2 + (loc.z - b.z) ** 2;
        if (distSq <= 16.0) return key;
    }

    // 2. Island boundary proximity check (within 30 blocks of team base)
    const islandTeam = findTeamByIslandLocation(loc, dimensionId, 30);
    if (islandTeam) return islandTeam;

    // 3. Bed color recognition fallback (e.g. red bed -> red, blue bed -> blue)
    if (block) {
        const colorTeam = extractTeamColorFromBed(block);
        if (colorTeam) return colorTeam;
    }

    return null;
}

export function findTeamByIslandLocation(loc, dimensionId, maxDistance = 25) {
    const config = getMapConfig();
    let closestTeam = null;
    let closestDistSq = maxDistance * maxDistance;

    for (const [key, tData] of Object.entries(config.teams || {})) {
        if (!tData) continue;
        // 1. Direct team chest coordinate check (within 4 blocks)
        if (tData.chest) {
            const c = tData.chest;
            if (!c.dimension || c.dimension === dimensionId) {
                const dSq = (loc.x - c.x) ** 2 + (loc.y - c.y) ** 2 + (loc.z - c.z) ** 2;
                if (dSq <= 4.0) return key;
            }
        }

        // 2. Distance to team spawn, bed, or generator anchor
        const anchors = [tData.spawn, tData.bed, tData.generator].filter(Boolean);
        for (const anchor of anchors) {
            if (anchor.dimension && anchor.dimension !== dimensionId) continue;
            const dSq = (loc.x - anchor.x) ** 2 + (loc.y - anchor.y) ** 2 + (loc.z - anchor.z) ** 2;
            if (dSq < closestDistSq) {
                closestDistSq = dSq;
                closestTeam = key;
            }
        }
    }
    return closestTeam;
}

function handleBedDestroyed(targetTeamId, breaker, breakerTeamId) {
    const targetTeam = CONFIG.TEAMS[targetTeamId] || { name: targetTeamId, colorCode: "§f" };
    const breakerTeam = CONFIG.TEAMS[breakerTeamId] || { name: "Player", colorCode: "§e" };

    if (breaker?.id) {
        recordMatchStat(breaker.id, "bedsBroken", 1);
    }

    for (const p of world.getAllPlayers()) {
        p.playSound("ambient.weather.thunder");
        p.playSound("mob.enderdragon.growl");
        p.onScreenDisplay.setTitle(t("bed_destroyed_title"), {
            subtitle: t("bed_destroyed_subtitle", targetTeam.colorCode, targetTeam.name),
            fadeInDuration: 5, stayDuration: 60, fadeOutDuration: 10
        });
    }

    world.sendMessage(
        "\n§f§l----------------------------------------\n" +
        t("bed_destroyed_chat", targetTeam.colorCode, targetTeam.name, breakerTeam.colorCode, breaker.name) + "\n" +
        "§f§l----------------------------------------\n"
    );

    checkWinCondition();
}

export function handlePlayerRespawn(player, teamId) {
    if (respawningPlayers.has(player.id)) return;
    respawningPlayers.add(player.id);

    const config = getMapConfig();
    const spawnPos = config.teams[teamId]?.spawn;
    const rules = storage.getGameRules ? storage.getGameRules() : {};
    let secondsLeft = Math.max(1, rules.respawnSeconds || 5);
    const shieldTicks = Math.max(20, (rules.respawnProtectionSeconds ?? 3) * 20);

    try { player.setGameMode(GameMode.spectator); } catch (e) {}

    const intervalId = system.runInterval(() => {
        if (getGameState() !== GAME_STATES.PLAYING || !player.isValid) {
            system.clearRun(intervalId);
            respawningPlayers.delete(player.id);
            return;
        }

        if (secondsLeft > 0) {
            player.onScreenDisplay.setTitle(t("player_died_title"), {
                subtitle: t("player_respawning_subtitle", secondsLeft),
                fadeInDuration: 0, stayDuration: 25, fadeOutDuration: 0
            });
            player.playSound("note.pling");
            secondsLeft--;
        } else {
            system.clearRun(intervalId);
            respawningPlayers.delete(player.id);

            if (spawnPos) {
                const dim = world.getDimension(spawnPos.dimension || "overworld");
                player.teleport({ x: spawnPos.x, y: spawnPos.y, z: spawnPos.z }, { dimension: dim });
            }

            try {
                player.setGameMode(GameMode.survival);
                player.clearEffects();
                player.addEffect("resistance", shieldTicks, { amplifier: 255, showParticles: false });
                player.addEffect("instant_health", 20, { amplifier: 255, showParticles: false });
                player.addEffect("saturation", 20, { amplifier: 255, showParticles: false });

                // Tiered Equipment Downgrades & Auto-Equip
                applyTierDowngrades(player);
            } catch (e) {}

            player.onScreenDisplay.setTitle(t("player_respawned_title"), {
                subtitle: t("player_respawned_subtitle"),
                fadeInDuration: 2, stayDuration: 30, fadeOutDuration: 10
            });
            player.playSound("random.levelup");
        }
    }, 20);
}

function applyTierDowngrades(player) {
    // 1. Sword Downgrade
    let swordTier = getPlayerTier(player, "bw:sword_tier", 0);
    if (swordTier > 0) swordTier = Math.max(0, swordTier - 1);
    setPlayerTier(player, "bw:sword_tier", swordTier);
    addItemWithSlotRouting(player, new ItemStack(SWORD_TIERS[swordTier] || "minecraft:wooden_sword", 1));

    // 2. Armor Downgrade & Equip
    let armorTier = getPlayerTier(player, "bw:armor_tier", 0);
    if (armorTier > 0) armorTier = Math.max(0, armorTier - 1);
    setPlayerTier(player, "bw:armor_tier", armorTier);
    const armorPrefix = ARMOR_TIERS[armorTier];
    if (armorPrefix && armorPrefix !== "none") {
        const inv = player.getComponent("minecraft:inventory")?.container;
        if (inv) {
            inv.addItem(new ItemStack(`minecraft:${armorPrefix}_boots`, 1));
            inv.addItem(new ItemStack(`minecraft:${armorPrefix}_leggings`, 1));
            inv.addItem(new ItemStack(`minecraft:${armorPrefix}_chestplate`, 1));
            inv.addItem(new ItemStack(`minecraft:${armorPrefix}_helmet`, 1));
        }
    }

    // 3. Progressive Pickaxe Downgrade & Equip
    // Tier 1 (Wooden) is default respawn item (Free). Tier 4->3, Tier 3->2, Tier 2->1.
    let pickTier = getPlayerTier(player, "bw:pickaxe_tier", 0);
    if (pickTier > 1) {
        pickTier = pickTier - 1;
    } else {
        pickTier = 1; // Default to Tier 1 on respawn
    }
    setPlayerTier(player, "bw:pickaxe_tier", pickTier);
    const pickCfg = TOOL_TIER_CONFIG.pickaxe[pickTier];
    if (pickCfg && pickCfg.typeId) {
        addItemWithSlotRouting(player, createEnchantedTool(pickCfg.typeId, pickCfg.efficiency));
    }

    // 4. Progressive Axe Downgrade & Equip (if player previously bought axes)
    let axeTier = getPlayerTier(player, "bw:axe_tier", 0);
    if (axeTier > 1) {
        axeTier = axeTier - 1;
        setPlayerTier(player, "bw:axe_tier", axeTier);
        const axeCfg = TOOL_TIER_CONFIG.axe[axeTier];
        if (axeCfg && axeCfg.typeId) {
            addItemWithSlotRouting(player, createEnchantedTool(axeCfg.typeId, axeCfg.efficiency));
        }
    }
}

function handleFinalKill(player, teamId, killer = null) {
    eliminatedPlayers.add(player.id);
    const tConfig = CONFIG.TEAMS[teamId] || { name: teamId, colorCode: "§f" };
    const kName = killer ? killer.name : "the void";

    try {
        player.setGameMode(GameMode.spectator);
        const inv = player.getComponent("minecraft:inventory")?.container;
        if (inv) {
            inv.setItem(0, new ItemStack("minecraft:compass", 1));
        }
    } catch (e) {}

    player.onScreenDisplay.setTitle(t("player_eliminated_title"), {
        subtitle: t("player_eliminated_subtitle"),
        fadeInDuration: 5, stayDuration: 50, fadeOutDuration: 10
    });
    player.playSound("mob.wither.death");
    player.sendMessage("§b[Spectator] Right-click the Compass to teleport to living players.");
    checkWinCondition();
}

export function checkWinCondition() {
    if (getGameState() !== GAME_STATES.PLAYING) return;

    const aliveTeams = new Set();
    for (const player of world.getAllPlayers()) {
        const teamId = getPlayerTeam(player);
        if (teamId && (teamBeds[teamId] || !eliminatedPlayers.has(player.id))) {
            aliveTeams.add(teamId);
        }
    }

    if (aliveTeams.size === 1) {
        endMatchWithWinner(Array.from(aliveTeams)[0]);
    }
}

export function restoreTeamBeds() {
    const config = getMapConfig();
    const bedBlockMap = {
        red: "minecraft:red_bed",
        blue: "minecraft:blue_bed",
        green: "minecraft:lime_bed",
        yellow: "minecraft:yellow_bed"
    };

    for (const [teamId, tData] of Object.entries(config.teams || {})) {
        if (!tData?.bed) continue;
        try {
            const dim = world.getDimension(tData.bed.dimension || "overworld");
            const bx = Math.floor(tData.bed.x);
            const by = Math.floor(tData.bed.y);
            const bz = Math.floor(tData.bed.z);
            const block = dim.getBlock({ x: bx, y: by, z: bz });
            if (block) {
                const bedType = bedBlockMap[teamId] || "minecraft:red_bed";
                try {
                    block.setType(bedType);
                } catch (e) {
                    try { block.setType("minecraft:bed"); } catch (e2) {}
                }
            }
        } catch (e) {}
    }
}

export function rollbackArena(onComplete = null) {
    if (rollbackIntervalId !== null) {
        system.clearRun(rollbackIntervalId);
        rollbackIntervalId = null;
    }

    const blocksList = Array.from(placedBlocks.values());
    resetTracking();

    // 1. Physically restore all team beds in the world
    restoreTeamBeds();

    // 2. Remove all placed blocks
    for (const data of blocksList) {
        try {
            const dim = world.getDimension(data.dimId || "overworld");
            const block = dim.getBlock({ x: data.x, y: data.y, z: data.z });
            if (block && !block.isAir) {
                block.setType("minecraft:air");
            }
        } catch (e) {}
    }

    if (typeof onComplete === "function") onComplete();
}

export function cleanupArena() {
    const dimIds = ["overworld", "nether", "the_end"];
    for (const dimId of dimIds) {
        try {
            const dim = world.getDimension(dimId);
            for (const item of dim.getEntities({ type: "minecraft:item" })) {
                try { item.remove(); } catch (e) {}
            }
            for (const arrow of dim.getEntities({ type: "minecraft:arrow" })) {
                try { arrow.remove(); } catch (e) {}
            }
        } catch (e) {}
    }

    const players = Array.from(world.getAllPlayers());
    for (const player of players) {
        try {
            clearPlayerFull(player, GameMode.adventure);
            player.addEffect("instant_health", 20, { amplifier: 255, showParticles: false });
            player.addEffect("saturation", 20, { amplifier: 255, showParticles: false });
        } catch (e) {}
    }

    const config = getMapConfig();

    // Clear team base chests / vaults
    for (const [, tData] of Object.entries(config.teams || {})) {
        if (tData?.chest) {
            try {
                const dim = world.getDimension(tData.chest.dimension || "overworld");
                const b = dim.getBlock({ x: tData.chest.x, y: tData.chest.y, z: tData.chest.z });
                const inv = b?.getComponent("minecraft:inventory")?.container;
                if (inv) inv.clearAll();
            } catch (e) {}
        }
    }

    if (config.lobby) {
        const dim = world.getDimension(config.lobby.dimension || "overworld");
        for (const player of players) {
            try {
                player.teleport({ x: config.lobby.x, y: config.lobby.y, z: config.lobby.z }, { dimension: dim });
            } catch (e) {}
        }
    }
}

// Backward compatibility exports
export const initCombat = initArena;
export const initRollback = () => {};
