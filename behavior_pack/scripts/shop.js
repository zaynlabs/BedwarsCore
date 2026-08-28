import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { CONFIG, getMapConfig } from "./storage.js";
import { getPlayerTeam, getGameState, GAME_STATES } from "./gameState.js";

/**
 * Bedwars Economy Engine: Shop & Team Upgrades
 */
export const CURRENCIES = {
    IRON: "minecraft:iron_ingot",
    GOLD: "minecraft:gold_ingot",
    DIAMOND: "minecraft:diamond",
    EMERALD: "minecraft:emerald"
};

export const SWORD_TIERS = ["minecraft:wooden_sword", "minecraft:stone_sword", "minecraft:iron_sword", "minecraft:diamond_sword"];
export const ARMOR_TIERS = ["none", "chainmail", "iron", "diamond"];

export const TOOL_TIER_CONFIG = {
    pickaxe: {
        1: { typeId: "minecraft:wooden_pickaxe", efficiency: 1 },
        2: { typeId: "minecraft:iron_pickaxe", efficiency: 2 },
        3: { typeId: "minecraft:golden_pickaxe", efficiency: 3 },
        4: { typeId: "minecraft:diamond_pickaxe", efficiency: 3 }
    },
    axe: {
        1: { typeId: "minecraft:wooden_axe", efficiency: 1 },
        2: { typeId: "minecraft:stone_axe", efficiency: 1 },
        3: { typeId: "minecraft:iron_axe", efficiency: 2 },
        4: { typeId: "minecraft:diamond_axe", efficiency: 3 }
    }
};

export const getPlayerTier = (player, propKey, def = 0) => {
    try { const val = player.getDynamicProperty(propKey); return typeof val === "number" ? val : def; } catch (e) { return def; }
};

export const setPlayerTier = (player, propKey, tier) => {
    try { player.setDynamicProperty(propKey, tier); } catch (e) {}
};

export function createEnchantedTool(typeId, efficiencyLevel = 0) {
    const item = new ItemStack(typeId, 1);
    if (efficiencyLevel > 0) {
        try { item.getComponent("minecraft:enchantable")?.addEnchantment({ type: "efficiency", level: efficiencyLevel }); } catch (e) {}
    }
    return item;
}

const getCurrencyName = (typeId) => ({
    [CURRENCIES.IRON]: "§fIron",
    [CURRENCIES.GOLD]: "§6Gold",
    [CURRENCIES.DIAMOND]: "§bDiamond",
    [CURRENCIES.EMERALD]: "§aEmerald"
})[typeId] || "Currency";

export function countCurrency(player, currencyTypeId) {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return 0;
    let total = 0;
    for (let i = 0; i < inv.size; i++) {
        const item = inv.getItem(i);
        if (item?.typeId === currencyTypeId) total += item.amount;
    }
    return total;
}

export function deductCurrency(player, currencyTypeId, amount) {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return false;
    let rem = amount;
    for (let i = 0; i < inv.size; i++) {
        const item = inv.getItem(i);
        if (item?.typeId === currencyTypeId) {
            if (item.amount <= rem) {
                rem -= item.amount;
                inv.setItem(i, undefined);
            } else {
                item.amount -= rem;
                inv.setItem(i, item);
                rem = 0;
            }
            if (rem <= 0) break;
        }
    }
    return rem <= 0;
}

export function getTargetSlotForItem(typeId) {
    if (typeId.endsWith("_sword")) return 0;
    if (typeId.endsWith("_wool") || typeId === "minecraft:oak_planks" || typeId === "minecraft:end_stone" || typeId === "minecraft:obsidian") return 1;
    if (typeId.endsWith("_pickaxe") || typeId.endsWith("_axe") || typeId.endsWith("_shovel") || typeId.endsWith("_hoe") || typeId === "minecraft:shears") return 2;
    if (["minecraft:golden_apple", "minecraft:apple", "minecraft:bread", "minecraft:cooked_beef"].includes(typeId)) return 7;
    return -1;
}

export function addItemWithSlotRouting(player, itemStack) {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return;

    const targetSlot = getTargetSlotForItem(itemStack.typeId);
    if (targetSlot !== -1) {
        const currentItem = inv.getItem(targetSlot);
        if (!currentItem) {
            inv.setItem(targetSlot, itemStack);
            return;
        } else if (currentItem.typeId === itemStack.typeId && currentItem.amount < currentItem.maxAmount) {
            const space = currentItem.maxAmount - currentItem.amount;
            if (itemStack.amount <= space) {
                currentItem.amount += itemStack.amount;
                inv.setItem(targetSlot, currentItem);
                return;
            } else {
                itemStack.amount -= space;
                currentItem.amount = currentItem.maxAmount;
                inv.setItem(targetSlot, currentItem);
            }
        }
    }
    inv.addItem(itemStack);
}

export function tryPurchase(player, itemTypeId, count, costTypeId, costAmount, displayName, reopenCallback = null) {
    const balance = countCurrency(player, costTypeId);
    if (balance < costAmount) {
        player.sendMessage(`§c[Shop] You need ${costAmount} ${getCurrencyName(costTypeId)}§c! (You have ${balance})`);
        player.playSound("note.bass");
        if (reopenCallback) system.run(() => reopenCallback(player));
        return false;
    }

    deductCurrency(player, costTypeId, costAmount);
    addItemWithSlotRouting(player, new ItemStack(itemTypeId, count));
    player.sendMessage(`§a[Shop] Purchased ${displayName || itemTypeId} §afor ${costAmount} ${getCurrencyName(costTypeId)}§a!`);
    player.playSound("random.pop");

    if (reopenCallback) system.run(() => reopenCallback(player));
    return true;
}

function handleTierUpgrade(player, { propKey, currentTier, maxTier, tiers, onUpgrade, reopen }) {
    if (currentTier >= maxTier) {
        player.sendMessage("§e[Shop] Already maxed!");
        return;
    }
    const req = tiers[currentTier];
    if (countCurrency(player, req.type) >= req.amount) {
        deductCurrency(player, req.type, req.amount);
        const nextTier = currentTier + 1;
        setPlayerTier(player, propKey, nextTier);
        onUpgrade(nextTier, req);
        player.sendMessage(`§a[Shop] Upgraded to ${req.name}!`);
        player.playSound("random.pop");
    } else {
        player.sendMessage(`§c[Shop] You need ${req.amount} ${getCurrencyName(req.type)}!`);
        player.playSound("note.bass");
    }
    if (reopen) system.run(() => reopen(player));
}

export function openShopMenu(player) {
    const b = [CURRENCIES.IRON, CURRENCIES.GOLD, CURRENCIES.DIAMOND, CURRENCIES.EMERALD].map(c => countCurrency(player, c));
    new ActionFormData()
        .title("§6§lBedwars Item Shop")
        .body(`§7Balance: §f• ${b[0]} Fe  §6• ${b[1]} Au  §b• ${b[2]} Dia  §a• ${b[3]} Em\n\n§7Categories:`)
        .button("§e§lBlocks\n§8Wool, Wood, End Stone, Obsidian", "textures/blocks/wool_colored_white")
        .button("§c§lWeapons & Tools\n§8Swords, Pickaxes, Axes", "textures/items/iron_sword")
        .button("§b§lArmor\n§8Chainmail, Iron, Diamond", "textures/items/iron_chestplate")
        .button("§4§lRanged & Explosives\n§8Bows, Arrows, TNT, Fireballs", "textures/items/bow_standby")
        .button("§d§lTactical & Utilities\n§8Buckets, Pop-up Towers, Magic", "textures/items/ender_pearl")
        .button("§7Close")
        .show(player).then((res) => {
            if (res.canceled || res.selection === 5) return;
            [openBlocksCategory, openWeaponsCategory, openArmorCategory, openRangedCategory, openUtilityCategory][res.selection]?.(player);
        });
}

export function openBlocksCategory(player) {
    const teamId = getPlayerTeam(player) || "white";
    const teamWool = { red: "minecraft:red_wool", blue: "minecraft:blue_wool", green: "minecraft:lime_wool", yellow: "minecraft:yellow_wool" }[teamId] || "minecraft:white_wool";

    const items = [
        { type: teamWool, count: 16, costType: CURRENCIES.IRON, cost: 4, name: "16x Wool", label: "§f16x Team Wool\n§7Cost: §f4 Iron", icon: "textures/blocks/wool_colored_white" },
        { type: "minecraft:oak_planks", count: 16, costType: CURRENCIES.GOLD, cost: 4, name: "16x Oak Planks", label: "§616x Oak Planks\n§7Cost: §64 Gold", icon: "textures/blocks/planks_oak" },
        { type: "minecraft:end_stone", count: 12, costType: CURRENCIES.IRON, cost: 24, name: "12x End Stone", label: "§e12x End Stone\n§7Cost: §f24 Iron", icon: "textures/blocks/end_stone" },
        { type: "minecraft:obsidian", count: 4, costType: CURRENCIES.EMERALD, cost: 4, name: "4x Obsidian", label: "§54x Obsidian\n§7Cost: §a4 Emeralds", icon: "textures/blocks/obsidian" }
    ];

    const form = new ActionFormData().title("§e§lShop: Blocks").body("§7Purchased blocks (Stay-in-Shop Mode enabled):");
    items.forEach(i => form.button(i.label, i.icon));
    form.button("§7« Back");

    form.show(player).then((res) => {
        if (res.canceled || res.selection === items.length) { openShopMenu(player); return; }
        const item = items[res.selection];
        tryPurchase(player, item.type, item.count, item.costType, item.cost, item.name, openBlocksCategory);
    });
}

export function openWeaponsCategory(player) {
    const curSword = getPlayerTier(player, "bw:sword_tier", 0);
    const curPick = getPlayerTier(player, "bw:pickaxe_tier", 1);
    const curAxe = getPlayerTier(player, "bw:axe_tier", 0);

    const swordLabels = ["§7Default", "§eStone Sword (10 Iron)", "§fIron Sword (7 Gold)", "§bDiamond Sword (4 Emeralds)"];
    const pickLabels = ["", "§7Default (Wood)", "§fIron Pickaxe (10 Iron)", "§6Gold Pickaxe (3 Gold)", "§bDiamond Pickaxe (6 Emeralds)"];
    const axeLabels = ["§fWood Axe (10 Iron)", "§7Stone Axe (10 Iron)", "§fIron Axe (3 Gold)", "§bDiamond Axe (6 Emeralds)"];

    new ActionFormData()
        .title("§c§lShop: Weapons & Tools")
        .body("§7Permanent Tier Upgrades (persist through death with 1 downgrade):")
        .button(`§c§lSword Tier\n${curSword < 3 ? swordLabels[curSword + 1] : "§aMAXED (Diamond)"}`, "textures/items/iron_sword")
        .button(`§6§lPickaxe Tier\n${curPick < 4 ? pickLabels[curPick + 1] : "§aMAXED (Diamond)"}`, "textures/items/iron_pickaxe")
        .button(`§e§lAxe Tier\n${curAxe < 4 ? axeLabels[curAxe] : "§aMAXED (Diamond)"}`, "textures/items/iron_axe")
        .button("§fShears (Permanent)\n§7Cost: §f20 Iron", "textures/items/shears")
        .button("§7« Back")
        .show(player).then((res) => {
            if (res.canceled || res.selection === 4) { openShopMenu(player); return; }
            if (res.selection === 0) {
                handleTierUpgrade(player, {
                    propKey: "bw:sword_tier", currentTier: curSword, maxTier: 3,
                    tiers: [
                        { type: CURRENCIES.IRON, amount: 10, name: "Stone Sword" },
                        { type: CURRENCIES.GOLD, amount: 7, name: "Iron Sword" },
                        { type: CURRENCIES.EMERALD, amount: 4, name: "Diamond Sword" }
                    ],
                    onUpgrade: (tier) => addItemWithSlotRouting(player, new ItemStack(SWORD_TIERS[tier], 1)),
                    reopen: openWeaponsCategory
                });
            } else if (res.selection === 1) {
                handleTierUpgrade(player, {
                    propKey: "bw:pickaxe_tier", currentTier: curPick, maxTier: 4,
                    tiers: {
                        1: { type: CURRENCIES.IRON, amount: 10, name: "Iron Pickaxe" },
                        2: { type: CURRENCIES.GOLD, amount: 3, name: "Gold Pickaxe (Efficiency III)" },
                        3: { type: CURRENCIES.EMERALD, amount: 6, name: "Diamond Pickaxe (Efficiency III)" }
                    },
                    onUpgrade: (tier) => {
                        const cfg = TOOL_TIER_CONFIG.pickaxe[tier];
                        addItemWithSlotRouting(player, createEnchantedTool(cfg.typeId, cfg.efficiency));
                    },
                    reopen: openWeaponsCategory
                });
            } else if (res.selection === 2) {
                handleTierUpgrade(player, {
                    propKey: "bw:axe_tier", currentTier: curAxe, maxTier: 4,
                    tiers: {
                        0: { type: CURRENCIES.IRON, amount: 10, name: "Wooden Axe" },
                        1: { type: CURRENCIES.IRON, amount: 10, name: "Stone Axe" },
                        2: { type: CURRENCIES.GOLD, amount: 3, name: "Iron Axe" },
                        3: { type: CURRENCIES.EMERALD, amount: 6, name: "Diamond Axe" }
                    },
                    onUpgrade: (tier) => {
                        const cfg = TOOL_TIER_CONFIG.axe[tier];
                        addItemWithSlotRouting(player, createEnchantedTool(cfg.typeId, cfg.efficiency));
                    },
                    reopen: openWeaponsCategory
                });
            } else if (res.selection === 3) {
                tryPurchase(player, "minecraft:shears", 1, CURRENCIES.IRON, 20, "Shears", openWeaponsCategory);
            }
        });
}

export function openArmorCategory(player) {
    const curArmor = getPlayerTier(player, "bw:armor_tier", 0);
    const labels = ["§7None", "§8Chainmail Armor (40 Iron)", "§fIron Armor (12 Gold)", "§bDiamond Armor (6 Emeralds)"];

    new ActionFormData()
        .title("§b§lShop: Armor")
        .body("§7Permanent Team Armor upgrades (persists through death):")
        .button(`§b§lArmor Upgrade\n${curArmor < 3 ? labels[curArmor + 1] : "§aMAXED (Diamond Armor)"}`, "textures/items/iron_chestplate")
        .button("§7« Back")
        .show(player).then((res) => {
            if (res.canceled || res.selection === 1) { openShopMenu(player); return; }
            handleTierUpgrade(player, {
                propKey: "bw:armor_tier", currentTier: curArmor, maxTier: 3,
                tiers: [
                    { type: CURRENCIES.IRON, amount: 40, name: "Chainmail Armor", prefix: "chainmail" },
                    { type: CURRENCIES.GOLD, amount: 12, name: "Iron Armor", prefix: "iron" },
                    { type: CURRENCIES.EMERALD, amount: 6, name: "Diamond Armor", prefix: "diamond" }
                ],
                onUpgrade: (tier, req) => {
                    const inv = player.getComponent("minecraft:inventory")?.container;
                    if (inv) {
                        ["boots", "leggings", "chestplate", "helmet"].forEach(slot => {
                            inv.addItem(new ItemStack(`minecraft:${req.prefix}_${slot}`, 1));
                        });
                    }
                },
                reopen: openArmorCategory
            });
        });
}

export function openRangedCategory(player) {
    const items = [
        { type: "bw:fireball", count: 1, costType: CURRENCIES.IRON, cost: 40, name: "Bedwars Fireball", label: "§6Bedwars Fireball\n§7Cost: §f40 Iron", icon: "textures/items/fireball" },
        { type: "minecraft:tnt", count: 1, costType: CURRENCIES.GOLD, cost: 4, name: "Primed TNT", label: "§cPrimed TNT\n§7Cost: §64 Gold", icon: "textures/blocks/tnt_side" },
        { type: "minecraft:bow", count: 1, costType: CURRENCIES.GOLD, cost: 12, name: "Regular Bow", label: "§eRegular Bow\n§7Cost: §612 Gold", icon: "textures/items/bow_standby" },
        { type: "minecraft:bow", count: 1, costType: CURRENCIES.GOLD, cost: 24, name: "Power I Bow", label: "§bPower I Bow\n§7Cost: §624 Gold", icon: "textures/items/bow_standby", ench: { type: "power", level: 1 } },
        { type: "minecraft:bow", count: 1, costType: CURRENCIES.EMERALD, cost: 6, name: "Punch I Bow", label: "§aPunch I Bow\n§7Cost: §a6 Emeralds", icon: "textures/items/bow_standby", ench: { type: "punch", level: 1 } },
        { type: "minecraft:arrow", count: 8, costType: CURRENCIES.GOLD, cost: 2, name: "8x Arrows", label: "§f8x Arrows\n§7Cost: §62 Gold", icon: "textures/items/arrow" }
    ];

    const form = new ActionFormData().title("§4§lShop: Ranged & Explosives").body("§7Ranged weapons & explosives:");
    items.forEach(i => form.button(i.label, i.icon));
    form.button("§7« Back");

    form.show(player).then((res) => {
        if (res.canceled || res.selection === items.length) { openShopMenu(player); return; }
        const item = items[res.selection];
        if (item.ench) {
            if (countCurrency(player, item.costType) >= item.cost) {
                deductCurrency(player, item.costType, item.cost);
                const bow = new ItemStack("minecraft:bow", 1);
                try { bow.getComponent("minecraft:enchantable")?.addEnchantment(item.ench); } catch (e) {}
                addItemWithSlotRouting(player, bow);
                player.sendMessage(`§a[Shop] Purchased ${item.name}!`);
                player.playSound("random.pop");
            } else {
                player.sendMessage(`§c[Shop] You need ${item.cost} ${getCurrencyName(item.costType)}!`);
                player.playSound("note.bass");
            }
            openRangedCategory(player);
        } else {
            tryPurchase(player, item.type, item.count, item.costType, item.cost, item.name, openRangedCategory);
        }
    });
}

export function openUtilityCategory(player) {
    const items = [
        { type: "minecraft:golden_apple", count: 1, costType: CURRENCIES.GOLD, cost: 3, name: "Golden Apple", label: "§eGolden Apple\n§7Cost: §63 Gold", icon: "textures/items/apple_golden" },
        { type: "minecraft:water_bucket", count: 1, costType: CURRENCIES.GOLD, cost: 3, name: "Water Bucket", label: "§bWater Bucket\n§7Cost: §63 Gold", icon: "textures/items/bucket_water" },
        { type: "minecraft:milk_bucket", count: 1, costType: CURRENCIES.GOLD, cost: 1, name: "Milk Bucket", label: "§fMilk Bucket (Clear Traps)\n§7Cost: §61 Gold", icon: "textures/items/bucket_milk" },
        { type: "bw:popup_tower", count: 1, costType: CURRENCIES.IRON, cost: 24, name: "Pop-up Tower", label: "§6Pop-up Tower (5-Block)\n§7Cost: §f24 Iron", icon: "textures/items/chest" },
        { type: "bw:bridge_wand", count: 1, costType: CURRENCIES.GOLD, cost: 4, name: "Bridge Wand", label: "§bBridge Wand\n§7Cost: §64 Gold", icon: "textures/items/blaze_rod" },
        { type: "bw:wind_pearl", count: 1, costType: CURRENCIES.EMERALD, cost: 4, name: "Wind Pearl", label: "§dWind Pearl\n§7Cost: §a4 Emeralds", icon: "textures/items/ender_pearl" },
        { type: "bw:pocket_wall", count: 1, costType: CURRENCIES.IRON, cost: 24, name: "Pocket Wall", label: "§6Pocket Wall\n§7Cost: §f24 Iron", icon: "textures/items/oak_hanging_sign" },
        { type: "bw:frost_trap", count: 1, costType: CURRENCIES.GOLD, cost: 2, name: "Frost Trap", label: "§bFrost Trap\n§7Cost: §62 Gold", icon: "textures/items/prismarine_shard" },
        { type: "bw:guardian_feather", count: 1, costType: CURRENCIES.EMERALD, cost: 3, name: "Guardian Feather", label: "§fGuardian Feather\n§7Cost: §a3 Emeralds", icon: "textures/items/feather" }
    ];

    const form = new ActionFormData().title("§d§lShop: Tactical & Utilities").body("§7Defensive utilities & magic items:");
    items.forEach(i => form.button(i.label, i.icon));
    form.button("§7« Back");

    form.show(player).then((res) => {
        if (res.canceled || res.selection === items.length) { openShopMenu(player); return; }
        const item = items[res.selection];
        tryPurchase(player, item.type, item.count, item.costType, item.cost, item.name, openUtilityCategory);
    });
}

let teamUpgrades = {};
let upgradesIntervalId = null;

export function resetUpgrades() {
    teamUpgrades = {};
    for (const key of Object.keys(CONFIG.TEAMS)) {
        teamUpgrades[key] = { sharpness: false, protectionTier: 0, healPool: false, hasteTier: 0 };
    }
}

export function initUpgrades() {
    resetUpgrades();
    if (upgradesIntervalId !== null) system.clearRun(upgradesIntervalId);

    upgradesIntervalId = system.runInterval(() => {
        if (getGameState() !== GAME_STATES.PLAYING) return;
        const config = getMapConfig();

        for (const player of world.getAllPlayers()) {
            const teamId = getPlayerTeam(player);
            const perks = teamUpgrades[teamId];
            if (!teamId || !perks) continue;

            if (perks.hasteTier > 0) try { player.addEffect("haste", 80, { amplifier: perks.hasteTier - 1, showParticles: false }); } catch (e) {}
            if (perks.sharpness) try { player.addEffect("strength", 80, { amplifier: 0, showParticles: false }); } catch (e) {}
            if (perks.protectionTier > 0) try { player.addEffect("resistance", 80, { amplifier: perks.protectionTier - 1, showParticles: false }); } catch (e) {}
            if (perks.healPool) {
                const sp = config.teams[teamId]?.spawn;
                if (sp) {
                    const pPos = player.location;
                    if ((pPos.x - sp.x) ** 2 + (pPos.y - sp.y) ** 2 + (pPos.z - sp.z) ** 2 <= 256) {
                        try { player.addEffect("regeneration", 80, { amplifier: 0, showParticles: false }); } catch (e) {}
                    }
                }
            }
        }
    }, 40);
}

export function openUpgradesMenu(player) {
    const teamId = getPlayerTeam(player);
    if (!teamId || !CONFIG.TEAMS[teamId]) {
        player.sendMessage("§c[Upgrades] You are not currently assigned to a team!");
        return;
    }

    if (!teamUpgrades[teamId]) teamUpgrades[teamId] = { sharpness: false, protectionTier: 0, healPool: false, hasteTier: 0 };
    const perks = teamUpgrades[teamId];
    const diamondBalance = countCurrency(player, CURRENCIES.DIAMOND);
    const tInfo = CONFIG.TEAMS[teamId];

    const protCosts = [2, 4, 8, 16];
    const protLabel = perks.protectionTier >= 4 ? "§aMAXED (Prot IV)" : `§eTier ${perks.protectionTier + 1} §7(§b${protCosts[perks.protectionTier]} Dia§7)`;
    const hasteCosts = [2, 4];
    const hasteLabel = perks.hasteTier >= 2 ? "§aMAXED (Haste II)" : `§eTier ${perks.hasteTier + 1} §7(§b${hasteCosts[perks.hasteTier]} Dia§7)`;

    new ActionFormData()
        .title(`${tInfo.colorCode}§lTeam ${tInfo.name} Upgrades`)
        .body(`§7Balance: §b§l${diamondBalance} §r§bDiamonds\n\n§7Permanent Team Upgrades:`)
        .button(`§c§lSharpened Swords\n${perks.sharpness ? "§aUNLOCKED" : "§7Cost: §b4 Diamonds"}`, "textures/items/iron_sword")
        .button(`§b§lReinforced Armor\n${protLabel}`, "textures/items/diamond_chestplate")
        .button(`§d§lHeal Pool\n${perks.healPool ? "§aUNLOCKED" : "§7Cost: §b1 Diamond"}`, "textures/items/potion_bottle_heal")
        .button(`§6§lManiac Miner\n${hasteLabel}`, "textures/items/diamond_pickaxe")
        .button("§7Close")
        .show(player).then((res) => {
            if (res.canceled || res.selection === 4) return;

            const tryUpgrade = (cond, cost, onUnlock, name) => {
                if (cond) { player.sendMessage("§e[Upgrades] Already unlocked/maxed!"); return; }
                if (countCurrency(player, CURRENCIES.DIAMOND) >= cost) {
                    deductCurrency(player, CURRENCIES.DIAMOND, cost);
                    onUnlock();
                    broadcastTeamUpgrade(teamId, name);
                } else player.sendMessage(`§c[Upgrades] You need ${cost} Diamonds!`);
            };

            if (res.selection === 0) tryUpgrade(perks.sharpness, 4, () => perks.sharpness = true, "Sharpened Swords");
            else if (res.selection === 1) tryUpgrade(perks.protectionTier >= 4, protCosts[perks.protectionTier], () => { perks.protectionTier++; }, `Reinforced Armor ${perks.protectionTier + 1}`);
            else if (res.selection === 2) tryUpgrade(perks.healPool, 1, () => perks.healPool = true, "Heal Pool");
            else if (res.selection === 3) tryUpgrade(perks.hasteTier >= 2, hasteCosts[perks.hasteTier], () => { perks.hasteTier++; }, `Maniac Miner ${perks.hasteTier + 1}`);
        });
}

function broadcastTeamUpgrade(teamId, upgradeName) {
    const tInfo = CONFIG.TEAMS[teamId];
    for (const p of world.getAllPlayers()) {
        if (getPlayerTeam(p) === teamId) {
            p.sendMessage(`${tInfo.colorCode}[Bedwars] §lTeam Upgrade: §e${upgradeName} §7unlocked!`);
            p.playSound("random.levelup");
        }
    }
}

