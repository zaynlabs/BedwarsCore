import { world, system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";

/**
 * Bedwars Internationalization (i18n) Engine
 * Supported languages: English (en), German (de)
 */

const STORAGE_KEY_LANG = "bw:language";

const TRANSLATIONS = {
    en: {
        // General & Language Switch
        lang_name: "English",
        lang_changed: "§a[Bedwars] Language set to §eEnglish§a.",
        lang_select_title: "§lLanguage / Sprache",
        lang_select_body: "Choose your preferred language / Wähle deine Sprache:",

        // Welcome Messages
        welcome_title: "§6§lBEDWARS",
        welcome_subtitle: "§fWelcome, §e%s§f! Have fun playing.",
        welcome_chat: "§6§l✦ BEDWARS ✦ §r§eWelcome to the game, §f%s§e! Use your Nether Star to pick a team or view stats.",

        // Game Lifecycle
        match_countdown_title: "§eStarting in...",
        match_start_title: "§a§lBEDWARS START!",
        match_start_subtitle: "§eProtect your bed & eliminate rivals!",
        match_banner_header: "§a========================================",
        match_banner_title: "§e§lBEDWARS - MATCH STARTED!",
        match_banner_line1: "§7• Protect your Bed from enemy teams.",
        match_banner_line2: "§7• Collect Iron & Gold to purchase upgrades.",
        match_stopped_title: "§c§lMATCH STOPPED",
        match_stopped_by_admin: "Match was stopped by an administrator.",
        match_ended_returned: "§a[Bedwars] Match ended. Returned to Lobby.",
        victory_title: "%s§lTEAM %s WINS!",
        victory_subtitle: "§fGG! Thank you for playing Bedwars.",
        victory_banner_title: "%s§lVICTORY: Team %s has won the match!",

        // Combat & Respawn
        break_map_block_warning: "§c§l[!] You can only break blocks placed by players!",
        bed_own_warning: "§c§l[!] You cannot destroy your own bed!",
        chest_enemy_locked: "§c§l[Team Chest] §r§cThis chest belongs to %sTeam %s§c! Destroy their bed to unlock.",
        workstation_locked: "§c[Bedwars] Workstations are disabled during matches!",
        bed_destroyed_title: "§c§lBED DESTROYED!",
        bed_destroyed_subtitle: "%sTeam %s's bed was broken!",
        bed_destroyed_chat: "§c§lBED DESTRUCTION > %sTeam %s's §7Bed was destroyed by %s%s§7!",
        player_died_title: "§c§lYOU DIED!",
        player_respawning_subtitle: "§eRespawning in §c%s §eseconds...",
        player_respawned_title: "§a§lRESPAWNED!",
        player_respawned_subtitle: "§eBack in the fight! Protect your bed.",
        player_eliminated_chat: "§c§lFINAL KILL > %s%s §7was eliminated by %s%s§7!",
        player_eliminated_title: "§c§lFINAL KILL",
        player_eliminated_subtitle: "§7You are now a spectator.",

        // Sassy Death Messages
        death_void_combat: "§c%s%s §7was knocked into the abyss by %s%s§7.",
        death_void_solo: "§c%s%s §7forgot how to bridge and fell into the void.",
        death_pvp: "§c%s%s §7was turned into dust by %s%s§7.",
        death_generic: "§c%s%s §7perished.",

        // Scanner
        scanner_starting: "§e[Bedwars Scanner] §7Scanning island within 15 blocks of your location...",
        scanner_no_bed: "§c[Bedwars Scanner] §lNo bed found! §r§7Please place a team colored bed on this island and scan again.",
        scanner_unknown_bed: "§c[Bedwars Scanner] §lCould not determine team color from the bed! §r§7Use Red, Blue, Green, or Yellow bed.",
        scanner_bed_found: "§a[Bedwars Scanner] §7Detected Bed: %s§lTeam %s §r§7at §e%s, %s, %s",
        scanner_spawn_found: "§a[Bedwars Scanner] §7Resolved Spawn Pad: §e%s, %s, %s",
        scanner_gen_found: "§a[Bedwars Scanner] §7Resolved Generator: §e%s, %s, %s",
        scanner_saved_title: "§a§l[✓] Team %s Island Registered! §r§7(1 Bed, 1 Spawn, 1 Generator)",

        // Spawners
        diamond_tier1: "§b§lDIAMOND",
        emerald_tier1: "§a§lEMERALD",
        tier1_label: "§eTier I",
        spawner_timer: "§7Spawns in §e%s §7seconds",

        // Lobby Hub Star
        hub_title: "§6§l✦ BEDWARS LOBBY HUB ✦",
        hub_body: "§7Welcome to Bedwars! Configure your match setup and review your profile below:",
        hub_btn_teams: "§e§lTeam Selection\n§7Pick team & view balance",
        hub_btn_stats: "§b§lLifetime Stats Profile\n§7Rank, streaks, K/D & stats",
        hub_btn_cosmetics: "§d§l✨ Cosmetics & Dances\n§7Kill effects & victory celebrations",
        hub_btn_lang: "§d§lLanguage / Sprache\n§7Switch English / Deutsch",
        hub_btn_close: "§7Close",
        profile_title: "§b§l✦ YOUR BEDWARS PROFILE ✦",
        profile_btn_back: "§7« Back to Hub",
        profile_btn_close: "§7Close",

        // Cosmetics
        cosmetics_title: "§d§l✦ BEDWARS COSMETICS ✦",
        cosmetics_body: "§7Customize your visual effects and victory celebrations:",
        cosmetics_btn_kill: "§c§l⚔ Final Kill Effects\n§7Active: §e%s",
        cosmetics_btn_victory: "§e§l🏆 Victory Dances\n§7Active: §e%s",
        cosmetics_kill_title: "§c§lFinal Kill Effects",
        cosmetics_victory_title: "§e§lVictory Dances",
        cosmetics_equipped: "§a[Cosmetics] Equipped: §e%s§a!"
    },

    de: {
        // General & Language Switch
        lang_name: "Deutsch",
        lang_changed: "§a[Bedwars] Sprache auf §eDeutsch §ageändert.",
        lang_select_title: "§lSprache auswählen",
        lang_select_body: "Wähle deine bevorzugte Sprache:",

        // Welcome Messages
        welcome_title: "§6§lBEDWARS",
        welcome_subtitle: "§fWillkommen, §e%s§f! Viel Spaß beim Spielen.",
        welcome_chat: "§6§l✦ BEDWARS ✦ §r§eWillkommen im Spiel, §f%s§e! Nutze deinen Netherstern, um ein Team zu wählen.",

        // Game Lifecycle
        match_countdown_title: "§eStartet in...",
        match_start_title: "§a§lBEDWARS START!",
        match_start_subtitle: "§eBeschütze dein Bett & besiege deine Gegner!",
        match_banner_header: "§a========================================",
        match_banner_title: "§e§lBEDWARS - SPIEL GESTARTET!",
        match_banner_line1: "§7• Beschütze das Bett deines Teams.",
        match_banner_line2: "§7• Sammle Eisen und Gold für neue Ausrüstung.",
        match_stopped_title: "§c§lSPIEL BEENDET",
        match_stopped_by_admin: "Das Spiel wurde von einem Admin beendet.",
        match_ended_returned: "§a[Bedwars] Spiel beendet. Zurück zur Lobby.",
        victory_title: "%s§lTEAM %s GEWINNT!",
        victory_subtitle: "§fGG! Danke fürs Mitspielen.",
        victory_banner_title: "%s§lSIEG: Team %s hat das Spiel gewonnen!",

        // Combat & Respawn
        break_map_block_warning: "§c§l[!] Du kannst nur von Spielern platzierte Blöcke abbauen!",
        bed_own_warning: "§c§l[!] Du kannst dein eigenes Bett nicht abbauen!",
        chest_enemy_locked: "§c§l[Team-Kiste] §r§cDiese Kiste gehört %sTeam %s§c! Zerstöre ihr Bett, um sie zu öffnen.",
        workstation_locked: "§c[Bedwars] Werkbänke und Öfen sind während des Spiels deaktiviert!",
        bed_destroyed_title: "§c§lBETT ZERSTÖRT!",
        bed_destroyed_subtitle: "%sDas Bett von Team %s wurde zerstört!",
        bed_destroyed_chat: "§c§lBETT ZERSTÖRT > %sTeam %s §7wurde das Bett von %s%s §7abgebaut!",
        player_died_title: "§c§lDU BIST GESTORBEN!",
        player_respawning_subtitle: "§eWiederbelebung in §c%s §eSekunden...",
        player_respawned_title: "§a§lWIEDERBELEBT!",
        player_respawned_subtitle: "§eZurück im Kampf! Beschütze dein Bett.",
        player_eliminated_chat: "§c§lENDGÜLTIGER TOD > %s%s §7wurde von %s%s §7eliminiert!",
        player_eliminated_title: "§c§lAUSGESCHIEDEN",
        player_eliminated_subtitle: "§7Du bist nun Zuschauer.",

        // Sassy Death Messages
        death_void_combat: "§c%s%s §7wurde von %s%s §7in den Abgrund gestoßen.",
        death_void_solo: "§c%s%s §7hat das Bridgen verlernt und fiel ins Nichts.",
        death_pvp: "§c%s%s §7wurde von %s%s §7pulverisiert.",
        death_generic: "§c%s%s §7ist gestorben.",

        // Scanner
        scanner_starting: "§e[Bedwars Scanner] §7Insel wird im Umkreis von 15 Blöcken gescannt...",
        scanner_no_bed: "§c[Bedwars Scanner] §lKein Bett gefunden! §r§7Platziere ein Teambett und scanne erneut.",
        scanner_unknown_bed: "§c[Bedwars Scanner] §lTeamfarbe konnte nicht erkannt werden! §r§7Nutze Rot, Blau, Grün oder Gelb.",
        scanner_bed_found: "§a[Bedwars Scanner] §7Bett erkannt: %s§lTeam %s §r§7bei §e%s, %s, %s",
        scanner_spawn_found: "§a[Bedwars Scanner] §7Spawnpunkt gefunden: §e%s, %s, %s",
        scanner_gen_found: "§a[Bedwars Scanner] §7Generator gefunden: §e%s, %s, %s",
        scanner_saved_title: "§a§l[✓] Team %s Insel gespeichert! §r§7(1 Bett, 1 Spawn, 1 Generator)",

        // Spawners
        diamond_tier1: "§b§lDIAMANT",
        emerald_tier1: "§a§lSMARAGD",
        tier1_label: "§eStufe I",
        spawner_timer: "§7Erscheint in §e%s §7Sekunden",

        // Lobby Hub Star
        hub_title: "§6§l✦ BEDWARS LOBBY HUB ✦",
        hub_body: "§7Willkommen bei Bedwars! Wähle deine Voreinstellungen oder sieh dein Profil an:",
        hub_btn_teams: "§e§lTeam-Auswahl\n§7Team wählen & Übersicht",
        hub_btn_stats: "§b§lSpieler-Profil & Statistiken\n§7Rang, Serien, K/D & Statistiken",
        hub_btn_cosmetics: "§d§l✨ Kosmetik & Tänze\n§7Killeffekte & Siegestänze",
        hub_btn_lang: "§d§lSprache / Language\n§7Deutsch / English wechseln",
        hub_btn_close: "§7Schließen",
        profile_title: "§b§l✦ DEIN BEDWARS PROFIL ✦",
        profile_btn_back: "§7« Zurück zum Hub",
        profile_btn_close: "§7Schließen",

        // Cosmetics
        cosmetics_title: "§d§l✦ BEDWARS KOSMETIK ✦",
        cosmetics_body: "§7Passe deine visuellen Effekte und Siegesfeiern an:",
        cosmetics_btn_kill: "§c§l⚔ Finale Killeffekte\n§7Aktiv: §e%s",
        cosmetics_btn_victory: "§e§l🏆 Siegestänze\n§7Aktiv: §e%s",
        cosmetics_kill_title: "§c§lFinale Killeffekte",
        cosmetics_victory_title: "§e§lSiegestänze",
        cosmetics_equipped: "§a[Kosmetik] Ausgerüstet: §e%s§a!"
    }
};

/**
 * Get active world language ("en" or "de")
 */
export function getLanguage() {
    try {
        const saved = world.getDynamicProperty(STORAGE_KEY_LANG);
        if (saved === "de" || saved === "en") {
            return saved;
        }
    } catch (e) { }
    return "en";
}

/**
 * Set active world language ("en" or "de")
 */
export function setLanguage(lang) {
    const targetLang = (lang === "de" || lang === "german" || lang === "deutsch") ? "de" : "en";
    try {
        world.setDynamicProperty(STORAGE_KEY_LANG, targetLang);
    } catch (e) {
        console.warn(`[Bedwars] Error saving language: ${e}`);
    }
    return targetLang;
}

/**
 * Translate a key with optional formatting arguments
 */
export function t(key, ...args) {
    const lang = getLanguage();
    const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
    let template = dict[key] || TRANSLATIONS.en[key] || key;

    for (const arg of args) {
        template = template.replace("%s", String(arg));
    }
    return template;
}

/**
 * Open Language Selection UI Menu
 */
export function openLanguageMenu(player) {
    const current = getLanguage();
    const form = new ActionFormData()
        .title(t("lang_select_title"))
        .body(t("lang_select_body"))
        .button(`§bEnglish ${current === "en" ? "§a[Active]" : ""}`, "textures/items/paper")
        .button(`§eDeutsch ${current === "de" ? "§a[Aktiv]" : ""}`, "textures/items/book_normal");

    form.show(player).then((response) => {
        if (response.canceled) return;

        if (response.selection === 0) {
            setLanguage("en");
            player.sendMessage(t("lang_changed"));
            player.playSound("random.levelup");
        } else if (response.selection === 1) {
            setLanguage("de");
            player.sendMessage(t("lang_changed"));
            player.playSound("random.levelup");
        }
    });
}
