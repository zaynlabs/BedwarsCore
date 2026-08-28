import { world, system, GameMode, ItemStack } from "@minecraft/server";
import { CONFIG, getMapConfig, savePlayerSession, getPlayerSession, clearPlayerSession, commitPlayerLifetimeStats, recordMatchStat, resetMatchStats, getPlayerLifetimeStats, getMatchStats, getGameRules, saveGameRules, resetGameRules, DEFAULT_GAME_RULES } from "./storage.js";
import * as storage from "./storage.js";
import { startGenerators, stopGenerators } from "./generators.js";
import { initBeds, rollbackArena, cleanupArena, resetTracking, isTeamBedIntact, handlePlayerRespawn } from "./combat.js";
import { t, openLanguageMenu } from "./i18n.js";
import { openMainMenu } from "./setupWand.js";

import { ActionFormData, ModalFormData } from "@minecraft/server-ui";

/**
 * Bedwars Game State Manager
 */
export const GAME_STATES = {
    LOBBY: "LOBBY",
    COUNTDOWN: "COUNTDOWN",
    PLAYING: "PLAYING",
    ENDING: "ENDING"
};

let currentGameState = GAME_STATES.LOBBY;
let countdownRunId = null;
let activeCountdownSeconds = 10;

export const getGameState = () => currentGameState;
export function setGameState(newState) {
    currentGameState = newState;
    console.warn(`[Bedwars] Game State: ${newState}`);
}

export function getPlayerTeam(player) {
    for (const tag of player.getTags()) {
        if (tag.startsWith("team:")) return tag.substring(5);
    }
    return null;
}

export function clearPlayerTeam(player) {
    for (const tag of player.getTags()) {
        if (tag.startsWith("team:")) player.removeTag(tag);
    }
}

export function getTeamCounts() {
    const counts = {};
    for (const key of Object.keys(CONFIG.TEAMS)) counts[key] = 0;
    for (const player of world.getAllPlayers()) {
        const team = getPlayerTeam(player);
        if (team && team in counts) counts[team]++;
    }
    return counts;
}

export function getBedwarsRank(wins, finalKills, bedsBroken) {
    const score = (wins * 10) + (finalKills * 3) + (bedsBroken * 2);
    if (score >= 500) return { title: "§d§l[LEGEND]", tier: "Legendary" };
    if (score >= 250) return { title: "§5§l[MASTER]", tier: "Master" };
    if (score >= 120) return { title: "§6§l[DIAMOND]", tier: "Diamond" };
    if (score >= 60) return { title: "§e§l[GOLD]", tier: "Gold" };
    if (score >= 20) return { title: "§f§l[IRON]", tier: "Iron" };
    return { title: "§7[RECRUIT]", tier: "Recruit" };
}

export const isPlayerAdmin = (p) => {
    try { if (p.isOp && p.isOp()) return true; } catch (e) {}
    return p.hasTag("admin") || p.hasTag("op");
};

/**
 * Lobby Hub Star UI (ActionFormData)
 */
export function openLobbyHubMenu(player) {
    if (currentGameState !== GAME_STATES.LOBBY && currentGameState !== GAME_STATES.COUNTDOWN) {
        player.sendMessage("§c[Bedwars] The Lobby Hub Star is only usable in the lobby!");
        return;
    }

    const currentTeam = getPlayerTeam(player);
    const teamInfo = currentTeam ? CONFIG.TEAMS[currentTeam] : null;
    const teamLabel = teamInfo ? `${teamInfo.colorCode}Team ${teamInfo.name}` : "§7None (Auto-Select)";
    const admin = isPlayerAdmin(player);

    const form = new ActionFormData()
        .title(t("hub_title"))
        .body(`${t("hub_body")}\n\n§7• Current Team: ${teamLabel}\n§7• State: §e${currentGameState}`)
        .button(t("hub_btn_teams"), "textures/items/bed_red")
        .button(t("hub_btn_stats"), "textures/items/nether_star")
        .button(t("hub_btn_cosmetics"), "textures/items/amethyst_shard")
        .button(t("hub_btn_lang"), "textures/items/book_writable")
        .button("§c§l✦ MASTER ADMIN & CONFIG ✦\n§7Full arena setup, host rules, dev tools", "textures/items/blaze_rod")
        .button("§6§l⚙ HOST GAME SETTINGS\n§7Presets, speeds, items & rules", "textures/items/comparator")
        .button(t("hub_btn_close"), "textures/ui/cancel");

    form.show(player).then((res) => {
        if (res.canceled) return;
        if (res.selection === 0) openTeamChooserMenu(player, true);
        else if (res.selection === 1) openStatsProfileMenu(player, true);
        else if (res.selection === 2) openCosmeticsMenu(player, true);
        else if (res.selection === 3) openLanguageMenu(player);
        else if (res.selection === 4) openMainMenu(player);
        else if (res.selection === 5) openHostSettingsMenu(player);
    });
}

/**
 * Host Game Settings Category Menu (Operators Only)
 */
export function openHostSettingsMenu(player) {
    const rules = storage.getGameRules ? storage.getGameRules() : {};
    const speed = rules.generatorSpeed || 1.0;
    const presetName = (rules.preset || "Normal").toUpperCase();

    new ActionFormData()
        .title("§6§l✦ HOST GAME SETTINGS ✦")
        .body(`§7Configure match rules and modifiers.\n\n§eCurrent Preset: §a§l${presetName}\n§f• Spawner Speed: §a${speed}x §7| Respawn: §e${rules.respawnSeconds || 5}s\n§f• Teammate Share: §b${rules.teammateSharing ? "ON" : "OFF"} §7| No Hunger: §a${rules.noHunger ? "ON" : "OFF"}`)
        .button("§a§l1. ⚡ Match Presets\n§7Normal, Rush, Hardcore, Chaos", "textures/items/emerald")
        .button("§e§l2. 🪙 Economy & Spawners\n§7Generator speeds, caps & coin sharing", "textures/items/gold_ingot")
        .button("§c§l3. ⚔ Combat, Health & Hunger\n§7Max health, fall damage & void rules", "textures/items/iron_sword")
        .button("§d§l4. 🛍 Shop Items Blacklist\n§7Enable/disable Wands, Pearls, Towers", "textures/items/blaze_rod")
        .button("§6§l5. ⏳ Match Timers & Sudden Death\n§7Auto-bed break, Dragon phase", "textures/items/clock_item")
        .button("§b§l6. 🎨 Audio & Kill Sounds\n§7Select chime on kill & alerts", "textures/items/record_cat")
        .button("§c§lReset to Default Rules\n§7Restore standard Bedwars settings", "textures/items/barrier")
        .button("§7« Back to Lobby Hub", "textures/ui/arrow_left")
        .show(player).then((res) => {
            if (res.canceled || res.selection === 7) {
                openLobbyHubMenu(player);
                return;
            }
            switch (res.selection) {
                case 0: openPresetsMenu(player); break;
                case 1: openEconomySettingsMenu(player); break;
                case 2: openCombatSettingsMenu(player); break;
                case 3: openShopItemsFilterMenu(player); break;
                case 4: openTimersSettingsMenu(player); break;
                case 5: openAudioSettingsMenu(player); break;
                case 6:
                    storage.resetGameRules();
                    player.sendMessage("§a[Bedwars] Game rules reset to standard default.");
                    player.playSound("random.levelup");
                    openHostSettingsMenu(player);
                    break;
            }
        });
}

/**
 * 1. 1-Click Game Presets Menu
 */
function openPresetsMenu(player) {
    new ActionFormData()
        .title("§a§l⚡ Match Presets")
        .body("§7Pick a 1-click preset to instantly reconfigure all rules:")
        .button("§a§lClassic Mode (Default)\n§71.0x Gens, 5s Respawn, Standard Rules", "textures/items/bed_red")
        .button("§e§lRush Mode\n§72.0x Gens, 3s Respawn, Fast Action", "textures/items/feather")
        .button("§c§lHardcore Mode\n§70.8x Gens, 8s Respawn, No Item Share", "textures/items/iron_sword")
        .button("§d§lChaos Mode\n§73.0x Gens, No Fall Damage, Fast Respawn", "textures/items/fireball")
        .button("§7« Back to Settings", "textures/ui/arrow_left")
        .show(player).then((res) => {
            if (res.canceled || res.selection === 4) {
                openHostSettingsMenu(player);
                return;
            }
            const current = storage.getGameRules();
            if (res.selection === 0) {
                storage.saveGameRules({ ...storage.DEFAULT_GAME_RULES, preset: "normal" });
                player.sendMessage("§a[Bedwars] Applied Classic Mode preset.");
            } else if (res.selection === 1) {
                storage.saveGameRules({ ...current, preset: "rush", generatorSpeed: 2.0, respawnSeconds: 3, countdownSeconds: 5, teammateSharing: true, noHunger: true });
                player.sendMessage("§e[Bedwars] Applied Rush Mode preset (2.0x Generators, 3s Respawn)!");
            } else if (res.selection === 2) {
                storage.saveGameRules({ ...current, preset: "hardcore", generatorSpeed: 0.8, respawnSeconds: 8, teammateSharing: false, noHunger: false, fallDamage: true });
                player.sendMessage("§c[Bedwars] Applied Hardcore Mode preset (0.8x Generators, 8s Respawn, No Sharing)!");
            } else if (res.selection === 3) {
                storage.saveGameRules({ ...current, preset: "chaos", generatorSpeed: 3.0, respawnSeconds: 2, fallDamage: false, noHunger: true, killRewardMultiplier: 2.0 });
                player.sendMessage("§d[Bedwars] Applied Chaos Mode preset (3.0x Generators, 2s Respawn, No Fall Damage)!");
            }
            player.playSound("random.levelup");
            openHostSettingsMenu(player);
        });
}

/**
 * 2. Economy & Spawner Speeds Form
 */
function openEconomySettingsMenu(player) {
    const rules = storage.getGameRules();
    const speedLabels = ["0.5x (Slow)", "1.0x (Normal)", "1.5x (Fast)", "2.0x (Hyper)", "3.0x (Chaos)"];
    const speedVals = [0.5, 1.0, 1.5, 2.0, 3.0];
    const capLabels = ["32 Items", "64 Items (Default)", "128 Items", "Unlimited (999)"];
    const capVals = [32, 64, 128, 999];
    const rewardLabels = ["1.0x (Standard)", "1.5x (Bonus)", "2.0x (Double Loot)"];
    const rewardVals = [1.0, 1.5, 2.0];

    const curSpeed = Math.max(0, speedVals.indexOf(rules.generatorSpeed));
    const curCap = Math.max(0, capVals.indexOf(rules.generatorItemCap));
    const curRew = Math.max(0, rewardVals.indexOf(rules.killRewardMultiplier));

    new ModalFormData()
        .title("§e§l🪙 Economy & Spawners")
        .dropdown("Generator Speed Multiplier", speedLabels, { defaultValueIndex: curSpeed })
        .dropdown("Max Dropped Items on Generator Pad", capLabels, { defaultValueIndex: curCap })
        .dropdown("Kill Currency Loot Multiplier", rewardLabels, { defaultValueIndex: curRew })
        .toggle("Teammate Item Sharing (Duplicate coins on gen)", { defaultValue: rules.teammateSharing ?? true })
        .show(player).then((res) => {
            if (res.canceled || !res.formValues) { openHostSettingsMenu(player); return; }
            const [sIdx, cIdx, rIdx, share] = res.formValues;
            rules.generatorSpeed = speedVals[sIdx];
            rules.generatorItemCap = capVals[cIdx];
            rules.killRewardMultiplier = rewardVals[rIdx];
            rules.teammateSharing = share;
            storage.saveGameRules(rules);
            player.sendMessage("§a[Bedwars] Economy & generator settings saved!");
            player.playSound("random.orb");
            openHostSettingsMenu(player);
        });
}

/**
 * 3. Combat, Health & Movement Rules
 */
function openCombatSettingsMenu(player) {
    const rules = storage.getGameRules();
    const healthLabels = ["20 HP (10 Hearts - Standard)", "30 HP (15 Hearts)", "40 HP (20 Hearts - Tank)"];
    const healthVals = [20, 30, 40];
    const curH = Math.max(0, healthVals.indexOf(rules.maxHealth));

    new ModalFormData()
        .title("§c§l⚔ Combat & Health Rules")
        .dropdown("Player Max Health", healthLabels, { defaultValueIndex: curH })
        .toggle("Infinite Food / No Hunger", { defaultValue: rules.noHunger ?? true })
        .toggle("Fall Damage Active", { defaultValue: rules.fallDamage ?? true })
        .slider("Respawn Countdown Delay (Seconds)", 1, 10, { valueStep: 1, defaultValue: rules.respawnSeconds || 5 })
        .slider("Respawn Invulnerability Shield (Seconds)", 0, 8, { valueStep: 1, defaultValue: rules.respawnProtectionSeconds || 3 })
        .toggle("Void Rescue Protection (Guardian Feather)", { defaultValue: rules.guardianFeatherEnabled ?? true })
        .show(player).then((res) => {
            if (res.canceled || !res.formValues) { openHostSettingsMenu(player); return; }
            const [hIdx, noHunger, fall, respawn, shield, feather] = res.formValues;
            rules.maxHealth = healthVals[hIdx];
            rules.noHunger = noHunger;
            rules.fallDamage = fall;
            rules.respawnSeconds = Math.round(respawn);
            rules.respawnProtectionSeconds = Math.round(shield);
            rules.guardianFeatherEnabled = feather;
            storage.saveGameRules(rules);
            player.sendMessage("§a[Bedwars] Combat & health rules saved!");
            player.playSound("random.orb");
            openHostSettingsMenu(player);
        });
}

/**
 * 4. Shop Items Blacklist Form
 */
function openShopItemsFilterMenu(player) {
    const rules = storage.getGameRules();
    new ModalFormData()
        .title("§d§l🛍 Shop Items Toggles")
        .toggle("Bridge Wand (Instant Bridge)", { defaultValue: rules.bridgeWand ?? true })
        .toggle("Wind Pearl (Knockback Teleport)", { defaultValue: rules.windPearl ?? true })
        .toggle("Pop-up Tower (Instant Fort)", { defaultValue: rules.popupTower ?? true })
        .toggle("Pocket Wall (3x3 Barrier)", { defaultValue: rules.pocketWall ?? true })
        .toggle("Fireballs & TNT", { defaultValue: rules.fireball ?? true })
        .toggle("Base Security Traps", { defaultValue: rules.trapsEnabled ?? true })
        .toggle("Bow & Arrows", { defaultValue: rules.bowEnabled ?? true })
        .show(player).then((res) => {
            if (res.canceled || !res.formValues) { openHostSettingsMenu(player); return; }
            const [wand, pearl, tower, wall, explosive, traps, bow] = res.formValues;
            rules.bridgeWand = wand;
            rules.windPearl = pearl;
            rules.popupTower = tower;
            rules.pocketWall = wall;
            rules.fireball = explosive;
            rules.tnt = explosive;
            rules.trapsEnabled = traps;
            rules.bowEnabled = bow;
            storage.saveGameRules(rules);
            player.sendMessage("§a[Bedwars] Shop items availability updated!");
            player.playSound("random.orb");
            openHostSettingsMenu(player);
        });
}

/**
 * 5. Timers & Sudden Death
 */
function openTimersSettingsMenu(player) {
    const rules = storage.getGameRules();
    const bedBreakLabels = ["Off (Beds never break automatically)", "After 15 Minutes", "After 20 Minutes", "After 25 Minutes"];
    const bedBreakVals = [0, 15, 20, 25];
    const curB = Math.max(0, bedBreakVals.indexOf(rules.autoBedBreakMinutes || 0));

    new ModalFormData()
        .title("§6§l⏳ Match Timers & Sudden Death")
        .slider("Lobby Match Start Countdown (Seconds)", 5, 30, { valueStep: 1, defaultValue: rules.countdownSeconds || 10 })
        .slider("Diamond Tier II Upgrade (Minutes)", 2, 10, { valueStep: 1, defaultValue: rules.diamondUpgradeMinutes || 5 })
        .slider("Emerald Tier II Upgrade (Minutes)", 4, 15, { valueStep: 1, defaultValue: rules.emeraldUpgradeMinutes || 10 })
        .dropdown("Sudden Death: Auto-Break All Beds", bedBreakLabels, { defaultValueIndex: curB })
        .show(player).then((res) => {
            if (res.canceled || !res.formValues) { openHostSettingsMenu(player); return; }
            const [countdown, diaMin, emeMin, bedIdx] = res.formValues;
            rules.countdownSeconds = Math.round(countdown);
            rules.diamondUpgradeMinutes = Math.round(diaMin);
            rules.emeraldUpgradeMinutes = Math.round(emeMin);
            rules.autoBedBreakMinutes = bedBreakVals[bedIdx];
            storage.saveGameRules(rules);
            player.sendMessage("§a[Bedwars] Match timers and sudden death updated!");
            player.playSound("random.orb");
            openHostSettingsMenu(player);
        });
}

/**
 * 6. Audio & Kill Sound
 */
function openAudioSettingsMenu(player) {
    const rules = storage.getGameRules();
    const sounds = ["random.levelup", "random.totem", "mob.villager.idle", "random.anvil_land", "ambient.weather.thunder"];
    const soundLabels = ["Level Up Chime (Default)", "Totem of Undying Pop", "Villager Hmmm", "Anvil Crash", "Thunder Clap"];
    const curS = Math.max(0, sounds.indexOf(rules.killSound || "random.levelup"));

    new ModalFormData()
        .title("§b§l🎨 Audio & Kill Sound")
        .dropdown("Attributed Kill Sound Effect", soundLabels, { defaultValueIndex: curS })
        .toggle("Friendly Fire (Hit Teammates)", { defaultValue: rules.friendlyFire || false })
        .show(player).then((res) => {
            if (res.canceled || !res.formValues) { openHostSettingsMenu(player); return; }
            const [sIdx, ff] = res.formValues;
            rules.killSound = sounds[sIdx];
            rules.friendlyFire = ff;
            storage.saveGameRules(rules);
            player.playSound(rules.killSound);
            player.sendMessage("§a[Bedwars] Sound and audio preferences saved!");
            openHostSettingsMenu(player);
        });
}

/**
 * Lifetime Stats Profile UI (ActionFormData)
 */
export function openStatsProfileMenu(player, fromHub = false) {
    const life = getPlayerLifetimeStats(player);
    const match = getMatchStats(player.id);
    const rank = getBedwarsRank(life.wins || 0, life.finalKills || 0, life.bedsBroken || 0);

    const totalKills = life.kills || 0;
    const totalDeaths = life.deaths || 0;
    const kdRatio = totalDeaths > 0 ? (totalKills / totalDeaths).toFixed(2) : totalKills.toFixed(2);

    const totalFinals = life.finalKills || 0;
    const gamesPlayed = life.gamesPlayed || 0;
    const winRate = gamesPlayed > 0 ? Math.round(((life.wins || 0) / gamesPlayed) * 100) : 0;

    const currentStreak = life.winStreak || 0;
    const bestStreak = life.bestWinStreak || 0;

    const profileBody =
        `§e=== §l${player.name} §r§e===\n` +
        `§7Rank: ${rank.title} §7(${rank.tier})\n\n` +
        `§6§l🏆 LIFETIME OVERVIEW\n` +
        `§f• Wins: §6§l${life.wins || 0} §r§7(Win Rate: §a${winRate}%§7)\n` +
        `§f• Win Streak: §e§l${currentStreak} §r§7(Best: §6${bestStreak}§7)\n` +
        `§f• Games Played: §f${gamesPlayed}\n\n` +
        `§c§l⚔ COMBAT RECORD\n` +
        `§f• Final Kills: §b§l${totalFinals}\n` +
        `§f• Regular Kills: §a${totalKills}\n` +
        `§f• Total Deaths: §c${totalDeaths}\n` +
        `§f• K/D Ratio: §e${kdRatio}\n` +
        `§f• Beds Destroyed: §c§l${life.bedsBroken || 0}\n` +
        `§f• Damage Dealt: §d${life.damageDealt || 0}\n\n` +
        `§a§l📊 CURRENT MATCH\n` +
        `§7• Beds: §f${match.bedsBroken || 0} §7| Finals: §f${match.finalKills || 0} §7| Kills: §f${match.kills || 0}`;

    const form = new ActionFormData()
        .title(t("profile_title"))
        .body(profileBody);

    if (fromHub) {
        form.button(t("profile_btn_back"), "textures/ui/arrow_left");
    }
    form.button(t("profile_btn_close"));

    form.show(player).then((res) => {
        if (res.canceled) return;
        if (fromHub && res.selection === 0) {
            openLobbyHubMenu(player);
        }
    });
}

/**
 * Cosmetics Selection Hub UI
 */
export function openCosmeticsMenu(player, fromHub = false) {
    const curKill = storage.getPlayerKillEffect(player);
    const curDance = storage.getPlayerVictoryDance(player);
    const killName = storage.KILL_EFFECTS[curKill]?.name || curKill;
    const danceName = storage.VICTORY_DANCES[curDance]?.name || curDance;

    const form = new ActionFormData()
        .title(t("cosmetics_title"))
        .body(t("cosmetics_body"))
        .button(t("cosmetics_btn_kill", killName), "textures/items/amethyst_shard")
        .button(t("cosmetics_btn_victory", danceName), "textures/items/nether_star")
        .button(fromHub ? t("profile_btn_back") : t("hub_btn_close"), fromHub ? "textures/ui/arrow_left" : "textures/ui/cancel");

    form.show(player).then((res) => {
        if (res.canceled) return;
        if (res.selection === 0) {
            openCosmeticPicker(player, {
                title: t("cosmetics_kill_title"),
                catalog: storage.KILL_EFFECTS,
                getEquipped: storage.getPlayerKillEffect,
                setEquipped: storage.setPlayerKillEffect,
                fromHub,
                onSelect: (c) => { if (c.sound) try { player.playSound(c.sound); } catch (e) {} }
            });
        } else if (res.selection === 1) {
            openCosmeticPicker(player, {
                title: t("cosmetics_victory_title"),
                catalog: storage.VICTORY_DANCES,
                getEquipped: storage.getPlayerVictoryDance,
                setEquipped: storage.setPlayerVictoryDance,
                fromHub,
                onSelect: () => player.playSound("random.levelup")
            });
        } else if (fromHub && res.selection === 2) {
            openLobbyHubMenu(player);
        }
    });
}

function openCosmeticPicker(player, { title, catalog, getEquipped, setEquipped, fromHub, onSelect }) {
    const equipped = getEquipped(player);
    const items = Object.values(catalog);
    const form = new ActionFormData().title(title).body("§7Select an item to equip:");
    items.forEach(i => form.button(`${i.name} ${i.id === equipped ? "§a[ACTIVE]" : "§7[Equip]"}`, i.icon));
    form.button(t("profile_btn_back"), "textures/ui/arrow_left");

    form.show(player).then((res) => {
        if (res.canceled || res.selection === items.length) { openCosmeticsMenu(player, fromHub); return; }
        const chosen = items[res.selection];
        if (chosen) {
            setEquipped(player, chosen.id);
            player.sendMessage(t("cosmetics_equipped", chosen.name));
            if (onSelect) onSelect(chosen);
            openCosmeticPicker(player, { title, catalog, getEquipped, setEquipped, fromHub, onSelect });
        }
    });
}

let victoryIntervalId = null;

export function startVictoryCelebration(winningTeamId) {
    if (victoryIntervalId !== null) {
        system.clearRun(victoryIntervalId);
        victoryIntervalId = null;
    }

    const winners = [];
    for (const p of world.getAllPlayers()) {
        if (getPlayerTeam(p) === winningTeamId && p.isValid) {
            winners.push(p);
        }
    }

    if (winners.length === 0) return;

    let celebrationTick = 0;
    victoryIntervalId = system.runInterval(() => {
        if (currentGameState !== GAME_STATES.ENDING) {
            if (victoryIntervalId !== null) {
                system.clearRun(victoryIntervalId);
                victoryIntervalId = null;
            }
            return;
        }

        celebrationTick++;

        for (const winner of winners) {
            if (!winner.isValid) continue;
            const dance = storage.getPlayerVictoryDance(winner);
            const loc = winner.location;
            const dim = winner.dimension;

            try {
                switch (dance) {
                    case "firework_finale":
                        if (celebrationTick % 10 === 0) {
                            for (let i = 0; i < 20; i++) {
                                dim.spawnParticle("minecraft:sparkler_particle", {
                                    x: loc.x + (Math.random() - 0.5) * 3,
                                    y: loc.y + 3 + Math.random() * 2,
                                    z: loc.z + (Math.random() - 0.5) * 3
                                });
                            }
                            winner.playSound("firework.blast");
                        }
                        break;
                    case "floor_is_lava":
                        winner.addEffect("levitation", 40, { amplifier: 0, showParticles: false });
                        winner.addEffect("slow_falling", 40, { amplifier: 0, showParticles: false });
                        for (let i = 0; i < 8; i++) {
                            dim.spawnParticle("minecraft:basic_flame_particle", {
                                x: loc.x + (Math.random() - 0.5) * 2,
                                y: loc.y - 0.5,
                                z: loc.z + (Math.random() - 0.5) * 2
                            });
                        }
                        break;
                    case "meteor_shower":
                        if (celebrationTick % 6 === 0) {
                            dim.spawnParticle("minecraft:large_explosion", {
                                x: loc.x + (Math.random() - 0.5) * 5,
                                y: loc.y + 6 + Math.random() * 4,
                                z: loc.z + (Math.random() - 0.5) * 5
                            });
                            winner.playSound("random.explode");
                        }
                        break;
                    case "anvil_rain":
                        if (celebrationTick % 12 === 0) {
                            for (let i = 0; i < 10; i++) {
                                dim.spawnParticle("minecraft:critical_hit_emitter", {
                                    x: loc.x + (Math.random() - 0.5) * 4,
                                    y: loc.y + 4 + Math.random() * 2,
                                    z: loc.z + (Math.random() - 0.5) * 4
                                });
                            }
                            winner.playSound("random.anvil_land");
                        }
                        break;
                }
            } catch (e) {}
        }
    }, 4);
}

/**
 * Lobby Team Chooser UI (ActionFormData)
 */
export function openTeamChooserMenu(player, fromHub = false) {
    if (currentGameState !== GAME_STATES.LOBBY && currentGameState !== GAME_STATES.COUNTDOWN) {
        player.sendMessage("§c[Bedwars] Teams can only be chosen in the Lobby!");
        return;
    }

    const config = getMapConfig();
    const availableTeams = Object.keys(CONFIG.TEAMS).filter(k => config.teams[k]?.spawn);
    const teams = availableTeams.length > 0 ? availableTeams : Object.keys(CONFIG.TEAMS);
    const counts = getTeamCounts();
    const currentTeam = getPlayerTeam(player);

    const form = new ActionFormData()
        .title("§lChoose Team / Team Wählen")
        .body(`§7Current team: ${currentTeam ? `${CONFIG.TEAMS[currentTeam]?.colorCode}Team ${CONFIG.TEAMS[currentTeam]?.name}` : "§7None (Auto-Select)"}\n§7Select a team to join:`);

    teams.forEach((tKey) => {
        const tInfo = CONFIG.TEAMS[tKey];
        const count = counts[tKey] || 0;
        const isCurrent = currentTeam === tKey;
        const iconPath = tKey === "red" ? "textures/blocks/wool_colored_red" :
            tKey === "blue" ? "textures/blocks/wool_colored_blue" :
                tKey === "green" ? "textures/blocks/wool_colored_lime" : "textures/blocks/wool_colored_yellow";

        form.button(`${tInfo.colorCode}§lTeam ${tInfo.name} §r§8[${count}] ${isCurrent ? "§a(Selected)" : ""}`, iconPath);
    });

    form.button("§8Auto-Select / Zufall");
    if (fromHub) {
        form.button(t("profile_btn_back"), "textures/ui/arrow_left");
    }

    form.show(player).then((res) => {
        if (res.canceled) return;
        if (fromHub && res.selection === teams.length + 1) {
            openLobbyHubMenu(player);
            return;
        }

        if (res.selection < teams.length) {
            const chosenKey = teams[res.selection];
            const tInfo = CONFIG.TEAMS[chosenKey];
            clearPlayerTeam(player);
            player.addTag(`team:${chosenKey}`);
            player.sendMessage(`${tInfo.colorCode}[Bedwars] §lJoined Team ${tInfo.name}!`);
            player.playSound("random.orb");
            if (fromHub) system.run(() => openLobbyHubMenu(player));
        } else if (res.selection === teams.length) {
            clearPlayerTeam(player);
            player.sendMessage("§a[Bedwars] Team set to Auto-Select.");
            player.playSound("random.pop");
            if (fromHub) system.run(() => openLobbyHubMenu(player));
        }
    });
}

/**
 * Ensure all lobby players have the Lobby Hub Star in their hotbar
 */
export function giveLobbyItems(player) {
    if (!player || !player.isValid) return;
    try {
        const inv = player.getComponent("minecraft:inventory")?.container;
        if (!inv) return;

        let hasStar = false;
        let hasWand = false;
        for (let i = 0; i < inv.size; i++) {
            const item = inv.getItem(i);
            if (item?.typeId === CONFIG.LOBBY_HUB_ID) hasStar = true;
            if (item?.typeId === CONFIG.SETUP_WAND_ID) hasWand = true;
        }

        if (!hasStar) {
            const star = new ItemStack(CONFIG.LOBBY_HUB_ID, 1);
            try { star.nameTag = "§6§l✦ Bedwars Lobby Hub ✦§r\n§7Right-click for teams, stats, rules & admin"; } catch (e) {}
            if (!inv.getItem(0)) inv.setItem(0, star);
            else inv.addItem(star);
        }

        if (!hasWand && isPlayerAdmin(player)) {
            const wand = new ItemStack(CONFIG.SETUP_WAND_ID, 1);
            try { wand.nameTag = "§d§l✦ Bedwars Setup Wand ✦§r\n§7Right-click for full setup wizard"; } catch (e) {}
            if (!inv.getItem(1)) inv.setItem(1, wand);
            else inv.addItem(wand);
        }
    } catch (e) {}
}

export function giveLobbyItemsToAll() {
    for (const player of world.getAllPlayers()) {
        giveLobbyItems(player);
    }
}

/**
 * Assign teams with party/solo auto-balancing on match start
 */
export function assignTeams() {
    const config = getMapConfig();
    const availableTeams = Object.keys(CONFIG.TEAMS).filter(k => config.teams[k]?.spawn);
    const teams = availableTeams.length > 0 ? availableTeams : Object.keys(CONFIG.TEAMS);
    const players = Array.from(world.getAllPlayers());

    const teamBuckets = {};
    teams.forEach(t => teamBuckets[t] = []);

    // 1. Preserve pre-chosen teams if valid
    const unassigned = [];
    players.forEach((player) => {
        const team = getPlayerTeam(player);
        if (team && teams.includes(team)) {
            teamBuckets[team].push(player);
        } else {
            clearPlayerTeam(player);
            unassigned.push(player);
        }
    });

    // 2. Auto-balance unassigned players into least populated teams
    unassigned.forEach((player) => {
        let leastPopulatedTeam = teams[0];
        let minCount = teamBuckets[leastPopulatedTeam].length;

        for (const tKey of teams) {
            if (teamBuckets[tKey].length < minCount) {
                minCount = teamBuckets[tKey].length;
                leastPopulatedTeam = tKey;
            }
        }

        teamBuckets[leastPopulatedTeam].push(player);
        player.addTag(`team:${leastPopulatedTeam}`);
    });

    // 3. Announce assigned teams
    players.forEach((player) => {
        const team = getPlayerTeam(player);
        const teamInfo = CONFIG.TEAMS[team] || { name: team, colorCode: "§f" };
        player.sendMessage(`${teamInfo.colorCode}[Bedwars] Match starting! You are on ${teamInfo.colorCode}§lTeam ${teamInfo.name}§r!`);
    });
}

export function teleportPlayersToBases() {
    const config = getMapConfig();
    for (const player of world.getAllPlayers()) {
        const teamId = getPlayerTeam(player);
        const spawnPos = config.teams[teamId]?.spawn;
        if (spawnPos) {
            const dim = world.getDimension(spawnPos.dimension || "overworld");
            player.teleport({ x: spawnPos.x, y: spawnPos.y, z: spawnPos.z }, { dimension: dim });
        }
        try {
            player.setGameMode(GameMode.survival);
            player.clearEffects();
            player.addEffect("instant_health", 20, { amplifier: 255, showParticles: false });
            player.addEffect("saturation", 20, { amplifier: 255, showParticles: false });
        } catch (e) { }
    }
}

export function startMatchCountdown(durationSeconds = 10) {
    if (currentGameState === GAME_STATES.PLAYING || currentGameState === GAME_STATES.COUNTDOWN) return false;

    const config = getMapConfig();
    if (!config.lobby) {
        world.sendMessage("§c[Bedwars] Setup lobby spawn first: /scriptevent bw:setup");
        return false;
    }

    setGameState(GAME_STATES.COUNTDOWN);
    activeCountdownSeconds = durationSeconds;
    if (countdownRunId !== null) system.clearRun(countdownRunId);

    world.sendMessage("§e[Bedwars] Match countdown initiated!");

    countdownRunId = system.runInterval(() => {
        if (currentGameState !== GAME_STATES.COUNTDOWN) {
            if (countdownRunId !== null) system.clearRun(countdownRunId);
            return;
        }

        const players = Array.from(world.getAllPlayers());
        if (activeCountdownSeconds > 0) {
            const color = activeCountdownSeconds <= 3 ? "§c" : "§e";
            for (const p of players) {
                p.onScreenDisplay.setTitle(`${color}§l${activeCountdownSeconds}`, {
                    subtitle: "§7Match starts in...", fadeInDuration: 2, stayDuration: 18, fadeOutDuration: 2
                });
                p.playSound("note.pling");
            }
            activeCountdownSeconds--;
        } else {
            if (countdownRunId !== null) {
                system.clearRun(countdownRunId);
                countdownRunId = null;
            }

            resetMatchStats();
            assignTeams();
            initBeds();
            resetTracking();
            teleportPlayersToBases();
            setGameState(GAME_STATES.PLAYING);
            startGenerators();

            // Start live scoreboard ticker (updates every 20 ticks / 1 second)
            clearBedwarsScoreboard();
            scoreboardIntervalId = system.runInterval(() => {
                if (currentGameState === GAME_STATES.PLAYING) updateBedwarsScoreboard();
            }, 20);

            for (const p of players) {
                p.onScreenDisplay.setTitle(t("match_start_title"), {
                    subtitle: t("match_start_subtitle"), fadeInDuration: 5, stayDuration: 40, fadeOutDuration: 10
                });
                p.playSound("random.levelup");
            }

            world.sendMessage(t("match_banner_header"));
            world.sendMessage(t("match_banner_title"));
            world.sendMessage(t("match_banner_line1"));
            world.sendMessage(t("match_banner_line2"));
            world.sendMessage(t("match_banner_header"));
        }
    }, 20);

    return true;
}

let scoreboardIntervalId = null;

export function updateBedwarsScoreboard() {
    try {
        let objective = world.scoreboard.getObjective("bw_sidebar");
        if (!objective) {
            objective = world.scoreboard.addObjective("bw_sidebar", "§e§lBEDWARS§r");
        }
        world.scoreboard.setObjectiveAtDisplaySlot("Sidebar", { objective });

        const config = getMapConfig();
        const availableTeams = Object.keys(CONFIG.TEAMS).filter(k => config.teams[k]?.spawn);
        const teams = availableTeams.length > 0 ? availableTeams : Object.keys(CONFIG.TEAMS);

        for (const player of world.getAllPlayers()) {
            const pStats = getMatchStats(player.id);
            const myTeam = getPlayerTeam(player);

            let scoreLine = 15;
            objective.setScore("§7----------------", scoreLine--);

            for (const tKey of teams) {
                const tInfo = CONFIG.TEAMS[tKey];
                const intact = isTeamBedIntact(tKey);
                const isMyTeam = myTeam === tKey ? " §7(You)" : "";
                const symbol = intact ? "§a✔" : "§c✘";
                objective.setScore(`${tInfo.colorCode}${tInfo.name.substring(0, 1)}: §r${symbol}${isMyTeam}`, scoreLine--);
            }

            objective.setScore("§8 ", scoreLine--);
            objective.setScore(`§fKills: §a${pStats.kills || 0}`, scoreLine--);
            objective.setScore(`§fFinals: §a${pStats.finalKills || 0}`, scoreLine--);
            objective.setScore(`§fBeds: §a${pStats.bedsBroken || 0}`, scoreLine--);
            break;
        }
    } catch (e) { }
}

export function clearBedwarsScoreboard() {
    if (scoreboardIntervalId !== null) {
        system.clearRun(scoreboardIntervalId);
        scoreboardIntervalId = null;
    }
    try {
        world.scoreboard.clearObjectiveAtDisplaySlot("Sidebar");
        const obj = world.scoreboard.getObjective("bw_sidebar");
        if (obj) world.scoreboard.removeObjective(obj);
    } catch (e) { }
}

export function stopMatch(reason = null) {
    if (countdownRunId !== null) {
        system.clearRun(countdownRunId);
        countdownRunId = null;
    }

    const actualReason = reason || t("match_stopped_by_admin");
    clearBedwarsScoreboard();
    stopGenerators();
    rollbackArena(() => {
        cleanupArena();
    });
    setGameState(GAME_STATES.LOBBY);

    world.sendMessage(`§c[Bedwars] ${actualReason}`);
    for (const player of world.getAllPlayers()) {
        player.onScreenDisplay.setTitle(t("match_stopped_title"), {
            subtitle: `§7${actualReason}`, fadeInDuration: 5, stayDuration: 40, fadeOutDuration: 10
        });
        player.playSound("random.break");
    }
}

export function openEndGameRecapModal(player, winningTeamId) {
    const tConfig = CONFIG.TEAMS[winningTeamId] || { name: "Unknown", colorCode: "§f" };
    const myStats = getMatchStats(player.id);
    const lifeStats = getPlayerLifetimeStats(player);

    // Calculate match MVP (Highest Final Kills + Beds Broken + Kills)
    let mvpName = "None";
    let topScore = -1;
    let mvpTeamColor = "§f";

    for (const p of world.getAllPlayers()) {
        const stats = getMatchStats(p.id);
        const score = (stats.finalKills * 3) + (stats.bedsBroken * 2) + stats.kills;
        if (score > topScore) {
            topScore = score;
            mvpName = p.name;
            const pTeam = getPlayerTeam(p);
            mvpTeamColor = CONFIG.TEAMS[pTeam]?.colorCode || "§f";
        }
    }

    const bodyText =
        `§6§lVICTORY: ${tConfig.colorCode}Team ${tConfig.name}§r\n\n` +
        `§e★ Match MVP: ${mvpTeamColor}§l${mvpName}§r\n\n` +
        `§7§l--- YOUR MATCH PERFORMANCE ---\n` +
        `§f• Beds Destroyed: §a${myStats.bedsBroken || 0}\n` +
        `§f• Final Eliminations: §a${myStats.finalKills || 0}\n` +
        `§f• Regular Kills: §a${myStats.kills || 0}\n` +
        `§f• Total Damage Dealt: §a${myStats.damageDealt || 0}\n\n` +
        `§7§l--- YOUR LIFETIME STATS ---\n` +
        `§f• Total Wins: §6${lifeStats.wins || 0}\n` +
        `§f• Games Played: §e${lifeStats.gamesPlayed || 0}\n` +
        `§f• Lifetime Final Kills: §b${lifeStats.finalKills || 0}`;

    new ActionFormData()
        .title("§6§l✦ BEDWARS MATCH RECAP ✦")
        .body(bodyText)
        .button("§a§lReturn to Lobby / Zurück zur Lobby")
        .show(player)
        .then(() => { });
}

export function endMatchWithWinner(winningTeamId) {
    if (currentGameState !== GAME_STATES.PLAYING) return;

    clearBedwarsScoreboard();
    stopGenerators();
    setGameState(GAME_STATES.ENDING);
    const tConfig = CONFIG.TEAMS[winningTeamId] || { name: "Unknown", colorCode: "§f" };

    for (const player of world.getAllPlayers()) {
        const teamId = getPlayerTeam(player);
        const wonMatch = (teamId === winningTeamId);
        if (wonMatch) {
            recordMatchStat(player.id, "wins", 1);
        }
        commitPlayerLifetimeStats(player, wonMatch);

        // Freeze and display celebratory title
        try {
            player.addEffect("weakness", 200, { amplifier: 255, showParticles: false });
            player.addEffect("slowness", 200, { amplifier: 255, showParticles: false });
        } catch (e) { }

        player.onScreenDisplay.setTitle(t("victory_title", tConfig.colorCode, tConfig.name.toUpperCase()), {
            subtitle: t("victory_subtitle"), fadeInDuration: 10, stayDuration: 100, fadeOutDuration: 20
        });
        player.playSound("random.totem");

        // Open modal post-match recap UI after 2 seconds celebration
        system.runTimeout(() => {
            if (player.isValid) openEndGameRecapModal(player, winningTeamId);
        }, 40);
    }

    world.sendMessage("§6========================================");
    world.sendMessage(t("victory_banner_title", tConfig.colorCode, tConfig.name));
    world.sendMessage("§6========================================");

    startVictoryCelebration(winningTeamId);

    system.runTimeout(() => {
        rollbackArena(() => {
            cleanupArena();
        });
        setGameState(GAME_STATES.LOBBY);
        world.sendMessage(t("match_ended_returned"));
    }, 160);
}

// Session Preservation: Player Disconnect & Reconnect Lifecycle
world.beforeEvents.playerLeave.subscribe((event) => {
    if (currentGameState !== GAME_STATES.PLAYING) return;
    const player = event.player;
    const teamId = getPlayerTeam(player);
    if (teamId) {
        savePlayerSession(player, teamId);
    }
});

world.afterEvents.playerSpawn.subscribe((event) => {
    const { player, initialSpawn } = event;
    if (!initialSpawn || currentGameState !== GAME_STATES.PLAYING) return;

    const session = getPlayerSession(player.name);
    if (session && isTeamBedIntact(session.teamId)) {
        // Reconnection within active match & intact bed: restore team & respawn
        clearPlayerTeam(player);
        player.addTag(`team:${session.teamId}`);

        const inv = player.getComponent("minecraft:inventory")?.container;
        if (inv && Array.isArray(session.items)) {
            session.items.forEach(({ slot, typeId, amount }) => {
                try {
                    inv.setItem(slot, new ItemStack(typeId, amount));
                } catch (e) { }
            });
        }

        clearPlayerSession(player.name);
        player.sendMessage(`§a[Bedwars] Welcome back! Reconnected to Team ${CONFIG.TEAMS[session.teamId]?.name || session.teamId}.`);
        handlePlayerRespawn(player, session.teamId);
    }
});
