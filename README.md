# Pokémon Generation 1 Save File Parser — Documentation

## Overview

This project is a browser-based parser for Pokémon Generation 1 (Red, Blue, Yellow) save files. It reads a `.sav` or `.srm` file (32 KiB SRAM dump), detects the game version and region, and displays all stored data in three viewing modes.

## How the Parser Works

### 1. Save File Structure

The Generation 1 save file is a flat, unencrypted, 32,768-byte (0x8000) SRAM dump organized into four 8 KiB banks:

| Bank | Offset    | Contents               |
|------|-----------|------------------------|
| 0    | 0x0000    | Scratch + Hall of Fame |
| 1    | 0x2000    | Main save data         |
| 2    | 0x4000    | PC Boxes 1–6           |
| 3    | 0x6000    | PC Boxes 7–12          |

There is **no encryption** in Gen 1 save files. All data is stored in plaintext big-endian format.

### 2. Game Version Detection

The parser detects the game version using a multi-step heuristic:

1. **File size check**: A valid Gen 1 save must be at least 0x8000 (32,768) bytes. Stadium saves may be 0x20000 (131,072) bytes.
2. **Yellow detection**: The starter Pokémon byte at offset `0x29C3` is checked. If it equals `0x54` (Pikachu's internal index), the save is from Yellow. Additionally, Pikachu's friendship value at `0x271C` is checked — a non-zero value further confirms Yellow.
3. **Region detection (International vs Japanese)**: The parser validates the party Pokémon list structure at both the International offset (`0x2F2C`) and the Japanese offset (`0x2ED5`). A valid party count (1–6) with a non-0xFF first species byte determines the region.
4. **Checksum validation**: As a secondary check, the 8-bit inverted checksum (from `0x2598` to `0x3522`) is computed and compared to the stored value at `0x3523`.

### 3. Character Encoding

Gen 1 uses a custom 1-byte (8-bit) character encoding. Key points:

- **Terminator**: `0x50` (not NUL/0x00)
- **String padding**: `0x50` or `0x7F` (space)
- **Uppercase A–Z**: `0x80`–`0x99`
- **Lowercase a–z**: `0xA0`–`0xB9` (with ligatures interspersed)
- **Digits 0–9**: `0xF6`–`0xFF`
- **Special characters**: `0xEF`=♂, `0xF5`=♀, `0xE1`=PK, `0xE2`=MN, `0xF0`=¥

Japanese versions use a different table with katakana/hiragana in the `0x05`–`0xCF` range. String buffers are shorter for Japanese (6 bytes vs 11 bytes).

The parser decodes strings using a 256-entry lookup table, reading one byte at a time until the `0x50` terminator or the buffer limit is reached.

### 4. Species Index Conversion

Gen 1 uses **internal species index numbers** that do NOT match National Pokédex order. For example:

| Internal Index | National Dex | Species   |
|----------------|-------------|-----------|
| 0x01           | 112         | Rhydon    |
| 0x54           | 025         | Pikachu   |
| 0x99           | 001         | Bulbasaur |
| 0xB0           | 004         | Charmander|
| 0x15           | 151         | Mew       |

The parser maintains a conversion table (`SPECIES_INDEX_TO_NATDEX`) that maps every internal index (0x01–0xBE) to its National Dex number, which is then used to look up the species name.

### 5. Data Reading

#### Binary-Coded Decimal (BCD)
Money and casino coins are stored as BCD big-endian values:
- **Money**: 3 bytes at `0x25F3`, maximum ¥999,999
- **Coins**: 2 bytes at `0x2850`, maximum 9,999

In BCD, each nibble (4 bits) represents one decimal digit. For example, `0x12 0x34 0x56` decodes to `123,456`.

#### Big-Endian Multi-Byte Values
All multi-byte numeric values in Gen 1 are stored in **big-endian** format:
- **u16 BE**: Trainer ID, HP, stats, etc.
- **u24 BE**: Experience points

#### Bitfields
Several fields use bit-level encoding:
- **Badges**: 1 byte at `0x2602`, 8 bits = 8 badges (bit 0 = Boulder, bit 7 = Earth)
- **Pokédex**: 19 bytes each for "owned" and "seen", 151 bits
- **Status conditions**: bit field (bits 0–2 = sleep turns, bit 3 = poison, bit 4 = burn, bit 5 = freeze, bit 6 = paralyze)
- **DV16 (IVs)**: 2 bytes, 4 bits per stat (ATK/DEF/SPE/SPC), HP derived from LSBs

#### Item Lists
Item lists use a variable-length format:
- Byte 0: item count
- Bytes 1+: pairs of `[item_id, quantity]`
- Terminated by `0xFF`

### 6. Pokémon Data Structure

#### Party Pokémon (44 bytes)

| Offset | Size | Field              | Type       |
|--------|------|--------------------|------------|
| 0x00   | 1    | Species (internal) | u8         |
| 0x01   | 2    | Current HP         | u16 BE     |
| 0x03   | 1    | Level (box)        | u8         |
| 0x04   | 1    | Status condition   | u8 bitfield|
| 0x05   | 1    | Type 1             | u8         |
| 0x06   | 1    | Type 2             | u8         |
| 0x07   | 1    | Catch rate         | u8         |
| 0x08   | 4    | Moves 1–4          | 4 × u8     |
| 0x0C   | 2    | OT Trainer ID      | u16 BE     |
| 0x0E   | 3    | Experience         | u24 BE     |
| 0x11   | 10   | EVs (5 stats)      | 5 × u16 BE |
| 0x1B   | 2    | DV16 (IVs)         | u16 BE     |
| 0x1D   | 4    | Move PP + PP Ups   | 4 × u8     |
| 0x21   | 1    | Level (actual)     | u8         |
| 0x22   | 10   | Stats (5 stats)    | 5 × u16 BE |

Box Pokémon are 33 bytes (stop after PP at offset 0x20, missing level and stats).

#### DV16 (IV) Bit Layout

```
Bits 15-12: ATK IV (0-15)
Bits 11-8:  DEF IV (0-15)
Bits 7-4:   SPE IV (0-15)
Bits 3-0:   SPC IV (0-15)
HP IV = derived: bit3=ATK_LSB, bit2=DEF_LSB, bit1=SPE_LSB, bit0=SPC_LSB
```

### 7. PC Box Layout

Each PC box is 0x462 bytes (International, 20 Pokémon per box):

| Sub-offset | Size          | Contents              |
|------------|---------------|-----------------------|
| 0x00       | 1             | Pokémon count         |
| 0x01       | 21            | Species list (20+0xFF)|
| 0x16       | 660 (20×33)   | Pokémon data          |
| 0x2AA      | 220 (20×11)   | OT name list          |
| 0x386      | 220 (20×11)   | Nickname list         |

OT names and nicknames are stored in **separate arrays** from the main Pokémon data, unlike the party format where they follow sequentially.

### 8. Hall of Fame

Located at `0x0598` in Bank 0. Up to 50 records, each 96 bytes (6 × 16 bytes).

Each Hall of Fame Pokémon is 16 bytes:
- `0x00`: Species (internal index)
- `0x01`: Level
- `0x02`: Name (11-byte GB string)
- `0x0D`: 3 bytes padding

### 9. Checksum Algorithm

The Gen 1 checksum is a single byte at offset `0x3523`, computed as:

```
checksum = ~(sum of all bytes from 0x2598 to 0x3522) & 0xFF
```

That is, sum all bytes in the main data section (player name through tileset type), then take the bitwise complement and mask to 8 bits.

### 10. Three Display Modes

The parser presents every data field in three modes:

1. **Lookup Table (Decoded)**: Human-readable values using data tables — species names, type names, move names, item names, status descriptions, formatted money with ¥ symbol, etc.

2. **Text Encoded**: Raw values decoded using the GB character encoding table — shows the actual byte-to-character mapping for strings, and numeric IDs for other fields. This mode reveals what the raw data "says" before lookup table resolution.

3. **Raw Hex**: Shows the exact hexadecimal bytes read from the save file at each offset. This is the ground truth — the actual binary data stored in the SRAM.

Every data field includes its **byte offset** in the save file, displayed as a small tag (e.g., `@0x2598`).

### 11. Key Offsets Reference (International)

| Data              | Offset  | Size    | Encoding    |
|-------------------|---------|---------|-------------|
| Player Name       | 0x2598  | 11 B    | GB String   |
| Pokédex Owned     | 0x25A3  | 19 B    | Bitfield    |
| Pokédex Seen      | 0x25B6  | 19 B    | Bitfield    |
| Bag Items         | 0x25C9  | 42 B    | Item List   |
| Money             | 0x25F3  | 3 B     | BCD BE      |
| Rival Name        | 0x25F6  | 11 B    | GB String   |
| Badges            | 0x2602  | 1 B     | Bitfield    |
| Trainer ID        | 0x2605  | 2 B     | u16 BE      |
| Pikachu Friendship| 0x271C  | 1 B     | u8          |
| PC Items          | 0x27E6  | 102 B   | Item List   |
| Current Box #     | 0x284C  | 1 B     | u8          |
| Casino Coins      | 0x2850  | 2 B     | BCD BE      |
| Starter Pokémon   | 0x29C3  | 1 B     | u8          |
| Play Time Hours   | 0x2CED  | 1 B     | u8          |
| Party Count       | 0x2F2C  | 1 B     | u8          |
| Party Species     | 0x2F2D  | 7 B     | u8 array    |
| Party Data        | 0x2F35  | 264 B   | 6×44 bytes  |
| Party OT Names    | 0x303F  | 66 B    | 6×11 GB Str |
| Party Nicknames   | 0x308A  | 66 B    | 6×11 GB Str |
| Current Box Data  | 0x30C0  | 0x462 B | Box struct  |
| Checksum          | 0x3523  | 1 B     | u8          |
| Box 1             | 0x4000  | 0x462 B | Box struct  |
| Box 7             | 0x6000  | 0x462 B | Box struct  |
| Hall of Fame      | 0x0598  | 0x12C0  | 50 records  |

## File Structure

```
gen1-parser/
├── index.html       — Main HTML page with CSS and UI logic
├── gen1.js          — Parser engine (well-documented, ~1500 lines)
└── PARSER_DOCS.md   — This documentation file
```

## Browser Usage

1. Open `index.html` in any modern web browser
2. Click the upload area or drag a `.sav` / `.srm` file onto it
3. The parser automatically detects the game version and displays all data
4. Use the mode toggle buttons to switch between Decoded / Text Encoded / Raw Hex views
5. Navigate between tabs: File Info, Trainer, Party, PC Boxes, Items, Pokédex, Hall of Fame, Flags

## Technical Notes

- **No server required**: Everything runs client-side in the browser
- **No dependencies**: Pure vanilla HTML/CSS/JavaScript
- **Big-endian**: All multi-byte values are stored big-endian in Gen 1 (unlike later generations)
- **No encryption**: Gen 1 stores all data in plaintext, making parsing straightforward
- **Internal species IDs**: Must be converted via lookup table to get National Dex numbers
- **BCD encoding**: Money and coins use Binary Coded Decimal, not standard binary integers
- **String encoding**: Custom 1-byte GB character set with 0x50 terminator, not ASCII/Unicode
