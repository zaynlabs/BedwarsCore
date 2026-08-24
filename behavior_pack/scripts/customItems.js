import { world, system } from "@minecraft/server";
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

    const sel = player.selectedSlotIndex;
    const item = inv.getItem(sel);

    if (item?.typeId === itemTypeId) {
        if (item.amount > 1) {
            item.amount--;
            inv.setItem(sel, item);
        } else {
            inv.setItem(sel, undefined);
        }
        return;
    }

    for (let i = 0; i < inv.size; i++) {
        const it = inv.getItem(i);
        if (it?.typeId === itemTypeId) {
            if (it.amount > 1) {
                it.amount--;
                inv.setItem(i, it);
            } else {
                inv.setItem(i, undefined);
            }
            break;
        }
    }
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
    const livingPlayers = [];
    for (const p of world.getAllPlayers()) {
        if (p.id !== spectator.id && !isPlayerEliminated(p.id) && p.isValid) {
            livingPlayers.push(p);
        }
    }

    if (livingPlayers.length === 0) {
        spectator.sendMessage("§7[Spectator] No living players found to spectate.");
        return;
    }

    const form = new ActionFormData()
        .title("§lTeleport to Player / Teleportieren")
        .body("§7Select a living player to teleport to:");

    livingPlayers.forEach((p) => {
        const team = getPlayerTeam(p);
        const tInfo = CONFIG.TEAMS[team] || { name: "Player", colorCode: "§f" };
        form.button(`${tInfo.colorCode}§l${p.name} §r§8(Team ${tInfo.name})`);
    });

    form.show(spectator).then((res) => {
        if (res.canceled || res.selection >= livingPlayers.length) return;
        const target = livingPlayers[res.selection];
        if (target && target.isValid) {
            spectator.teleport(target.location, { dimension: target.dimension });
            try {
                spectator.runCommand(`camera @s set minecraft:free pos ^ ^2 ^-3`);
            } catch (e) {}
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
                const it = inv.getItem(i);
                if (it?.typeId === "bw:guardian_feather") {
                    featherSlot = i;
                    break;
                }
            }

            if (featherSlot !== -1) {
                const item = inv.getItem(featherSlot);
                if (item.amount > 1) {
                    item.amount--;
                    inv.setItem(featherSlot, item);
                } else {
                    inv.setItem(featherSlot, undefined);
                }

                // Save from void: find safe position above and apply Slow Falling
                const pPos = player.location;
                const safeY = Math.max(pPos.y + 25, 65);
                player.teleport({ x: pPos.x, y: safeY, z: pPos.z });
                try {
                    player.runCommand("effect @s slow_falling 4 0 true");
                } catch (e) {}

                player.playSound("beacon.activate");
                player.playSound("random.totem");
                player.sendMessage("§b§l[Guardian Feather] §eYour Guardian Feather saved you from the abyss!");
            }
        }
    }
}

function handleItemAction(player, itemTypeId, targetBlockPos = null) {
    if (itemTypeId === ITEM_BRIDGE_WAND) useBridgeWand(player);
    else if (itemTypeId === ITEM_WIND_PEARL) useWindPearl(player);
    else if (itemTypeId === ITEM_POCKET_WALL) usePocketWall(player);
    else if (itemTypeId === ITEM_FROST_TRAP) useFrostTrap(player, targetBlockPos);
    else if (itemTypeId === ITEM_FIREBALL) useFireball(player);
    else if (itemTypeId === ITEM_POPUP_TOWER) usePopupTower(player, targetBlockPos);
    else if (itemTypeId === "minecraft:milk_bucket") useMilkBucket(player);
    else if (itemTypeId === "minecraft:tnt" && targetBlockPos) usePrimedTNT(player, targetBlockPos);
}

/**
 * Bedwars Fireball (Ghast Fireball Projectile / Fireball Jumping)
 */
function useFireball(player) {
    const dim = player.dimension;
    const dir = player.getViewDirection();
    const pos = player.location;

    consumeHeldItem(player, ITEM_FIREBALL);
    player.playSound("mob.ghast.fireball");

    // Spawn fireball projectile
    try {
        const spawnLoc = { x: pos.x + dir.x * 1.5, y: pos.y + dir.y * 1.5 + 1.2, z: pos.z + dir.z * 1.5 };
        const fireball = dim.spawnEntity("minecraft:small_fireball", spawnLoc);
        if (fireball) {
            fireball.applyImpulse({ x: dir.x * 1.8, y: dir.y * 1.8, z: dir.z * 1.8 });
        }
    } catch (e) {
        // Fallback: apply direct knockback/fireball jump if projectile fails
        player.applyKnockback(-dir.x, -dir.z, 2.0, 1.2);
    }
}

/**
 * Primed TNT: 3-Second Instant Fuse
 */
function usePrimedTNT(player, targetPos) {
    const dim = player.dimension;
    consumeHeldItem(player, "minecraft:tnt");

    try {
        const spawnPos = { x: Math.floor(targetPos.x) + 0.5, y: Math.floor(targetPos.y) + 1.0, z: Math.floor(targetPos.z) + 0.5 };
        const tnt = dim.spawnEntity("minecraft:tnt", spawnPos);
        dim.playSound("random.fuse", spawnPos);

        // 3-second fuse (60 ticks)
        system.runTimeout(() => {
            if (tnt && tnt.isValid) {
                const tLoc = tnt.location;
                try { tnt.remove(); } catch (e) {}
                dim.createExplosion(tLoc, 3.2, { breaksBlocks: false, causesFire: false });

                // Push & damage players in radius
                for (const p of world.getAllPlayers()) {
                    if (p.dimension.id === dim.id) {
                        const pl = p.location;
                        const dist = Math.hypot(pl.x - tLoc.x, pl.y - tLoc.y, pl.z - tLoc.z);
                        if (dist <= 6) {
                            const dx = pl.x - tLoc.x;
                            const dz = pl.z - tLoc.z;
                            p.applyKnockback((dx / (dist || 1)), (dz / (dist || 1)), 2.5 * (1 - dist / 7), 1.0);
                            p.applyDamage(Math.max(2, Math.round(12 * (1 - dist / 7))));
                        }
                    }
                }
            }
        }, 60);
    } catch (e) {}
}

/**
 * Pop-up Tower: 1x1 5-block high ladder defense tower
 */
function usePopupTower(player, targetPos) {
    const dim = player.dimension;
    const basePos = targetPos || player.location;
    const startX = Math.floor(basePos.x);
    const startY = Math.floor(basePos.y) + (targetPos ? 1 : 0);
    const startZ = Math.floor(basePos.z);

    consumeHeldItem(player, ITEM_POPUP_TOWER);
    player.playSound("dig.wood");

    const teamId = getPlayerTeam(player);
    const wool = CONFIG.TEAMS[teamId]?.woolBlock || "minecraft:white_wool";

    for (let dy = 0; dy < 5; dy++) {
        const y = startY + dy;
        try {
            const block = dim.getBlock({ x: startX, y, z: startZ });
            if (block && (block.isAir || block.isLiquid)) {
                block.setType(wool);
                trackBlockPlaced({ x: startX, y, z: startZ }, dim.id);
            }
            // Add ladder on side
            const ladderBlock = dim.getBlock({ x: startX, y, z: startZ + 1 });
            if (ladderBlock && (ladderBlock.isAir || ladderBlock.isLiquid)) {
                ladderBlock.setType("minecraft:ladder");
                trackBlockPlaced({ x: startX, y, z: startZ + 1 }, dim.id);
            }
        } catch (e) {}
    }

    player.sendMessage("§6[Pop-up Tower] 5-block tower deployed!");
}

/**
 * Milk Bucket: Clears Traps and Negative Effects
 */
function useMilkBucket(player) {
    try {
        player.runCommand("effect @s clear");
        player.sendMessage("§f[Milk Bucket] Negative effects and trap debuffs cleared!");
        player.playSound("random.burp");
    } catch (e) {}
}

function useBridgeWand(player) {
    const teamId = getPlayerTeam(player);
    const woolBlock = CONFIG.TEAMS[teamId]?.woolBlock || "minecraft:white_wool";
    const dim = player.dimension;
    const dir = player.getViewDirection();
    const pos = player.location;

    consumeHeldItem(player, ITEM_BRIDGE_WAND);
    player.playSound("random.bow");
    player.playSound("dig.cloth");

    let count = 0;
    for (let d = 1; d <= 15; d++) {
        const bx = Math.floor(pos.x + dir.x * d);
        const by = Math.floor(pos.y + dir.y * d * 0.5 - 0.5);
        const bz = Math.floor(pos.z + dir.z * d);

        try {
            const block = dim.getBlock({ x: bx, y: by, z: bz });
            if (block && (block.isAir || block.isLiquid)) {
                block.setType(woolBlock);
                trackBlockPlaced({ x: bx, y: by, z: bz }, dim.id);
                count++;
            }
        } catch (e) {}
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
        const bx = Math.floor(pos.x + dir.x * d);
        const by = Math.floor(pos.y + dir.y * d);
        const bz = Math.floor(pos.z + dir.z * d);

        try {
            const block = dim.getBlock({ x: bx, y: by, z: bz });
            if (block && !block.isAir && !block.isLiquid) {
                lx = bx - dir.x * 0.8;
                ly = by + 1;
                lz = bz - dir.z * 0.8;
                break;
            }
        } catch (e) {}
    }

    player.teleport({ x: lx, y: ly, z: lz }, { dimension: dim });
    player.playSound("random.explode");
    try { player.runCommand("effect @s slow_falling 3 0 true"); } catch (e) {}

    const playerTeam = getPlayerTeam(player);
    const nearby = dim.getEntities({ location: { x: lx, y: ly, z: lz }, maxDistance: 6 });
    let blasted = 0;

    for (const ent of nearby) {
        if (ent.id === player.id) continue;
        if (ent.typeId === "minecraft:player" && getPlayerTeam(ent) === playerTeam) continue;

        const ep = ent.location;
        const dx = ep.x - lx;
        const dz = ep.z - lz;
        const dist = Math.hypot(dx, dz) || 1;

        try {
            ent.applyKnockback(dx / dist, dz / dist, 2.2, 0.8);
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

    consumeHeldItem(player, ITEM_POCKET_WALL);
    player.playSound("dig.wood");

    const isEW = Math.abs(dir.x) > Math.abs(dir.z);
    const cx = Math.floor(pos.x + dir.x * 2);
    const cy = Math.floor(pos.y);
    const cz = Math.floor(pos.z + dir.z * 2);

    for (let dy = 0; dy < 3; dy++) {
        for (let dw = -1; dw <= 1; dw++) {
            const bx = isEW ? cx : cx + dw;
            const by = cy + dy;
            const bz = isEW ? cz + dw : cz;

            try {
                const block = dim.getBlock({ x: bx, y: by, z: bz });
                if (block && (block.isAir || block.isLiquid)) {
                    block.setType("minecraft:oak_planks");
                    trackBlockPlaced({ x: bx, y: by, z: bz }, dim.id);
                }
            } catch (e) {}
        }
    }
    player.sendMessage("§6[Pocket Wall] 3x3 Barrier deployed!");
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
        victim.runCommand("effect @s slowness 4 4 true");
        victim.runCommand("effect @s darkness 3 0 true");
        victim.runCommand("damage @s 2 magic");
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
