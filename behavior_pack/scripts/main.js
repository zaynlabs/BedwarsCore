import { world, system, ItemStack } from "@minecraft/server";
import { CONFIG, getPlayerLifetimeStats, getMatchStats, exportMapConfig, importMapConfig, getMapConfig } from "./storage.js";
import { initSetupWand, openMainMenu } from "./setupWand.js";
import { startMatchCountdown, stopMatch, openTeamChooserMenu, openLobbyHubMenu, openStatsProfileMenu, giveLobbyItems, giveLobbyItemsToAll, getGameState, GAME_STATES } from "./gameState.js";
import { openShopMenu, initUpgrades, openUpgradesMenu, resetUpgrades } from "./shop.js";
import { initCustomItems, clearAllTraps } from "./customItems.js";
import { initArena, rollbackArena, cleanupArena } from "./combat.js";
import { openSpawnerUpgradeMenu } from "./generators.js";
import { runDiagnostics, runSelfTestSuite, buildDevArena } from "./diagnostics.js";
import { t, setLanguage, openLanguageMenu } from "./i18n.js";

/**
 * Bedwars Core - Main Entry Point
 */
console.warn("[Bedwars] Initializing Bedwars Core Script Module...");

system.run(() => {
    console.warn("[Bedwars] Bedwars Core successfully loaded and ready.");
    giveLobbyItemsToAll();
});

// Periodic lobby item check for newly joined or spawned lobby players
system.runInterval(() => {
    if (getGameState() === GAME_STATES.LOBBY || getGameState() === GAME_STATES.COUNTDOWN) {
        giveLobbyItemsToAll();
    }
}, 40);

// Initialize sub-modules
initSetupWand();
initUpgrades();
initCustomItems();
initArena();

// Lobby Hub Star & Team Chooser Item Listener
world.afterEvents.itemUse.subscribe((event) => {
    const { source, itemStack } = event;
    if (!source || !itemStack) return;
    if (getGameState() === GAME_STATES.LOBBY || getGameState() === GAME_STATES.COUNTDOWN) {
        if (itemStack.typeId === CONFIG.LOBBY_HUB_ID) {
            system.run(() => openLobbyHubMenu(source));
        } else if (itemStack.typeId.endsWith("_wool") || itemStack.typeId === "minecraft:compass") {
            system.run(() => openTeamChooserMenu(source));
        }
    }
});

// Give Lobby Hub Star and display friendly welcome on player join / spawn
world.afterEvents.playerSpawn.subscribe((event) => {
    const { player, initialSpawn } = event;
    if (!player) return;

    if (getGameState() === GAME_STATES.LOBBY || getGameState() === GAME_STATES.COUNTDOWN) {
        system.run(() => {
            giveLobbyItems(player);

            if (initialSpawn) {
                // Friendly title & sound
                try {
                    player.onScreenDisplay.setTitle(t("welcome_title"), {
                        subtitle: t("welcome_subtitle", player.name),
                        fadeInDuration: 10,
                        stayDuration: 60,
                        fadeOutDuration: 20
                    });
                    player.playSound("random.orb");
                } catch (e) {}

                // Plain, warm chat welcome
                player.sendMessage(t("welcome_chat", player.name));
            }
        });
    }
});

// NPC & Spawner Entity Interactions (Shopkeeper, Upgrades & Floating Text)
world.afterEvents.playerInteractWithEntity.subscribe((event) => {
    const { player, target } = event;
    if (!player || !target) return;

    if (target.typeId === CONFIG.SHOPKEEPER_ID) {
        system.run(() => openShopMenu(player));
    } else if (target.typeId === CONFIG.UPGRADES_NPC_ID) {
        system.run(() => openUpgradesMenu(player));
    } else if (target.typeId === CONFIG.FLOATING_TEXT_ID && target.hasTag("bw_spawner_text")) {
        const config = getMapConfig ? getMapConfig() : {};
        const pPos = target.location;
        // Check if close to a public spawner
        for (const gen of config.generators || []) {
            if (Math.hypot(gen.x - pPos.x, gen.z - pPos.z) < 3.0) {
                system.run(() => openSpawnerUpgradeMenu(player, gen.type));
                return;
            }
        }
    }
});

// Spawner Block Interactions (Right-click Diamond Block, Emerald Block, or Team Forge)
world.afterEvents.playerInteractWithBlock.subscribe((event) => {
    const { player, block, itemStack } = event;
    if (!player || !block) return;
    if (getGameState() !== GAME_STATES.PLAYING) return;
    // Don't trigger if holding the admin setup wand
    if (itemStack && itemStack.typeId === CONFIG.SETUP_WAND_ID) return;

    const bType = block.typeId;
    const bPos = block.location;
    const config = getMapConfig ? getMapConfig() : {};

    // 1. Direct block type match
    if (bType === "minecraft:diamond_block") {
        system.run(() => openSpawnerUpgradeMenu(player, CONFIG.GENERATOR_TYPES.DIAMOND));
        return;
    } else if (bType === "minecraft:emerald_block") {
        system.run(() => openSpawnerUpgradeMenu(player, CONFIG.GENERATOR_TYPES.EMERALD));
        return;
    }

    // 2. Proximity to Public Spawners (within 3.0 blocks of spawner anchor)
    for (const gen of config.generators || []) {
        const distSq = (gen.x - bPos.x) ** 2 + (gen.y - bPos.y) ** 2 + (gen.z - bPos.z) ** 2;
        if (distSq <= 9.0) {
            system.run(() => openSpawnerUpgradeMenu(player, gen.type));
            return;
        }
    }

    // 3. Proximity to Team Island Forge (Iron Block / Gold Block / Island pad)
    for (const [tKey, tData] of Object.entries(config.teams || {})) {
        if (tData?.generator) {
            const g = tData.generator;
            const distSq = (g.x - bPos.x) ** 2 + (g.y - bPos.y) ** 2 + (g.z - bPos.z) ** 2;
            if (distSq <= 9.0) {
                system.run(() => openSpawnerUpgradeMenu(player, CONFIG.GENERATOR_TYPES.TEAM, tKey));
                return;
            }
        }
    }
});

// Script Event Command Receiver (/scriptevent bw:...)
system.afterEvents.scriptEventReceive.subscribe((event) => {
    if (!event.id.startsWith("bw:")) return;

    const command = event.id.substring(3).toLowerCase();
    const sourcePlayer = event.sourceEntity;
    const msg = (event.message || "").trim().toLowerCase();

    switch (command) {
        case "help":
            if (sourcePlayer?.typeId === "minecraft:player") {
                sourcePlayer.sendMessage(
                    "§e=== Bedwars Commands ===\n" +
                    "§b/scriptevent bw:help §7- Help menu\n" +
                    "§b/scriptevent bw:hub §7- Open Lobby Hub\n" +
                    "§b/scriptevent bw:team §7- Choose team\n" +
                    "§b/scriptevent bw:stats §7- View your stats profile\n" +
                    "§b/scriptevent bw:setup §7- Admin setup\n" +
                    "§b/scriptevent bw:export_map §7- Export arena JSON\n" +
                    "§b/scriptevent bw:import_map <json> §7- Import arena JSON\n" +
                    "§b/scriptevent bw:lang [de|en] §7- Language\n" +
                    "§b/scriptevent bw:givewand §7- Setup Wand\n" +
                    "§b/scriptevent bw:shop §7- Item Shop\n" +
                    "§b/scriptevent bw:upgrades §7- Team Upgrades\n" +
                    "§b/scriptevent bw:start §7- Start match\n" +
                    "§b/scriptevent bw:stop §7- Stop match\n" +
                    "§b/scriptevent bw:rollback §7- Rollback arena\n" +
                    "§b/scriptevent bw:cleanup §7- Clean ground items"
                );
            }
            break;

        case "hub":
            if (sourcePlayer?.typeId === "minecraft:player") {
                system.run(() => openLobbyHubMenu(sourcePlayer));
            }
            break;

        case "team":
        case "teams":
            if (sourcePlayer?.typeId === "minecraft:player") {
                system.run(() => openTeamChooserMenu(sourcePlayer));
            }
            break;

        case "stats":
        case "profile":
            if (sourcePlayer?.typeId === "minecraft:player") {
                system.run(() => openStatsProfileMenu(sourcePlayer));
            }
            break;

        case "lang":
        case "language":
            if (msg === "de" || msg === "german" || msg === "deutsch") {
                setLanguage("de");
                sourcePlayer?.sendMessage?.(t("lang_changed"));
            } else if (msg === "en" || msg === "english") {
                setLanguage("en");
                sourcePlayer?.sendMessage?.(t("lang_changed"));
            } else if (sourcePlayer?.typeId === "minecraft:player") {
                system.run(() => openLanguageMenu(sourcePlayer));
            }
            break;

        case "setup":
            if (sourcePlayer?.typeId === "minecraft:player") system.run(() => openMainMenu(sourcePlayer));
            break;

        case "shop":
            if (sourcePlayer?.typeId === "minecraft:player") system.run(() => openShopMenu(sourcePlayer));
            break;

        case "upgrades":
            if (sourcePlayer?.typeId === "minecraft:player") system.run(() => openUpgradesMenu(sourcePlayer));
            break;

        case "givewand":
            if (sourcePlayer?.typeId === "minecraft:player") {
                const inv = sourcePlayer.getComponent("minecraft:inventory")?.container;
                if (inv) {
                    inv.addItem(new ItemStack(CONFIG.SETUP_WAND_ID, 1));
                    sourcePlayer.sendMessage("§a[Bedwars] You received the Bedwars Setup Wand.");
                    sourcePlayer.playSound("random.pop");
                }
            }
            break;

        case "start":
            resetUpgrades();
            clearAllTraps();
            startMatchCountdown(10);
            break;

        case "stop":
            resetUpgrades();
            clearAllTraps();
            stopMatch();
            break;

        case "rollback":
            rollbackArena();
            sourcePlayer?.sendMessage?.("§a[Bedwars] Manual arena rollback executed.");
            break;

        case "cleanup":
            cleanupArena();
            sourcePlayer?.sendMessage?.("§a[Bedwars] Manual arena cleanup executed.");
            break;

        case "export_map":
        case "export": {
            const json = exportMapConfig();
            console.warn(`[Bedwars Export JSON] ${json}`);
            if (sourcePlayer?.typeId === "minecraft:player") {
                sourcePlayer.sendMessage("§6§l[Bedwars Export] §r§eArena JSON schema generated:");
                sourcePlayer.sendMessage(`§f${json}`);
                sourcePlayer.sendMessage("§7(Also logged to Script Watchdog console)");
                sourcePlayer.playSound("random.orb");
            }
            break;
        }

        case "import_map":
        case "import": {
            const rawMsg = event.message || "";
            if (!rawMsg || rawMsg.trim().length === 0) {
                sourcePlayer?.sendMessage?.("§c[Bedwars Import] Usage: /scriptevent bw:import_map <json_string>");
                return;
            }
            const res = importMapConfig(rawMsg);
            if (res.success) {
                console.warn(`[Bedwars Import] Map imported successfully.`);
                if (sourcePlayer?.typeId === "minecraft:player") {
                    sourcePlayer.sendMessage("§a§l[Bedwars Import] §r§aArena map schema imported successfully!");
                    sourcePlayer.sendMessage(`§7• Teams configured: §f${Object.keys(res.config.teams).length} §7| Public spawners: §f${res.config.generators.length}`);
                    sourcePlayer.playSound("random.levelup");
                }
            } else {
                sourcePlayer?.sendMessage?.(`§c[Bedwars Import] Failed: ${res.error}`);
            }
            break;
        }

        case "diag":
        case "diagnostics":
            runDiagnostics(sourcePlayer?.typeId === "minecraft:player" ? sourcePlayer : null);
            break;

        case "test":
        case "selftest":
            runSelfTestSuite(sourcePlayer?.typeId === "minecraft:player" ? sourcePlayer : null);
            break;

        case "dev_arena":
        case "devarena":
            if (sourcePlayer?.typeId === "minecraft:player") {
                buildDevArena(sourcePlayer);
            }
            break;
    }
});
