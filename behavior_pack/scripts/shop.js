import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { CONFIG, getMapConfig } from "./storage.js";
import { getPlayerTeam, getGameState, GAME_STATES } from "./gameState.js";
import { t } from "./i18n.js";

/**
 * Bedwars Economy Engine: Shop & Team Upgrades
 */

export const CURRENCIES = {
    IRON: "minecraft:iron_ingot",
    GOLD: "minecraft:gold_ingot",
    DIAMOND: "minecraft:diamond",
    EMERALD: "minecraft:emerald"
};

export const SWORD_TIERS = [
    "minecraft:wooden_sword",
    "minecraft:stone_sword",
    "minecraft:iron_sword",
    "minecraft:diamond_sword"
];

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

export function getPlayerTier(player, propKey, defaultTier = 0) {
    try {
        const val = player.getDynamicProperty(propKey);
        return typeof val === "number" ? val : defaultTier;
    } catch (e) {
        return defaultTier;
    }
}

export function setPlayerTier(player, propKey, tier) {
    try {
        player.setDynamicProperty(propKey, tier);
    } catch (e) {}
}

export function createEnchantedTool(typeId, efficiencyLevel = 0) {
    const item = new ItemStack(typeId, 1);
    if (efficiencyLevel > 0) {
        try {
            const ench = item.getComponent("minecraft:enchantable");
            ench?.addEnchantment({ type: "efficiency", level: efficiencyLevel });
        } catch (e) {}
    }
    return item;
}

function getCurrencyName(typeId) {
    if (typeId === CURRENCIES.IRON) return "§fIron";
    if (typeId === CURRENCIES.GOLD) return "§6Gold";
    if (typeId === CURRENCIES.DIAMOND) return "§bDiamond";
    if (typeId === CURRENCIES.EMERALD) return "§aEmerald";
    return "Currency";
}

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
    if (typeId.endsWith("_sword")) return 0; // Slot 1
    if (typeId.endsWith("_wool") || typeId === "minecraft:oak_planks" || typeId === "minecraft:end_stone" || typeId === "minecraft:obsidian") return 1; // Slot 2
    if (typeId.endsWith("_pickaxe") || typeId.endsWith("_axe") || typeId.endsWith("_shovel") || typeId.endsWith("_hoe") || typeId === "minecraft:shears") return 2; // Slot 3
    if (typeId === "minecraft:golden_apple" || typeId === "minecraft:apple" || typeId === "minecraft:bread" || typeId === "minecraft:cooked_beef") return 7; // Slot 8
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

    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return false;

    deductCurrency(player, costTypeId, costAmount);
    addItemWithSlotRouting(player, new ItemStack(itemTypeId, count));
    player.sendMessage(`§a[Shop] Purchased ${displayName || itemTypeId} §afor ${costAmount} ${getCurrencyName(costTypeId)}§a!`);
    player.playSound("random.pop");

    if (reopenCallback) system.run(() => reopenCallback(player));
    return true;
}

export function openShopMenu(player) {
    const iron = countCurrency(player, CURRENCIES.IRON);
    const gold = countCurrency(player, CURRENCIES.GOLD);
    const diamond = countCurrency(player, CURRENCIES.DIAMOND);
    const emerald = countCurrency(player, CURRENCIES.EMERALD);

    new ActionFormData()
        .title("§6§lBedwars Item Shop")
        .body(`§7Balance: §f• ${iron} Fe  §6• ${gold} Au  §b• ${diamond} Dia  §a• ${emerald} Em\n\n§7Categories:`)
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
    const woolMap = {
        red: "minecraft:red_wool",
        blue: "minecraft:blue_wool",
        green: "minecraft:lime_wool",
        yellow: "minecraft:yellow_wool",
        white: "minecraft:white_wool"
    };
    const teamWool = woolMap[teamId] || "minecraft:white_wool";

    new ActionFormData()
        .title("§e§lShop: Blocks")
        .body("§7Purchased blocks (Stay-in-Shop Mode enabled):")
        .button("§f16x Team Wool\n§7Cost: §f4 Iron", "textures/blocks/wool_colored_white")
        .button("§616x Oak Planks\n§7Cost: §64 Gold", "textures/blocks/planks_oak")
        .button("§e12x End Stone\n§7Cost: §f24 Iron", "textures/blocks/end_stone")
        .button("§54x Obsidian\n§7Cost: §a4 Emeralds", "textures/blocks/obsidian")
        .button("§7« Back")
        .show(player).then((res) => {
            if (res.canceled || res.selection === 4) { openShopMenu(player); return; }
            if (res.selection === 0) tryPurchase(player, teamWool, 16, CURRENCIES.IRON, 4, "16x Wool", openBlocksCategory);
            else if (res.selection === 1) tryPurchase(player, "minecraft:oak_planks", 16, CURRENCIES.GOLD, 4, "16x Oak Planks", openBlocksCategory);
            else if (res.selection === 2) tryPurchase(player, "minecraft:end_stone", 12, CURRENCIES.IRON, 24, "12x End Stone", openBlocksCategory);
            else if (res.selection === 3) tryPurchase(player, "minecraft:obsidian", 4, CURRENCIES.EMERALD, 4, "4x Obsidian", openBlocksCategory);
        });
}

export function openWeaponsCategory(player) {
    const currentSwordTier = getPlayerTier(player, "bw:sword_tier", 0);
    const currentPickTier = getPlayerTier(player, "bw:pickaxe_tier", 1);
    const currentAxeTier = getPlayerTier(player, "bw:axe_tier", 0);

    const swordLabels = ["§7Default", "§eStone Sword (10 Iron)", "§fIron Sword (7 Gold)", "§bDiamond Sword (4 Emeralds)"];
    const swordNext = currentSwordTier < 3 ? swordLabels[currentSwordTier + 1] : "§aMAXED (Diamond)";

    const pickLabels = ["", "§7Default (Wood)", "§fIron Pickaxe (10 Iron)", "§6Gold Pickaxe (3 Gold)", "§bDiamond Pickaxe (6 Emeralds)"];
    const pickNext = currentPickTier < 4 ? pickLabels[currentPickTier + 1] : "§aMAXED (Diamond)";

    const axeLabels = ["§fWood Axe (10 Iron)", "§7Stone Axe (10 Iron)", "§fIron Axe (3 Gold)", "§bDiamond Axe (6 Emeralds)"];
    const axeNext = currentAxeTier < 4 ? axeLabels[currentAxeTier] : "§aMAXED (Diamond)";

    new ActionFormData()
        .title("§c§lShop: Weapons & Tools")
        .body("§7Permanent Tier Upgrades (persist through death with 1 downgrade):")
        .button(`§c§lSword Tier\n${swordNext}`, "textures/items/iron_sword")
        .button(`§6§lPickaxe Tier\n${pickNext}`, "textures/items/iron_pickaxe")
        .button(`§e§lAxe Tier\n${axeNext}`, "textures/items/iron_axe")
        .button("§fShears (Permanent)\n§7Cost: §f20 Iron", "textures/items/shears")
        .button("§7« Back")
        .show(player).then((res) => {
            if (res.canceled || res.selection === 4) { openShopMenu(player); return; }

            if (res.selection === 0) {
                // Sword upgrade
                if (currentSwordTier >= 3) { player.sendMessage("§e[Shop] Sword already maxed!"); return; }
                const costs = [
                    { type: CURRENCIES.IRON, amount: 10, name: "Stone Sword" },
                    { type: CURRENCIES.GOLD, amount: 7, name: "Iron Sword" },
                    { type: CURRENCIES.EMERALD, amount: 4, name: "Diamond Sword" }
                ];
                const req = costs[currentSwordTier];
                if (countCurrency(player, req.type) >= req.amount) {
                    deductCurrency(player, req.type, req.amount);
                    const newTier = currentSwordTier + 1;
                    setPlayerTier(player, "bw:sword_tier", newTier);
                    addItemWithSlotRouting(player, new ItemStack(SWORD_TIERS[newTier], 1));
                    player.sendMessage(`§a[Shop] Upgraded to ${req.name}!`);
                    player.playSound("random.pop");
                } else {
                    player.sendMessage(`§c[Shop] You need ${req.amount} ${getCurrencyName(req.type)}!`);
                    player.playSound("note.bass");
                }
            } else if (res.selection === 1) {
                // Pickaxe upgrade
                if (currentPickTier >= 4) { player.sendMessage("§e[Shop] Pickaxe already maxed!"); return; }
                const pickCosts = {
                    1: { type: CURRENCIES.IRON, amount: 10, name: "Iron Pickaxe" },
                    2: { type: CURRENCIES.GOLD, amount: 3, name: "Gold Pickaxe (Efficiency III)" },
                    3: { type: CURRENCIES.EMERALD, amount: 6, name: "Diamond Pickaxe (Efficiency III)" }
                };
                const req = pickCosts[currentPickTier];
                if (countCurrency(player, req.type) >= req.amount) {
                    deductCurrency(player, req.type, req.amount);
                    const nextTier = currentPickTier + 1;
                    setPlayerTier(player, "bw:pickaxe_tier", nextTier);
                    const cfg = TOOL_TIER_CONFIG.pickaxe[nextTier];
                    addItemWithSlotRouting(player, createEnchantedTool(cfg.typeId, cfg.efficiency));
                    player.sendMessage(`§a[Shop] Upgraded to ${req.name}!`);
                    player.playSound("random.pop");
                } else {
                    player.sendMessage(`§c[Shop] You need ${req.amount} ${getCurrencyName(req.type)}!`);
                    player.playSound("note.bass");
                }
            } else if (res.selection === 2) {
                // Axe upgrade
                if (currentAxeTier >= 4) { player.sendMessage("§e[Shop] Axe already maxed!"); return; }
                const axeCosts = {
                    0: { type: CURRENCIES.IRON, amount: 10, name: "Wooden Axe" },
                    1: { type: CURRENCIES.IRON, amount: 10, name: "Stone Axe" },
                    2: { type: CURRENCIES.GOLD, amount: 3, name: "Iron Axe" },
                    3: { type: CURRENCIES.EMERALD, amount: 6, name: "Diamond Axe" }
                };
                const req = axeCosts[currentAxeTier];
                if (countCurrency(player, req.type) >= req.amount) {
                    deductCurrency(player, req.type, req.amount);
                    const nextTier = currentAxeTier + 1;
                    setPlayerTier(player, "bw:axe_tier", nextTier);
                    const cfg = TOOL_TIER_CONFIG.axe[nextTier];
                    addItemWithSlotRouting(player, createEnchantedTool(cfg.typeId, cfg.efficiency));
                    player.sendMessage(`§a[Shop] Upgraded to ${req.name}!`);
                    player.playSound("random.pop");
                } else {
                    player.sendMessage(`§c[Shop] You need ${req.amount} ${getCurrencyName(req.type)}!`);
                    player.playSound("note.bass");
                }
            } else if (res.selection === 3) {
                tryPurchase(player, "minecraft:shears", 1, CURRENCIES.IRON, 20, "Shears");
            }
        });
}

export function openArmorCategory(player) {
    const currentArmorTier = getPlayerTier(player, "bw:armor_tier", 0);
    const armorLabels = ["§7None", "§8Chainmail Armor (40 Iron)", "§fIron Armor (12 Gold)", "§bDiamond Armor (6 Emeralds)"];
    const armorNext = currentArmorTier < 3 ? armorLabels[currentArmorTier + 1] : "§aMAXED (Diamond Armor)";

    new ActionFormData()
        .title("§b§lShop: Armor")
        .body("§7Permanent Team Armor upgrades (persists through death):")
        .button(`§b§lArmor Upgrade\n${armorNext}`, "textures/items/iron_chestplate")
        .button("§7« Back")
        .show(player).then((res) => {
            if (res.canceled || res.selection === 1) { openShopMenu(player); return; }

            if (res.selection === 0) {
                if (currentArmorTier >= 3) { player.sendMessage("§e[Shop] Armor already maxed!"); return; }
                const armorCosts = [
                    { type: CURRENCIES.IRON, amount: 40, name: "Chainmail Armor", prefix: "chainmail" },
                    { type: CURRENCIES.GOLD, amount: 12, name: "Iron Armor", prefix: "iron" },
                    { type: CURRENCIES.EMERALD, amount: 6, name: "Diamond Armor", prefix: "diamond" }
                ];
                const req = armorCosts[currentArmorTier];
                if (countCurrency(player, req.type) >= req.amount) {
                    deductCurrency(player, req.type, req.amount);
                    const nextTier = currentArmorTier + 1;
                    setPlayerTier(player, "bw:armor_tier", nextTier);

                    const inv = player.getComponent("minecraft:inventory")?.container;
                    if (inv) {
                        inv.addItem(new ItemStack(`minecraft:${req.prefix}_boots`, 1));
                        inv.addItem(new ItemStack(`minecraft:${req.prefix}_leggings`, 1));
                        inv.addItem(new ItemStack(`minecraft:${req.prefix}_chestplate`, 1));
                        inv.addItem(new ItemStack(`minecraft:${req.prefix}_helmet`, 1));
                    }
                    player.sendMessage(`§a[Shop] Upgraded to ${req.name}!`);
                    player.playSound("random.pop");
                } else {
                    player.sendMessage(`§c[Shop] You need ${req.amount} ${getCurrencyName(req.type)}!`);
                    player.playSound("note.bass");
                }
            }
        });
}

export function openRangedCategory(player) {
    new ActionFormData()
        .title("§4§lShop: Ranged & Explosives")
        .body("§7Ranged weapons, arrows & explosives (Stay-in-Shop Mode enabled):")
        .button("§6Bedwars Fireball\n§7Cost: §f40 Iron", "textures/items/fireball")
        .button("§cPrimed TNT\n§7Cost: §64 Gold", "textures/blocks/tnt_side")
        .button("§eRegular Bow\n§7Cost: §612 Gold", "textures/items/bow_standby")
        .button("§bPower I Bow\n§7Cost: §624 Gold", "textures/items/bow_standby")
        .button("§aPunch I Bow\n§7Cost: §a6 Emeralds", "textures/items/bow_standby")
        .button("§f8x Arrows\n§7Cost: §62 Gold", "textures/items/arrow")
        .button("§7« Back")
        .show(player).then((res) => {
            if (res.canceled || res.selection === 6) { openShopMenu(player); return; }
            if (res.selection === 0) {
                tryPurchase(player, "bw:fireball", 1, CURRENCIES.IRON, 40, "Bedwars Fireball", openRangedCategory);
            } else if (res.selection === 1) {
                tryPurchase(player, "minecraft:tnt", 1, CURRENCIES.GOLD, 4, "Primed TNT", openRangedCategory);
            } else if (res.selection === 2) {
                tryPurchase(player, "minecraft:bow", 1, CURRENCIES.GOLD, 12, "Regular Bow");
            } else if (res.selection === 3) {
                if (countCurrency(player, CURRENCIES.GOLD) >= 24) {
                    deductCurrency(player, CURRENCIES.GOLD, 24);
                    const bow = new ItemStack("minecraft:bow", 1);
                    try { bow.getComponent("minecraft:enchantable")?.addEnchantment({ type: "power", level: 1 }); } catch (e) { }
                    addItemWithSlotRouting(player, bow);
                    player.sendMessage("§a[Shop] Purchased Power I Bow!");
                    player.playSound("random.pop");
                } else {
                    player.sendMessage("§c[Shop] You need 24 Gold!");
                    player.playSound("note.bass");
                }
            } else if (res.selection === 4) {
                if (countCurrency(player, CURRENCIES.EMERALD) >= 6) {
                    deductCurrency(player, CURRENCIES.EMERALD, 6);
                    const bow = new ItemStack("minecraft:bow", 1);
                    try { bow.getComponent("minecraft:enchantable")?.addEnchantment({ type: "punch", level: 1 }); } catch (e) { }
                    addItemWithSlotRouting(player, bow);
                    player.sendMessage("§a[Shop] Purchased Punch I Bow!");
                    player.playSound("random.pop");
                } else {
                    player.sendMessage("§c[Shop] You need 6 Emeralds!");
                    player.playSound("note.bass");
                }
            } else if (res.selection === 5) {
                tryPurchase(player, "minecraft:arrow", 8, CURRENCIES.GOLD, 2, "8x Arrows", openRangedCategory);
            }
        });
}

export function openUtilityCategory(player) {
    new ActionFormData()
        .title("§d§lShop: Tactical & Utilities")
        .body("§7Defensive utilities & magic items (Stay-in-Shop Mode enabled):")
        .button("§eGolden Apple\n§7Cost: §63 Gold", "textures/items/apple_golden")
        .button("§bWater Bucket\n§7Cost: §63 Gold", "textures/items/bucket_water")
        .button("§fMilk Bucket (Clear Traps)\n§7Cost: §61 Gold", "textures/items/bucket_milk")
        .button("§6Pop-up Tower (5-Block)\n§7Cost: §f24 Iron", "textures/items/chest")
        .button("§bBridge Wand\n§7Cost: §64 Gold", "textures/items/blaze_rod")
        .button("§dWind Pearl\n§7Cost: §a4 Emeralds", "textures/items/ender_pearl")
        .button("§6Pocket Wall\n§7Cost: §f24 Iron", "textures/items/oak_hanging_sign")
        .button("§bFrost Trap\n§7Cost: §62 Gold", "textures/items/prismarine_shard")
        .button("§fGuardian Feather\n§7Cost: §a3 Emeralds", "textures/items/feather")
        .button("§7« Back")
        .show(player).then((res) => {
            if (res.canceled || res.selection === 9) { openShopMenu(player); return; }
            if (res.selection === 0) tryPurchase(player, "minecraft:golden_apple", 1, CURRENCIES.GOLD, 3, "Golden Apple", openUtilityCategory);
            else if (res.selection === 1) tryPurchase(player, "minecraft:water_bucket", 1, CURRENCIES.GOLD, 3, "Water Bucket", openUtilityCategory);
            else if (res.selection === 2) tryPurchase(player, "minecraft:milk_bucket", 1, CURRENCIES.GOLD, 1, "Milk Bucket", openUtilityCategory);
            else if (res.selection === 3) tryPurchase(player, "bw:popup_tower", 1, CURRENCIES.IRON, 24, "Pop-up Tower", openUtilityCategory);
            else if (res.selection === 4) tryPurchase(player, "bw:bridge_wand", 1, CURRENCIES.GOLD, 4, "Bridge Wand", openUtilityCategory);
            else if (res.selection === 5) tryPurchase(player, "bw:wind_pearl", 1, CURRENCIES.EMERALD, 4, "Wind Pearl", openUtilityCategory);
            else if (res.selection === 6) tryPurchase(player, "bw:pocket_wall", 1, CURRENCIES.IRON, 24, "Pocket Wall", openUtilityCategory);
            else if (res.selection === 7) tryPurchase(player, "bw:frost_trap", 1, CURRENCIES.GOLD, 2, "Frost Trap", openUtilityCategory);
            else if (res.selection === 8) tryPurchase(player, "bw:guardian_feather", 1, CURRENCIES.EMERALD, 3, "Guardian Feather", openUtilityCategory);
        });
}

/**
 * Team Upgrades Sub-System
 */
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

            if (perks.hasteTier > 0) try { player.runCommand(`effect @s haste 4 ${perks.hasteTier - 1} true`); } catch (e) { }
            if (perks.sharpness) try { player.runCommand("effect @s strength 4 0 true"); } catch (e) { }
            if (perks.protectionTier > 0) try { player.runCommand(`effect @s resistance 4 ${perks.protectionTier - 1} true`); } catch (e) { }
            if (perks.healPool) {
                const sp = config.teams[teamId]?.spawn;
                if (sp) {
                    const pPos = player.location;
                    if ((pPos.x - sp.x) ** 2 + (pPos.y - sp.y) ** 2 + (pPos.z - sp.z) ** 2 <= 256) {
                        try { player.runCommand("effect @s regeneration 4 0 true"); } catch (e) { }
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
    const protCost = perks.protectionTier < 4 ? protCosts[perks.protectionTier] : null;
    const protLabel = perks.protectionTier >= 4 ? "§aMAXED (Prot IV)" : `§eTier ${perks.protectionTier + 1} §7(§b${protCost} Dia§7)`;

    const hasteCosts = [2, 4];
    const hasteCost = perks.hasteTier < 2 ? hasteCosts[perks.hasteTier] : null;
    const hasteLabel = perks.hasteTier >= 2 ? "§aMAXED (Haste II)" : `§eTier ${perks.hasteTier + 1} §7(§b${hasteCost} Dia§7)`;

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

            if (res.selection === 0) {
                if (perks.sharpness) { player.sendMessage("§e[Upgrades] Already unlocked!"); return; }
                if (countCurrency(player, CURRENCIES.DIAMOND) >= 4) {
                    deductCurrency(player, CURRENCIES.DIAMOND, 4);
                    perks.sharpness = true;
                    broadcastTeamUpgrade(teamId, "Sharpened Swords");
                } else player.sendMessage("§c[Upgrades] You need 4 Diamonds!");
            } else if (res.selection === 1) {
                if (perks.protectionTier >= 4) { player.sendMessage("§e[Upgrades] Already maxed!"); return; }
                const cost = protCosts[perks.protectionTier];
                if (countCurrency(player, CURRENCIES.DIAMOND) >= cost) {
                    deductCurrency(player, CURRENCIES.DIAMOND, cost);
                    perks.protectionTier++;
                    broadcastTeamUpgrade(teamId, `Reinforced Armor ${perks.protectionTier}`);
                } else player.sendMessage(`§c[Upgrades] You need ${cost} Diamonds!`);
            } else if (res.selection === 2) {
                if (perks.healPool) { player.sendMessage("§e[Upgrades] Already unlocked!"); return; }
                if (countCurrency(player, CURRENCIES.DIAMOND) >= 1) {
                    deductCurrency(player, CURRENCIES.DIAMOND, 1);
                    perks.healPool = true;
                    broadcastTeamUpgrade(teamId, "Heal Pool");
                } else player.sendMessage("§c[Upgrades] You need 1 Diamond!");
            } else if (res.selection === 3) {
                if (perks.hasteTier >= 2) { player.sendMessage("§e[Upgrades] Already maxed!"); return; }
                const cost = hasteCosts[perks.hasteTier];
                if (countCurrency(player, CURRENCIES.DIAMOND) >= cost) {
                    deductCurrency(player, CURRENCIES.DIAMOND, cost);
                    perks.hasteTier++;
                    broadcastTeamUpgrade(teamId, `Maniac Miner ${perks.hasteTier}`);
                } else player.sendMessage(`§c[Upgrades] You need ${cost} Diamonds!`);
            }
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
