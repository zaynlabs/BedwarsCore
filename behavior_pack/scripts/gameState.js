import { world, system, GameMode, ItemStack } from "@minecraft/server";
import { CONFIG, getMapConfig, savePlayerSession, getPlayerSession, clearPlayerSession, commitPlayerLifetimeStats, recordMatchStat, resetMatchStats, getPlayerLifetimeStats, getMatchStats } from "./storage.js";
import { startGenerators, stopGenerators } from "./generators.js";
import { initBeds, rollbackArena, cleanupArena, resetTracking, isTeamBedIntact, handlePlayerRespawn } from "./combat.js";
import { t, openLanguageMenu } from "./i18n.js";

import { ActionFormData } from "@minecraft/server-ui";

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

    const form = new ActionFormData()
        .title(t("hub_title"))
        .body(`${t("hub_body")}\n\n§7• Current Team: ${teamLabel}\n§7• State: §e${currentGameState}`)
        .button(t("hub_btn_teams"), "textures/items/bed_red")
        .button(t("hub_btn_stats"), "textures/items/nether_star")
        .button(t("hub_btn_lang"), "textures/items/book_writable")
        .button(t("hub_btn_close"))
        .show(player)
        .then((res) => {
            if (res.canceled || res.selection === 3) return;

            if (res.selection === 0) {
                openTeamChooserMenu(player, true);
            } else if (res.selection === 1) {
                openStatsProfileMenu(player, true);
            } else if (res.selection === 2) {
                openLanguageMenu(player);
            }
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
        for (let i = 0; i < inv.size; i++) {
            const item = inv.getItem(i);
            if (item?.typeId === CONFIG.LOBBY_HUB_ID) {
                hasStar = true;
                break;
            }
        }

        if (!hasStar) {
            const star = new ItemStack(CONFIG.LOBBY_HUB_ID, 1);
            try {
                star.nameTag = "§6§l✦ Bedwars Lobby Hub ✦§r\n§7Right-click to configure match";
            } catch (e) {}

            const slot0 = inv.getItem(0);
            if (!slot0) {
                inv.setItem(0, star);
            } else {
                inv.addItem(star);
            }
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
            player.runCommand("effect @s clear");
            player.runCommand("effect @s instant_health 1 255 true");
            player.runCommand("effect @s saturation 1 255 true");
        } catch (e) {}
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
            objective.setScore("§7---------------- ", scoreLine--);
            objective.setScore("§ewww.bedwars.mc", scoreLine--);
            break;
        }
    } catch (e) {}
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
    } catch (e) {}
}

export function stopMatch(reason = null) {
    if (countdownRunId !== null) {
        system.clearRun(countdownRunId);
        countdownRunId = null;
    }

    const actualReason = reason || t("match_stopped_by_admin");
    clearBedwarsScoreboard();
    stopGenerators();
    rollbackArena();
    cleanupArena();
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
        .then(() => {});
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
            player.runCommand("effect @s weakness 10 255 true");
            player.runCommand("effect @s slowness 10 255 true");
        } catch (e) {}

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

    system.runTimeout(() => {
        rollbackArena();
        cleanupArena();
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
                } catch (e) {}
            });
        }

        clearPlayerSession(player.name);
        player.sendMessage(`§a[Bedwars] Welcome back! Reconnected to Team ${CONFIG.TEAMS[session.teamId]?.name || session.teamId}.`);
        handlePlayerRespawn(player, session.teamId);
    }
});
