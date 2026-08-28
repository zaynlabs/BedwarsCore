import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData, MessageFormData } from "@minecraft/server-ui";
import { CONFIG } from "./storage.js";
import * as storage from "./storage.js";
import { spawnParticleBeam, formatCoords } from "./utils.js";
import { t, openLanguageMenu } from "./i18n.js";
import { openHostSettingsMenu, startMatchCountdown, stopMatch, getGameState } from "./gameState.js";
import { rollbackArena, cleanupArena } from "./combat.js";
import { runDiagnostics, runSelfTestSuite, buildDevArena } from "./diagnostics.js";

/**
 * Bedwars Setup Wand & Admin Configuration Service
 */

let lastBlockInteractTick = 0;

export function initSetupWand() {
    // Listen for air item use (opens Main Setup Menu)
    world.afterEvents.itemUse.subscribe((event) => {
        if (!event.itemStack || event.itemStack.typeId !== CONFIG.SETUP_WAND_ID) return;
        const player = event.source;
        
        // If a block interaction occurred in the same or previous tick, skip the air click
        const currentTick = system.currentTick;
        if (currentTick - lastBlockInteractTick <= 2) return;

        system.run(() => openMainMenu(player));
    });

    // Listen for block interaction with wand (opens Quick Register Block Menu)
    world.afterEvents.playerInteractWithBlock.subscribe((event) => {
        if (!event.itemStack || event.itemStack.typeId !== CONFIG.SETUP_WAND_ID) return;
        lastBlockInteractTick = system.currentTick;
        const player = event.player;
        const block = event.block;
        system.run(() => openBlockQuickMenu(player, block));
    });
}

/**
 * Main Setup Menu - Streamlined 5-Category UX
 */
export function openMainMenu(player) {
    const config = storage.getMapConfig();
    const readyTeams = Object.keys(CONFIG.TEAMS).filter(k => config.teams[k]?.bed && config.teams[k]?.spawn).length;
    const hasLobby = !!config.lobby;
    const publicGens = config.generators?.length || 0;

    const form = new ActionFormData()
        .title("§6§l✦ MASTER ADMIN & CONFIG ✦")
        .body(`§7Status: §f${readyTeams}/4 Teams Ready §7| Lobby: ${hasLobby ? "§a✔" : "§c✖"} §7| Spawners: §e${publicGens}\n\n§eSelect an admin category:`)
        .button("§6§l1. 🔍 Auto-Scan Tools\n§7Scan team islands & public spawners", "textures/items/amethyst_shard")
        .button("§b§l2. 📍 Manual Base & Points\n§7Set lobby, team points & spawners", "textures/items/compass_item")
        .button("§e§l3. ⚙ Host Game Rules & Modifiers\n§7Presets, speeds, items blacklist", "textures/items/comparator")
        .button("§a§l4. 🎮 Match & Arena Controls\n§7Start, stop, rollback & cleanup", "textures/items/emerald")
        .button("§d§l5. 🧪 Diagnostics & Dev Arena\n§7Health checks, self-tests, sky arena", "textures/items/nether_star")
        .button("§f§l6. 📊 Status & Manage Spawners\n§7View summary & remove spawners", "textures/items/book_normal")
        .button("§3§l7. 💾 Import / Export Schema\n§7Backup or share arena JSON", "textures/items/paper")
        .button("§c§l8. 🌐 Language & Map Reset\n§7Configure settings or wipe data", "textures/items/barrier")
        .button("§5§l🪄 Give Setup Wand Item\n§7Quick 1-click block clicking tool", "textures/items/blaze_rod");

    form.show(player).then((response) => {
        if (response.canceled) return;

        switch (response.selection) {
            case 0: openAutoScanSubMenu(player); break;
            case 1: openManualPointsSubMenu(player); break;
            case 2: openHostSettingsMenu(player); break;
            case 3: openMatchControlsSubMenu(player); break;
            case 4: openDiagnosticsSubMenu(player); break;
            case 5: openStatusManageSubMenu(player); break;
            case 6: openImportExportSubMenu(player); break;
            case 7: openSettingsResetSubMenu(player); break;
            case 8:
                giveSetupWand(player);
                player.sendMessage("§a[Bedwars] You received the Bedwars Setup Wand!");
                player.playSound("random.pop");
                break;
        }
    });
}

export function giveSetupWand(player) {
    if (!player?.isValid) return;
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (inv) {
        inv.addItem(new ItemStack(CONFIG.SETUP_WAND_ID, 1));
    }
}

/**
 * Match & Arena Controls Sub-Menu
 */
function openMatchControlsSubMenu(player) {
    const state = getGameState ? getGameState() : "UNKNOWN";
    const form = new ActionFormData()
        .title("§6§l🎮 Match & Arena Controls")
        .body(`§7Current Match State: §e§l${state}\n\n§7Select an action to execute:`)
        .button("§a§l▶ Start Match Countdown\n§7Launch 10s countdown & begin", "textures/items/emerald")
        .button("§c§l⏹ Stop Match / Cancel\n§7End match & return all to lobby", "textures/items/barrier")
        .button("§b§l🔄 Instant Arena Rollback\n§7Restore placed blocks & beds", "textures/items/clock_item")
        .button("§e§l🧹 Clean Dropped Items\n§7Remove loose items & reset invs", "textures/items/feather")
        .button("§7« Back to Main Menu", "textures/ui/arrow_left");

    form.show(player).then((res) => {
        if (res.canceled || res.selection === 4) { openMainMenu(player); return; }
        if (res.selection === 0) {
            startMatchCountdown(10);
            player.playSound("random.levelup");
        } else if (res.selection === 1) {
            stopMatch();
            player.playSound("random.break");
        } else if (res.selection === 2) {
            rollbackArena();
            player.sendMessage("§a[Bedwars] Arena rollback executed! Blocks & beds restored.");
            player.playSound("random.levelup");
        } else if (res.selection === 3) {
            cleanupArena();
            player.sendMessage("§a[Bedwars] Arena cleaned! Loose items removed.");
            player.playSound("random.orb");
        }
    });
}

/**
 * Diagnostics & Testing Sub-Menu
 */
function openDiagnosticsSubMenu(player) {
    const form = new ActionFormData()
        .title("§d§l🧪 Diagnostics & Dev Tools")
        .body("§7Run automated health checks or generate test environments:")
        .button("§a§l📊 Arena Health Diagnostics\n§7Check spawners, teams, beds & entities", "textures/items/book_normal")
        .button("§b§l🧪 Run 8-Point Self-Tests\n§7Verify math, rules, rollback & storage", "textures/items/comparator")
        .button("§6§l☁ Generate 4-Team Sky Arena\n§71-click procedural dev test arena", "textures/items/bed_red")
        .button("§7« Back to Main Menu", "textures/ui/arrow_left");

    form.show(player).then((res) => {
        if (res.canceled || res.selection === 3) { openMainMenu(player); return; }
        if (res.selection === 0) runDiagnostics(player);
        else if (res.selection === 1) runSelfTestSuite(player);
        else if (res.selection === 2) buildDevArena(player);
    });
}

/**
 * 1. Auto-Scan Sub-Menu
 */
function openAutoScanSubMenu(player) {
    const pos = player.location;
    const dim = player.dimension;

    const form = new ActionFormData()
        .title("§6§l🔍 Auto-Scan Tools")
        .body("§7Choose what you want to auto-detect at your current location:")
        .button("§6§lAuto-Scan Team Island\n§7Detects bed, spawn, gen & NPCs", "textures/items/amethyst_shard")
        .button("§b§lAuto-Scan Public Spawners\n§7Finds nearby Diamond & Emerald blocks", "textures/items/emerald")
        .button("§7« Back to Main Menu", "textures/ui/arrow_left");

    form.show(player).then((res) => {
        if (res.canceled || res.selection === 2) {
            openMainMenu(player);
            return;
        }
        if (res.selection === 0) startIslandScan(player, pos, dim);
        else if (res.selection === 1) startPublicSpawnersScan(player, pos, dim);
    });
}

/**
 * 2. Manual Points & Bases Sub-Menu
 */
function openManualPointsSubMenu(player) {
    const pos = player.location;
    const dim = player.dimension.id;

    const form = new ActionFormData()
        .title("§b§l📍 Manual Base & Points")
        .body("§7Stand at the desired location and choose an action:")
        .button("§eSet Main Lobby Spawn\n§7Current player position", "textures/items/compass_item")
        .button("§bTeam Bases Configuration\n§7Red, Blue, Green, Yellow", "textures/items/bed_red")
        .button("§bAdd Diamond Spawner\n§7Current player position", "textures/items/diamond")
        .button("§aAdd Emerald Spawner\n§7Current player position", "textures/items/emerald")
        .button("§7« Back to Main Menu", "textures/ui/arrow_left");

    form.show(player).then((res) => {
        if (res.canceled || res.selection === 4) {
            openMainMenu(player);
            return;
        }
        if (res.selection === 0) {
            storage.setLobbySpawn(pos, dim);
            player.sendMessage(`§a[Bedwars] Main Lobby set to §e${Math.floor(pos.x)}, ${Math.floor(pos.y)}, ${Math.floor(pos.z)}`);
            player.playSound("random.levelup");
            openManualPointsSubMenu(player);
        } else if (res.selection === 1) {
            openTeamSelectMenu(player);
        } else if (res.selection === 2) {
            storage.addGenerator(CONFIG.GENERATOR_TYPES.DIAMOND, pos, dim);
            player.sendMessage(`§b[Bedwars] Diamond Spawner registered at §e${Math.floor(pos.x)}, ${Math.floor(pos.y)}, ${Math.floor(pos.z)}`);
            player.playSound("random.orb");
            openManualPointsSubMenu(player);
        } else if (res.selection === 3) {
            storage.addGenerator(CONFIG.GENERATOR_TYPES.EMERALD, pos, dim);
            player.sendMessage(`§a[Bedwars] Emerald Spawner registered at §e${Math.floor(pos.x)}, ${Math.floor(pos.y)}, ${Math.floor(pos.z)}`);
            player.playSound("random.orb");
            openManualPointsSubMenu(player);
        }
    });
}

/**
 * 3. Status & Manage Spawners Sub-Menu
 */
function openStatusManageSubMenu(player) {
    const form = new ActionFormData()
        .title("§a§l📊 Status & Spawners")
        .body("§7Review map configuration health or remove existing spawners:")
        .button("§fMap Configuration Summary\n§7Check all bases & points status", "textures/items/book_normal")
        .button("§6Manage Spawners & Generators\n§7View, inspect & remove spawners", "textures/items/clock_item")
        .button("§7« Back to Main Menu", "textures/ui/arrow_left");

    form.show(player).then((res) => {
        if (res.canceled || res.selection === 2) {
            openMainMenu(player);
            return;
        }
        if (res.selection === 0) openMapSummaryMenu(player);
        else if (res.selection === 1) openManageSpawnersMenu(player);
    });
}

/**
 * 4. Import / Export Sub-Menu
 */
function openImportExportSubMenu(player) {
    const form = new ActionFormData()
        .title("§e§l💾 Import / Export Schema")
        .body("§7Share your arena setup with friends or load a pre-built JSON configuration:")
        .button("§eExport Arena JSON Schema\n§7Outputs config to chat & console", "textures/items/paper")
        .button("§aImport Arena JSON Schema\n§7Paste JSON string into modal", "textures/items/book_writable")
        .button("§7« Back to Main Menu", "textures/ui/arrow_left");

    form.show(player).then((res) => {
        if (res.canceled || res.selection === 2) {
            openMainMenu(player);
            return;
        }
        if (res.selection === 0) {
            const exportStr = storage.exportMapConfig();
            console.warn(`[Bedwars Export JSON] ${exportStr}`);
            player.sendMessage("§6§l[Bedwars Export] §r§eArena JSON schema generated:");
            player.sendMessage(`§f${exportStr}`);
            player.sendMessage("§7(Also logged to Script Watchdog console)");
            player.playSound("random.orb");
        } else if (res.selection === 1) {
            openImportJsonModal(player);
        }
    });
}

/**
 * 5. Settings & Reset Sub-Menu
 */
function openSettingsResetSubMenu(player) {
    const form = new ActionFormData()
        .title("§d§l⚙ Settings & Reset")
        .body("§7Adjust language or completely reset arena points:")
        .button("§dLanguage / Sprache\n§7Switch English / Deutsch", "textures/items/paper")
        .button("§cReset Map Configuration\n§7Wipe all saved coords & bases", "textures/items/barrier")
        .button("§7« Back to Main Menu", "textures/ui/arrow_left");

    form.show(player).then((res) => {
        if (res.canceled || res.selection === 2) {
            openMainMenu(player);
            return;
        }
        if (res.selection === 0) openLanguageMenu(player);
        else if (res.selection === 1) openResetConfirmMenu(player);
    });
}

export function openImportJsonModal(player) {
    new ModalFormData()
        .title("§a§lImport Arena Schema JSON")
        .textField("Paste Arena JSON string:", "{\"lobby\":{...},\"teams\":{...}}")
        .show(player)
        .then((res) => {
            if (res.canceled || !res.formValues || !res.formValues[0]) return;
            const input = res.formValues[0].trim();
            const result = storage.importMapConfig(input);
            if (result.success) {
                player.sendMessage("§a§l[Bedwars Import] §r§aArena map schema imported successfully!");
                player.sendMessage(`§7• Teams configured: §f${Object.keys(result.config.teams).length} §7| Public spawners: §f${result.config.generators.length}`);
                player.playSound("random.levelup");
            } else {
                player.sendMessage(`§c[Bedwars Import] Failed: ${result.error}`);
                player.playSound("note.bass");
            }
        });
}

/**
 * Auto-Scan Island Trigger
 */
export function startIslandScan(player, centerPos, dimension) {
    player.sendMessage("§e[Bedwars Scanner] §7Scanning island within 15 blocks of your location...");
    player.playSound("random.pop");

    const scanResults = scanIslandBlocks(dimension, centerPos);
    
    if (scanResults.bedBlocks.length === 0) {
        player.sendMessage("§c[Bedwars Scanner] §lNo bed found! §r§7Please place a team colored bed on this island and scan again.");
        player.playSound("random.break");
        return;
    }

    const bedInfo = resolveBedAndTeam(scanResults.bedBlocks, dimension, scanResults.woolBlocks);
    if (!bedInfo) {
        player.sendMessage("§c[Bedwars Scanner] §lCould not determine team color from the bed! §r§7Use Red, Blue, Green, or Yellow bed.");
        player.playSound("random.break");
        return;
    }

    const t = CONFIG.TEAMS[bedInfo.teamId] || { name: bedInfo.teamId, colorCode: "§f" };
    player.sendMessage(`§a[Bedwars Scanner] §7Detected Bed: ${t.colorCode}§lTeam ${t.name} §r§7at §e${bedInfo.location.x}, ${bedInfo.location.y}, ${bedInfo.location.z}`);

    // Resolve Generator & Spawn points
    const islandData = resolveIslandPoints(scanResults, bedInfo, centerPos, dimension.id);
    player.sendMessage(`§a[Bedwars Scanner] §7Resolved Spawn Pad: §e${islandData.spawn.x}, ${islandData.spawn.y}, ${islandData.spawn.z}`);
    player.sendMessage(`§a[Bedwars Scanner] §7Resolved Generator: §e${islandData.generator.x}, ${islandData.generator.y}, ${islandData.generator.z}`);

    // Save directly to Dynamic Properties World Database
    const saved = storage.saveScannedIsland(islandData);
    if (saved) {
        // Auto-Spawn or update the Shopkeeper and Upgrades NPCs on the island
        spawnOrUpdateNPC(player, CONFIG.SHOPKEEPER_ID, islandData.shop, `${t.colorCode}§lTeam ${t.name} Shopkeeper`);
        spawnOrUpdateNPC(player, CONFIG.UPGRADES_NPC_ID, islandData.upgrades, `${t.colorCode}§lTeam ${t.name} Upgrades`);

        // Visual Particle Beams
        spawnScannerVisuals(dimension, islandData);
        player.playSound("random.levelup");

        // Formatted Banner Confirmation
        player.sendMessage("§a========================================");
        player.sendMessage(`§a§l[✓] Team ${t.name} Island Registered! §r§7(Bed, Spawn, Gen, Chest, Shop & Upgrades)`);
        player.sendMessage(`§7• ${t.colorCode}Bed: §e${islandData.bed.x}, ${islandData.bed.y}, ${islandData.bed.z}`);
        player.sendMessage(`§7• ${t.colorCode}Spawn: §e${Math.floor(islandData.spawn.x)}, ${Math.floor(islandData.spawn.y)}, ${Math.floor(islandData.spawn.z)}`);
        player.sendMessage(`§7• ${t.colorCode}Generator: §e${islandData.generator.x}, ${islandData.generator.y}, ${islandData.generator.z}`);
        if (islandData.chest) player.sendMessage(`§7• ${t.colorCode}Team Chest: §e${islandData.chest.x}, ${islandData.chest.y}, ${islandData.chest.z}`);
        player.sendMessage(`§7• ${t.colorCode}NPCs: §aAuto-Placed Shopkeeper & Upgrades`);
        player.sendMessage("§a========================================");
    } else {
        player.sendMessage(`§c[Bedwars Scanner] Failed to persist island data to world storage.`);
        player.playSound("random.break");
    }
}

/**
 * Auto-Scan for Middle / Public Spawners (Diamond & Emerald Blocks)
 */
export function startPublicSpawnersScan(player, centerPos, dimension) {
    player.sendMessage("§b[Bedwars Scanner] §7Scanning for Diamond & Emerald blocks within 20 blocks...");
    player.playSound("random.pop");

    const scanResults = scanIslandBlocks(dimension, centerPos);
    const publicGens = scanResults.publicSpawners || [];

    if (publicGens.length === 0) {
        player.sendMessage("§c[Bedwars Scanner] §lNo Diamond or Emerald blocks found! §r§7Place Diamond or Emerald blocks on the spawner pads and scan again.");
        player.playSound("random.break");
        return;
    }

    let addedCount = 0;
    const config = storage.getMapConfig();
    const existing = config.generators || [];

    for (const gen of publicGens) {
        // Check if already registered near this spot (within 2 blocks)
        const alreadyExists = existing.some(e => e.type === gen.type && Math.hypot(e.x - gen.location.x, e.y - (gen.location.y + 1), e.z - gen.location.z) < 2.5);
        if (!alreadyExists) {
            storage.addGenerator(gen.type, {
                x: gen.location.x,
                y: gen.location.y + 1,
                z: gen.location.z
            }, dimension.id);
            addedCount++;
            const pType = gen.type === "diamond" ? "minecraft:villager_happy" : "minecraft:sparkler_particle";
            spawnParticleBeam(dimension, pType, { x: gen.location.x, y: gen.location.y + 1, z: gen.location.z }, 3.0);
        }
    }

    if (addedCount > 0) {
        player.sendMessage("§a========================================");
        player.sendMessage(`§a§l[✓] Auto-Registered ${addedCount} Public Spawner(s)!`);
        for (const gen of publicGens) {
            const color = gen.type === "diamond" ? "§b" : "§a";
            player.sendMessage(`§7• ${color}${gen.type.toUpperCase()} Spawner §7at §e${gen.location.x}, ${gen.location.y + 1}, ${gen.location.z}`);
        }
        player.sendMessage("§a========================================");
        player.playSound("random.levelup");
    } else {
        player.sendMessage(`§e[Bedwars Scanner] Found ${publicGens.length} spawner block(s), but they are already registered.`);
        player.playSound("random.orb");
    }
}

/**
 * Spawn Particle Beams over scanned island coordinates
 */
export function spawnScannerVisuals(dimension, islandData) {
    if (islandData.bed) spawnParticleBeam(dimension, "minecraft:villager_happy", islandData.bed);
    if (islandData.spawn) spawnParticleBeam(dimension, "minecraft:endrod", islandData.spawn, 3.0);
    if (islandData.generator) spawnParticleBeam(dimension, "minecraft:sparkler_particle", islandData.generator);
    if (islandData.chest) spawnParticleBeam(dimension, "minecraft:totem_particle", islandData.chest);
}

/**
 * Resolve Island Generator and Spawn points
 */
export function resolveIslandPoints(scanResults, bedInfo, centerPos, dimensionId) {
    const cx = Math.floor(centerPos.x);
    const cy = Math.floor(centerPos.y);
    const cz = Math.floor(centerPos.z);

    // 1. Resolve Generator Point
    let generatorPos = null;
    if (scanResults.generatorBlocks && scanResults.generatorBlocks.length > 0) {
        generatorPos = {
            x: scanResults.generatorBlocks[0].location.x,
            y: scanResults.generatorBlocks[0].location.y + 1, // Drop 1 block above marker
            z: scanResults.generatorBlocks[0].location.z,
            dimension: dimensionId
        };
    } else {
        // Fallback generator point 3 blocks away from bed or center
        generatorPos = {
            x: cx + 2,
            y: cy,
            z: cz + 2,
            dimension: dimensionId
        };
    }

    // 2. Resolve Player Spawn Pad (closest valid standing surface to admin)
    let spawnPos = null;
    if (scanResults.potentialSpawns && scanResults.potentialSpawns.length > 0) {
        // Sort by distance to admin
        const sortedSpawns = [...scanResults.potentialSpawns].sort((a, b) => a.distance - b.distance);
        const best = sortedSpawns[0];
        spawnPos = {
            x: best.location.x + 0.5,
            y: best.location.y,
            z: best.location.z + 0.5,
            dimension: dimensionId
        };
    } else {
        spawnPos = {
            x: cx + 0.5,
            y: cy,
            z: cz + 0.5,
            dimension: dimensionId
        };
    }

    // 3. Auto-Calculate Shopkeeper and Upgrades NPC Positions (Offset left & right of spawn)
    const shopPos = {
        x: Math.floor(spawnPos.x) + 2.5,
        y: Math.floor(spawnPos.y),
        z: Math.floor(spawnPos.z) + 0.5,
        dimension: dimensionId
    };

    const upgradesPos = {
        x: Math.floor(spawnPos.x) - 1.5,
        y: Math.floor(spawnPos.y),
        z: Math.floor(spawnPos.z) + 0.5,
        dimension: dimensionId
    };

    // 4. Resolve Team Chest Point
    let chestPos = null;
    if (scanResults.chestBlocks && scanResults.chestBlocks.length > 0) {
        chestPos = {
            x: scanResults.chestBlocks[0].location.x,
            y: scanResults.chestBlocks[0].location.y,
            z: scanResults.chestBlocks[0].location.z,
            dimension: dimensionId
        };
    }

    return {
        teamId: bedInfo.teamId,
        bed: {
            x: bedInfo.location.x,
            y: bedInfo.location.y,
            z: bedInfo.location.z,
            dimension: dimensionId
        },
        spawn: spawnPos,
        generator: generatorPos,
        chest: chestPos,
        shop: shopPos,
        upgrades: upgradesPos,
        dimension: dimensionId
    };
}

/**
 * Extract Team Color ID from Bed or Wool block
 * Supports modern Bedrock format (minecraft:lime_bed, minecraft:green_bed, etc.)
 * as well as legacy block states (minecraft:bed with permutation colors).
 */
export function extractTeamColorFromBed(block) {
    if (!block) return null;
    const typeId = (typeof block === "string" ? block : block.typeId || "").toLowerCase();
    
    // Check direct color name in typeId
    if (typeId.includes("red")) return "red";
    if (typeId.includes("blue") || typeId.includes("light_blue") || typeId.includes("cyan")) return "blue";
    if (typeId.includes("lime") || typeId.includes("green")) return "green";
    if (typeId.includes("yellow") || typeId.includes("orange") || typeId.includes("gold")) return "yellow";

    // Check block permutations (Bedrock legacy bed block states)
    if (typeof block !== "string" && typeof block.permutation?.getState === "function") {
        try {
            const colorState = String(block.permutation.getState("color") || "").toLowerCase();
            if (colorState.includes("red")) return "red";
            if (colorState.includes("blue") || colorState.includes("light_blue") || colorState.includes("cyan")) return "blue";
            if (colorState.includes("lime") || colorState.includes("green")) return "green";
            if (colorState.includes("yellow") || colorState.includes("orange")) return "yellow";
        } catch (e) {}
    }

    return null;
}

/**
 * Resolve Primary Bed and Team
 */
export function resolveBedAndTeam(bedBlocks, dimension, woolBlocks = []) {
    if (bedBlocks && bedBlocks.length > 0) {
        for (const b of bedBlocks) {
            const teamId = extractTeamColorFromBed(b.block || b.typeId);
            if (teamId) {
                return {
                    teamId: teamId,
                    location: b.location,
                    typeId: b.typeId,
                    dimension: b.dimension
                };
            }
        }
    }

    // Fallback: If bed color was generic (e.g. white bed or ambiguous), check island wool blocks
    if (woolBlocks && woolBlocks.length > 0) {
        for (const w of woolBlocks) {
            const teamId = extractTeamColorFromBed(w.block || w.typeId);
            if (teamId && bedBlocks && bedBlocks.length > 0) {
                return {
                    teamId: teamId,
                    location: bedBlocks[0].location,
                    typeId: bedBlocks[0].typeId,
                    dimension: bedBlocks[0].dimension
                };
            }
        }
    }

    return null;
}

/**
 * 20-Block Radius Coordinate Iterator & Classifier
 */
export function scanIslandBlocks(dimension, centerPos) {
    const cx = Math.floor(centerPos.x);
    const cy = Math.floor(centerPos.y);
    const cz = Math.floor(centerPos.z);

    const bedBlocks = [];
    const woolBlocks = [];
    const generatorBlocks = [];
    const chestBlocks = [];
    const publicSpawners = [];
    const potentialSpawns = [];
    let scannedCount = 0;

    for (let dx = -20; dx <= 20; dx++) {
        for (let dy = -10; dy <= 10; dy++) {
            for (let dz = -20; dz <= 20; dz++) {
                const targetPos = { x: cx + dx, y: cy + dy, z: cz + dz };
                scannedCount++;

                try {
                    const block = dimension.getBlock(targetPos);
                    if (!block || block.isAir || block.isLiquid) continue;

                    const typeId = block.typeId;

                    // 1. Bed Detection (typeId contains "bed")
                    if (typeId.includes("bed")) {
                        bedBlocks.push({
                            block: block,
                            typeId: typeId,
                            location: { x: targetPos.x, y: targetPos.y, z: targetPos.z },
                            dimension: dimension.id
                        });
                    }

                    // 2. Wool Detection (as team color hint)
                    if (typeId.includes("wool") || typeId.includes("concrete") || typeId.includes("terracotta")) {
                        woolBlocks.push({
                            block: block,
                            typeId: typeId,
                            location: { x: targetPos.x, y: targetPos.y, z: targetPos.z }
                        });
                    }

                    // 3. Generator Markers (Iron Block / Gold Block for team gens)
                    if (typeId === "minecraft:iron_block" || typeId === "minecraft:gold_block") {
                        generatorBlocks.push({
                            typeId: typeId,
                            location: { x: targetPos.x, y: targetPos.y, z: targetPos.z },
                            dimension: dimension.id
                        });
                    }

                    // 3b. Team Chest Detection (Chests, Trapped Chests, Barrels)
                    if (typeId === "minecraft:chest" || typeId === "minecraft:trapped_chest" || typeId === "minecraft:barrel") {
                        if (!bedBlocks.some(b => b.location.x === targetPos.x && b.location.z === targetPos.z)) {
                            chestBlocks.push({
                                typeId: typeId,
                                location: { x: targetPos.x, y: targetPos.y, z: targetPos.z },
                                dimension: dimension.id
                            });
                        }
                    }

                    // 4. Public Spawner Markers (Diamond Block / Emerald Block)
                    if (typeId === "minecraft:diamond_block") {
                        publicSpawners.push({
                            type: CONFIG.GENERATOR_TYPES.DIAMOND,
                            typeId: typeId,
                            location: { x: targetPos.x, y: targetPos.y, z: targetPos.z },
                            dimension: dimension.id
                        });
                    } else if (typeId === "minecraft:emerald_block") {
                        publicSpawners.push({
                            type: CONFIG.GENERATOR_TYPES.EMERALD,
                            typeId: typeId,
                            location: { x: targetPos.x, y: targetPos.y, z: targetPos.z },
                            dimension: dimension.id
                        });
                    }

                    // 5. Potential Spawn Surface (solid block with 2 air blocks above)
                    try {
                        const above1 = dimension.getBlock({ x: targetPos.x, y: targetPos.y + 1, z: targetPos.z });
                        const above2 = dimension.getBlock({ x: targetPos.x, y: targetPos.y + 2, z: targetPos.z });
                        if (above1 && above1.isAir && above2 && above2.isAir) {
                            potentialSpawns.push({
                                location: { x: targetPos.x, y: targetPos.y + 1, z: targetPos.z },
                                distance: Math.hypot(dx, dy, dz)
                            });
                        }
                    } catch (e) {}
                } catch (e) {}
            }
        }
    }

    return {
        bedBlocks,
        woolBlocks,
        generatorBlocks,
        chestBlocks,
        publicSpawners,
        potentialSpawns,
        scannedCount
    };
}

/**
 * Team Selection Menu
 */
function openTeamSelectMenu(player) {
    const form = new ActionFormData()
        .title("§lSelect Team")
        .body("§7Choose a team to configure its base locations:");

    const teamKeys = Object.keys(CONFIG.TEAMS);
    for (const key of teamKeys) {
        const t = CONFIG.TEAMS[key];
        form.button(`${t.colorCode}§lTeam ${t.name}\n§8Configure points`, `textures/items/bed_${key}`);
    }
    form.button("§7« Back to Main Menu");

    form.show(player).then((response) => {
        if (response.canceled || response.selection === teamKeys.length) {
            openMainMenu(player);
            return;
        }
        const selectedTeam = teamKeys[response.selection];
        openTeamConfigMenu(player, selectedTeam);
    });
}

/**
 * Team Specific Configuration Menu
 */
function openTeamConfigMenu(player, teamId) {
    const t = CONFIG.TEAMS[teamId];
    const config = storage.getMapConfig();
    const teamData = config.teams[teamId] || {};
    const fmt = (pt) => pt ? `§a(${pt.x}, ${pt.y}, ${pt.z})` : "§cNot Set";

    const options = [
        { label: `§eSet Player Spawn\n§8${fmt(teamData.spawn)}`, icon: "textures/items/iron_boots", action: (pos, dim) => { storage.setTeamPoint(teamId, "spawn", pos, dim); player.sendMessage(`${t.colorCode}[Bedwars] Team ${t.name} Spawn set to §e${formatCoords(pos)}`); } },
        { label: `§cSet Team Bed Location\n§8${fmt(teamData.bed)}`, icon: `textures/items/bed_${teamId}`, action: (pos, dim) => { storage.setTeamPoint(teamId, "bed", pos, dim); player.sendMessage(`${t.colorCode}[Bedwars] Team ${t.name} Bed saved at §e${formatCoords(pos)}`); } },
        { label: `§6Set Island Generator (Iron/Gold)\n§8${fmt(teamData.generator)}`, icon: "textures/items/gold_ingot", action: (pos, dim) => { storage.setTeamPoint(teamId, "generator", pos, dim); player.sendMessage(`${t.colorCode}[Bedwars] Team ${t.name} Generator set to §e${formatCoords(pos)}`); } },
        { label: `§aSet Team Chest / Vault\n§8${fmt(teamData.chest)}`, icon: "textures/items/chest", action: (pos, dim) => { storage.setTeamPoint(teamId, "chest", pos, dim); player.sendMessage(`${t.colorCode}[Bedwars] Team ${t.name} Chest set to §e${formatCoords(pos)}`); } },
        { label: `§eSpawn/Set Shopkeeper NPC\n§8${fmt(teamData.shop)}`, icon: "textures/items/emerald", action: (pos, dim) => { storage.setTeamPoint(teamId, "shop", pos, dim); spawnOrUpdateNPC(player, CONFIG.SHOPKEEPER_ID, pos, `${t.colorCode}§l${t.name} Shopkeeper`); player.sendMessage(`${t.colorCode}[Bedwars] Team ${t.name} Shopkeeper placed!`); } },
        { label: `§bSpawn/Set Upgrades NPC\n§8${fmt(teamData.upgrades)}`, icon: "textures/items/diamond", action: (pos, dim) => { storage.setTeamPoint(teamId, "upgrades", pos, dim); spawnOrUpdateNPC(player, CONFIG.UPGRADES_NPC_ID, pos, `${t.colorCode}§l${t.name} Upgrades`); player.sendMessage(`${t.colorCode}[Bedwars] Team ${t.name} Upgrades NPC placed!`); } }
    ];

    const form = new ActionFormData()
        .title(`${t.colorCode}§lTeam ${t.name} Setup`)
        .body(`§7Configure island locations for ${t.colorCode}${t.name} Team§7.\nStand at the target spot and select an option:`);
    options.forEach(o => form.button(o.label, o.icon));
    form.button("§7« Back to Teams");

    form.show(player).then((res) => {
        if (res.canceled || res.selection === options.length) { openTeamSelectMenu(player); return; }
        options[res.selection]?.action(player.location, player.dimension.id);
        player.playSound("random.levelup");
    });
}

/**
 * Quick Block Interaction Menu (Triggered when clicking a specific block with wand)
 */
function openBlockQuickMenu(player, targetBlock) {
    const blockPos = targetBlock.location ? targetBlock.location : targetBlock;
    const blockTypeId = (targetBlock.typeId || "").toLowerCase();
    const dim = player.dimension.id;

    // Smart Recognition: Check if block directly matches a known Bedwars structure
    const detectedTeam = extractTeamColorFromBed(targetBlock);
    const isBed = blockTypeId.includes("bed");
    const isTeamGen = blockTypeId === "minecraft:iron_block" || blockTypeId === "minecraft:gold_block";
    const isDia = blockTypeId === "minecraft:diamond_block";
    const isEme = blockTypeId === "minecraft:emerald_block";
    const isChest = blockTypeId === "minecraft:chest" || blockTypeId === "minecraft:trapped_chest" || blockTypeId === "minecraft:barrel";

    let smartHeader = "";
    if (isBed && detectedTeam) {
        smartHeader = `§a§l[!] Detected: ${CONFIG.TEAMS[detectedTeam].colorCode}Team ${CONFIG.TEAMS[detectedTeam].name} Bed!\n\n`;
    } else if (isTeamGen && detectedTeam) {
        smartHeader = `§a§l[!] Detected: ${CONFIG.TEAMS[detectedTeam].colorCode}Team ${CONFIG.TEAMS[detectedTeam].name} Generator!\n\n`;
    } else if (isDia) {
        smartHeader = `§b§l[!] Detected: Diamond Spawner Block!\n\n`;
    } else if (isEme) {
        smartHeader = `§a§l[!] Detected: Emerald Spawner Block!\n\n`;
    } else if (isChest) {
        smartHeader = `§e§l[!] Detected: Chest / Vault Container!\n\n`;
    }

    const form = new ActionFormData()
        .title("§6§lQuick Register Block")
        .body(`${smartHeader}§7Selected Block: §e${blockPos.x}, ${blockPos.y}, ${blockPos.z} §7(${blockTypeId || "block"})\n§7Select an action for this location:`);

    // Priority 1-click button if smart detected
    if (isBed && detectedTeam) {
        form.button(`§a§l✔ Register as Team ${CONFIG.TEAMS[detectedTeam].name} Bed`, "textures/items/bed_red");
    } else if (isDia) {
        form.button("§b§l✔ Register Diamond Spawner", "textures/items/diamond");
    } else if (isEme) {
        form.button("§a§l✔ Register Emerald Spawner", "textures/items/emerald");
    } else if (isChest) {
        form.button("§e§l✔ Register as Team Chest / Vault", "textures/items/chest");
    }

    form.button("§eSet as Lobby Spawn", "textures/items/compass_item")
        .button("§cSet Team Bed Location", "textures/items/bed_red")
        .button("§6Set Team Island Generator", "textures/items/gold_ingot")
        .button("§aSet Team Chest / Vault", "textures/items/chest")
        .button("§bAdd Diamond Spawner", "textures/items/diamond")
        .button("§aAdd Emerald Spawner", "textures/items/emerald")
        .button("§fOpen Full Setup Menu", "textures/items/book_normal");

    form.show(player).then((response) => {
        if (response.canceled) return;

        let sel = response.selection;
        // If smart button was clicked at index 0
        if (isBed && detectedTeam) {
            if (sel === 0) {
                storage.setTeamPoint(detectedTeam, "bed", blockPos, dim);
                player.sendMessage(`${CONFIG.TEAMS[detectedTeam].colorCode}[Bedwars] Team ${CONFIG.TEAMS[detectedTeam].name} Bed saved at §e${blockPos.x}, ${blockPos.y}, ${blockPos.z}`);
                player.playSound("random.levelup");
                return;
            }
            sel--; // Offset for manual list
        } else if (isDia) {
            if (sel === 0) {
                storage.addGenerator(CONFIG.GENERATOR_TYPES.DIAMOND, { x: blockPos.x, y: blockPos.y + 1, z: blockPos.z }, dim);
                player.sendMessage(`§b[Bedwars] Diamond Spawner registered at §e${blockPos.x}, ${blockPos.y + 1}, ${blockPos.z}`);
                player.playSound("random.levelup");
                return;
            }
            sel--;
        } else if (isEme) {
            if (sel === 0) {
                storage.addGenerator(CONFIG.GENERATOR_TYPES.EMERALD, { x: blockPos.x, y: blockPos.y + 1, z: blockPos.z }, dim);
                player.sendMessage(`§a[Bedwars] Emerald Spawner registered at §e${blockPos.x}, ${blockPos.y + 1}, ${blockPos.z}`);
                player.playSound("random.levelup");
                return;
            }
            sel--;
        } else if (isChest) {
            if (sel === 0) {
                openSelectTeamForBlockPoint(player, blockPos, "chest", "Team Chest");
                return;
            }
            sel--;
        }

        switch (sel) {
            case 0:
                storage.setLobbySpawn(blockPos, dim);
                player.sendMessage(`§a[Bedwars] Lobby set to §e${blockPos.x}, ${blockPos.y + 1}, ${blockPos.z}`);
                player.playSound("random.orb");
                break;
            case 1:
                openSelectTeamForBlockPoint(player, blockPos, "bed", "Bed");
                break;
            case 2:
                openSelectTeamForBlockPoint(player, blockPos, "generator", "Island Generator");
                break;
            case 3:
                openSelectTeamForBlockPoint(player, blockPos, "chest", "Team Chest");
                break;
            case 4:
                storage.addGenerator(CONFIG.GENERATOR_TYPES.DIAMOND, { x: blockPos.x, y: blockPos.y + 1, z: blockPos.z }, dim);
                player.sendMessage(`§b[Bedwars] Diamond Spawner registered at §e${blockPos.x}, ${blockPos.y + 1}, ${blockPos.z}`);
                player.playSound("random.orb");
                break;
            case 5:
                storage.addGenerator(CONFIG.GENERATOR_TYPES.EMERALD, { x: blockPos.x, y: blockPos.y + 1, z: blockPos.z }, dim);
                player.sendMessage(`§a[Bedwars] Emerald Spawner registered at §e${blockPos.x}, ${blockPos.y + 1}, ${blockPos.z}`);
                player.playSound("random.orb");
                break;
            case 6:
                openMainMenu(player);
                break;
        }
    });
}

function openSelectTeamForBlockPoint(player, blockPos, pointType, label) {
    const form = new ActionFormData()
        .title(`§lAssign ${label}`)
        .body(`§7Choose the team for this ${label}:`);

    const teamKeys = Object.keys(CONFIG.TEAMS);
    for (const key of teamKeys) {
        const t = CONFIG.TEAMS[key];
        form.button(`${t.colorCode}Team ${t.name}`);
    }

    form.show(player).then((response) => {
        if (response.canceled) return;
        const selectedTeam = teamKeys[response.selection];
        const t = CONFIG.TEAMS[selectedTeam];
        storage.setTeamPoint(selectedTeam, pointType, blockPos, player.dimension.id);
        player.sendMessage(`${t.colorCode}[Bedwars] Team ${t.name} ${label} saved at §e${blockPos.x}, ${blockPos.y}, ${blockPos.z}`);
        player.playSound("random.orb");
    });
}

/**
 * Manage Spawners & Island Generators Menu
 */
function openManageSpawnersMenu(player) {
    const config = storage.getMapConfig();
    const publicGens = config.generators || [];
    const teamGens = [];

    for (const [teamKey, tInfo] of Object.entries(CONFIG.TEAMS)) {
        const tData = config.teams[teamKey];
        if (tData?.generator) {
            teamGens.push({
                teamKey,
                teamName: tInfo.name,
                colorCode: tInfo.colorCode,
                pos: tData.generator
            });
        }
    }

    const totalCount = publicGens.length + teamGens.length;
    const form = new ActionFormData()
        .title("§6§lManage Spawners & Generators")
        .body(`§7Total Tracked: §e${totalCount} §7(Team Gens: §f${teamGens.length}§7, Public: §f${publicGens.length}§7)\n§7Select any spawner to remove it:`);

    const actions = [];

    // 1. Team Island Generators (Iron/Gold)
    teamGens.forEach((tg) => {
        form.button(`${tg.colorCode}Team ${tg.teamName} Generator\n§8(${Math.floor(tg.pos.x)}, ${Math.floor(tg.pos.y)}, ${Math.floor(tg.pos.z)})`, "textures/items/gold_ingot");
        actions.push({
            type: "team",
            teamKey: tg.teamKey,
            label: `Team ${tg.teamName} Generator`,
            pos: tg.pos
        });
    });

    // 2. Public Diamond & Emerald Spawners
    publicGens.forEach((g, idx) => {
        const isDia = g.type === "diamond";
        const color = isDia ? "§b" : "§a";
        const icon = isDia ? "textures/items/diamond" : "textures/items/emerald";
        form.button(`${color}#${idx + 1} ${g.type.toUpperCase()} Spawner\n§8(${Math.floor(g.x)}, ${Math.floor(g.y)}, ${Math.floor(g.z)})`, icon);
        actions.push({
            type: "public",
            index: idx,
            label: `${g.type.toUpperCase()} Spawner #${idx + 1}`,
            pos: g
        });
    });

    form.button("§7« Back to Main Menu", "textures/ui/arrow_left");

    form.show(player).then((response) => {
        if (response.canceled || response.selection >= actions.length) {
            openMainMenu(player);
            return;
        }

        const action = actions[response.selection];
        if (action.type === "team") {
            const currentCfg = storage.getMapConfig();
            if (currentCfg.teams[action.teamKey]) {
                currentCfg.teams[action.teamKey].generator = null;
                storage.saveMapConfig(currentCfg);
            }
            player.sendMessage(`§c[Bedwars] Removed ${action.label}`);
            player.playSound("random.break");
            openManageSpawnersMenu(player);
        } else if (action.type === "public") {
            storage.removeGenerator(action.index);
            player.sendMessage(`§c[Bedwars] Removed ${action.label}`);
            player.playSound("random.break");
            openManageSpawnersMenu(player);
        }
    });
}

/**
 * Map Configuration Summary View
 */
function openMapSummaryMenu(player) {
    const config = storage.getMapConfig();
    let body = "§e=== Bedwars Map Status ===\n\n";

    body += config.lobby ? `§a✔ Lobby: (${config.lobby.x}, ${config.lobby.y}, ${config.lobby.z})\n` : "§c✖ Lobby: Not Set\n";

    for (const [key, t] of Object.entries(CONFIG.TEAMS)) {
        const data = config.teams[key] || {};
        body += `\n${t.colorCode}§lTeam ${t.name}:\n`;
        body += data.spawn ? `§a ✔ Spawn: (${data.spawn.x}, ${data.spawn.y}, ${data.spawn.z})\n` : `§c ✖ Spawn: Not Set\n`;
        body += data.bed ? `§a ✔ Bed: (${data.bed.x}, ${data.bed.y}, ${data.bed.z})\n` : `§c ✖ Bed: Not Set\n`;
        body += data.generator ? `§a ✔ Island Gen: (${data.generator.x}, ${data.generator.y}, ${data.generator.z})\n` : `§c ✖ Island Gen: Not Set\n`;
        body += data.shop ? `§a ✔ Shop: (${data.shop.x}, ${data.shop.y}, ${data.shop.z})\n` : `§c ✖ Shop: Not Set\n`;
        body += data.upgrades ? `§a ✔ Upgrades: (${data.upgrades.x}, ${data.upgrades.y}, ${data.upgrades.z})\n` : `§c ✖ Upgrades: Not Set\n`;
    }

    body += `\n§f§lPublic Spawners (§e${config.generators.length}§f):\n`;
    for (const g of config.generators) {
        const color = g.type === "diamond" ? "§b" : "§a";
        body += ` ${color}• ${g.type}: (${g.x}, ${g.y}, ${g.z})\n`;
    }

    const form = new ActionFormData()
        .title("§6§lMap Summary")
        .body(body)
        .button("§e« Back to Menu");

    form.show(player).then(() => {
        openMainMenu(player);
    });
}

/**
 * Confirm Reset Menu
 */
function openResetConfirmMenu(player) {
    const form = new MessageFormData()
        .title("§c§lReset Map Configuration?")
        .body("§cWarning: This will clear all saved lobby coordinates, team spawns, beds, and spawner points from world storage.\n\nAre you sure?")
        .button1("§c§lYes, Reset All")
        .button2("§aCancel");

    form.show(player).then((response) => {
        if (response.selection === 0) {
            storage.resetMapConfig();
            player.sendMessage("§c[Bedwars] All map configuration points have been cleared.");
            player.playSound("random.explode");
        } else {
            openMainMenu(player);
        }
    });
}

/**
 * Helper to spawn stationary NPC entity at player position
 */
function spawnOrUpdateNPC(player, entityId, location, nameTag) {
    try {
        const dim = player.dimension;
        const npc = dim.spawnEntity(entityId, {
            x: Math.floor(location.x) + 0.5,
            y: Math.floor(location.y),
            z: Math.floor(location.z) + 0.5
        });
        if (nameTag && npc) {
            npc.nameTag = nameTag;
        }
        return npc;
    } catch (e) {
        console.warn(`[Bedwars] Failed to spawn NPC ${entityId}: ${e}`);
        return null;
    }
}
