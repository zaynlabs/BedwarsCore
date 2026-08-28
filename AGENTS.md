# AGENTS.md - Developer & Agent Guidelines for Bedwars Core

Welcome to **Bedwars Core**, an automated Minecraft Bedrock Add-on mini-game built for Minecraft Bedrock 1.26.40+ using `@minecraft/server` and `@minecraft/server-ui`.

This document outlines architecture rules, guidelines, and workflows for AI agents and human developers maintaining or extending this codebase.

---

## 📌 Project Overview

- **Add-on Name**: Bedwars Core
- **Namespace**: `bw:` (e.g. `bw:setup_wand`, `bw:shopkeeper`, `bw:floating_text`, `bw:guardian_feather`, `bw:fireball`, `bw:popup_tower`)
- **Target Engine**: Minecraft Bedrock `1.26.40+` (`min_engine_version: [1, 26, 40]`)
- **Script Engine**: `@minecraft/server` (`2.9.0`) & `@minecraft/server-ui` (`2.1.0`)
- **Pack Type**: Additive overlay (clean standalone addon with no redundant vanilla Minecraft template files).

---

## 📁 Repository Structure

```
Bedwars/
├── .gitignore                     # Git ignore rules tailored for Bedrock & Node tooling
├── package.json                   # Project metadata and automated validation scripts
├── README.md                      # Human-friendly presentation guide with quickstart & commands
├── AGENTS.md                      # Agent and developer guidelines (this file)
├── behavior_pack/
│   ├── manifest.json              # BP manifest with modules & server/ui dependencies
│   ├── pack_icon.png              # Behavior pack icon (128x128 pixel art)
│   ├── entities/                  # Custom server entity behavior definitions
│   │   ├── floating_text.json     # bw:floating_text (timer & name tag displays)
│   │   ├── shopkeeper.json        # bw:shopkeeper (item store NPC)
│   │   └── upgrades_npc.json      # bw:upgrades_npc (team perks NPC)
│   ├── items/                     # Custom server item definitions (9 items)
│   │   ├── bridge_wand.json       # bw:bridge_wand (15-block bridge wand)
│   │   ├── wind_pearl.json        # bw:wind_pearl (teleport + AOE knockback)
│   │   ├── pocket_wall.json       # bw:pocket_wall (3x3 oak barrier)
│   │   ├── popup_tower.json       # bw:popup_tower (instant defensive tower)
│   │   ├── fireball.json          # bw:fireball (explosive projectile)
│   │   ├── frost_trap.json        # bw:frost_trap (freezing intruder trap)
│   │   ├── guardian_feather.json  # bw:guardian_feather (void-fall rescue)
│   │   ├── hub_device.json        # bw:hub_device (lobby hub device & spectator compass)
│   │   └── setup_wand.json        # bw:setup_wand (admin configuration tool)
│   └── scripts/                   # Consolidated ES module JavaScript game engine (11 modules)
│       ├── main.js                # Entry point, event listeners, /scriptevent handler
│       ├── utils.js               # Shared vector math, declarative UI menu builder, full player reset
│       ├── i18n.js                # Internationalization engine (English & German)
│       ├── storage.js             # Configuration constants (CONFIG), stats schema & persistence
│       ├── gameState.js           # State machine, in-memory team cache, Team Chooser, Scoreboard & Recap UI
│       ├── combat.js              # Combat attribution, siphoning, bed destruction & time-sliced rollback
│       ├── shop.js                # Item shop, team upgrades, tier properties & slot routing
│       ├── generators.js          # Item generators, smart splitting & floating text ticker
│       ├── customItems.js         # Magic items (Wand, Pearl, Wall, Tower, Fireball, Trap, Feather, Compass)
│       ├── setupWand.js           # Admin UI, Auto-Scan Island scanner & beacons
│       └── diagnostics.js         # Health checks, self-tests & 1-click dev sky arena generator
└── resource_pack/
    ├── manifest.json              # RP manifest linked to BP
    ├── pack_icon.png              # Resource pack icon (128x128 pixel art)
    ├── entity/                    # Client entity render & animation definitions
    │   ├── floating_text.entity.json
    │   ├── shopkeeper.entity.json
    │   └── upgrades_npc.entity.json
    ├── texts/                     # Localization
    │   ├── en_US.lang             # English translation strings
    │   ├── de_DE.lang             # German translation strings
    │   └── languages.json         # Supported language list (["en_US", "de_DE"])
    └── textures/
        └── item_texture.json      # Item texture atlas definitions for bw_* items
```

---

## 🧱 Architectural Rules & Patterns

### 1. State Management & Lifecycle
- Match states follow the `GAME_STATES` enum in [`gameState.js`](file:///c:/Users/xaloa/Desktop/code/mc/bedrock/Bedwars/behavior_pack/scripts/gameState.js):
  - `LOBBY` -> `COUNTDOWN` (10s) -> `PLAYING` -> `ENDING` (8s celebration + recap modal) -> `LOBBY`.
- Team assignment tags players with `team:red`, `team:blue`, `team:green`, `team:yellow`. Team lookups are accelerated via an in-memory `playerTeamCache` map in `gameState.js`.
- Lobby wool / compass item clicks open the interactive `openTeamChooserMenu()` UI.

### 2. World Storage & Dynamic Properties
- Coordinate data and player lifetime progression are saved persistently via [`storage.js`](file:///c:/Users/xaloa/Desktop/code/mc/bedrock/Bedwars/behavior_pack/scripts/storage.js) using `world.getDynamicProperty()` / `world.setDynamicProperty()`.
- Primary dynamic property keys:
  - Map configuration: `CONFIG.PROP_KEY_MAP` (`"bw:map_config"`).
  - Selected language: `"bw:language"` (`"en"` or `"de"`).
  - Lifetime player statistics: `CONFIG.PROP_KEY_STATS` (`"bw:stats"`).
  - Placed blocks delta chunks: `"bw:pb_<chunkIndex>"` & `"bw:pb_count"`.
  - Individual scanned islands: `"bw_island_<teamId>"`.
  - Player equipment tiers: `"bw:sword_tier"`, `"bw:armor_tier"`, `"bw:pickaxe_tier"`, `"bw:axe_tier"`.

### 3. Combat, Map Safety & Resetting
- In [`combat.js`](file:///c:/Users/xaloa/Desktop/code/mc/bedrock/Bedwars/behavior_pack/scripts/combat.js):
  - **Hit Tracking:** Remembers who hit a player for 10 seconds to give proper kill credit when someone falls into the void.
  - **Item Looting:** Killing an enemy gives you all the iron, gold, diamonds, and emeralds they were carrying.
  - **Tier Downgrades:** On respawn, tool and armor levels drop by 1 and are given right away.
  - **Workstation Lock:** Blocks players from opening crafting tables, furnaces, anvils, and brewing stands during a match.
  - **Map Protection:** Players can only break blocks placed during the active game.
  - **Smooth Map Rollback:** `rollbackArena()` deletes placed blocks in small groups (64 per tick) so the server never freezes, while instantly bringing back broken beds.

### 4. Spectator & Reconnect
- In [`combat.js`](file:///c:/Users/xaloa/Desktop/code/mc/bedrock/Bedwars/behavior_pack/scripts/combat.js) & [`customItems.js`](file:///c:/Users/xaloa/Desktop/code/mc/bedrock/Bedwars/behavior_pack/scripts/customItems.js):
  - Eliminated players cannot place blocks, break blocks, or open containers.
  - Spectators get a compass in Slot 0 to click and teleport to living players.
  - Players who leave and come back while their bed is already gone safely rejoin as spectators.

### 5. Shop & Spawners
- In [`shop.js`](file:///c:/Users/xaloa/Desktop/code/mc/bedrock/Bedwars/behavior_pack/scripts/shop.js) & [`generators.js`](file:///c:/Users/xaloa/Desktop/code/mc/bedrock/Bedwars/behavior_pack/scripts/generators.js):
  - **Team Sharing:** If 2 or more teammates stand on a team generator, both get free copies of the dropped iron and gold.
  - **Clear Price Tags:** Shop and upgrade menus show green tags (`§a§l✔ [READY]`) when you have enough items, and red (`§c§l✘ [LOCKED]`) when you do not.
  - **Stay in Menu:** Buying items like wool keeps the shop open so you can quickly buy more.
  - **Hotbar Auto-Sort:** Swords go to Slot 1, blocks to Slot 2, tools to Slot 3, and food to Slot 8.

### 6. Code Rules & Good Practices (`@minecraft/server` v2.9.0)
- **Shared Helpers (`utils.js`):** Use distance helpers (`distSq`, `dist`), simple menu openers (`showActionMenu`), and full player resets (`clearPlayerFull`).
- **Use Direct Script Methods:** Avoid `player.runCommand()`. Use `player.addEffect()`, `player.clearEffects()`, `player.camera.clear()`, `player.addExperience()`, and inventory helpers.
- **Do Not Run World Calls at Startup:** Never call `world.getDynamicProperty()` at the top level of a file. Wrap world calls inside `system.run(() => { ... })`.
- **Entity validity is a property:** `entity.isValid` is a boolean (true/false), NOT a function. Do not write `entity.isValid()`.
- **Handle Distant Chunks:** Spawning items far away can cause an error if the chunk is not loaded. Always wrap spawner drops in try/catch.
- **Block Clicks:** Use `world.afterEvents.playerInteractWithBlock`.
- **Air Clicks:** Use `world.afterEvents.itemUse`.
- **NPC Clicks:** Use `world.afterEvents.playerInteractWithEntity`.
- **Show UI Menus:** Always open UI forms inside `system.run()` if called from an event.

---

## 🛠️ Developer Commands Reference

Commands are executed via Bedrock's script event system (`/scriptevent bw:<command>`):

| Command | Handler File | Action |
|---|---|---|
| `/scriptevent bw:help` | `main.js` | Displays all available script commands in chat. |
| `/scriptevent bw:hub` | `gameState.js` | Opens the Lobby Hub Star menu. |
| `/scriptevent bw:team` | `gameState.js` | Opens the Lobby Team Chooser UI. |
| `/scriptevent bw:stats` | `main.js` | Shows lifetime and current match statistics in chat. |
| `/scriptevent bw:diag` | `diagnostics.js` | Runs arena health diagnostics and logs active status. |
| `/scriptevent bw:test` | `diagnostics.js` | Executes the 5-point automated Bedwars self-test suite. |
| `/scriptevent bw:dev_arena` | `diagnostics.js` | Spawns a 1-click procedural 4-team sky arena with beds, gens & lobby. |
| `/scriptevent bw:export_map` | `main.js` / `storage.js` | Exports full arena JSON schema to chat & Script Watchdog console. |
| `/scriptevent bw:import_map <json>` | `main.js` / `storage.js` | Ingests and saves arena JSON schema directly to world dynamic properties. |
| `/scriptevent bw:lang [de\|en]` | `i18n.js` | Sets active language to German (`de`), English (`en`), or opens the language selection menu. |
| `/scriptevent bw:setup` | `setupWand.js` | Opens the Admin Setup Menu on screen. |
| `/scriptevent bw:givewand` | `main.js` | Gives the `bw:setup_wand` item to the player. |
| `/scriptevent bw:start` | `gameState.js` | Launches the countdown and begins the match. |
| `/scriptevent bw:stop` | `gameState.js` | Stops the match, restores the arena, and teleports everyone to the lobby. |
| `/scriptevent bw:shop` | `shop.js` | Directly opens the Item Shop UI. |
| `/scriptevent bw:upgrades` | `shop.js` | Directly opens the Team Upgrades UI. |
| `/scriptevent bw:rollback` | `combat.js` | Restores all broken/placed blocks to original state and restores team beds. |
| `/scriptevent bw:cleanup` | `combat.js` | Clears dropped item entities and resets player inventories. |

---

## 🧪 Validation Workflows

Run the built-in npm validation script to verify syntax and JSON integrity before pushing commits:

```bash
# 1. Run full project validation (JS syntax + JSON parser)
npm run validate

# 2. Or validate individually
npm run validate:js
npm run validate:json
```
