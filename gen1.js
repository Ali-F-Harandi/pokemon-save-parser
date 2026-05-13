/**
 * ============================================================================
 * gen1.js — Pokémon Generation 1 Save File Parser
 * ============================================================================
 *
 * A comprehensive, well-documented parser for Pokémon Red, Blue, and Yellow
 * save files (.sav / .srm). Parses the 32 KiB (0x8000 byte) SRAM dump and
 * extracts every meaningful data section: trainer info, party, PC boxes,
 * items, Pokédex, Hall of Fame, event flags, and more.
 *
 * DATA SOURCES / REFERENCES:
 *   - PKHeX source code (github.com/kwsch/PKHeX)
 *   - Bulbapedia: Save data structure (Generation I)
 *   - Bulbapedia: Pokémon data structure (Generation I)
 *   - Bulbapedia: Character encoding (Generation I)
 *   - Bulbapedia: List of Pokémon by index number (Generation I)
 *
 * ARCHITECTURE:
 *   The parser is a single class `Gen1Parser` that:
 *     1. Accepts an ArrayBuffer of the raw save file
 *     2. Detects the game version (Red/Blue vs Yellow, INT vs JPN)
 *     3. Reads every data section using documented offsets
 *     4. Returns structured JavaScript objects with three representations:
 *        - `decoded`: Human-readable values (lookup-table resolved)
 *        - `textEncoded`: Raw text as decoded by the GB character encoder
 *        - `hex`: Raw hex values from the save file
 *        - `offset`: The byte offset where each field was read
 *
 * SAVE FILE LAYOUT (International, 32 KiB = 0x8000 bytes):
 *   Bank 0 (0x0000): Scratch + Hall of Fame
 *   Bank 1 (0x2000): Main save data (trainer, items, party, etc.)
 *   Bank 2 (0x4000): PC Boxes 1-6
 *   Bank 3 (0x6000): PC Boxes 7-12
 *
 * ============================================================================
 */

"use strict";

// ============================================================================
// SECTION 1: STATIC DATA TABLES
// ============================================================================

/**
 * Gen 1 internal species index → National Dex number mapping.
 *
 * In Generation 1, Pokémon are stored using an internal index number that
 * does NOT match the National Pokédex order. For example, Rhydon is
 * internal index 0x01 but National Dex #112. This table maps every
 * valid internal index (0x01–0xBE) to its National Dex number.
 *
 * Source: Bulbapedia "List of Pokémon by index number in Generation I"
 */
const SPECIES_INDEX_TO_NATDEX = {
  0x01: 112, 0x02: 115, 0x03: 32, 0x04: 35, 0x05: 21, 0x06: 100,
  0x07: 34, 0x08: 80, 0x09: 2, 0x0A: 103, 0x0B: 108, 0x0C: 102,
  0x0D: 88, 0x0E: 94, 0x0F: 29, 0x10: 31, 0x11: 104, 0x12: 111,
  0x13: 131, 0x14: 59, 0x15: 151, 0x16: 130, 0x17: 90, 0x18: 72,
  0x19: 92, 0x1A: 123, 0x1B: 120, 0x1C: 9, 0x1D: 127, 0x1E: 114,
  0x1F: 0, 0x20: 0, 0x21: 58, 0x22: 95, 0x23: 22, 0x24: 16,
  0x25: 79, 0x26: 64, 0x27: 75, 0x28: 113, 0x29: 67, 0x2A: 122,
  0x2B: 106, 0x2C: 107, 0x2D: 24, 0x2E: 47, 0x2F: 54, 0x30: 96,
  0x31: 76, 0x32: 0, 0x33: 126, 0x34: 0, 0x35: 125, 0x36: 82,
  0x37: 109, 0x38: 0, 0x39: 56, 0x3A: 86, 0x3B: 50, 0x3C: 128,
  0x3D: 0, 0x3E: 0, 0x3F: 0, 0x40: 83, 0x41: 49, 0x42: 149,
  0x43: 0, 0x44: 0, 0x45: 0, 0x46: 84, 0x47: 60, 0x48: 124,
  0x49: 146, 0x4A: 144, 0x4B: 145, 0x4C: 132, 0x4D: 52, 0x4E: 98,
  0x4F: 0, 0x50: 0, 0x51: 0, 0x52: 37, 0x53: 38, 0x54: 25,
  0x55: 26, 0x56: 0, 0x57: 0, 0x58: 147, 0x59: 148, 0x5A: 140,
  0x5B: 141, 0x5C: 116, 0x5D: 117, 0x5E: 0, 0x5F: 0, 0x60: 27,
  0x61: 28, 0x62: 138, 0x63: 139, 0x64: 39, 0x65: 40, 0x66: 133,
  0x67: 136, 0x68: 135, 0x69: 134, 0x6A: 66, 0x6B: 41, 0x6C: 23,
  0x6D: 46, 0x6E: 61, 0x6F: 62, 0x70: 13, 0x71: 14, 0x72: 15,
  0x73: 0, 0x74: 85, 0x75: 57, 0x76: 51, 0x77: 49, 0x78: 87,
  0x79: 0, 0x7A: 0, 0x7B: 10, 0x7C: 11, 0x7D: 12, 0x7E: 68,
  0x7F: 0, 0x80: 55, 0x81: 97, 0x82: 42, 0x83: 150, 0x84: 143,
  0x85: 129, 0x86: 0, 0x87: 0, 0x88: 89, 0x89: 0, 0x8A: 99,
  0x8B: 91, 0x8C: 0, 0x8D: 101, 0x8E: 36, 0x8F: 110, 0x90: 53,
  0x91: 105, 0x92: 0, 0x93: 93, 0x94: 63, 0x95: 65, 0x96: 17,
  0x97: 18, 0x98: 121, 0x99: 1, 0x9A: 3, 0x9B: 73, 0x9C: 0,
  0x9D: 118, 0x9E: 119, 0x9F: 0, 0xA0: 0, 0xA1: 0, 0xA2: 0,
  0xA3: 77, 0xA4: 78, 0xA5: 19, 0xA6: 20, 0xA7: 33, 0xA8: 30,
  0xA9: 74, 0xAA: 137, 0xAB: 142, 0xAC: 0, 0xAD: 81, 0xAE: 0,
  0xAF: 0, 0xB0: 4, 0xB1: 7, 0xB2: 5, 0xB3: 8, 0xB4: 6,
  0xB5: 0, 0xB6: 0, 0xB7: 0, 0xB8: 0, 0xB9: 43, 0xBA: 44,
  0xBB: 45, 0xBC: 69, 0xBD: 70, 0xBE: 71
};

/**
 * National Dex number → Pokémon name lookup.
 * Index 0 = None/placeholder, 1-151 = valid Gen 1 species.
 */
const NATDEX_NAMES = [
  "None",
  "Bulbasaur","Ivysaur","Venusaur","Charmander","Charmeleon","Charizard",
  "Squirtle","Wartortle","Blastoise","Caterpie","Metapod","Butterfree",
  "Weedle","Kakuna","Beedrill","Pidgey","Pidgeotto","Pidgeot","Rattata",
  "Raticate","Spearow","Fearow","Ekans","Arbok","Pikachu","Raichu",
  "Sandshrew","Sandslash","Nidoran F","Nidorina","Nidoqueen","Nidoran M",
  "Nidorino","Nidoking","Clefairy","Clefable","Vulpix","Ninetales",
  "Jigglypuff","Wigglytuff","Zubat","Golbat","Oddish","Gloom","Vileplume",
  "Paras","Parasect","Venonat","Venomoth","Diglett","Dugtrio","Meowth",
  "Persian","Psyduck","Golduck","Mankey","Primeape","Growlithe","Arcanine",
  "Poliwag","Poliwhirl","Poliwrath","Abra","Kadabra","Alakazam","Machop",
  "Machoke","Machamp","Bellsprout","Weepinbell","Victreebel","Tentacool",
  "Tentacruel","Geodude","Graveler","Golem","Ponyta","Rapidash","Slowpoke",
  "Slowbro","Magnemite","Magneton","Farfetch'd","Doduo","Dodrio","Seel",
  "Dewgong","Grimer","Muk","Shellder","Cloyster","Gastly","Haunter",
  "Gengar","Onix","Drowzee","Hypno","Krabby","Kingler","Voltorb",
  "Electrode","Exeggcute","Exeggutor","Cubone","Marowak","Hitmonlee",
  "Hitmonchan","Lickitung","Koffing","Weezing","Rhyhorn","Rhydon",
  "Chansey","Tangela","Kangaskhan","Horsea","Seadra","Goldeen","Seaking",
  "Staryu","Starmie","Mr. Mime","Scyther","Jynx","Electabuzz","Magmar",
  "Pinsir","Tauros","Magikarp","Gyarados","Lapras","Ditto","Eevee",
  "Vaporeon","Jolteon","Flareon","Porygon","Omanyte","Omastar","Kabuto",
  "Kabutops","Aerodactyl","Snorlax","Articuno","Zapdos","Moltres",
  "Dratini","Dragonair","Dragonite","Mewtwo","Mew"
];

/**
 * Type index → type name mapping.
 * Gen 1 uses non-contiguous type indices.
 */
const TYPE_NAMES = {
  0x00: "Normal",  0x01: "Fighting", 0x02: "Flying",   0x03: "Poison",
  0x04: "Ground",  0x05: "Rock",     0x06: "Bird",     0x07: "Bug",
  0x08: "Ghost",   0x14: "Fire",     0x15: "Water",    0x16: "Grass",
  0x17: "Electric",0x18: "Psychic",  0x19: "Ice",      0x1A: "Dragon"
};

/**
 * Type colors for badge-style display (CSS background-color).
 */
const TYPE_COLORS = {
  "Normal": "#A8A878", "Fighting": "#C03028", "Flying": "#A890F0",
  "Poison": "#A040A0", "Ground": "#E0C068", "Rock": "#B8A038",
  "Bird": "#A8A878", "Bug": "#A8B820", "Ghost": "#705898",
  "Fire": "#F08030", "Water": "#6890F0", "Grass": "#78C850",
  "Electric": "#F8D030", "Psychic": "#F85888", "Ice": "#98D8D8",
  "Dragon": "#7038F8"
};

/**
 * Move index → move name mapping (Gen 1, moves 0x00–0xA5 = 0–165).
 * Index 0 = None. Only the first 165 moves exist in Gen 1.
 */
const MOVE_NAMES = [
  "None","Pound","Karate Chop","DoubleSlap","Comet Punch","Mega Punch",
  "Pay Day","Fire Punch","Ice Punch","ThunderPunch","Scratch","ViceGrip",
  "Guillotine","Razor Wind","Swords Dance","Cut","Gust","Wing Attack",
  "Whirlwind","Fly","Bind","Slam","Vine Whip","Stomp","Double Kick",
  "Mega Kick","Jump Kick","Rolling Kick","Sand Attack","Headbutt",
  "Horn Attack","Fury Attack","Tackle","Body Slam","Wrap","Take Down",
  "Thrash","Double-Edge","Tail Whip","Poison Sting","Twin Needle",
  "Pin Missile","Leer","Bite","Growl","Roar","Sing","Supersonic",
  "SonicBoom","Disable","Acid","Ember","Flamethrower","Mist","Water Gun",
  "Hydro Pump","Surf","Ice Beam","Blizzard","Psybeam","BubbleBeam",
  "Aurora Beam","Hyper Beam","Peck","Drill Peck","Submission","Low Kick",
  "Counter","Seismic Toss","Strength","Absorb","Mega Drain","Leech Seed",
  "Growth","Razor Leaf","SolarBeam","PoisonPowder","Stun Spore",
  "Sleep Powder","Petal Dance","String Shot","Dragon Rage","Fire Spin",
  "ThunderShock","ThunderBolt","Thunder Wave","Thunder","Rock Throw",
  "Earthquake","Fissure","Dig","Toxic","Confusion","Psychic","Hypnosis",
  "Meditate","Agility","Quick Attack","Rage","Teleport","Night Shade",
  "Mimic","Screech","Double Team","Recover","Harden","Minimize","Smokescreen",
  "Confuse Ray","Withdraw","Defense Curl","Barrier","Light Screen","Haze",
  "Reflect","Focus Energy","Bide","Metronome","Mirror Move","Self-Destruct",
  "Egg Bomb","Lick","Smog","Sludge","Bone Club","Fire Blast","Waterfall",
  "Clamp","Swift","Skull Bash","Spike Cannon","Constrict","Amnesia",
  "Kinesis","SoftBoiled","High Jump Kick","Glare","Dream Eater","Poison Gas",
  "Barrage","Leech Life","Lovely Kiss","Sky Attack","Transform","Bubble",
  "Dizzy Punch","Spore","Flash","Psywave","Splash","Acid Armor","Crabhammer",
  "Explosion","Fury Swipes","Bonemerang","Rest","Rock Slide","Hyper Fang",
  "Sharpen","Conversion","Tri Attack","Super Fang","Slash","Substitute",
  "Struggle"
];

/**
 * Base PP for each Gen 1 move (index 0–165).
 * Used to calculate max PP with PP Ups applied.
 * Each PP Up adds floor(basePP / 5) to the max PP.
 * Max PP = basePP + floor(basePP / 5) * ppUps (where ppUps is 0–3).
 *
 * Source: Bulbapedia "List of moves" + in-game data
 */
const MOVE_BASE_PP = [
  0,  35, 25, 10, 15, 20,  // None, Pound, Karate Chop, DoubleSlap, Comet Punch, Mega Punch
  20, 15, 15, 15, 35,      // Pay Day, Fire Punch, Ice Punch, ThunderPunch, Scratch
  30, 5,  10, 30, 30,      // ViceGrip, Guillotine, Razor Wind, Swords Dance, Cut
  35, 35, 20, 15, 20,      // Gust, Wing Attack, Whirlwind, Fly, Bind
  20, 10, 20, 30, 5,       // Slam, Vine Whip, Stomp, Double Kick, Mega Kick
  25, 15, 15, 15, 25,      // Jump Kick, Rolling Kick, Sand Attack, Headbutt, Horn Attack
  20, 35, 15, 20, 20,      // Fury Attack, Tackle, Body Slam, Wrap, Take Down
  20, 15, 30, 35, 20,      // Thrash, Double-Edge, Tail Whip, Poison Sting, Twin Needle
  20, 30, 25, 40, 20,      // Pin Missile, Leer, Bite, Growl, Roar
  15, 20, 20, 20, 30,      // Sing, Supersonic, SonicBoom, Disable, Acid
  25, 15, 30, 25, 5,       // Ember, Flamethrower, Mist, Water Gun, Hydro Pump
  15, 10, 5,  20, 20,      // Surf, Ice Beam, Blizzard, Psybeam, BubbleBeam
  20, 5,  35, 20, 20,      // Aurora Beam, Hyper Beam, Peck, Drill Peck, Submission
  20, 20, 20, 15, 20,      // Low Kick, Counter, Seismic Toss, Strength, Absorb
  10, 10, 40, 25, 10,      // Mega Drain, Leech Seed, Growth, Razor Leaf, SolarBeam
  35, 30, 15, 20, 40,      // PoisonPowder, Stun Spore, Sleep Powder, Petal Dance, String Shot
  10, 15, 30, 15, 20,      // Dragon Rage, Fire Spin, ThunderShock, ThunderBolt, Thunder Wave
  10, 15, 10, 5,  10,      // Thunder, Rock Throw, Earthquake, Fissure, Dig
  10, 25, 10, 20, 40,      // Toxic, Confusion, Psychic, Hypnosis, Meditate
  30, 30, 20, 20, 15,      // Agility, Quick Attack, Rage, Teleport, Night Shade
  10, 40, 15, 20, 30,      // Mimic, Screech, Double Team, Recover, Harden
  10, 20, 10, 40, 40,      // Minimize, Smokescreen, Confuse Ray, Withdraw, Defense Curl
  20, 30, 30, 20, 30,      // Barrier, Light Screen, Haze, Reflect, Focus Energy
  10, 10, 20, 5,  10,      // Bide, Metronome, Mirror Move, Self-Destruct, Egg Bomb
  30, 20, 20, 20, 5,       // Lick, Smog, Sludge, Bone Club, Fire Blast
  15, 10, 20, 10, 15,      // Waterfall, Clamp, Swift, Skull Bash, Spike Cannon
  35, 10, 15, 10, 20,      // Constrict, Amnesia, Kinesis, SoftBoiled, High Jump Kick
  30, 15, 40, 20, 15,      // Glare, Dream Eater, Poison Gas, Barrage, Leech Life
  10, 5,  10, 30, 10,      // Lovely Kiss, Sky Attack, Transform, Bubble, Dizzy Punch
  15, 20, 15, 40, 40,      // Spore, Flash, Psywave, Splash, Acid Armor
  10, 5,  15, 10, 10,      // Crabhammer, Explosion, Fury Swipes, Bonemerang, Rest
  10, 15, 30, 30, 10,      // Rock Slide, Hyper Fang, Sharpen, Conversion, Tri Attack
  10, 20, 10, 10            // Super Fang, Slash, Substitute, Struggle
];

/**
 * Calculate max PP for a move given its base PP and number of PP Ups.
 * Each PP Up adds floor(basePP / 5) PP.
 * @param {number} basePP - The move's base PP
 * @param {number} ppUps - Number of PP Ups applied (0–3)
 * @returns {number} Maximum PP
 */
function calcMaxPP(basePP, ppUps) {
  if (basePP <= 0) return 0;
  return basePP + Math.floor(basePP / 5) * ppUps;
}

/**
 * Gen 1 base stats table for all 151 species.
 * Each entry is [HP, ATK, DEF, SPE, SPC] indexed by National Dex number.
 * Used to verify/recalculate stats from the save file data.
 *
 * Source: Bulbapedia "List of Pokémon by base stats (Generation I)"
 */
const BASE_STATS = [
  [0,0,0,0,0],        // 0 = None
  [45,49,49,65,65],    // 1 = Bulbasaur
  [60,62,63,80,80],    // 2 = Ivysaur
  [80,82,83,100,100],  // 3 = Venusaur
  [39,52,43,65,60],    // 4 = Charmander
  [58,64,58,80,65],    // 5 = Charmeleon
  [78,84,78,100,85],   // 6 = Charizard
  [44,48,65,43,50],    // 7 = Squirtle
  [59,63,80,58,65],    // 8 = Wartortle
  [79,83,100,78,85],   // 9 = Blastoise
  [45,30,35,45,20],    // 10 = Caterpie
  [50,20,55,30,25],    // 11 = Metapod
  [60,45,50,70,80],    // 12 = Butterfree
  [40,35,30,50,20],    // 13 = Weedle
  [45,25,50,35,25],    // 14 = Kakuna
  [60,80,40,75,45],    // 15 = Beedrill
  [40,45,40,56,35],    // 16 = Pidgey
  [63,60,55,71,50],    // 17 = Pidgeotto
  [83,80,75,91,70],    // 18 = Pidgeot
  [30,56,35,72,25],    // 19 = Rattata
  [55,81,60,97,50],    // 20 = Raticate
  [40,60,30,70,31],    // 21 = Spearow
  [65,90,65,100,61],   // 22 = Fearow
  [35,60,44,55,40],    // 23 = Ekans
  [60,85,69,80,65],    // 24 = Arbok
  [35,55,40,90,50],    // 25 = Pikachu
  [60,90,55,100,90],   // 26 = Raichu
  [50,75,85,40,30],    // 27 = Sandshrew
  [75,100,110,65,55],  // 28 = Sandslash
  [55,47,52,41,40],    // 29 = Nidoran F
  [70,62,67,56,55],    // 30 = Nidorina
  [90,82,87,76,75],    // 31 = Nidoqueen
  [46,57,40,50,40],    // 32 = Nidoran M
  [61,72,57,65,55],    // 33 = Nidorino
  [81,92,77,85,75],    // 34 = Nidoking
  [35,45,50,70,60],    // 35 = Clefairy
  [95,70,73,60,85],    // 36 = Clefable
  [38,41,40,65,65],    // 37 = Vulpix
  [73,76,75,100,100],  // 38 = Ninetales
  [115,45,20,20,25],   // 39 = Jigglypuff
  [140,70,45,45,50],   // 40 = Wigglytuff
  [40,45,35,55,40],    // 41 = Zubat
  [75,80,70,90,75],    // 42 = Golbat
  [45,50,55,30,75],    // 43 = Oddish
  [60,65,70,40,85],    // 44 = Gloom
  [75,80,85,50,100],   // 45 = Vileplume
  [35,70,55,25,45],    // 46 = Paras
  [60,95,80,30,80],    // 47 = Parasect
  [60,55,50,45,40],    // 48 = Venonat
  [70,65,60,90,90],    // 49 = Venomoth
  [10,55,25,95,35],    // 50 = Diglett
  [35,80,50,120,45],   // 51 = Dugtrio
  [40,45,35,90,40],    // 52 = Meowth
  [65,70,60,115,65],   // 53 = Persian
  [50,52,48,55,50],    // 54 = Psyduck
  [80,82,78,85,95],    // 55 = Golduck
  [40,80,35,70,35],    // 56 = Mankey
  [65,105,60,95,60],   // 57 = Primeape
  [55,70,45,60,70],    // 58 = Growlithe
  [90,110,80,95,80],   // 59 = Arcanine
  [40,50,40,90,40],    // 60 = Poliwag
  [65,65,65,90,50],    // 61 = Poliwhirl
  [90,85,95,70,70],    // 62 = Poliwrath
  [25,20,15,90,105],   // 63 = Abra
  [40,35,30,105,95],   // 64 = Kadabra
  [55,50,45,120,135],  // 65 = Alakazam
  [70,80,50,35,35],    // 66 = Machop
  [80,100,70,60,50],   // 67 = Machoke
  [90,130,80,55,65],   // 68 = Machamp
  [50,75,35,40,70],    // 69 = Bellsprout
  [65,90,50,55,85],    // 70 = Weepinbell
  [80,105,65,70,100],  // 71 = Victreebel
  [40,40,50,70,100],   // 72 = Tentacool
  [80,70,65,80,120],   // 73 = Tentacruel
  [40,80,100,20,30],   // 74 = Geodude
  [55,95,115,35,45],   // 75 = Graveler
  [80,110,130,45,55],  // 76 = Golem
  [50,85,55,90,65],    // 77 = Ponyta
  [65,100,70,105,80],  // 78 = Rapidash
  [90,65,65,15,40],    // 79 = Slowpoke
  [95,75,110,30,80],   // 80 = Slowbro
  [25,35,70,45,95],    // 81 = Magnemite
  [50,60,95,70,120],   // 82 = Magneton
  [52,65,55,60,58],    // 83 = Farfetch'd
  [35,85,45,75,35],    // 84 = Doduo
  [60,110,70,100,60],  // 85 = Dodrio
  [65,45,55,45,70],    // 86 = Seel
  [90,70,80,70,95],    // 87 = Dewgong
  [80,80,50,25,40],    // 88 = Grimer
  [105,105,75,50,65],  // 89 = Muk
  [30,65,100,40,45],   // 90 = Shellder
  [50,95,180,70,85],   // 91 = Cloyster
  [30,35,30,80,100],   // 92 = Gastly
  [45,50,45,95,115],   // 93 = Haunter
  [60,65,60,110,130],  // 94 = Gengar
  [35,45,160,70,30],   // 95 = Onix
  [60,48,45,42,90],    // 96 = Drowzee
  [85,73,70,67,115],   // 97 = Hypno
  [30,105,90,50,25],   // 98 = Krabby
  [55,130,115,75,50],  // 99 = Kingler
  [40,30,50,100,55],   // 100 = Voltorb
  [60,50,70,140,80],   // 101 = Electrode
  [60,40,80,60,60],    // 102 = Exeggcute
  [95,95,85,55,125],   // 103 = Exeggutor
  [50,50,95,35,40],    // 104 = Cubone
  [60,80,110,45,50],   // 105 = Marowak
  [50,120,53,87,35],   // 106 = Hitmonlee
  [50,105,79,76,35],   // 107 = Hitmonchan
  [90,55,75,30,60],    // 108 = Lickitung
  [40,65,95,35,60],    // 109 = Koffing
  [65,90,120,60,85],   // 110 = Weezing
  [80,85,95,25,30],    // 111 = Rhyhorn
  [105,130,120,40,45], // 112 = Rhydon
  [250,5,5,35,105],    // 113 = Chansey
  [65,55,115,60,100],  // 114 = Tangela
  [105,95,80,90,40],   // 115 = Kangaskhan
  [30,40,70,60,70],    // 116 = Horsea
  [55,65,95,85,95],    // 117 = Seadra
  [45,67,60,63,50],    // 118 = Goldeen
  [80,92,65,68,80],    // 119 = Seaking
  [30,45,55,85,70],    // 120 = Staryu
  [60,75,85,115,100],  // 121 = Starmie
  [40,45,65,90,100],   // 122 = Mr. Mime
  [70,110,80,105,55],  // 123 = Scyther
  [65,50,35,95,95],    // 124 = Jynx
  [65,83,57,105,85],   // 125 = Electabuzz
  [65,95,57,93,85],    // 126 = Magmar
  [65,125,100,85,55],  // 127 = Pinsir
  [75,100,95,110,40],  // 128 = Tauros
  [20,10,55,80,20],    // 129 = Magikarp
  [95,125,79,81,100],  // 130 = Gyarados
  [130,85,80,60,95],   // 131 = Lapras
  [48,48,48,48,48],    // 132 = Ditto
  [55,55,50,55,65],    // 133 = Eevee
  [130,65,60,65,110],  // 134 = Vaporeon
  [65,65,60,130,110],  // 135 = Jolteon
  [65,130,60,65,95],   // 136 = Flareon
  [65,60,65,40,85],    // 137 = Porygon
  [35,40,100,35,90],   // 138 = Omanyte
  [70,60,125,55,115],  // 139 = Omastar
  [30,80,90,55,45],    // 140 = Kabuto
  [60,115,105,80,70],  // 141 = Kabutops
  [80,105,65,130,60],  // 142 = Aerodactyl
  [160,110,65,30,65],  // 143 = Snorlax
  [90,85,100,85,125],  // 144 = Articuno
  [90,90,85,100,125],  // 145 = Zapdos
  [90,100,90,90,125],  // 146 = Moltres
  [41,64,45,50,50],    // 147 = Dratini
  [61,84,65,70,70],    // 148 = Dragonair
  [91,134,95,80,100],  // 149 = Dragonite
  [106,110,90,130,154],// 150 = Mewtwo
  [100,100,100,100,100] // 151 = Mew
];

/**
 * Calculate a Gen 1 stat from base stats, IV (DV), EV (stat experience), and level.
 * Gen 1/2 stat formula:
 *   HP = floor(((Base + IV) * 2 + floor(min(255, sqrt(EV)) / 4)) * Level / 100) + Level + 10
 *   Other = floor(((Base + IV) * 2 + floor(min(255, sqrt(EV)) / 4)) * Level / 100) + 5
 *
 * @param {'hp'|'other'} statType - Whether calculating HP or another stat
 * @param {number} base - Base stat value
 * @param {number} iv - Individual Value (DV), 0–15
 * @param {number} ev - Stat Experience (EV), 0–65535
 * @param {number} level - Pokémon level, 1–100
 * @returns {number} Calculated stat value
 */
function calcGen1Stat(statType, base, iv, ev, level) {
  const evContrib = Math.floor(Math.min(255, Math.floor(Math.sqrt(ev))) / 4);
  const baseCalc = (base + iv) * 2 + evContrib;
  if (statType === 'hp') {
    return Math.floor(baseCalc * level / 100) + level + 10;
  } else {
    return Math.floor(baseCalc * level / 100) + 5;
  }
}

/**
 * Item index → item name mapping (Gen 1 items, 0x00–0xFF).
 * Gen 1 has a simpler item list than Gen 2. These are the Gen 1 item IDs.
 */
const ITEM_NAMES = {
  0x00: "Nothing", 0x01: "Master Ball", 0x02: "Ultra Ball",
  0x03: "Great Ball", 0x04: "Poké Ball", 0x05: "Town Map",
  0x06: "Bicycle", 0x07: "?????", 0x08: "Safari Ball",
  0x09: "Pokédex", 0x0A: "Moon Stone", 0x0B: "Antidote",
  0x0C: "Burn Heal", 0x0D: "Ice Heal", 0x0E: "Awakening",
  0x0F: "Parlyz Heal", 0x10: "Full Restore", 0x11: "Max Potion",
  0x12: "Hyper Potion", 0x13: "Super Potion", 0x14: "Potion",
  0x15: "BoulderBadge", 0x16: "Escape Rope", 0x17: "Repel",
  0x18: "Old Amber", 0x19: "Fire Stone", 0x1A: "Thunder Stone",
  0x1B: "Water Stone", 0x1C: "HP Up", 0x1D: "Protein",
  0x1E: "Iron", 0x1F: "Carbos", 0x20: "Calcium",
  0x21: "Rare Candy", 0x22: "Dome Fossil", 0x23: "Helix Fossil",
  0x24: "Secret Key", 0x25: "?????", 0x26: "Bike Voucher",
  0x27: "X Accuracy", 0x28: "Leaf Stone", 0x29: "Card Key",
  0x2A: "Nugget", 0x2B: "PP Up", 0x2C: "Poké Doll",
  0x2D: "Full Heal", 0x2E: "Revive", 0x2F: "Max Revive",
  0x30: "Guard Spec.", 0x31: "Super Repel", 0x32: "Max Repel",
  0x33: "Dire Hit", 0x34: "Coin", 0x35: "Fresh Water",
  0x36: "Soda Pop", 0x37: "Lemonade", 0x38: "S.S. Ticket",
  0x39: "Gold Teeth", 0x3A: "X Attack", 0x3B: "X Defend",
  0x3C: "X Speed", 0x3D: "X Special", 0x3E: "Coin Case",
  0x3F: "Oak's Parcel", 0x40: "Itemfinder", 0x41: "Silph Scope",
  0x42: "Poké Flute", 0x43: "Lift Key", 0x44: "Exp. All",
  0x45: "Old Rod", 0x46: "Good Rod", 0x47: "Super Rod",
  0x48: "PP Up", 0x49: "Ether", 0x4A: "Max Ether",
  0x4B: "Elixer", 0x4C: "Max Elixer", 0xC4: "TM01",
  0xC5: "TM02", 0xC6: "TM03", 0xC7: "TM04", 0xC8: "TM05",
  0xC9: "TM06", 0xCA: "TM07", 0xCB: "TM08", 0xCC: "TM09",
  0xCD: "TM10", 0xCE: "TM11", 0xCF: "TM12", 0xD0: "TM13",
  0xD1: "TM14", 0xD2: "TM15", 0xD3: "TM16", 0xD4: "TM17",
  0xD5: "TM18", 0xD6: "TM19", 0xD7: "TM20", 0xD8: "TM21",
  0xD9: "TM22", 0xDA: "TM23", 0xDB: "TM24", 0xDC: "TM25",
  0xDD: "TM26", 0xDE: "TM27", 0xDF: "TM28", 0xE0: "TM29",
  0xE1: "TM30", 0xE2: "TM31", 0xE3: "TM32", 0xE4: "TM33",
  0xE5: "TM34", 0xE6: "TM35", 0xE7: "TM36", 0xE8: "TM37",
  0xE9: "TM38", 0xEA: "TM39", 0xEB: "TM40", 0xEC: "TM41",
  0xED: "TM42", 0xEE: "TM43", 0xEF: "TM44", 0xF0: "TM45",
  0xF1: "TM46", 0xF2: "TM47", 0xF3: "TM48", 0xF4: "TM49",
  0xF5: "TM50", 0xF6: "HM01", 0xF7: "HM02", 0xF8: "HM03",
  0xF9: "HM04", 0xFA: "HM05", 0xFF: "Cancel/End"
};

/**
 * Status condition byte → human-readable status string.
 * Gen 1 uses a bit-field for status conditions.
 */
const STATUS_CONDITIONS = {
  0x00: "None",
  0x01: "Asleep (1 turn)", 0x02: "Asleep (2 turns)", 0x03: "Asleep (3 turns)",
  0x04: "Asleep (4 turns)", 0x05: "Asleep (5 turns)", 0x06: "Asleep (6 turns)",
  0x07: "Asleep (7 turns)",
  0x08: "Poisoned", 0x10: "Burned", 0x20: "Frozen", 0x40: "Paralyzed"
};

/**
 * Game version identifiers for detection results.
 */
const GAME_VERSIONS = {
  RED_BLUE_INT: "Red/Blue (International)",
  YELLOW_INT: "Yellow (International)",
  RED_BLUE_JPN: "Red/Green/Blue (Japanese)",
  YELLOW_JPN: "Yellow (Japanese)",
  UNKNOWN: "Unknown"
};

/**
 * Experience growth rate types for Gen 1 species.
 * Used to calculate level from EXP.
 * 0 = Medium Fast (1,000,000), 3 = Fluctuating, 4 = Medium Slow (1,059,860),
 * 5 = Fast (800,000), 6 = Slow (1,250,000)
 * We store the growth rate per species here for level calculation.
 */
const GROWTH_RATES = [
  4,0,0,0,0,0,0,0,0,0,  // 001-010
  4,0,0,6,6,6,0,0,0,4,  // 011-020
  4,0,0,0,6,6,6,0,0,0,  // 021-030
  0,0,0,0,4,0,0,0,4,4,  // 031-040
  4,0,0,0,0,6,6,0,0,0,  // 041-050
  0,0,0,0,0,0,5,5,0,0,  // 051-060
  0,0,0,4,4,4,4,4,4,4,  // 061-070
  0,0,6,6,0,0,0,0,0,0,  // 071-080
  0,0,0,0,0,0,5,5,5,0,  // 081-090
  0,0,0,0,6,0,0,0,0,0,  // 091-100
  0,0,0,0,0,0,0,0,5,5,  // 101-110
  5,5,0,0,0,5,5,0,0,0,  // 111-120
  0,0,0,0,0,6,6,0,0,0,  // 121-130
  0,6,0,0,0,0,0,0,0,4,  // 131-140
  4,0,0,0,0,0,0,0,0,4,  // 141-150
  4                        // 151
];

// ============================================================================
// SECTION 2: CHARACTER ENCODING
// ============================================================================

/**
 * Generation 1 English character encoding table.
 * Maps byte values (0x00–0xFF) to their corresponding display characters.
 * The terminator byte is 0x50. Strings in the save are 0x50-terminated.
 *
 * Key ranges:
 *   0x80–0x99 = A–Z (uppercase)
 *   0xA0–0xB9 = a–z + special ligatures
 *   0xF6–0xFF = 0–9 (digits)
 *   0x7F = space
 *   0xE0 = apostrophe
 *   0xE1 = PK symbol
 *   0xE2 = MN symbol
 *   0xEF = male symbol (♂)
 *   0xF5 = female symbol (♀)
 *   0xF1 = multiplication sign (×)
 *
 * Source: Bulbapedia "Character encoding (Generation I)"
 */
const CHAR_TABLE_EN = (() => {
  const table = new Array(256).fill("?");
  // Control / special
  table[0x00] = ""; table[0x50] = "\0"; // terminator
  // 0x49–0x5F: control characters (not displayed)
  table[0x4A] = "PKMN"; table[0x54] = "POKé"; table[0x5B] = "PC";
  table[0x5C] = "TM"; table[0x5D] = "TRAINER"; table[0x5E] = "ROCKET";
  // Uppercase A–Z: 0x80–0x99
  for (let i = 0; i < 26; i++) table[0x80 + i] = String.fromCharCode(65 + i);
  // Lowercase a–z: 0xA0–0xB9 (with some special chars interspersed)
  // The actual mapping from Bulbapedia:
  const lowerStart = 0xA0;
  "abcdefghijklmnopqrstuvwxyzé'd's't'v".split("").forEach((ch, i) => {
    table[lowerStart + i] = ch;
  });
  // Ligatures at 0xBA-0xBE (English)
  table[0xBA] = "é"; table[0xBB] = "'d"; table[0xBC] = "'l";
  table[0xBD] = "'s"; table[0xBE] = "'t"; table[0xBF] = "'v";
  // Digits 0–9: 0xF6–0xFF
  for (let i = 0; i < 10; i++) table[0xF6 + i] = String(i);
  // Special characters
  table[0x7F] = " ";  // space
  table[0xE0] = "'";  // apostrophe
  table[0xE1] = "PK"; // PK symbol
  table[0xE2] = "MN"; // MN symbol
  table[0xE3] = "-";  // hyphen
  table[0xE4] = "'r"; // 'r ligature
  table[0xE5] = "'m"; // 'm ligature
  table[0xE6] = "?";  // question mark
  table[0xE7] = "!";  // exclamation mark
  table[0xE8] = ".";  // period
  table[0xEF] = "♂";  // male symbol
  table[0xF0] = "¥";  // yen / PokéDollar
  table[0xF1] = "×";  // multiplication sign
  table[0xF2] = ".";  // period (alternate)
  table[0xF3] = "/";  // slash
  table[0xF4] = ",";  // comma
  table[0xF5] = "♀";  // female symbol
  // Parentheses and brackets
  table[0x9A] = "("; table[0x9B] = ")";
  table[0x9C] = ":"; table[0x9D] = ";";
  table[0x9E] = "["; table[0x9F] = "]";
  // HP bar and other special tiles (0x62–0x6E) - just show as special chars
  table[0x6E] = ":L"; // Level abbreviation
  return table;
})();

/**
 * Generation 1 Japanese character encoding table.
 * Maps byte values for Japanese Red/Green/Blue/Yellow saves.
 */
const CHAR_TABLE_JP = (() => {
  const table = new Array(256).fill("?");
  table[0x00] = ""; table[0x50] = "\0";
  // Katakana 0x80-0xAF
  const katakana = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフホマミムメモヤユヨラリルレロワヲンッャュョ";
  for (let i = 0; i < katakana.length; i++) table[0x80 + i] = katakana[i];
  // Hiragana 0xB0-0xCF
  const hiragana = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんっゃゅょ";
  for (let i = 0; i < hiragana.length; i++) table[0xB0 + i] = hiragana[i];
  // Dakuon/Handakuon 0x05-0x3F (selected)
  const dakuon = "ガギグゲゴザジズゼゾダヂヅデド";
  for (let i = 0; i < dakuon.length; i++) table[0x05 + i] = dakuon[i];
  // Latin uppercase 0x60-0x69 (subset used in Japanese)
  const jpnLatin = "ABCDEFGHIJJKLMN:";
  for (let i = 0; i < jpnLatin.length && i < 16; i++) table[0x60 + i] = jpnLatin[i];
  // Digits 0xF6-0xFF
  for (let i = 0; i < 10; i++) table[0xF6 + i] = String(i);
  table[0x7F] = " ";
  table[0xE3] = "ー"; table[0xE4] = "゜"; table[0xE5] = "゛";
  table[0xE6] = "?"; table[0xE7] = "!"; table[0xE8] = "。";
  table[0xEF] = "♂"; table[0xF1] = "×"; table[0xF5] = "♀";
  table[0xF0] = "円";
  return table;
})();


/**
 * Gen 1 event flag names lookup table.
 * Keys are "byteOffset:bitIndex" relative to EVENT_FLAGS_START.
 * These map common event flags to human-readable names.
 */
const GEN1_EVENT_FLAG_NAMES = {
  // Key items and events
  "0:0": "Got Town Map",
  "0:1": "Got Potion (Oak)",
  "0:3": "Got PokéFlute",
  "0:4": "Got Secret Key",
  "0:5": "Got Card Key",
  "0:6": "Got Silph Scope",
  "0:7": "Got Lift Key",
  "1:0": "Got Old Rod",
  "1:1": "Got Good Rod",
  "1:2": "Got Super Rod",
  "1:3": "Got Bike Voucher",
  "1:4": "Got Gold Teeth",
  "1:5": "Got Itemfinder",
  "1:6": "Got Exp. All",
  "1:7": "Got S.S. Ticket",
  "2:0": "Got Dome Fossil",
  "2:1": "Got Helix Fossil",
  "2:2": "Got Old Amber",
  "2:3": "Met Bill",
  "2:4": "Met Mr. Fuji",
  "2:5": "Met Prof. Oak",
  "2:6": "Defeated Giovanni (Viridian Gym)",
  "3:0": "Entered Hall of Fame",
  "3:1": "Got Master Ball",
  "3:2": "Defeated Team Rocket (Celadon)",
  "3:3": "Saved Mr. Fuji",
  "3:4": "Cleared Rock Tunnel",
  "3:5": "Got Pokédex",
  // Gym leader defeated flags
  "4:0": "Defeated Brock",
  "4:1": "Defeated Misty",
  "4:2": "Defeated Lt. Surge",
  "4:3": "Defeated Erika",
  "4:4": "Defeated Koga",
  "4:5": "Defeated Sabrina",
  "4:6": "Defeated Blaine",
  "4:7": "Defeated Giovanni (Champion)",
};

// ============================================================================
// SECTION 3: OFFSET TABLES
// ============================================================================

/**
 * International (English) save file offsets.
 * These offsets are for Red/Blue/Yellow International versions.
 * All offsets are absolute within the 0x8000-byte save file.
 *
 * Source: Bulbapedia + PKHeX reverse engineering analysis
 */
const OFFSETS_INT = {
  // ---- Player/Trainer Info ----
  PLAYER_NAME:     0x2598,  // 11 bytes (including terminator), GB string
  RIVAL_NAME:      0x25F6,  // 11 bytes
  PLAYER_ID:       0x2605,  // 2 bytes (u16 BE)
  MONEY:           0x25F3,  // 3 bytes (BCD big-endian, max 999,999)
  CASINO_COINS:    0x2850,  // 2 bytes (BCD big-endian, max 9,999)
  BADGES:          0x2602,  // 1 byte (8-bit bitfield, bit0=Boulder...bit7=Earth)
  PLAY_TIME_HRS:   0x2CED,  // 1 byte
  PLAY_TIME_MAXED: 0x2CEE,  // 1 byte (flag: has play time maxed out at 255:59?)
  PLAY_TIME_MIN:   0x2CEF,  // 1 byte
  PLAY_TIME_SEC:   0x2CF0,  // 1 byte
  PLAY_TIME_FRAMES:0x2CF1,  // 1 byte
  OPTIONS:         0x2601,  // 1 byte (game options bitfield)
  PIKA_FRIENDSHIP: 0x271C,  // 1 byte (Yellow only, 0-255)
  STARTER_MON:     0x29C3,  // 1 byte (player's starter Pokémon index, 0x54=Pikachu=Yellow)
  RIVAL_STARTER:   0x29C1,  // 1 byte

  // ---- Pokédex ----
  POKEDEX_OWNED:   0x25A3,  // 19 bytes (151 bits = bitfield of caught Pokémon)
  POKEDEX_SEEN:    0x25B6,  // 19 bytes (151 bits = bitfield of seen Pokémon)

  // ---- Items ----
  BAG_ITEMS:       0x25C9,  // 42 bytes (count + up to 20 [id,qty] pairs + 0xFF)
  PC_ITEMS:        0x27E6,  // 102 bytes (count + up to 50 [id,qty] pairs + 0xFF)

  // ---- Current Box Number ----
  CURRENT_BOX:     0x284C,  // 1 byte (bit7=initialized, bits0-6=box number 0-11)

  // ---- Party ----
  PARTY_COUNT:     0x2F2C,  // 1 byte
  PARTY_SPECIES:   0x2F2D,  // 7 bytes (6 species + 0xFF terminator)
  PARTY_DATA:      0x2F34,  // 6 × 44 bytes = 264 bytes (party Pokémon structures) — count(1) + species(7) = 8 bytes from 0x2F2C
  PARTY_OT_NAMES:  0x303C,  // 6 × 11 bytes = 66 bytes — PARTY_DATA + (6 * 44) = 0x2F34 + 264
  PARTY_NICKNAMES: 0x307E,  // 6 × 11 bytes = 66 bytes — PARTY_OT_NAMES + (6 * 11) = 0x303C + 66

  // ---- Current Box (mirror at fixed offset) ----
  CURRENT_BOX_DATA:0x30C0,  // Full box structure (0x462 bytes)

  // ---- Checksum ----
  CHECKSUM:        0x3523,  // 1 byte (inverted 8-bit sum of 0x2598–0x3522)

  // ---- PC Boxes (in banks 2 and 3) ----
  BOX_1:  0x4000, BOX_2:  0x4462, BOX_3:  0x48C4,
  BOX_4:  0x4D26, BOX_5:  0x5188, BOX_6:  0x55EA,
  BOX_7:  0x6000, BOX_8:  0x6462, BOX_9:  0x68C4,
  BOX_10: 0x6D26, BOX_11: 0x7188, BOX_12: 0x75EA,

  // ---- Hall of Fame (in bank 0) ----
  HOF_DATA:        0x0598,  // 0x12C0 bytes (50 records × 6 Pokémon × 16 bytes)
  HOF_RECORD_COUNT:0x284E,  // 1 byte

  // ---- Event Flags ----
  EVENT_FLAGS_START: 0x29F3, // 0x140 bytes = 320 bytes = 2560 event flag bits

  // ---- Various flags ----
  VARIOUS_FLAGS_1: 0x29D4, // 1 byte
  VARIOUS_FLAGS_2: 0x29D8, // 1 byte
  VARIOUS_FLAGS_3: 0x29D9, // 1 byte
  VARIOUS_FLAGS_4: 0x29DA, // 1 byte
  VARIOUS_FLAGS_5: 0x29DC, // 1 byte
  VARIOUS_FLAGS_6: 0x29DE, // 1 byte
  VARIOUS_FLAGS_7: 0x29DF, // 1 byte
  VARIOUS_FLAGS_8: 0x29E2, // 1 byte

  // ---- Completed Game Events ----
  COMPLETED_EVENTS: 0x29F3, // 0x140 bytes

  // ---- Daycare ----
  DAYCARE_IN_USE:  0x2CF4,  // 1 byte
  DAYCARE_MON_NAME:0x2CF5,  // 11 bytes
  DAYCARE_OT:      0x2D00,  // 11 bytes
  DAYCARE_MON:     0x2D0B,  // 33 bytes (box format)

  // ---- Other ----
  TOWN_VISITED:    0x29B7,  // 2 bytes
  FOSSIL_GIVEN:    0x29BB,  // 1 byte
  FOSSIL_MON:      0x29BC,  // 3 bytes
};

/**
 * Japanese save file offsets differ from International.
 * Key differences: shorter string lengths (6 vs 11 bytes), different party/box offsets.
 */
const OFFSETS_JPN = {
  PLAYER_NAME:     0x2598,  // 6 bytes
  RIVAL_NAME:      0x25F3,  // 6 bytes (shifted due to shorter player name)
  PLAYER_ID:       0x2601,  // 2 bytes
  MONEY:           0x25EF,  // 3 bytes BCD
  CASINO_COINS:    0x2850,  // 2 bytes BCD
  BADGES:          0x25FE,  // 1 byte
  PLAY_TIME_HRS:   0x2CED,
  PLAY_TIME_MAXED: 0x2CEE,
  PLAY_TIME_MIN:   0x2CEF,
  PLAY_TIME_SEC:   0x2CF0,
  PLAY_TIME_FRAMES:0x2CF1,
  OPTIONS:         0x25FD,
  PIKA_FRIENDSHIP: 0x271C,
  STARTER_MON:     0x29C3,
  POKEDEX_OWNED:   0x25A3,
  POKEDEX_SEEN:    0x25B6,
  BAG_ITEMS:       0x25C9,
  PC_ITEMS:        0x27E6,
  CURRENT_BOX:     0x284C,
  PARTY_COUNT:     0x2ED5,
  PARTY_SPECIES:   0x2ED6,
  PARTY_DATA:      0x2EDD,
  PARTY_OT_NAMES:  0x302D,
  PARTY_NICKNAMES: 0x3053,
  CURRENT_BOX_DATA:0x307C,
  CHECKSUM:        0x3523,
  BOX_1:  0x4000, BOX_2:  0x4566, BOX_3:  0x4ACC,
  BOX_4:  0x5032, BOX_5:  0x5598, BOX_6:  0x5AFE,
  BOX_7:  0x6000, BOX_8:  0x6566, BOX_9:  0x6ACC,
  BOX_10: 0x7032, BOX_11: 0x7598, BOX_12: 0x7AFE,
  HOF_DATA:        0x0598,
  HOF_RECORD_COUNT:0x284E,
  EVENT_FLAGS_START: 0x29F3,
  DAYCARE_IN_USE:  0x2CF4,
  DAYCARE_MON_NAME:0x2CF5,
  DAYCARE_OT:      0x2CFB,
  DAYCARE_MON:     0x2D06,
  STR_LEN:         6,   // Japanese strings are 6 bytes max
  BOX_MON_COUNT:   30,  // Japanese boxes hold 30 Pokémon
};

// International string length
OFFSETS_INT.STR_LEN = 11;
OFFSETS_INT.BOX_MON_COUNT = 20; // International boxes hold 20 Pokémon


// ============================================================================
// SECTION 4: PARSER CLASS
// ============================================================================

/**
 * Gen1Parser — Main class for parsing Pokémon Gen 1 save files.
 *
 * Usage:
 *   const parser = new Gen1Parser(arrayBuffer);
 *   const result = parser.parse();
 *
 * The result object contains all parsed data with three representations:
 *   - decoded:   Human-readable values (species names, type names, etc.)
 *   - textEncoded: Decoded GB character strings
 *   - hex:       Raw hex bytes from the save file
 *   - offset:    Byte offset where the data was read
 */
class Gen1Parser {

  /**
   * @param {ArrayBuffer} buffer - Raw save file data (should be 0x8000 bytes)
   */
  constructor(buffer) {
    this.buffer = buffer;
    this.data = new Uint8Array(buffer);
    this.isJapanese = false;
    this.isYellow = false;
    this.gameVersion = GAME_VERSIONS.UNKNOWN;
    this.offsets = OFFSETS_INT;
    this.charTable = CHAR_TABLE_EN;
  }

  // -----------------------------------------------------------------------
  // 4A: UTILITY FUNCTIONS
  // -----------------------------------------------------------------------

  /**
   * Read a single byte at the given offset.
   * @param {number} offset - Absolute byte offset
   * @returns {number} Byte value (0-255)
   */
  readByte(offset) {
    if (offset < 0 || offset >= this.data.length) return 0;
    return this.data[offset];
  }

  /**
   * Read a 16-bit big-endian unsigned integer.
   * Gen 1 stores multi-byte values in big-endian format.
   * @param {number} offset - Starting byte offset
   * @returns {number} 16-bit value
   */
  readU16BE(offset) {
    return (this.readByte(offset) << 8) | this.readByte(offset + 1);
  }

  /**
   * Read a 24-bit big-endian unsigned integer.
   * Used for experience points (EXP field in Pokémon data).
   * @param {number} offset - Starting byte offset
   * @returns {number} 24-bit value
   */
  readU24BE(offset) {
    return (this.readByte(offset) << 16) | (this.readByte(offset + 1) << 8) | this.readByte(offset + 2);
  }

  /**
   * Read raw hex bytes as a string.
   * @param {number} offset - Starting offset
   * @param {number} length - Number of bytes to read
   * @returns {string} Hex string (e.g., "0x1A 0x2B 0x3C")
   */
  readHex(offset, length) {
    const bytes = [];
    for (let i = 0; i < length; i++) {
      bytes.push("0x" + this.readByte(offset + i).toString(16).toUpperCase().padStart(2, "0"));
    }
    return bytes.join(" ");
  }

  /**
   * Decode a Gen 1 GB-encoded string into a JavaScript string.
   * Reads until the 0x50 terminator or maxLen is reached.
   *
   * @param {number} offset - Starting offset of the string
   * @param {number} maxLen - Maximum string length in bytes (11 for INT, 6 for JPN)
   * @returns {string} Decoded string
   */
  decodeString(offset, maxLen) {
    const table = this.charTable;
    let result = "";
    for (let i = 0; i < maxLen; i++) {
      const byteVal = this.readByte(offset + i);
      if (byteVal === 0x50) break; // Terminator
      if (byteVal === 0x00) continue; // Skip nulls
      const ch = table[byteVal];
      if (ch && ch !== "\0") {
        result += ch;
      } else if (byteVal >= 0x80 && byteVal <= 0x99) {
        // Fallback: uppercase letters
        result += String.fromCharCode(65 + (byteVal - 0x80));
      } else if (byteVal >= 0xA0 && byteVal <= 0xB9) {
        // Fallback: lowercase letters
        result += String.fromCharCode(97 + (byteVal - 0xA0));
      } else if (byteVal >= 0xF6 && byteVal <= 0xFF) {
        result += String(byteVal - 0xF6);
      } else if (byteVal === 0x7F) {
        result += " ";
      } else {
        result += "?";
      }
    }
    return result;
  }

  /**
   * Get raw bytes of a string (for hex display mode).
   * @param {number} offset - Starting offset
   * @param {number} maxLen - Maximum bytes to read
   * @returns {string} Hex representation
   */
  readStringHex(offset, maxLen) {
    return this.readHex(offset, maxLen);
  }

  /**
   * Decode BCD (Binary Coded Decimal) big-endian value.
   * Used for money (3 bytes, max 999,999) and coins (2 bytes, max 9,999).
   *
   * In BCD, each nibble (4 bits) represents one decimal digit.
   * Example: 0x12 0x34 0x56 → 123,456
   *
   * @param {number} offset - Starting offset
   * @param {number} length - Number of BCD bytes (2 for coins, 3 for money)
   * @returns {number} Decoded decimal value
   */
  decodeBCD(offset, length) {
    let result = 0;
    for (let i = 0; i < length; i++) {
      const byte = this.readByte(offset + i);
      result = result * 100 + ((byte >> 4) & 0x0F) * 10 + (byte & 0x0F);
    }
    return result;
  }

  /**
   * Compute the Gen 1 checksum and compare with stored value.
   * The checksum is the bitwise complement (~) of the 8-bit sum
   * of all bytes from PLAYER_NAME offset to CHECKSUM offset.
   *
   * @returns {{ computed: number, stored: number, valid: boolean }}
   */
  verifyChecksum() {
    const start = this.offsets.PLAYER_NAME;
    const end = this.offsets.CHECKSUM;
    let sum = 0;
    for (let i = start; i < end; i++) {
      sum = (sum + this.readByte(i)) & 0xFF;
    }
    const computed = (~sum) & 0xFF;
    const stored = this.readByte(this.offsets.CHECKSUM);
    return { computed, stored, valid: computed === stored };
  }

  /**
   * Get the internal species name from an internal index number.
   * Converts internal index → National Dex → species name.
   *
   * @param {number} internalIndex - Internal species index (0x00–0xFF)
   * @returns {string} Species name or "???"
   */
  getSpeciesName(internalIndex) {
    if (internalIndex === 0x00 || internalIndex === 0xFF) return "None";
    const natDex = SPECIES_INDEX_TO_NATDEX[internalIndex];
    if (natDex && natDex > 0 && natDex <= 151) {
      return NATDEX_NAMES[natDex];
    }
    // Try direct natdex (some contexts already use natdex)
    if (internalIndex >= 1 && internalIndex <= 151) {
      return NATDEX_NAMES[internalIndex];
    }
    return "??? (0x" + internalIndex.toString(16).toUpperCase() + ")";
  }

  /**
   * Get National Dex number from internal index.
   * @param {number} internalIndex
   * @returns {number}
   */
  getNatDex(internalIndex) {
    if (internalIndex === 0x00 || internalIndex === 0xFF) return 0;
    return SPECIES_INDEX_TO_NATDEX[internalIndex] || 0;
  }

  /**
   * Get type name from type index.
   * @param {number} typeIndex
   * @returns {string}
   */
  getTypeName(typeIndex) {
    return TYPE_NAMES[typeIndex] || "??? (0x" + typeIndex.toString(16) + ")";
  }

  /**
   * Get move name from move index.
   * @param {number} moveIndex
   * @returns {string}
   */
  getMoveName(moveIndex) {
    if (moveIndex === 0x00) return "None";
    if (moveIndex < MOVE_NAMES.length) return MOVE_NAMES[moveIndex];
    return "??? (0x" + moveIndex.toString(16) + ")";
  }

  /**
   * Get item name from item index.
   * @param {number} itemIndex
   * @returns {string}
   */
  getItemName(itemIndex) {
    if (itemIndex === 0xFF || itemIndex === 0x00) return "None/End";
    return ITEM_NAMES[itemIndex] || "??? (0x" + itemIndex.toString(16) + ")";
  }

  /**
   * Get status condition description from status byte.
   * @param {number} statusByte
   * @returns {string}
   */
  getStatusName(statusByte) {
    if (statusByte === 0) return "None";
    // Asleep: bits 0-2 hold turn count (1-7)
    if (statusByte & 0x07) {
      const turns = statusByte & 0x07;
      return `Asleep (${turns} turn${turns > 1 ? "s" : ""})`;
    }
    if (statusByte & 0x08) return "Poisoned";
    if (statusByte & 0x10) return "Burned";
    if (statusByte & 0x20) return "Frozen";
    if (statusByte & 0x40) return "Paralyzed";
    return "Unknown (0x" + statusByte.toString(16) + ")";
  }

  /**
   * Parse IV (DV) data from the 2-byte DV16 value.
   * DV16 bit layout (big-endian):
   *   Bits 15-12 = ATK IV, Bits 11-8 = DEF IV,
   *   Bits 7-4   = SPD IV, Bits 3-0  = SPC IV
   * HP IV is derived: bit3=ATK_LSB, bit2=DEF_LSB, bit1=SPD_LSB, bit0=SPC_LSB
   *
   * @param {number} dv16 - The raw 2-byte DV value
   * @returns {{ hp, atk, def, spd, spc }}
   */
  parseDVs(dv16) {
    const atk = (dv16 >> 12) & 0x0F;
    const def = (dv16 >> 8) & 0x0F;
    const spe = (dv16 >> 4) & 0x0F;
    const spc = dv16 & 0x0F;
    // HP IV is derived from the LSBs of the other IVs
    const hp = ((atk & 1) << 3) | ((def & 1) << 2) | ((spe & 1) << 1) | (spc & 1);
    return { hp, atk, def, spe, spc };
  }

  /**
   * Determine the Hidden Power type from DVs.
   * Hidden Power type = floor(((atk & 3) * 4 + (def & 3) + (spd & 3) * 8 + (spc & 3) * 2) * 15 / 63)
   * Mapped to type table.
   */
  getHiddenPowerType(dvs) {
    const typeVal = Math.floor(((dvs.atk & 3) + (dvs.def & 3) * 2 + (dvs.spe & 3) * 4 + (dvs.spc & 3) * 8) * 15 / 63);
    const typeMap = ["Normal","Fighting","Flying","Poison","Ground","Rock","Bug","Ghost",
                     "Fire","Water","Grass","Electric","Psychic","Ice","Dragon"];
    return typeMap[typeVal] || "Normal";
  }

  // -----------------------------------------------------------------------
  // 4B: GAME VERSION DETECTION
  // -----------------------------------------------------------------------

  /**
   * Detect the game version from the save file data.
   *
   * Detection logic (based on PKHeX algorithm):
   *   1. File size must be 0x8000 (32,768 bytes) for standard saves
   *   2. Check if Yellow by reading starter byte at 0x29C3:
   *      - If 0x54 (Pikachu) → Yellow
   *      - Also check Pikachu friendship at 0x271C (non-zero → Yellow)
   *   3. Distinguish Japanese vs International by validating party list:
   *      - INT party at 0x2F2C: count <= 6, species[0] != 0xFF
   *      - JPN party at 0x2ED5: count <= 6, species[0] != 0xFF
   *   4. Stadium saves can be 0x20000 (131,072 bytes) - we handle the first 0x8000
   *
   * @returns {{ version: string, isYellow: boolean, isJapanese: boolean, detectionReason: string }}
   */
  detectVersion() {
    let isJapanese = false;
    let isYellow = false;
    let detectionReason = "";

    // Step 1: Check file size
    if (this.data.length < 0x8000) {
      return {
        version: GAME_VERSIONS.UNKNOWN,
        isYellow: false,
        isJapanese: false,
        detectionReason: `File too small (${this.data.length} bytes, need at least 32768)`
      };
    }

    // Step 2: Detect Yellow version
    const starterByte = this.readByte(0x29C3);
    const pikaFriendship = this.readByte(0x271C);

    if (starterByte === 0x54) {
      // 0x54 = Pikachu internal index → Yellow version
      isYellow = true;
      detectionReason = `Starter byte at 0x29C3 = 0x54 (Pikachu), indicating Yellow version`;
    } else if (pikaFriendship > 0 && pikaFriendship <= 255) {
      // Pikachu friendship is non-zero → likely Yellow
      // But we need to be careful; other data could be at that offset
      // Only flag as Yellow if the party structure also looks valid for INT
      isYellow = true;
      detectionReason = `Pikachu friendship at 0x271C = ${pikaFriendship} (non-zero), suggesting Yellow version`;
    } else {
      detectionReason = `Starter byte at 0x29C3 = 0x${starterByte.toString(16).toUpperCase()} (not Pikachu), indicating Red/Blue`;
    }

    // Step 3: Detect Japanese vs International
    // Try International party first
    const intPartyCount = this.readByte(0x2F2C);
    const intFirstSpecies = this.readByte(0x2F2D);

    // Try Japanese party
    const jpnPartyCount = this.readByte(0x2ED5);
    const jpnFirstSpecies = this.readByte(0x2ED6);

    // Heuristic: International saves have valid party at 0x2F2C
    // Japanese saves have valid party at 0x2ED5
    const intPartyValid = intPartyCount >= 1 && intPartyCount <= 6 && intFirstSpecies !== 0xFF && intFirstSpecies !== 0x00;
    const jpnPartyValid = jpnPartyCount >= 1 && jpnPartyCount <= 6 && jpnFirstSpecies !== 0xFF && jpnFirstSpecies !== 0x00;

    if (jpnPartyValid && !intPartyValid) {
      isJapanese = true;
      detectionReason += `. Japanese region detected (valid party at JPN offset 0x2ED5, count=${jpnPartyCount})`;
    } else if (intPartyValid) {
      detectionReason += `. International region detected (valid party at INT offset 0x2F2C, count=${intPartyCount})`;
    } else {
      // Fallback: check checksum validity for both
      // Default to International
      detectionReason += `. Region defaulting to International (could not validate party structure)`;
    }

    // Also try: validate checksum
    const chkResult = this.verifyChecksum();
    if (chkResult.valid) {
      detectionReason += `. Checksum valid (computed=0x${chkResult.computed.toString(16).toUpperCase()}, stored=0x${chkResult.stored.toString(16).toUpperCase()})`;
    } else {
      detectionReason += `. Checksum mismatch (computed=0x${chkResult.computed.toString(16).toUpperCase()}, stored=0x${chkResult.stored.toString(16).toUpperCase()})`;
    }

    // Set internal state
    this.isJapanese = isJapanese;
    this.isYellow = isYellow;
    this.offsets = isJapanese ? OFFSETS_JPN : OFFSETS_INT;
    this.charTable = isJapanese ? CHAR_TABLE_JP : CHAR_TABLE_EN;

    // Determine version string
    let version;
    if (isYellow && isJapanese) version = GAME_VERSIONS.YELLOW_JPN;
    else if (isYellow) version = GAME_VERSIONS.YELLOW_INT;
    else if (isJapanese) version = GAME_VERSIONS.RED_BLUE_JPN;
    else version = GAME_VERSIONS.RED_BLUE_INT;
    this.gameVersion = version;

    return { version, isYellow, isJapanese, detectionReason };
  }

  // -----------------------------------------------------------------------
  // 4C: POKÉMON DATA PARSING
  // -----------------------------------------------------------------------

  /**
   * Parse a single Pokémon's data from the save file.
   * Reads both party format (44 bytes) and box format (33 bytes).
   *
   * Party Pokémon structure (44 bytes):
   *   Offset  Size  Field
   *   0x00    1     Species (internal index)
   *   0x01    2     Current HP (u16 BE)
   *   0x03    1     Level (box level, may differ from actual)
   *   0x04    1     Status condition
   *   0x05    1     Type 1
   *   0x06    1     Type 2
   *   0x07    1     Catch rate / Held item
   *   0x08-0x0B 4   Moves 1-4 (4 × u8)
   *   0x0C    2     OT Trainer ID (u16 BE)
   *   0x0E    3     Experience points (u24 BE)
   *   0x11-0x19 10  EVs (5 × u16 BE: HP/ATK/DEF/SPE/SPC)
   *   0x1B    2     DV16 (IV data, u16 BE)
   *   0x1D-0x20 4   Move PP + PP Ups (4 × u8)
   *   0x21    1     Level (actual/current)
   *   0x22-0x2B 10  Stats (5 × u16 BE: MaxHP/ATK/DEF/SPE/SPC)
   *
   * Box Pokémon structure (33 bytes):
   *   Same as party but stops after PP data at offset 0x20.
   *   Missing: Level (0x21), Stats (0x22-0x2B).
   *
   * @param {number} offset - Start offset of Pokémon data in save file
   * @param {boolean} isParty - Whether this is a party Pokémon (44 bytes) or box (33 bytes)
   * @param {number} slotIndex - Slot number (0-5 for party, 0-19/29 for box)
   * @param {number} otOffset - Offset of OT name string
   * @param {number} nickOffset - Offset of nickname string
   * @returns {object} Parsed Pokémon data with decoded/textEncoded/hex representations
   */
  parsePokemon(offset, isParty, slotIndex, otOffset, nickOffset) {
    const strLen = this.offsets.STR_LEN || 11;
    const speciesIndex = this.readByte(offset + 0x00);

    // Empty slot check: species 0x00 or 0xFF means empty
    if (speciesIndex === 0x00 || speciesIndex === 0xFF) {
      return {
        slotIndex,
        isEmpty: true,
        offset,
        speciesIndex: { decoded: "Empty", hex: this.readHex(offset, 1), offset }
      };
    }

    const natDex = this.getNatDex(speciesIndex);
    const speciesName = this.getSpeciesName(speciesIndex);
    const type1Name = this.getTypeName(this.readByte(offset + 0x05));
    const type2Name = this.getTypeName(this.readByte(offset + 0x06));
    const dv16 = this.readU16BE(offset + 0x1B);
    const dvs = this.parseDVs(dv16);
    const moves = [
      this.readByte(offset + 0x08),
      this.readByte(offset + 0x09),
      this.readByte(offset + 0x0A),
      this.readByte(offset + 0x0B)
    ];
    const ppUps = [
      (this.readByte(offset + 0x1D) >> 6) & 0x03,
      (this.readByte(offset + 0x1E) >> 6) & 0x03,
      (this.readByte(offset + 0x1F) >> 6) & 0x03,
      (this.readByte(offset + 0x20) >> 6) & 0x03
    ];
    const ppValues = [
      this.readByte(offset + 0x1D) & 0x3F,
      this.readByte(offset + 0x1E) & 0x3F,
      this.readByte(offset + 0x1F) & 0x3F,
      this.readByte(offset + 0x20) & 0x3F
    ];
    const otName = this.decodeString(otOffset, strLen);
    const nickName = this.decodeString(nickOffset, strLen);

    // Build result with three representations
    const result = {
      slotIndex,
      isEmpty: false,
      offset,

      // ---- Species Identity ----
      speciesIndex: {
        decoded: speciesName,
        textEncoded: speciesName,
        hex: this.readHex(offset + 0x00, 1),
        offset: offset + 0x00
      },
      nationalDex: natDex,
      types: {
        decoded: [type1Name, type2Name],
        textEncoded: [type1Name, type2Name],
        hex: this.readHex(offset + 0x05, 2),
        offset: offset + 0x05
      },
      typeColors: [TYPE_COLORS[type1Name] || "#888", TYPE_COLORS[type2Name] || "#888"],

      // ---- Nickname & OT ----
      nickname: {
        decoded: nickName,
        textEncoded: nickName,
        hex: this.readStringHex(nickOffset, strLen),
        offset: nickOffset
      },
      otName: {
        decoded: otName,
        textEncoded: otName,
        hex: this.readStringHex(otOffset, strLen),
        offset: otOffset
      },

      // ---- Current HP ----
      currentHP: {
        decoded: this.readU16BE(offset + 0x01),
        textEncoded: this.readU16BE(offset + 0x01).toString(),
        hex: this.readHex(offset + 0x01, 2),
        offset: offset + 0x01
      },

      // ---- Levels ----
      levelBox: {
        decoded: this.readByte(offset + 0x03),
        textEncoded: this.readByte(offset + 0x03).toString(),
        hex: this.readHex(offset + 0x03, 1),
        offset: offset + 0x03
      },

      // ---- Status ----
      status: {
        decoded: this.getStatusName(this.readByte(offset + 0x04)),
        textEncoded: "0x" + this.readByte(offset + 0x04).toString(16).toUpperCase().padStart(2, "0"),
        hex: this.readHex(offset + 0x04, 1),
        offset: offset + 0x04
      },

      // ---- Catch Rate ----
      catchRate: {
        decoded: this.readByte(offset + 0x07),
        textEncoded: this.readByte(offset + 0x07).toString(),
        hex: this.readHex(offset + 0x07, 1),
        offset: offset + 0x07
      },

      // ---- Moves ----
      moves: moves.map((m, i) => {
        const basePP = (m > 0 && m < MOVE_BASE_PP.length) ? MOVE_BASE_PP[m] : 0;
        const maxPP = calcMaxPP(basePP, ppUps[i]);
        return {
          name: {
            decoded: this.getMoveName(m),
            textEncoded: this.getMoveName(m),
            hex: this.readHex(offset + 0x08 + i, 1),
            offset: offset + 0x08 + i
          },
          pp: {
            decoded: ppValues[i],
            textEncoded: ppValues[i].toString(),
            hex: this.readHex(offset + 0x1D + i, 1),
            offset: offset + 0x1D + i
          },
          maxPP: {
            decoded: maxPP,
            textEncoded: maxPP.toString(),
            hex: maxPP.toString(16).toUpperCase(),
            offset: offset + 0x1D + i
          },
          basePP: {
            decoded: basePP,
            textEncoded: basePP.toString(),
            hex: basePP.toString(16).toUpperCase(),
            offset: offset + 0x08 + i
          },
          ppUps: {
            decoded: ppUps[i],
            textEncoded: ppUps[i].toString(),
            hex: ppUps[i].toString(),
            offset: offset + 0x1D + i
          }
        };
      }),

      // ---- OT ID ----
      otID: {
        decoded: this.readU16BE(offset + 0x0C),
        textEncoded: this.readU16BE(offset + 0x0C).toString().padStart(5, "0"),
        hex: this.readHex(offset + 0x0C, 2),
        offset: offset + 0x0C
      },

      // ---- Experience ----
      exp: {
        decoded: this.readU24BE(offset + 0x0E),
        textEncoded: this.readU24BE(offset + 0x0E).toString(),
        hex: this.readHex(offset + 0x0E, 3),
        offset: offset + 0x0E
      },

      // ---- EVs (Stat Experience) ----
      evs: {
        hp:  { decoded: this.readU16BE(offset + 0x11), hex: this.readHex(offset + 0x11, 2), offset: offset + 0x11 },
        atk: { decoded: this.readU16BE(offset + 0x13), hex: this.readHex(offset + 0x13, 2), offset: offset + 0x13 },
        def: { decoded: this.readU16BE(offset + 0x15), hex: this.readHex(offset + 0x15, 2), offset: offset + 0x15 },
        spe: { decoded: this.readU16BE(offset + 0x17), hex: this.readHex(offset + 0x17, 2), offset: offset + 0x17 },
        spc: { decoded: this.readU16BE(offset + 0x19), hex: this.readHex(offset + 0x19, 2), offset: offset + 0x19 },
      },

      // ---- IVs (DVs) ----
      dvs: {
        raw: {
          decoded: "0x" + dv16.toString(16).toUpperCase().padStart(4, "0"),
          hex: this.readHex(offset + 0x1B, 2),
          offset: offset + 0x1B
        },
        hp:  { decoded: dvs.hp,  textEncoded: dvs.hp.toString(),  hex: dvs.hp.toString(16).toUpperCase() },
        atk: { decoded: dvs.atk, textEncoded: dvs.atk.toString(), hex: dvs.atk.toString(16).toUpperCase() },
        def: { decoded: dvs.def, textEncoded: dvs.def.toString(), hex: dvs.def.toString(16).toUpperCase() },
        spe: { decoded: dvs.spe, textEncoded: dvs.spe.toString(), hex: dvs.spe.toString(16).toUpperCase() },
        spc: { decoded: dvs.spc, textEncoded: dvs.spc.toString(), hex: dvs.spc.toString(16).toUpperCase() },
      },

      // ---- Hidden Power (derived from DVs) ----
      hiddenPower: {
        decoded: this.getHiddenPowerType(dvs),
        textEncoded: this.getHiddenPowerType(dvs),
        hex: "(derived)"
      },
    };

    // ---- Party-only data ----
    if (isParty) {
      result.levelActual = {
        decoded: this.readByte(offset + 0x21),
        textEncoded: this.readByte(offset + 0x21).toString(),
        hex: this.readHex(offset + 0x21, 1),
        offset: offset + 0x21
      };
      result.stats = {
        maxHP: { decoded: this.readU16BE(offset + 0x22), hex: this.readHex(offset + 0x22, 2), offset: offset + 0x22 },
        attack:{ decoded: this.readU16BE(offset + 0x24), hex: this.readHex(offset + 0x24, 2), offset: offset + 0x24 },
        defense:{decoded: this.readU16BE(offset + 0x26), hex: this.readHex(offset + 0x26, 2), offset: offset + 0x26 },
        speed: { decoded: this.readU16BE(offset + 0x28), hex: this.readHex(offset + 0x28, 2), offset: offset + 0x28 },
        special:{decoded: this.readU16BE(offset + 0x2A), hex: this.readHex(offset + 0x2A, 2), offset: offset + 0x2A },
      };
      // Calculate stats from base stats, IVs, EVs, and level for verification
      const level = this.readByte(offset + 0x21);
      const bs = BASE_STATS[natDex] || [0,0,0,0,0];
      const evs = {
        hp:  this.readU16BE(offset + 0x11),
        atk: this.readU16BE(offset + 0x13),
        def: this.readU16BE(offset + 0x15),
        spe: this.readU16BE(offset + 0x17),
        spc: this.readU16BE(offset + 0x19),
      };
      result.calcStats = {
        maxHP:  calcGen1Stat('hp',    bs[0], dvs.hp,  evs.hp,  level),
        attack: calcGen1Stat('other',  bs[1], dvs.atk, evs.atk, level),
        defense:calcGen1Stat('other',  bs[2], dvs.def, evs.def, level),
        speed:  calcGen1Stat('other',  bs[3], dvs.spe, evs.spe, level),
        special:calcGen1Stat('other',  bs[4], dvs.spc, evs.spc, level),
      };
    }

    return result;
  }

  // -----------------------------------------------------------------------
  // 4D: ITEM LIST PARSING
  // -----------------------------------------------------------------------

  /**
   * Parse an item list from the save file.
   * Gen 1 item list format:
   *   Byte 0:   Count (number of item entries)
   *   Bytes 1+: [Item ID, Quantity] pairs (1 byte each)
   *   After last entry: 0xFF terminator byte
   *
   * @param {number} offset - Start offset of the item list
   * @param {number} maxSlots - Maximum number of item slots (20 for bag, 50 for PC)
   * @returns {object} Parsed item list with decoded/textEncoded/hex representations
   */
  parseItemList(offset, maxSlots) {
    const count = this.readByte(offset);
    const items = [];

    for (let i = 0; i < Math.min(count, maxSlots); i++) {
      const itemId = this.readByte(offset + 1 + i * 2);
      const qty = this.readByte(offset + 1 + i * 2 + 1);
      if (itemId === 0xFF || itemId === 0x00) break;

      items.push({
        slot: i,
        id: {
          decoded: this.getItemName(itemId),
          textEncoded: "0x" + itemId.toString(16).toUpperCase().padStart(2, "0"),
          hex: this.readHex(offset + 1 + i * 2, 1),
          offset: offset + 1 + i * 2
        },
        quantity: {
          decoded: qty,
          textEncoded: qty.toString(),
          hex: this.readHex(offset + 1 + i * 2 + 1, 1),
          offset: offset + 1 + i * 2 + 1
        },
        rawId: itemId,
        rawQty: qty
      });
    }

    return {
      offset,
      count: {
        decoded: count,
        textEncoded: count.toString(),
        hex: this.readHex(offset, 1),
        offset
      },
      items,
      raw: this.readHex(offset, 1 + Math.min(count, maxSlots) * 2 + 1)
    };
  }

  // -----------------------------------------------------------------------
  // 4E: PARTY PARSING
  // -----------------------------------------------------------------------

  /**
   * Parse the entire party (6 Pokémon slots).
   * Party structure at 0x2F2C (International):
   *   0x00: Count (1 byte)
   *   0x01: Species list (7 bytes: 6 species + 0xFF)
   *   0x08: Party data (6 × 44 = 264 bytes)
   *   0x110: OT names (6 × 11 = 66 bytes)
   *   0x152: Nicknames (6 × 11 = 66 bytes)
   *
   * @returns {object} Parsed party data
   */
  parseParty() {
    const o = this.offsets;
    const strLen = o.STR_LEN || 11;
    const count = this.readByte(o.PARTY_COUNT);
    const party = [];

    for (let i = 0; i < 6; i++) {
      const monOffset = o.PARTY_DATA + i * 44;
      const otOffset = o.PARTY_OT_NAMES + i * strLen;
      const nickOffset = o.PARTY_NICKNAMES + i * strLen;
      const mon = this.parsePokemon(monOffset, true, i, otOffset, nickOffset);
      party.push(mon);
    }

    return {
      offset: o.PARTY_COUNT,
      count: {
        decoded: count,
        textEncoded: count.toString(),
        hex: this.readHex(o.PARTY_COUNT, 1),
        offset: o.PARTY_COUNT
      },
      speciesList: {
        decoded: Array.from({length: 7}, (_, i) => this.getSpeciesName(this.readByte(o.PARTY_SPECIES + i))),
        textEncoded: Array.from({length: 7}, (_, i) => "0x" + this.readByte(o.PARTY_SPECIES + i).toString(16).toUpperCase().padStart(2, "0")),
        hex: this.readHex(o.PARTY_SPECIES, 7),
        offset: o.PARTY_SPECIES
      },
      pokemon: party
    };
  }

  // -----------------------------------------------------------------------
  // 4F: PC BOX PARSING
  // -----------------------------------------------------------------------

  /**
   * Parse a single PC box.
   * Box structure (0x462 bytes for International with 20 Pokémon):
   *   0x00:   Count (1 byte)
   *   0x01:   Species list (21 bytes: 20 species + 0xFF for INT, 31 for JPN)
   *   0x16:   Pokémon data (20 × 33 = 660 bytes for INT)
   *   0x2AA:  OT names (20 × 11 = 220 bytes for INT)
   *   0x386:  Nicknames (20 × 11 = 220 bytes for INT)
   *
   * @param {number} boxOffset - Start offset of the box data
   * @param {number} boxId - Box number (0-11)
   * @returns {object} Parsed box data
   */
  parseBox(boxOffset, boxId) {
    const strLen = this.offsets.STR_LEN || 11;
    const monCount = this.offsets.BOX_MON_COUNT || 20;
    const boxStructSize = 33; // Box Pokémon are always 33 bytes
    const speciesListLen = monCount + 1; // +1 for 0xFF terminator

    const count = this.readByte(boxOffset);

    // Calculate sub-offsets within the box using correct layout:
    //   boxStart + 0x00:     count (1 byte)
    //   boxStart + 0x01:     species list (speciesListLen bytes)
    //   boxStart + 0x16:     pokemon structs (monCount × 33 bytes) [INT: 1 + 21 = 0x16]
    //   boxStart + structsEnd: OT names (monCount × strLen bytes)
    //   boxStart + otEnd:     nicknames (monCount × strLen bytes)
    const speciesOffset = boxOffset + 1;
    const pokemonStartOffset = boxOffset + 1 + speciesListLen; // 1 (count) + speciesListLen
    const otStartOffset = pokemonStartOffset + (monCount * boxStructSize);
    const nickStartOffset = otStartOffset + (monCount * strLen);

    const pokemon = [];
    for (let i = 0; i < monCount; i++) {
      const speciesByte = this.readByte(speciesOffset + i);
      if (speciesByte === 0xFF || speciesByte === 0x00) {
        pokemon.push({
          slotIndex: i,
          isEmpty: true,
          offset: pokemonStartOffset + i * 33,
          speciesIndex: { decoded: "Empty", hex: this.readHex(speciesOffset + i, 1), offset: speciesOffset + i }
        });
        continue;
      }

      const monOffset = pokemonStartOffset + i * 33;
      const otOffset = otStartOffset + i * strLen;
      const nickOffset = nickStartOffset + i * strLen;
      const mon = this.parsePokemon(monOffset, false, i, otOffset, nickOffset);
      pokemon.push(mon);
    }

    return {
      boxId,
      boxName: `Box ${boxId + 1}`,
      offset: boxOffset,
      count: {
        decoded: count,
        textEncoded: count.toString(),
        hex: this.readHex(boxOffset, 1),
        offset: boxOffset
      },
      speciesList: {
        decoded: Array.from({length: speciesListLen}, (_, i) => this.getSpeciesName(this.readByte(speciesOffset + i))),
        textEncoded: Array.from({length: speciesListLen}, (_, i) => "0x" + this.readByte(speciesOffset + i).toString(16).toUpperCase().padStart(2, "0")),
        hex: this.readHex(speciesOffset, speciesListLen),
        offset: speciesOffset
      },
      pokemon,
      raw: this.readHex(boxOffset, 0x462)
    };
  }

  /**
   * Parse all 12 PC boxes.
   * @returns {object[]} Array of 12 parsed boxes
   */
  parseAllBoxes() {
    const o = this.offsets;
    const boxOffsets = [
      o.BOX_1, o.BOX_2, o.BOX_3, o.BOX_4, o.BOX_5, o.BOX_6,
      o.BOX_7, o.BOX_8, o.BOX_9, o.BOX_10, o.BOX_11, o.BOX_12
    ];

    return boxOffsets.map((offset, i) => this.parseBox(offset, i));
  }

  // -----------------------------------------------------------------------
  // 4G: POKÉDEX PARSING
  // -----------------------------------------------------------------------

  /**
   * Parse Pokédex owned and seen bitfields.
   * Each is 19 bytes = 152 bits (only first 151 are used, one per species).
   * Bit order: bit 7 of byte 0 = species 1, bit 6 = species 2, etc.
   *
   * @returns {object} Pokédex data with lists of seen/caught species
   */
  parsePokedex() {
    const o = this.offsets;

    /**
     * Extract set species IDs from a 19-byte bitfield.
     * @param {number} offset
     * @param {number} length
     * @returns {number[]} Array of National Dex numbers that are set
     */
    const extractBits = (offset, length) => {
      const result = [];
      for (let byteIdx = 0; byteIdx < length; byteIdx++) {
        const byte = this.readByte(offset + byteIdx);
        for (let bitIdx = 0; bitIdx < 8; bitIdx++) {
          const speciesNum = byteIdx * 8 + (7 - bitIdx) + 1;
          if (speciesNum > 151) break;
          if (byte & (1 << bitIdx)) {
            result.push(speciesNum);
          }
        }
      }
      return result;
    };

    const ownedSpecies = extractBits(o.POKEDEX_OWNED, 19);
    const seenSpecies = extractBits(o.POKEDEX_SEEN, 19);

    return {
      owned: {
        offset: o.POKEDEX_OWNED,
        count: ownedSpecies.length,
        species: ownedSpecies,
        speciesNames: ownedSpecies.map(id => NATDEX_NAMES[id] || `#${id}`),
        hex: this.readHex(o.POKEDEX_OWNED, 19),
        raw: this.readHex(o.POKEDEX_OWNED, 19)
      },
      seen: {
        offset: o.POKEDEX_SEEN,
        count: seenSpecies.length,
        species: seenSpecies,
        speciesNames: seenSpecies.map(id => NATDEX_NAMES[id] || `#${id}`),
        hex: this.readHex(o.POKEDEX_SEEN, 19),
        raw: this.readHex(o.POKEDEX_SEEN, 19)
      }
    };
  }

  // -----------------------------------------------------------------------
  // 4H: HALL OF FAME PARSING
  // -----------------------------------------------------------------------

  /**
   * Parse Hall of Fame data.
   * Located at 0x0598 in Bank 0. Contains up to 50 records.
   * Each record is 6 × 16 bytes = 96 bytes (0x60).
   *
   * Hall of Fame Pokémon structure (16 bytes):
   *   0x00: 1 byte - Species (internal index)
   *   0x01: 1 byte - Level
   *   0x02: 11 bytes - Pokémon name (GB string)
   *   0x0D: 3 bytes - Padding
   *
   * @returns {object} Hall of Fame data
   */
  parseHallOfFame() {
    const o = this.offsets;
    const hofOffset = o.HOF_DATA;
    const recordCount = this.readByte(o.HOF_RECORD_COUNT);
    const strLen = o.STR_LEN || 11;
    const records = [];
    const MAX_RECORDS = 50;

    for (let r = 0; r < Math.min(recordCount, MAX_RECORDS); r++) {
      const recordOffset = hofOffset + r * 0x60;
      const team = [];

      for (let p = 0; p < 6; p++) {
        const monOffset = recordOffset + p * 16;
        const species = this.readByte(monOffset + 0x00);
        const level = this.readByte(monOffset + 0x01);
        const name = this.decodeString(monOffset + 0x02, 11);

        if (species === 0xFF || species === 0x00) continue;

        team.push({
          speciesIndex: {
            decoded: this.getSpeciesName(species),
            textEncoded: this.getSpeciesName(species),
            hex: this.readHex(monOffset + 0x00, 1),
            offset: monOffset + 0x00
          },
          level: {
            decoded: level,
            textEncoded: level.toString(),
            hex: this.readHex(monOffset + 0x01, 1),
            offset: monOffset + 0x01
          },
          name: {
            decoded: name,
            textEncoded: name,
            hex: this.readStringHex(monOffset + 0x02, 11),
            offset: monOffset + 0x02
          }
        });
      }

      if (team.length > 0) {
        records.push({
          recordIndex: r,
          offset: recordOffset,
          hex: this.readHex(recordOffset, 0x60),
          team
        });
      }
    }

    return {
      offset: hofOffset,
      recordCount: {
        decoded: recordCount,
        textEncoded: recordCount.toString(),
        hex: this.readHex(o.HOF_RECORD_COUNT, 1),
        offset: o.HOF_RECORD_COUNT
      },
      records
    };
  }

  // -----------------------------------------------------------------------
  // 4I: EVENT FLAGS PARSING
  // -----------------------------------------------------------------------

  /**
   * Parse event flags from the save file.
   * Event flags are stored as a bitfield starting at 0x29F3.
   * 0x140 bytes = 320 bytes = 2560 bits of event flags.
   *
   * We also parse the various individual flag bytes and
   * the completed game events section.
   *
   * @returns {object} Event flags data
   */
  parseEventFlags() {
    const o = this.offsets;
    const flagBytes = [];
    const EVENT_FLAG_SIZE = 0x140; // 320 bytes

    for (let i = 0; i < EVENT_FLAG_SIZE; i++) {
      flagBytes.push(this.readByte(o.EVENT_FLAGS_START + i));
    }

    // Extract individual flag bits with named flags
    const namedFlags = [];
    const unnamedSetFlags = [];
    for (let byteIdx = 0; byteIdx < flagBytes.length; byteIdx++) {
      for (let bitIdx = 0; bitIdx < 8; bitIdx++) {
        const flagKey = `${byteIdx}:${bitIdx}`;
        if (flagBytes[byteIdx] & (1 << bitIdx)) {
          const flagName = GEN1_EVENT_FLAG_NAMES[flagKey];
          if (flagName) {
            namedFlags.push({ key: flagKey, name: flagName, set: true });
          } else {
            unnamedSetFlags.push({ key: flagKey, byteIdx, bitIdx });
          }
        }
      }
    }

    // Also list named flags that are NOT set
    const namedFlagsNotSet = [];
    for (const [key, name] of Object.entries(GEN1_EVENT_FLAG_NAMES)) {
      const [bIdx, bitIdx] = key.split(":").map(Number);
      if (bIdx < flagBytes.length && !(flagBytes[bIdx] & (1 << bitIdx))) {
        namedFlagsNotSet.push({ key, name, set: false });
      }
    }

    const totalSetFlags = namedFlags.length + unnamedSetFlags.length;

    // Parse the "various flags" bytes
    const variousFlags = {};
    for (let i = 1; i <= 8; i++) {
      const key = `VARIOUS_FLAGS_${i}`;
      const offset = o[key];
      if (offset !== undefined) {
        variousFlags[key] = {
          decoded: this.readByte(offset),
          hex: this.readHex(offset, 1),
          offset
        };
      }
    }

    return {
      offset: o.EVENT_FLAGS_START,
      totalFlags: EVENT_FLAG_SIZE * 8,
      setFlagCount: totalSetFlags,
      namedFlagsSet: namedFlags,
      namedFlagsNotSet,
      unnamedSetFlags,
      raw: this.readHex(o.EVENT_FLAGS_START, EVENT_FLAG_SIZE),
      variousFlags,
      // Badges are technically flags too
      badgesByte: {
        decoded: this.readByte(o.BADGES),
        hex: this.readHex(o.BADGES, 1),
        offset: o.BADGES
      }
    };
  }

  // -----------------------------------------------------------------------
  // 4J: MAIN PARSE FUNCTION
  // -----------------------------------------------------------------------

  /**
   * Parse the entire save file and return a comprehensive result object.
   * This is the main entry point for the parser.
   *
   * @returns {object} Complete parsed save data
   */
  parse() {
    // Step 1: Detect game version
    const detection = this.detectVersion();

    // Step 2: Parse all sections
    const o = this.offsets;
    const strLen = o.STR_LEN || 11;

    // ---- File Info ----
    const fileInfo = {
      fileName: "",  // Set by caller
      fileSize: this.data.length,
      fileFormat: this.data.length === 0x8000 ? ".sav (32 KiB)" :
                  this.data.length === 0x20000 ? ".sav (Stadium, 128 KiB)" :
                  `Unknown (${this.data.length} bytes)`,
      hex: `Size: ${this.data.length} bytes (0x${this.data.length.toString(16).toUpperCase()})`
    };

    // ---- Game Version ----
    const gameVersion = {
      decoded: detection.version,
      isYellow: detection.isYellow,
      isJapanese: detection.isJapanese,
      detectionReason: detection.detectionReason,
      hex: `Starter=0x${this.readByte(0x29C3).toString(16).toUpperCase()}, PikaFriend=0x${this.readByte(0x271C).toString(16).toUpperCase()}`
    };

    // ---- Trainer Info ----
    const trainerInfo = {
      playerName: {
        decoded: this.decodeString(o.PLAYER_NAME, strLen),
        textEncoded: this.decodeString(o.PLAYER_NAME, strLen),
        hex: this.readStringHex(o.PLAYER_NAME, strLen),
        offset: o.PLAYER_NAME
      },
      rivalName: {
        decoded: this.decodeString(o.RIVAL_NAME, strLen),
        textEncoded: this.decodeString(o.RIVAL_NAME, strLen),
        hex: this.readStringHex(o.RIVAL_NAME, strLen),
        offset: o.RIVAL_NAME
      },
      playerID: {
        decoded: this.readU16BE(o.PLAYER_ID).toString().padStart(5, "0"),
        textEncoded: this.readU16BE(o.PLAYER_ID).toString(),
        hex: this.readHex(o.PLAYER_ID, 2),
        offset: o.PLAYER_ID
      },
      money: {
        decoded: "¥" + this.decodeBCD(o.MONEY, 3).toString(),
        textEncoded: this.decodeBCD(o.MONEY, 3).toString(),
        hex: this.readHex(o.MONEY, 3),
        offset: o.MONEY
      },
      casinoCoins: {
        decoded: this.decodeBCD(o.CASINO_COINS, 2).toString(),
        textEncoded: this.decodeBCD(o.CASINO_COINS, 2).toString(),
        hex: this.readHex(o.CASINO_COINS, 2),
        offset: o.CASINO_COINS
      },
      badges: {
        decoded: Array.from({length: 8}, (_, i) => !!(this.readByte(o.BADGES) & (1 << i))),
        badgeNames: ["Boulder","Cascade","Thunder","Rainbow","Soul","Marsh","Volcano","Earth"],
        count: Array.from({length: 8}, (_, i) => !!(this.readByte(o.BADGES) & (1 << i))).filter(Boolean).length,
        textEncoded: "0x" + this.readByte(o.BADGES).toString(16).toUpperCase().padStart(2, "0"),
        hex: this.readHex(o.BADGES, 1),
        offset: o.BADGES
      },
      playTime: {
        hours:   { decoded: this.readByte(o.PLAY_TIME_HRS),   hex: this.readHex(o.PLAY_TIME_HRS, 1),   offset: o.PLAY_TIME_HRS },
        maxed:   { decoded: this.readByte(o.PLAY_TIME_MAXED), hex: this.readHex(o.PLAY_TIME_MAXED, 1), offset: o.PLAY_TIME_MAXED },
        minutes: { decoded: this.readByte(o.PLAY_TIME_MIN),   hex: this.readHex(o.PLAY_TIME_MIN, 1),   offset: o.PLAY_TIME_MIN },
        seconds: { decoded: this.readByte(o.PLAY_TIME_SEC),   hex: this.readHex(o.PLAY_TIME_SEC, 1),   offset: o.PLAY_TIME_SEC },
        frames:  { decoded: this.readByte(o.PLAY_TIME_FRAMES),hex: this.readHex(o.PLAY_TIME_FRAMES, 1),offset: o.PLAY_TIME_FRAMES },
        formatted: `${this.readByte(o.PLAY_TIME_HRS)}:${this.readByte(o.PLAY_TIME_MIN).toString().padStart(2,"0")}:${this.readByte(o.PLAY_TIME_SEC).toString().padStart(2,"0")}`
      },
      pikaFriendship: {
        decoded: this.readByte(o.PIKA_FRIENDSHIP),
        textEncoded: this.readByte(o.PIKA_FRIENDSHIP).toString(),
        hex: this.readHex(o.PIKA_FRIENDSHIP, 1),
        offset: o.PIKA_FRIENDSHIP
      },
      boxMonCount: o.BOX_MON_COUNT || 20,
      options: (() => {
        const byte = this.readByte(o.OPTIONS);
        const battleAnimation = (byte & 0x80) ? 'Off' : 'On';
        const battleStyle = (byte & 0x40) ? 'Set' : 'Shift';
        const speedBits = byte & 0x07;
        let textSpeed = 'Normal';
        if (speedBits === 1) textSpeed = 'Fast';
        if (speedBits === 5) textSpeed = 'Slow';
        return {
          decoded: `Text: ${textSpeed}, Animation: ${battleAnimation}, Style: ${battleStyle}`,
          textSpeed: { decoded: textSpeed, hex: speedBits.toString(16).toUpperCase(), offset: o.OPTIONS },
          battleAnimation: { decoded: battleAnimation, hex: ((byte & 0x80) >> 7).toString(16).toUpperCase(), offset: o.OPTIONS },
          battleStyle: { decoded: battleStyle, hex: ((byte & 0x40) >> 6).toString(16).toUpperCase(), offset: o.OPTIONS },
          hex: this.readHex(o.OPTIONS, 1),
          offset: o.OPTIONS
        };
      })()
    };

    // ---- Items ----
    const items = {
      bag: this.parseItemList(o.BAG_ITEMS, 20),
      pc:  this.parseItemList(o.PC_ITEMS, 50)
    };

    // ---- Party ----
    const party = this.parseParty();

    // ---- PC Boxes ----
    const boxes = this.parseAllBoxes();
    const currentBoxByte = this.readByte(o.CURRENT_BOX);
    const currentBoxIndex = currentBoxByte & 0x7F;
    const currentBoxInitialized = !!(currentBoxByte & 0x80);

    // ---- Pokédex ----
    const pokedex = this.parsePokedex();

    // ---- Hall of Fame ----
    const hallOfFame = this.parseHallOfFame();

    // ---- Event Flags ----
    const eventFlags = this.parseEventFlags();

    // ---- Checksum ----
    const checksum = this.verifyChecksum();

    // ---- Daycare ----
    const daycare = {
      inUse: {
        decoded: this.readByte(o.DAYCARE_IN_USE) !== 0,
        hex: this.readHex(o.DAYCARE_IN_USE, 1),
        offset: o.DAYCARE_IN_USE
      }
    };

    return {
      fileInfo,
      gameVersion,
      trainerInfo,
      items,
      party,
      boxes,
      currentBox: {
        decoded: currentBoxIndex + 1,
        initialized: currentBoxInitialized,
        textEncoded: `Box ${currentBoxIndex + 1}${currentBoxInitialized ? " (initialized)" : " (NOT initialized)"}`,
        hex: this.readHex(o.CURRENT_BOX, 1),
        offset: o.CURRENT_BOX
      },
      pokedex,
      hallOfFame,
      eventFlags,
      checksum,
      daycare
    };
  }
}

// ============================================================================
// SECTION 5: EXPORTS
// ============================================================================

// Browser global
if (typeof window !== "undefined") {
  window.Gen1Parser = Gen1Parser;
  window.NATDEX_NAMES = NATDEX_NAMES;
  window.TYPE_NAMES = TYPE_NAMES;
  window.TYPE_COLORS = TYPE_COLORS;
  window.MOVE_NAMES = MOVE_NAMES;
  window.ITEM_NAMES = ITEM_NAMES;
  window.SPECIES_INDEX_TO_NATDEX = SPECIES_INDEX_TO_NATDEX;
}

// Node.js / CommonJS
if (typeof module !== "undefined" && module.exports) {
  module.exports = { Gen1Parser, NATDEX_NAMES, TYPE_NAMES, TYPE_COLORS, MOVE_NAMES, ITEM_NAMES, SPECIES_INDEX_TO_NATDEX };
}