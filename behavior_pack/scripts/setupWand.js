import { world, system } from "@minecraft/server";
import { ActionFormData, MessageFormData, ModalFormData } from "@minecraft/server-ui";
import { CONFIG } from "./storage.js";
import * as storage from "./storage.js";
import { t, openLanguageMenu } from "./i18n.js";

/**
 * Bedwars Setup Wand & Admin Configuration Service
 */

export function initSetupWand() {
    // Listen for item use
    world.afterEvents.itemUse.subscribe((event) => {
        if (!event.itemStack || event.itemStack.typeId !== CONFIG.SETUP_WAND_ID) return;
        const player = event.source;
        system.run(() => openMainMenu(player));
    });

    // Listen for block interaction with wand
    world.afterEvents.playerInteractWithBlock.subscribe((event) => {
        if (!event.itemStack || event.itemStack.typeId !== CONFIG.SETUP_WAND_ID) return;
        const player = event.player;
        const blockPos = event.block.location;
        system.run(() => openBlockQuickMenu(player, blockPos));
    });
}

/**
 * Main Setup Menu
 */
export function openMainMenu(player) {
    const form = new ActionFormData()
        .title("§6§lBedwars Map Setup")
        .body("§7Configure your arena points, team bases, and resource generators.")
        .button("§6§l🔍 Auto-Scan Island\n§8Auto-detect bed, spawn & gen", "textures/items/amethyst_shard")
        .button("§e§lSet Lobby Spawn\n§8Current Position", "textures/items/compass_item")
        .button("§b§lTeam Bases\n§8Red, Blue, Green, Yellow", "textures/items/bed_red")
        .button("§b§lAdd Diamond Spawner\n§8Current Position", "textures/items/diamond")
        .button("§a§lAdd Emerald Spawner\n§8Current Position", "textures/items/emerald")
        .button("§6§lManage Spawners\n§8View & Remove", "textures/items/clock_item")
        .button("§f§lMap Summary\n§8Check configuration status", "textures/items/book_normal")
        .button("§e§l📥 Export Arena JSON\n§8Export config to chat/console", "textures/items/paper")
        .button("§a§l📤 Import Arena JSON\n§8Load config string", "textures/items/book_writable")
        .button("§d§l🌐 Language / Sprache\n§8English / Deutsch", "textures/items/paper")
        .button("§c§lReset Map Data\n§8Clear all saved points", "textures/items/barrier");

    form.show(player).then((response) => {
        if (response.canceled) return;

        const pos = player.location;
        const dim = player.dimension.id;

        switch (response.selection) {
            case 0: // Auto-Scan Island
                startIslandScan(player, pos, player.dimension);
                break;
            case 1: // Set Lobby Spawn
                storage.setLobbySpawn(pos, dim);
                player.sendMessage(`§a[Bedwars] Main Lobby set to §e${Math.floor(pos.x)}, ${Math.floor(pos.y)}, ${Math.floor(pos.z)}`);
                player.playSound("random.levelup");
                break;
            case 2: // Team Bases
                openTeamSelectMenu(player);
                break;
            case 3: // Add Diamond Spawner
                storage.addGenerator(CONFIG.GENERATOR_TYPES.DIAMOND, pos, dim);
                player.sendMessage(`§b[Bedwars] Diamond Spawner registered at §e${Math.floor(pos.x)}, ${Math.floor(pos.y)}, ${Math.floor(pos.z)}`);
                player.playSound("random.orb");
                break;
            case 4: // Add Emerald Spawner
                storage.addGenerator(CONFIG.GENERATOR_TYPES.EMERALD, pos, dim);
                player.sendMessage(`§a[Bedwars] Emerald Spawner registered at §e${Math.floor(pos.x)}, ${Math.floor(pos.y)}, ${Math.floor(pos.z)}`);
                player.playSound("random.orb");
                break;
            case 5: // Manage Spawners
                openManageSpawnersMenu(player);
                break;
            case 6: // Map Summary
                openMapSummaryMenu(player);
                break;
            case 7: // Export Arena JSON
                const exportStr = storage.exportMapConfig();
                console.warn(`[Bedwars Export JSON] ${exportStr}`);
                player.sendMessage("§6§l[Bedwars Export] §r§eArena JSON schema generated:");
                player.sendMessage(`§f${exportStr}`);
                player.sendMessage("§7(Also logged to Script Watchdog console)");
                player.playSound("random.orb");
                break;
            case 8: // Import Arena JSON
                openImportJsonModal(player);
                break;
            case 9: // Language Menu
                openLanguageMenu(player);
                break;
            case 10: // Reset Map Data
                openResetConfirmMenu(player);
                break;
        }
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

    const bedInfo = resolveBedAndTeam(scanResults.bedBlocks, dimension);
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
        // Visual Particle Beams
        spawnScannerVisuals(dimension, islandData);
        player.playSound("random.levelup");

        // Formatted Banner Confirmation
        player.sendMessage("§a========================================");
        player.sendMessage(`§a§l[✓] Team ${t.name} Island Registered! §r§7(1 Bed, 1 Spawn, 1 Generator)`);
        player.sendMessage(`§7• ${t.colorCode}Bed: §e${islandData.bed.x}, ${islandData.bed.y}, ${islandData.bed.z}`);
        player.sendMessage(`§7• ${t.colorCode}Spawn: §e${Math.floor(islandData.spawn.x)}, ${Math.floor(islandData.spawn.y)}, ${Math.floor(islandData.spawn.z)}`);
        player.sendMessage(`§7• ${t.colorCode}Generator: §e${islandData.generator.x}, ${islandData.generator.y}, ${islandData.generator.z}`);
        player.sendMessage("§a========================================");
    } else {
        player.sendMessage(`§c[Bedwars Scanner] Failed to persist island data to world storage.`);
        player.playSound("random.break");
    }
}

/**
 * Spawn Particle Beams over scanned island coordinates
 */
export function spawnScannerVisuals(dimension, islandData) {
    // 1. Bed Particles (Happy Villager Green Column)
    if (islandData.bed) {
        for (let dy = 0.5; dy <= 2.5; dy += 0.5) {
            try {
                dimension.spawnParticle("minecraft:villager_happy", {
                    x: islandData.bed.x + 0.5,
                    y: islandData.bed.y + dy,
                    z: islandData.bed.z + 0.5
                });
            } catch (e) {}
        }
    }

    // 2. Spawn Pad Particles (End Rod White Column)
    if (islandData.spawn) {
        for (let dy = 0.5; dy <= 3.0; dy += 0.5) {
            try {
                dimension.spawnParticle("minecraft:endrod", {
                    x: islandData.spawn.x,
                    y: islandData.spawn.y + dy,
                    z: islandData.spawn.z
                });
            } catch (e) {}
        }
    }

    // 3. Generator Particles (Sparkler Column)
    if (islandData.generator) {
        for (let dy = 0.5; dy <= 2.5; dy += 0.5) {
            try {
                dimension.spawnParticle("minecraft:sparkler_particle", {
                    x: islandData.generator.x + 0.5,
                    y: islandData.generator.y + dy,
                    z: islandData.generator.z + 0.5
                });
            } catch (e) {}
        }
    }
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
        dimension: dimensionId
    };
}

/**
 * Extract Team Color ID from Bed type ID
 */
export function extractTeamColorFromBed(typeId) {
    const lower = typeId.toLowerCase();
    for (const teamKey of Object.keys(CONFIG.TEAMS)) {
        if (lower.includes(teamKey)) {
            return teamKey;
        }
    }
    // Fallback check
    if (lower.includes("lime")) return "green";
    return null;
}

/**
 * Resolve Primary Bed and Team
 */
export function resolveBedAndTeam(bedBlocks, dimension) {
    if (!bedBlocks || bedBlocks.length === 0) return null;

    // Pick the first valid bed matching a team
    for (const b of bedBlocks) {
        const teamId = extractTeamColorFromBed(b.typeId);
        if (teamId) {
            return {
                teamId: teamId,
                location: b.location,
                typeId: b.typeId,
                dimension: b.dimension
            };
        }
    }

    return null;
}

/**
 * 15-Block Radius Coordinate Iterator & Classifier
 */
export function scanIslandBlocks(dimension, centerPos) {
    const cx = Math.floor(centerPos.x);
    const cy = Math.floor(centerPos.y);
    const cz = Math.floor(centerPos.z);

    const bedBlocks = [];
    const generatorBlocks = [];
    const potentialSpawns = [];
    let scannedCount = 0;

    for (let dx = -15; dx <= 15; dx++) {
        for (let dy = -8; dy <= 8; dy++) {
            for (let dz = -15; dz <= 15; dz++) {
                const targetPos = { x: cx + dx, y: cy + dy, z: cz + dz };
                scannedCount++;

                try {
                    const block = dimension.getBlock(targetPos);
                    if (!block || block.isAir || block.isLiquid) continue;

                    const typeId = block.typeId;

                    // 1. Bed Detection
                    if (typeId.includes("bed")) {
                        bedBlocks.push({
                            typeId: typeId,
                            location: { x: targetPos.x, y: targetPos.y, z: targetPos.z },
                            dimension: dimension.id
                        });
                    }

                    // 2. Generator Markers (Iron Block / Gold Block / Diamond Block)
                    if (typeId === "minecraft:iron_block" || typeId === "minecraft:gold_block") {
                        generatorBlocks.push({
                            typeId: typeId,
                            location: { x: targetPos.x, y: targetPos.y, z: targetPos.z },
                            dimension: dimension.id
                        });
                    }

                    // 3. Potential Spawn Surface (solid block with 2 air blocks above)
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
        generatorBlocks,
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

    const formatCoord = (pt) => pt ? `§a(${pt.x}, ${pt.y}, ${pt.z})` : "§cNot Set";

    const form = new ActionFormData()
        .title(`${t.colorCode}§lTeam ${t.name} Setup`)
        .body(`§7Configure island locations for ${t.colorCode}${t.name} Team§7.\nStand at the target spot and select an option:`)
        .button(`§eSet Player Spawn\n§8${formatCoord(teamData.spawn)}`, "textures/items/iron_boots")
        .button(`§cSet Team Bed Location\n§8${formatCoord(teamData.bed)}`, `textures/items/bed_${teamId}`)
        .button(`§6Set Island Generator (Iron/Gold)\n§8${formatCoord(teamData.generator)}`, "textures/items/gold_ingot")
        .button(`§eSpawn/Set Shopkeeper NPC\n§8${formatCoord(teamData.shop)}`, "textures/items/emerald")
        .button(`§bSpawn/Set Upgrades NPC\n§8${formatCoord(teamData.upgrades)}`, "textures/items/diamond")
        .button("§7« Back to Teams");

    form.show(player).then((response) => {
        if (response.canceled || response.selection === 5) {
            openTeamSelectMenu(player);
            return;
        }

        const pos = player.location;
        const dim = player.dimension.id;

        switch (response.selection) {
            case 0: // Spawn
                storage.setTeamPoint(teamId, "spawn", pos, dim);
                player.sendMessage(`${t.colorCode}[Bedwars] Team ${t.name} Spawn set to §e${Math.floor(pos.x)}, ${Math.floor(pos.y)}, ${Math.floor(pos.z)}`);
                player.playSound("random.orb");
                break;
            case 1: // Bed
                storage.setTeamPoint(teamId, "bed", pos, dim);
                player.sendMessage(`${t.colorCode}[Bedwars] Team ${t.name} Bed position saved at §e${Math.floor(pos.x)}, ${Math.floor(pos.y)}, ${Math.floor(pos.z)}`);
                player.playSound("random.orb");
                break;
            case 2: // Generator
                storage.setTeamPoint(teamId, "generator", pos, dim);
                player.sendMessage(`${t.colorCode}[Bedwars] Team ${t.name} Island Generator set to §e${Math.floor(pos.x)}, ${Math.floor(pos.y)}, ${Math.floor(pos.z)}`);
                player.playSound("random.orb");
                break;
            case 3: // Shop NPC
                storage.setTeamPoint(teamId, "shop", pos, dim);
                spawnOrUpdateNPC(player, CONFIG.SHOPKEEPER_ID, pos, `${t.colorCode}§l${t.name} Shopkeeper`);
                player.sendMessage(`${t.colorCode}[Bedwars] Team ${t.name} Shopkeeper placed!`);
                player.playSound("random.levelup");
                break;
            case 4: // Upgrades NPC
                storage.setTeamPoint(teamId, "upgrades", pos, dim);
                spawnOrUpdateNPC(player, CONFIG.UPGRADES_NPC_ID, pos, `${t.colorCode}§l${t.name} Upgrades`);
                player.sendMessage(`${t.colorCode}[Bedwars] Team ${t.name} Upgrades NPC placed!`);
                player.playSound("random.levelup");
                break;
        }
    });
}

/**
 * Quick Block Interaction Menu (Triggered when clicking a specific block with wand)
 */
function openBlockQuickMenu(player, blockPos) {
    const form = new ActionFormData()
        .title("§6§lQuick Register Block")
        .body(`§7Selected Block: §e${blockPos.x}, ${blockPos.y}, ${blockPos.z}\n§7What would you like to assign to this block?`)
        .button("§eSet as Lobby Spawn")
        .button("§cSet Team Bed Location")
        .button("§6Set Team Island Generator")
        .button("§bAdd Diamond Spawner")
        .button("§aAdd Emerald Spawner")
        .button("§fOpen Full Setup Menu");

    form.show(player).then((response) => {
        if (response.canceled) return;
        const dim = player.dimension.id;

        switch (response.selection) {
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
                storage.addGenerator(CONFIG.GENERATOR_TYPES.DIAMOND, { x: blockPos.x, y: blockPos.y + 1, z: blockPos.z }, dim);
                player.sendMessage(`§b[Bedwars] Diamond Spawner registered at §e${blockPos.x}, ${blockPos.y + 1}, ${blockPos.z}`);
                player.playSound("random.orb");
                break;
            case 4:
                storage.addGenerator(CONFIG.GENERATOR_TYPES.EMERALD, { x: blockPos.x, y: blockPos.y + 1, z: blockPos.z }, dim);
                player.sendMessage(`§a[Bedwars] Emerald Spawner registered at §e${blockPos.x}, ${blockPos.y + 1}, ${blockPos.z}`);
                player.playSound("random.orb");
                break;
            case 5:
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
 * Manage Spawners Menu
 */
function openManageSpawnersMenu(player) {
    const config = storage.getMapConfig();
    const gens = config.generators || [];

    const form = new ActionFormData()
        .title("§6§lManage Spawners")
        .body(`§7Total Spawners: §e${gens.length}\n§7Select a spawner to remove it:`);

    for (let i = 0; i < gens.length; i++) {
        const g = gens[i];
        const color = g.type === "diamond" ? "§b" : "§a";
        const icon = g.type === "diamond" ? "textures/items/diamond" : "textures/items/emerald";
        form.button(`${color}#${i + 1} ${g.type.toUpperCase()}\n§8(${g.x}, ${g.y}, ${g.z})`, icon);
    }
    form.button("§7« Back to Main Menu");

    form.show(player).then((response) => {
        if (response.canceled || response.selection === gens.length) {
            openMainMenu(player);
            return;
        }

        const selectedIndex = response.selection;
        const g = gens[selectedIndex];
        storage.removeGenerator(selectedIndex);
        player.sendMessage(`§c[Bedwars] Removed ${g.type} spawner at (${g.x}, ${g.y}, ${g.z})`);
        player.playSound("random.break");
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
            storage.clearAllConfig();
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
