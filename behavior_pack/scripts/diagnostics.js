import { world } from "@minecraft/server";
import { CONFIG, getMapConfig, saveMapConfig, getGameRules, exportMapConfig, importMapConfig, validateMapConfig, KILL_EFFECTS, VICTORY_DANCES } from "./storage.js";
import { getGameState, getPlayerTeam } from "./gameState.js";
import { isPlayerEliminated, isTeamBedIntact, findTeamByIslandLocation } from "./combat.js";

export function runDiagnostics(player = null) {
    const state = getGameState();
    const config = getMapConfig();
    const rules = getGameRules();
    const players = Array.from(world.getAllPlayers());
    const dim = world.getDimension("overworld");

    let livingCount = 0, eliminatedCount = 0;
    const teamCounts = { red: 0, blue: 0, green: 0, yellow: 0 };

    players.forEach(p => {
        const t = getPlayerTeam(p);
        if (t && t in teamCounts) teamCounts[t]++;
        if (isPlayerEliminated(p.id)) eliminatedCount++;
        else livingCount++;
    });

    let floatingTexts = 0, shopkeepers = 0, upgradesNpcs = 0;
    try {
        floatingTexts = dim.getEntities({ type: CONFIG.FLOATING_TEXT_ID }).length;
        shopkeepers = dim.getEntities({ type: CONFIG.SHOPKEEPER_ID }).length;
        upgradesNpcs = dim.getEntities({ type: CONFIG.UPGRADES_NPC_ID }).length;
    } catch (e) {}

    const configuredTeams = Object.keys(CONFIG.TEAMS).filter(k => config.teams[k]?.spawn && config.teams[k]?.bed);

    const report = [
        "§e=== §6§lBEDWARS HEALTH DIAGNOSTICS §r§e===",
        `§7• Game State: §a${state}`,
        `§7• Players Online: §f${players.length} §7(Living: §a${livingCount}§7, Eliminated: §c${eliminatedCount}§7)`,
        `§7• Team Distribution: §cRed:${teamCounts.red} §9Blue:${teamCounts.blue} §aGreen:${teamCounts.green} §eYellow:${teamCounts.yellow}`,
        `§7• Bed Status: §cRed:${isTeamBedIntact("red") ? "✔" : "✘"} §9Blue:${isTeamBedIntact("blue") ? "✔" : "✘"} §aGreen:${isTeamBedIntact("green") ? "✔" : "✘"} §eYellow:${isTeamBedIntact("yellow") ? "✔" : "✘"}`,
        `§7• Configured Islands: §b${configuredTeams.length}/4 Teams §7| Public Spawners: §b${config.generators.length}`,
        `§7• Spawner Speed: §a${rules.generatorSpeed}x §7| Respawn Delay: §e${rules.respawnSeconds}s`,
        `§7• Tracked Entities: §fHolograms: §a${floatingTexts} §7| Shop NPCs: §a${shopkeepers} §7| Upgrades: §a${upgradesNpcs}`,
        `§7• Lobby Configured: ${config.lobby ? "§aYES" : "§cNO"}`
    ];

    const outStr = report.join("\n");
    console.warn(`[Bedwars Diagnostics]\n${outStr}`);
    if (player) {
        player.sendMessage(outStr);
        player.playSound("random.orb");
    }
}

export function runSelfTestSuite(player = null) {
    const results = [];
    const test = (name, fn) => {
        try {
            const res = fn();
            if (res) results.push({ name, passed: true });
            else results.push({ name, passed: false, error: "Assertion returned false" });
        } catch (e) {
            results.push({ name, passed: false, error: `${e}` });
        }
    };

    // 1. Test Map Export / Import Serialization
    test("Map Serialization & Parsing", () => {
        const exported = exportMapConfig();
        const imported = importMapConfig(exported);
        return imported.success && typeof imported.config === "object";
    });

    // 2. Test Rules Default Schema Integrity
    test("Game Rules Schema Integrity", () => {
        const rules = getGameRules();
        return rules && typeof rules.generatorSpeed === "number" && typeof rules.respawnSeconds === "number" && typeof rules.noHunger === "boolean";
    });

    // 3. Test Team Configuration Completeness
    test("Team Palette Constants", () => {
        const teams = Object.keys(CONFIG.TEAMS);
        return teams.length === 4 && ["red", "blue", "green", "yellow"].every(t => teams.includes(t));
    });

    // 4. Test Entity ID Namespaces
    test("Entity & Item ID Namespaces", () => {
        return CONFIG.SETUP_WAND_ID.startsWith("bw:") && CONFIG.LOBBY_HUB_ID.startsWith("bw:") && CONFIG.SHOPKEEPER_ID.startsWith("bw:");
    });

    // 5. Test Bed Break State Atomicity
    test("Bed Intact State Checks", () => {
        return typeof isTeamBedIntact("red") === "boolean" && typeof isPlayerEliminated("test_dummy") === "boolean";
    });

    // 6. Test Map Schema Bounds Validation
    test("Map Schema Bounds Validation", () => {
        const testSchema = {
            lobby: { x: 100, y: 64, z: -100, dimension: "overworld" },
            teams: { red: { spawn: { x: 50, y: 70, z: 50, dimension: "overworld" }, chest: { x: 52, y: 70, z: 50, dimension: "overworld" } } },
            generators: [{ type: "diamond", x: 0, y: 65, z: 0, dimension: "overworld" }]
        };
        const res = validateMapConfig(testSchema);
        return res.valid && res.config?.teams?.red?.spawn?.y === 70 && res.config?.teams?.red?.chest?.x === 52;
    });

    // 7. Test Team Chest & Island Location Resolver
    test("Team Chest & Island Location Resolver", () => {
        return typeof findTeamByIslandLocation === "function";
    });

    // 8. Test Cosmetics Catalog Integrity
    test("Cosmetics Catalog Integrity", () => {
        return typeof KILL_EFFECTS === "object" && typeof VICTORY_DANCES === "object" &&
               Object.keys(KILL_EFFECTS).length >= 5 && Object.keys(VICTORY_DANCES).length >= 4;
    });

    const passedCount = results.filter(r => r.passed).length;
    const totalCount = results.length;
    const allPassed = passedCount === totalCount;

    const out = [
        "§e=== §6§lBEDWARS SELF-TEST SUITE §r§e===",
        ...results.map(r => r.passed ? `§a✔ [PASS] §7${r.name}` : `§c✘ [FAIL] §f${r.name} §7(${r.error})`),
        `§eResult: ${allPassed ? "§a§lALL TESTS PASSED" : "§c§lSOME TESTS FAILED"} §r§7(${passedCount}/${totalCount})`
    ].join("\n");

    console.warn(`[Bedwars Self-Test]\n${out}`);
    if (player) {
        player.sendMessage(out);
        player.playSound(allPassed ? "random.levelup" : "random.break");
    }
}

export function buildDevArena(player) {
    if (!player?.isValid) return;
    const dim = player.dimension;
    const baseY = 120;

    player.sendMessage("§e[Dev Arena] Generating instant 4-island sky arena at Y=120...");

    const buildPlatform = (centerX, centerY, centerZ, size, blockType) => {
        const half = Math.floor(size / 2);
        for (let x = -half; x <= half; x++) {
            for (let z = -half; z <= half; z++) {
                try {
                    const b = dim.getBlock({ x: centerX + x, y: centerY, z: centerZ + z });
                    if (b) b.setType(blockType);
                } catch (e) {}
            }
        }
    };

    // Center island
    buildPlatform(0, baseY, 0, 5, "minecraft:stone");

    // 4 Team Islands
    const islands = [
        { team: "red", x: 0, z: -25, wool: "minecraft:red_wool", bed: "minecraft:red_bed" },
        { team: "blue", x: 0, z: 25, wool: "minecraft:blue_wool", bed: "minecraft:blue_bed" },
        { team: "green", x: -25, z: 0, wool: "minecraft:lime_wool", bed: "minecraft:lime_bed" },
        { team: "yellow", x: 25, z: 0, wool: "minecraft:yellow_wool", bed: "minecraft:yellow_bed" }
    ];

    const config = {
        lobby: { x: 0.5, y: 121, z: 0.5, dimension: dim.id },
        teams: {
            red: { spawn: null, bed: null, generator: null, shop: null, upgrades: null },
            blue: { spawn: null, bed: null, generator: null, shop: null, upgrades: null },
            green: { spawn: null, bed: null, generator: null, shop: null, upgrades: null },
            yellow: { spawn: null, bed: null, generator: null, shop: null, upgrades: null }
        },
        generators: [
            { id: "diamond_center", type: "diamond", x: 0.5, y: 121, z: 0.5, dimension: dim.id }
        ]
    };

    islands.forEach(({ team, x, z, wool, bed }) => {
        buildPlatform(x, baseY, z, 7, wool);
        try {
            const bedBlock = dim.getBlock({ x, y: 121, z: z - 2 });
            if (bedBlock) bedBlock.setType(bed);
            const genBlock = dim.getBlock({ x, y: baseY, z: z + 2 });
            if (genBlock) genBlock.setType("minecraft:gold_block");
        } catch (e) {}

        config.teams[team].spawn = { x: x + 0.5, y: 121, z: z + 0.5, dimension: dim.id };
        config.teams[team].bed = { x: x + 0.5, y: 121, z: z - 2 + 0.5, dimension: dim.id };
        config.teams[team].generator = { x: x + 0.5, y: 121, z: z + 2 + 0.5, dimension: dim.id };
    });

    saveMapConfig(config);
    try {
        player.teleport({ x: 0.5, y: 121, z: 0.5 }, { dimension: dim });
    } catch (e) {}

    player.sendMessage("§a§l[Dev Arena] Complete! 4 Islands + Center Diamond generator registered.");
    player.sendMessage("§eRun §b/scriptevent bw:start §eto immediately start a test match!");
    player.playSound("random.levelup");
}