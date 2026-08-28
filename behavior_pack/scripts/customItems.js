import { world, system, EntityDamageCause } from "@minecraft/server";
import { CONFIG } from "./storage.js";
import { getPlayerTeam } from "./gameState.js";
import { trackBlockPlaced } from "./combat.js";

/**
 * Bedwars Custom Magic & Tactical Items
 */
const ITEM_BRIDGE_WAND = "bw:bridge_wand";
const ITEM_WIND_PEARL = "bw:wind_pearl";
const ITEM_POCKET_WALL = "bw:pocket_wall";
const ITEM_FROST_TRAP = "bw:frost_trap";
const ITEM_FIREBALL = "bw:fireball";
const ITEM_POPUP_TOWER = "bw:popup_tower";

let activeTraps = [];

function consumeHeldItem(player, itemTypeId) {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return;
    const slots = [player.selectedSlotIndex, ...Array.from({ length: inv.size }, (_, i) => i)];
    for (const slot of slots) {
        const it = inv.getItem(slot);
        if (it?.typeId === itemTypeId) {
            if (it.amount > 1) { it.amount--; inv.setItem(slot, it); }
            else { inv.setItem(slot, undefined); }
            return;
        }
    }
}

function setBlockAndTrack(dim, loc, typeId) {
    try {
        const b = dim.getBlock(loc);
        if (b && (b.isAir || b.isLiquid)) {
            b.setType(typeId);
            trackBlockPlaced(loc, dim.id);
            return true;
        }
    } catch (e) {}
    return false;
}

import { ActionFormData } from "@minecraft/server-ui";
import { isPlayerEliminated } from "./combat.js";

export function initCustomItems() {
    world.afterEvents.itemUse.subscribe((e) => {
        if (e.source && e.itemStack) {
            if (e.itemStack.typeId === "minecraft:compass" && isPlayerEliminated(e.source.id)) {
                openSpectatorTeleportMenu(e.source);
            } else {
                handleItemAction(e.source, e.itemStack.typeId);
            }
        }
    });

    world.afterEvents.playerInteractWithBlock.subscribe((e) => {
        if (e.player && e.itemStack) handleItemAction(e.player, e.itemStack.typeId, e.block.location);
    });

    system.runInterval(() => {
        if (activeTraps.length > 0) checkTrapProximity();
        checkGuardianFeathers();
    }, 10);
}

export function openSpectatorTeleportMenu(spectator) {
    const living = Array.from(world.getAllPlayers()).filter(p => p.id !== spectator.id && !isPlayerEliminated(p.id) && p.isValid);
    if (living.length === 0) {
        spectator.sendMessage("§7[Spectator] No living players found to spectate.");
        return;
    }

    const form = new ActionFormData().title("§lTeleport to Player").body("§7Select a living player:");
    living.forEach(p => {
        const t = CONFIG.TEAMS[getPlayerTeam(p)] || { name: "Player", colorCode: "§f" };
        form.button(`${t.colorCode}§l${p.name} §r§8(Team ${t.name})`);
    });

    form.show(spectator).then((res) => {
        if (res.canceled || res.selection >= living.length) return;
        const target = living[res.selection];
        if (target?.isValid) {
            spectator.teleport(target.location, { dimension: target.dimension });
            try { spectator.camera.setCamera("minecraft:free", { location: { x: target.location.x, y: target.location.y + 2, z: target.location.z - 3 } }); } catch (e) {}
            spectator.sendMessage(`§a[Spectator] Teleported to §e${target.name}§a.`);
            spectator.playSound("mob.endermen.portal");
        }
    });
}

function checkGuardianFeathers() {
    for (const player of world.getAllPlayers()) {
        if (player.location.y < -5) {
            const inv = player.getComponent("minecraft:inventory")?.container;
            if (!inv) continue;

            let featherSlot = -1;
            for (let i = 0; i < inv.size; i++) {
                if (inv.getItem(i)?.typeId === "bw:guardian_feather") { featherSlot = i; break; }
            }

            if (featherSlot !== -1) {
                const it = inv.getItem(featherSlot);
                if (it.amount > 1) { it.amount--; inv.setItem(featherSlot, it); }
                else { inv.setItem(featherSlot, undefined); }

                const teamId = getPlayerTeam(player);
                const spawn = CONFIG.TEAMS[teamId]?.spawn;
                if (spawn) {
                    player.teleport({ x: spawn.x, y: spawn.y, z: spawn.z });
                    player.addEffect("slow_falling", 100, { amplifier: 0, showParticles: false });
                    player.sendMessage("§f§l[!] Guardian Feather rescued you from the void!");
                    player.playSound("random.totem");
                }
            }
        }
    }
}

function handleItemAction(player, typeId, targetPos = null) {
    if (typeId === ITEM_BRIDGE_WAND) useBridgeWand(player);
    else if (typeId === ITEM_WIND_PEARL) useWindPearl(player);
    else if (typeId === ITEM_POCKET_WALL) usePocketWall(player);
    else if (typeId === ITEM_FROST_TRAP) useFrostTrap(player, targetPos);
    else if (typeId === ITEM_FIREBALL) useFireball(player);
    else if (typeId === ITEM_POPUP_TOWER) usePopupTower(player, targetPos);
    else if (typeId === "minecraft:milk_bucket") useMilkBucket(player);
}

function useFireball(player) {
    const dim = player.dimension;
    const dir = player.getViewDirection();
    const pos = player.getHeadLocation();

    consumeHeldItem(player, ITEM_FIREBALL);
    player.playSound("mob.ghast.fireball");

    try {
        const tnt = dim.spawnEntity("minecraft:tnt", { x: pos.x + dir.x * 1.5, y: pos.y + dir.y * 1.5, z: pos.z + dir.z * 1.5 });
        tnt.applyImpulse({ x: dir.x * 1.8, y: dir.y * 1.8 + 0.2, z: dir.z * 1.8 });

        system.runTimeout(() => {
            if (tnt?.isValid) {
                const tLoc = tnt.location;
                try { tnt.remove(); } catch (e) {}
                dim.createExplosion(tLoc, 3.2, { breaksBlocks: false, causesFire: false });

                for (const p of world.getAllPlayers()) {
                    if (p.dimension.id === dim.id) {
                        const pl = p.location;
                        const dist = Math.hypot(pl.x - tLoc.x, pl.y - tLoc.y, pl.z - tLoc.z);
                        if (dist <= 6) {
                            p.applyKnockback((pl.x - tLoc.x) / (dist || 1), (pl.z - tLoc.z) / (dist || 1), 2.5 * (1 - dist / 7), 1.0);
                            p.applyDamage(Math.max(2, Math.round(12 * (1 - dist / 7))));
                        }
                    }
                }
            }
        }, 60);
    } catch (e) {}
}

function usePopupTower(player, targetPos) {
    const dim = player.dimension;
    const base = targetPos || player.location;
    const [sx, sy, sz] = [Math.floor(base.x), Math.floor(base.y) + (targetPos ? 1 : 0), Math.floor(base.z)];

    consumeHeldItem(player, ITEM_POPUP_TOWER);
    player.playSound("step.wood");
    const wool = CONFIG.TEAMS[getPlayerTeam(player)]?.woolBlock || "minecraft:white_wool";

    for (let dy = 0; dy < 5; dy++) {
        setBlockAndTrack(dim, { x: sx, y: sy + dy, z: sz }, wool);
        setBlockAndTrack(dim, { x: sx, y: sy + dy, z: sz + 1 }, "minecraft:ladder");
    }
    player.sendMessage("§6[Pop-up Tower] 5-block tower deployed!");
}

function useMilkBucket(player) {
    try {
        player.clearEffects();
        player.sendMessage("§f[Milk Bucket] Negative effects and trap debuffs cleared!");
        player.playSound("random.burp");
    } catch (e) {}
}

function useBridgeWand(player) {
    const dim = player.dimension;
    const dir = player.getViewDirection();
    const pos = player.location;
    const wool = CONFIG.TEAMS[getPlayerTeam(player)]?.woolBlock || "minecraft:white_wool";

    consumeHeldItem(player, ITEM_BRIDGE_WAND);
    player.playSound("random.bow");
    player.playSound("step.cloth");

    let count = 0;
    for (let d = 1; d <= 15; d++) {
        if (setBlockAndTrack(dim, { x: Math.floor(pos.x + dir.x * d), y: Math.floor(pos.y + dir.y * d * 0.5 - 0.5), z: Math.floor(pos.z + dir.z * d) }, wool)) count++;
    }
    player.sendMessage(`§b[Bridge Wand] Deployed ${count} wool blocks!`);
}

function useWindPearl(player) {
    const dim = player.dimension;
    const dir = player.getViewDirection();
    const pos = player.location;

    consumeHeldItem(player, ITEM_WIND_PEARL);
    let [lx, ly, lz] = [pos.x + dir.x * 20, pos.y + dir.y * 20, pos.z + dir.z * 20];

    for (let d = 1; d <= 25; d++) {
        const bx = Math.floor(pos.x + dir.x * d), by = Math.floor(pos.y + dir.y * d), bz = Math.floor(pos.z + dir.z * d);
        try {
            const b = dim.getBlock({ x: bx, y: by, z: bz });
            if (b && !b.isAir && !b.isLiquid) { lx = bx - dir.x * 0.8; ly = by + 1; lz = bz - dir.z * 0.8; break; }
        } catch (e) {}
    }

    player.teleport({ x: lx, y: ly, z: lz }, { dimension: dim });
    player.playSound("random.explode");
    try { player.addEffect("slow_falling", 60, { amplifier: 0, showParticles: false }); } catch (e) {}

    const playerTeam = getPlayerTeam(player);
    const nearby = dim.getEntities({ location: { x: lx, y: ly, z: lz }, maxDistance: 6 });
    let blasted = 0;

    for (const ent of nearby) {
        if (ent.id === player.id || (ent.typeId === "minecraft:player" && getPlayerTeam(ent) === playerTeam)) continue;
        const dist = Math.hypot(ent.location.x - lx, ent.location.z - lz) || 1;
        try {
            ent.applyKnockback((ent.location.x - lx) / dist, (ent.location.z - lz) / dist, 2.2, 0.8);
            ent.sendMessage("§b§l[!] You were blasted by a Wind Pearl!");
            blasted++;
        } catch (e) {}
    }
    player.sendMessage(`§b[Wind Pearl] Teleported! Blasted §e${blasted} §bnearby enemies.`);
}

function usePocketWall(player) {
    const dim = player.dimension;
    const dir = player.getViewDirection();
    const pos = player.location;
    const [dx, dz] = Math.abs(dir.x) > Math.abs(dir.z) ? [0, 1] : [1, 0];
    const [cx, cy, cz] = [Math.floor(pos.x + dir.x * 2), Math.floor(pos.y), Math.floor(pos.z + dir.z * 2)];

    consumeHeldItem(player, ITEM_POCKET_WALL);
    player.playSound("step.wood");

    for (let offset = -1; offset <= 1; offset++) {
        for (let dy = 0; dy <= 2; dy++) {
            setBlockAndTrack(dim, { x: cx + dx * offset, y: cy + dy, z: cz + dz * offset }, "minecraft:oak_planks");
        }
    }
    player.sendMessage("§6[Pocket Wall] 3x3 barrier deployed!");
}

function useFrostTrap(player, targetBlockPos) {
    const teamId = getPlayerTeam(player);
    const loc = targetBlockPos || player.location;
    consumeHeldItem(player, ITEM_FROST_TRAP);

    activeTraps.push({
        teamId,
        x: Math.floor(loc.x) + 0.5,
        y: Math.floor(loc.y) + 1,
        z: Math.floor(loc.z) + 0.5,
        dimensionId: player.dimension.id
    });

    player.playSound("chime.amethyst_block");
    player.sendMessage("§b[Frost Trap] Trap armed!");
}

function checkTrapProximity() {
    for (let i = activeTraps.length - 1; i >= 0; i--) {
        const trap = activeTraps[i];

        for (const p of world.getAllPlayers()) {
            if (p.dimension.id !== trap.dimensionId) continue;
            if (getPlayerTeam(p) === trap.teamId) continue;

            const pos = p.location;
            if ((pos.x - trap.x) ** 2 + (pos.y - trap.y) ** 2 + (pos.z - trap.z) ** 2 <= 12.25) {
                triggerFrostTrap(trap, p);
                activeTraps.splice(i, 1);
                break;
            }
        }
    }
}

function triggerFrostTrap(trap, victim) {
    try {
        victim.playSound("random.glass");
        victim.addEffect("slowness", 80, { amplifier: 4, showParticles: false });
        victim.addEffect("darkness", 60, { amplifier: 0, showParticles: false });
        victim.applyDamage(2, { cause: EntityDamageCause.magic });
        victim.sendMessage("§c§l[!] You triggered a FROST TRAP! Frozen for 4 seconds!");

        const tInfo = CONFIG.TEAMS[trap.teamId];
        if (tInfo) {
            for (const p of world.getAllPlayers()) {
                if (getPlayerTeam(p) === trap.teamId) {
                    p.sendMessage(`${tInfo.colorCode}[Frost Trap] §lEnemy triggered your base trap!`);
                    p.playSound("random.orb");
                }
            }
        }
    } catch (e) {}
}

export function clearAllTraps() {
    activeTraps = [];
}
