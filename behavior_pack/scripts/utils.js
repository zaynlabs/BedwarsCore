import { system, GameMode } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";

/**
 * 2D & 3D Vector Math and Distance Helpers
 */
export const distSq = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
export const distSq2D = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
export const dist = (a, b) => Math.sqrt(distSq(a, b));
export const dist2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const formatCoords = (pos) => pos ? `${Math.floor(pos.x)}, ${Math.floor(pos.y)}, ${Math.floor(pos.z)}` : "None";

/**
 * Spawn a vertical beam/column of particles at a location
 */
export function spawnParticleBeam(dimension, particleId, loc, height = 2.5, step = 0.5) {
    if (!dimension || !loc) return;
    for (let dy = 0.5; dy <= height; dy += step) {
        try {
            dimension.spawnParticle(particleId, { x: loc.x + 0.5, y: loc.y + dy, z: loc.z + 0.5 });
        } catch (e) {}
    }
}

/**
 * Declarative ActionForm Menu Helper
 */
export function showActionMenu(player, { title, body = "", buttons = [] }) {
    system.run(() => {
        const form = new ActionFormData().title(title);
        if (body) form.body(body);
        buttons.forEach(([label, icon]) => {
            if (icon) form.button(label, icon);
            else form.button(label);
        });

        form.show(player).then((res) => {
            if (res.canceled || res.selection === undefined) return;
            const btn = buttons[res.selection];
            if (btn && typeof btn[2] === "function") {
                btn[2]();
            }
        });
    });
}

/**
 * Clears player inventory, equipment/armor slots, and potion effects cleanly
 */
export function clearPlayerFull(player, gameMode = null) {
    try {
        const inv = player.getComponent("minecraft:inventory")?.container;
        if (inv) inv.clearAll();
        const equippable = player.getComponent("minecraft:equippable");
        if (equippable) {
            ["Head", "Chest", "Legs", "Feet", "Offhand"].forEach((slot) => {
                try { equippable.setEquipment(slot, undefined); } catch (e) {}
            });
        }
        player.clearEffects();
        if (gameMode) player.setGameMode(gameMode);
    } catch (e) {}
}