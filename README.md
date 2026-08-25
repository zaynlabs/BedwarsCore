<div align="center">

<img src="behavior_pack/pack_icon.png" alt="Bedwars Core Icon" width="130" style="border-radius: 24px;" />

# BEDWARS CORE
### Protect your bed. Break theirs. Try not to slip into the void.

[![Minecraft Bedrock](https://img.shields.io/badge/Minecraft%20Bedrock-1.26.40+-2ea44f?style=for-the-badge&logo=minecraft&logoColor=white)](https://www.minecraft.net/)
[![CurseForge](https://img.shields.io/badge/CurseForge-Bedwars%20Core-f16436?style=for-the-badge&logo=curseforge&logoColor=white)](https://www.curseforge.com/minecraft-bedrock/addons/bedwarscore)
[![Works on Bedrock](https://img.shields.io/badge/Command%20Blocks-0%20(Thank%20God)-blue?style=for-the-badge)](https://www.minecraft.net/)
[![Languages](https://img.shields.io/badge/Languages-English%20%7C%20German-informational?style=for-the-badge&logo=googletranslate&logoColor=white)](#-languages)

<p align="center">
  <b>Tired of spending 6 hours wiring redstone command blocks only for your friend to break one?</b><br>
  Bedwars Core brings the classic Bedwars experience to Minecraft Bedrock with <i>zero</i> setup headaches.<br>
  Just drop in, run the 5-minute auto-scanner, and start ruining your friendships! 💥
</p>

```
🎮 4 Teams  •  🪄 5-Minute Island Scanner  •  🔄 Auto Map Cleanup  •  🪶 Void-Saving Feathers
```

---

</div>

<details open>
<summary><b>📑 Table of Contents</b> (Click to open or close)</summary>

- [🌟 How Bedwars Works (The Simple Version)](#-how-bedwars-works-the-simple-version)
- [✨ Why Your Friends Will Love It](#-why-your-friends-will-love-it)
- [🕹️ 5-Minute Map Setup (Yes, Really!)](#-5-minute-map-setup-yes-really)
- [⚔️ Special Items & Sneaky Tricks](#-special-items--sneaky-tricks)
  - [✨ Magic Gadgets](#-magic-gadgets)
  - [🛡️ Team Upgrades](#-team-upgrades)
  - [🎯 Anti-Messy Inventory Sorting](#-anti-messy-inventory-sorting)
- [📊 Live Scoreboard](#-live-scoreboard)
- [💬 Chat Commands](#-chat-commands)
- [🌐 Languages](#-languages)
- [📁 Folder Guide](#-folder-guide)

</details>

---

## 🌟 How Bedwars Works (The Simple Version)

You and your friends get dropped on floating sky islands across 4 teams (**Red**, **Blue**, **Green**, **Yellow**):

1. **🪙 Stand on Spawners:** Collect Iron and Gold while patiently waiting for that one teammate to stop hogging the generator.
2. **🛍️ Visit the Shopkeeper:** Buy wool, armor, sharp swords, and panic items like emergency walls and wind pearls.
3. **🛡️ Defend Your Bed:** Wrap your bed in 5 layers of blocks because you know Green team is already bridging over.
4. **💥 Break Enemy Beds:** Sneak onto their island, break their bed, and watch their confidence fade away when they realize they can't respawn.
5. **👑 Be the Last Team Standing:** Win the game, flex your MVP score, and immediately demand a rematch.

---

## ✨ Why Your Friends Will Love It

<table>
  <tr>
    <td width="50%">
      <h3>🪄 1-Click Island Scanner</h3>
      Stand on an island and tap Auto-Scan. The game sniffs out the bed, spawn point, and generator faster than you can say <i>"who forgot to set the lobby?"</i>
    </td>
    <td width="50%">
      <h3>🔄 Automatic Clean Resets</h3>
      Go wild with 200-block wool bridges and chaotic obsidian fortresses. When the match ends, everything cleans itself up instantly. No world reloads needed!
    </td>
  </tr>
  <tr>
    <td width="50%">
      <h3>⚡ Teammate Item Sharing</h3>
      Standing on the generator with a friend? Both of you get copies of the dropped coins. Finally, world peace has been achieved on team islands.
    </td>
    <td width="50%">
      <h3>🩸 Fair Void Attribution</h3>
      Punched someone off a bridge and watched them fall into the endless abyss? You get the kill credit, their coins, and the satisfying chime. No kill-stealing here.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <h3>🛍️ Quick-Buy Mode</h3>
      Stocking up on wool and golden apples keeps the shop menu open so you don't have to talk to the villager 14 times in a row.
    </td>
    <td width="50%">
      <h3>🛡️ Forgiving Tool Upgrades</h3>
      Fell into the void with a Diamond Pickaxe? Don't rage quit. Your tools only drop by 1 level (Diamond ➔ Iron ➔ Stone) and auto-equip when you respawn!
    </td>
  </tr>
  <tr>
    <td width="50%">
      <h3>👀 Ghost Spectator Compass</h3>
      Got eliminated early because you missed a jump? Don't just stare at the sky! Tap your compass to jump between living players and judge their bridging skills!
    </td>
    <td width="50%">
      <h3>🏆 Post-Game MVP Recap</h3>
      Find out who actually carried the squad and who was just collecting iron the whole match with the end-game stats screen!
    </td>
  </tr>
</table>

---

## 🕹️ 5-Minute Map Setup (Yes, Really!)

Setting up an arena is quick and painless:

```mermaid
graph TD
    A[1. Grab Setup Wand<br><code>/scriptevent bw:givewand</code>] --> B[2. Set Lobby Spawn<br>Click 'Set Lobby' in menu]
    B --> C[3. Visit each team island<br>Red, Blue, Green, Yellow]
    C --> D[4. Click 'Auto-Scan Island'<br>Auto-finds Bed, Spawn & Spawner]
    D --> E[5. Visit Middle Islands<br>Add Diamond & Emerald Spawners]
    E --> F[6. Let The Chaos Begin!<br><code>/scriptevent bw:start</code>]

    style A fill:#2563eb,stroke:#1d4ed8,stroke-width:2px,color:#fff
    style D fill:#16a34a,stroke:#15803d,stroke-width:2px,color:#fff
    style F fill:#dc2626,stroke:#b91c1c,stroke-width:2px,color:#fff
```

> 💡 **Pro Tip:** Make sure each island has a bed or colored wool before scanning. The scanner does the thinking so you don't have to!

---

## ⚔️ Special Items & Sneaky Tricks

### ✨ Magic Gadgets

| Icon | Item | How It Works |
| :---: | :--- | :--- |
| 🪄 | **Bridge Wand** | Projects a 15-block wool bridge in the air. For when speed-bridging is too stressful and the void looks hungry. |
| 💨 | **Wind Pearl** | Teleports you forward and detonates a gust of wind, blasting nearby enemies off the edge. |
| 🪵 | **Pocket Wall** | Deploys an instant 3x3 wooden wall in front of you. Great for when someone starts spamming arrows at your face. |
| ❄️ | **Frost Trap** | Place near your bed. Freezes and blinds intruders for 4 seconds so you have time to deal with them. |
| 🪶 | **Guardian Feather** | The ultimate clutch: if you slip and fall into the void, this launches you back up to safety like a cartoon hero. |
| 🧭 | **Spectator Compass** | Lets knocked-out players teleport to living combatants to watch the rest of the battle. |

---

### 🛡️ Team Upgrades

Collect Diamonds from generators to turn your team from harmless to terrifying:

- 💎 **Sharpness:** Makes everyone's swords hit significantly harder.
- 💎 **Protection I - IV:** Beefs up your team's armor so you can survive more than two hits.
- 💎 **Haste:** Lets you break blocks and enemy bed defenses at lightning speed.
- 💎 **Heal Pool:** Regens your health whenever you hang out near your base.
- 💎 **Dragon Buff:** Gives your team an extra ender dragon during sudden death to terrorize the opposition!

---

### 🎯 Anti-Messy Inventory Sorting

No more scrolling frantically during a 1v1. Everything routes directly into clean hotbar slots:

```
┌───────┬───────┬───────┬───────┬───────┬───────┬───────┬───────┬───────┐
│ Slot 1│ Slot 2│ Slot 3│ Slot 4│ Slot 5│ Slot 6│ Slot 7│ Slot 8│ Slot 9│
│ Sword │ Blocks│ Tools │ Extra │ Extra │ Extra │ Extra │ Food  │Potions│
└───────┴───────┴───────┴───────┴───────┴───────┴───────┴───────┴───────┘
  ⚔️      🧱      ⛏️      🎒      🎒      🎒      🎒      🍎      🧪
```

---

## 📊 Live Scoreboard

A tidy sidebar keeps track of the drama in real-time:

```ini
  §e§lBEDWARS§r
  §724/08/2026§r

  §fDiamond: §e00:18§r
  §fEmerald: §a00:42§r

  §c§lR§r §fRed:    §a✔§r
  §9§lB§r §fBlue:   §c✘§r
  §a§lG§r §fGreen:  §a✔ §7(You)§r
  §e§lY§r §fYellow: §41§r

  §fKills: §a4§r
  §fFinal Kills: §a2§r
  §fBeds Broken: §a1§r
```

---

## 💬 Chat Commands

Type these into Minecraft chat:

| Command | Who Can Use | What It Does |
|---|:---:|---|
| `/scriptevent bw:help` | Everyone | Shows a list of all commands in chat. |
| `/scriptevent bw:team` | Everyone | Opens the team picker menu. |
| `/scriptevent bw:stats` | Everyone | Shows your career wins, kills, and broken beds. |
| `/scriptevent bw:lang [en\|de]` | Everyone | Change language between English and German. |
| `/scriptevent bw:setup` | Host / Admin | Opens the full map setup menu. |
| `/scriptevent bw:givewand` | Host / Admin | Gives you the setup wand item. |
| `/scriptevent bw:start` | Host / Admin | Starts the 10-second countdown and begins the match. |
| `/scriptevent bw:stop` | Host / Admin | Stops the game and resets the map. |
| `/scriptevent bw:export_map` | Host / Admin | Exports your saved map settings as text. |
| `/scriptevent bw:import_map <text>` | Host / Admin | Ingests and loads saved map settings. |

---

## 🌐 Languages

Bedwars Core speaks both:

- 🇺🇸 **English** (`en`)
- 🇩🇪 **German** (`de`)

Switch languages anytime with `/scriptevent bw:lang en` or `/scriptevent bw:lang de`.

---

## 📁 Folder Guide

```
Bedwars/
├── behavior_pack/
│   ├── entities/          # Villagers and floating text displays
│   ├── items/             # Custom items (Wand, Feather, Traps, Pearls)
│   ├── scripts/           # Game logic (JavaScript)
│   └── manifest.json      # Pack settings
└── resource_pack/
    ├── entity/            # Client models and render controllers
    ├── texts/             # English and German language files
    ├── textures/          # Item icons and texture atlas
    └── manifest.json      # Pack settings
```

---

<div align="center">

**Have fun, defend your bed, and may your bridges never fail you!** 🛏️⚡<br>
<sub>Works on Minecraft Bedrock 1.26.40 and newer</sub>

</div>