# SEN Test Bench (former SEN BLE Probe) — changelog

`index.html` is always the current app; each version is kept alongside it for rollback.

## Test Bench V2.6.7 + POC Console V1.7.7 — 2026-12-12 (tilt trim, firmware S15-0.15.10)
- Owner's tilt tests on 0.15.9 (F009): roll about the heading axis was compensated, pitch of it was not (≈2°/°, up to
  170° at 32°). Two causes, both fixed in firmware S15-0.15.10:
  - the QMI8658's Y axis points opposite the QMC6309's Y on this board (the field change on the owner's lifts shows which
    end went up); the firmware now negates accelerometer Y, so "a" / "tilt" are in the magnetometer's frame;
  - the vertical offset cz guessed from the dip angle was ~34 µT off (steel near the chip: battery can, holder, screws
    shield the vertical field differently). It is now measured by a **tilt trim**.
- Compass block: **Tilt trim** button (calibrated 0.15.10+ board with an accelerometer, paired update link): writes
  `trim start`; the owner tips the box ~20° each way without turning it; **Finish trim** writes `trim end`, the board
  fits cz itself (steadiest heading) and stores it. Result line "heading wander before → after over N° of tilt"; Cancel
  writes `trim abort`; board refusals / too little tilt shown as text.
- 0.15.10 also adds a 180° case offset to `h` (the owner's case arrow points opposite chip axis Y). Step 4 fine-tunes it.
- Turn result wording: "steel near the chip (battery can, holder, screws)" instead of "steel in and around the box".
- Firmware check: the board's own trim code (compass.cpp, host build) on the owner's two tilt logs, Y negated: cz 102.0 /
  112.0 µT (dip guess 138.8), heading wander 14.3° → 2.7° and 10.8° → 3.6° over 33° / 41° of tilt.
- `firmware/`: signed S15-0.15.10 (signature verified against the public key); `manifest.json` points at it.
- Tests: `pocconsoletest` 223/223 (213/213 on POC_Console.html): exact `trim start` / `trim end` / `trim abort`, running
  / result / refusal / unpaired / too-little-tilt lines, no button before 0.15.10, hostile values.

## Test Bench V2.6.6 + POC Console V1.7.6 — 2026-12-12 (tilt-compensated heading, firmware S15-0.15.9)
- `firmware/`: signed S15-0.15.9; `manifest.json` points at it.
- Save to board adds a 9th value **cz** (offset of the up axis) when the accelerometer gave the up direction during the
  turn: mean reading of the up axis minus the local vertical field, scaled like the fitted circle (R · tan 62.75°).
  Firmware 0.15.4–0.15.8 ignore it; 0.15.9 uses it with the accelerometer to tilt-compensate the heading.
- Compass block: "Tilt-compensated" under the heading when the board says so (`"tc":1`); a 0.15.9 board still on a
  level-only calibration gets "Level only: turn + Save once more".
- Tests: `pocconsoletest` 212/212 (202/202 on POC_Console.html): cz against an independent calculation, both lines.
  Simulation (page fit + the firmware's own heading code, steel-box offsets and soft iron): heading error 0.00° at 15°
  tilt vs 32° with the level formula; 0.11° when the vertical scale is 10 % off; board upside down too.

## Firmware S15-0.15.8 — 2026-12-12 (no app change; Test Bench stays V2.6.5)
- `firmware/`: signed S15-0.15.8; `manifest.json` points at it.
- Root cause of the "WHO_AM_I 0x3E" accelerometer: the QMI8658 **soft reset** (0x60 = 0xB0) locks the chip into a wrong
  mode until power is fully removed (every firmware since 0.15.2, and LilyGO's own library, reset it first). 0.15.8 never
  resets it: only CTRL2 / CTRL7 are written, data read one register at a time. Boards already locked need one full
  power-off (hold PWR until "Powering off", then PWR on). Confirmed on the Hub (68FE) and F009.

## Test Bench V2.6.5 + POC Console V1.7.5 — 2026-12-11 (accelerometer works: digital level, firmware S15-0.15.5)
- The QMI8658 answered 0x3E through the ESP32's SPI peripheral on all three boards (LilyGO's own example too). Read by
  hand-driven SPI it answers 05 / 7C and gives a working accelerometer; firmware S15-0.15.5 reads it that way and adds
  `"tilt":[x,y,z]` (each chip axis above the horizontal, degrees) to its mag lines.
- Compass block: the "Up = … · tilt …" line adds **level** for the two horizontal axes (signed, + end up = +), so the
  box can be shimmed until both read 0.0 instead of using a bubble level.
- The page's own receive time now wins over any `t` field in a mag line.
- Tests: `pocconsoletest` 209/209 on index.html, 199/199 on POC_Console.html (level against asin by hand; the owner's
  first real reading in the 0.15.5 format stays live). Chromium 412 / 780: no sideways scroll, no errors.
- `firmware/`: signed S15-0.15.5; `manifest.json` points at it.

## Test Bench V2.6.4 + POC Console V1.7.4 — 2026-12-10 (compass step 2: calibration from one level turn, firmware S15-0.15.4)
- `firmware/`: signed S15-0.15.4; `manifest.json` points at it.
- Owner ruling: the accelerometer is skipped for now; the box is levelled with a bubble level (1° off ≈ 2° heading).
- After a full **clockwise, level** turn the page fits the oval (least-squares conic): centre = hard iron, and a 2×2
  matrix that makes it a circle of the same area = soft iron. The result says the circle's radius and how round it is.
- **Save to board** sends `cal A B S cx cy w11 w12 w22` on the paired update link (the board ignores it unpaired; the
  page says to type the code from the board's screen). Shown only for S15-0.15.4+ boards connected over Bluetooth.
- The board stores it in flash and adds the magnetic heading (`"h"`) to its mag lines; the compass block shows
  **Heading N° magnetic** big. Uncalibrated boards get a line saying how to calibrate. Heading = where chip axis A
  points; the case-to-N-mark offset is step 4.
- Tests: `pocconsoletest` 207/207 on index.html, 197/197 on POC_Console.html (fit of a 25°-tilted 38/26 µT oval:
  centre to 0.01 µT, the board's formula on the sent numbers follows the turn within 0.1°; refused, unpaired, old
  firmware). Firmware host test: parse / store / reload / clear and heading exact all round; the page's own command
  through the firmware code: 0.003°.

## Firmware S15-0.15.3 — 2026-12-10 (no app change; Test Bench stays V2.6.3)
- `firmware/`: signed S15-0.15.3; `manifest.json` points at it. The accelerometer's "tried …" line adds `off:xx` (data
  line read with the accelerometer deselected: same byte as the attempts = something else drives it) and `lg:rr/ii`
  (LilyGO's own order, reset first then ID). 0.15.2 read the same byte from registers 0 and 1 in every SPI mode.

## Test Bench V2.6.3 + POC Console V1.7.3 — 2026-12-10 (board-card text can be copied)
- **Bug (owner):** "can't copy the red text, it selects and immediately unselects". The board cards were rebuilt on every
  update (2× a second with compass lines), which wiped the selection. Now the cards hold still while text in them is
  selected, and update again as soon as the selection is cleared.
- Tests: `pocconsoletest` 194/194 on index.html, 184/184 on POC_Console.html.

## Test Bench V2.6.2 + POC Console V1.7.2 — 2026-12-10 (compass verdict + accelerometer probe, firmware S15-0.15.2)
- `firmware/`: signed S15-0.15.2; `manifest.json` points at it. The board tries SPI modes 0/3/1/2 at 1 MHz and
  200 kHz until the accelerometer reads its ID 0x05 (it answered 0x3E = its revision byte shifted one bit, a clock-edge
  mismatch). Every attempt is sent as `accProbe`.
- Compass block: if the accelerometer is still missing, the line adds "tried …" with each mode's answers.
- Turn verdict: a swing up to 1.8× the expected 2 × 22.2 µT now reads "scaling OK: steel in and around the box" (the
  owner's real turn, 70.4 / 57.4 µT, was "unclear" before).
- Tests: `pocconsoletest` 192/192 on index.html, 182/182 on POC_Console.html.

## Test Bench V2.6.1 + POC Console V1.7.1 — 2026-12-10 (Bluetooth update: lost packets resent, firmware S15-0.15.1)
- **Bug (owner's first real update, Mac → F009):** "timeout, board got no data for 15 s" at 851 760 of 854 400 bytes =
  exactly 11 packets of 240 bytes lost. The Mac's Bluetooth drops write-without-response packets now and then without
  an error; the page thought all was sent, the board waited for the rest. (The old firmware was kept, as designed.)
- **Fix (needs S15-0.15.1 on the board, once over USB):** each packet carries its file position; the board ignores a
  packet out of order and answers `need <position>`, the page resends from there. After 2 s without progress the page
  rewinds to the board's last ack (covers a lost last packet). Packet size comes from the board's link MTU
  (`ready 2 <mtu>`), so the Mac's 185-byte links are never overfilled.
- Boards on S13-0.14.x / S15-0.15.0 (no positions) still work, with small 20-byte packets and no recovery.
- Tests: `pocconsoletest` 190/190 on index.html, 180/180 on POC_Console.html (new: MTU 185, a link dropping every
  37th packet, old-protocol board). Firmware host test 30/30 (drops, cut packets, MTU 185, lost last packet).

## Test Bench V2.6.0 + POC Console V1.7.0 — 2026-12-10 (compass block on the board cards, firmware S15-0.15.0)
- `firmware/`: signed S15-0.15.0; `manifest.json` points at it. Version scheme from now on: stage number = middle
  number (S15 = 0.15.x); S14 skipped because 0.14.x was used by S13.
- **Owner:** "I can't see the numbers." The compass rows existed only in the Mac console (V1.5.0/1.6.0 small grey rows),
  not in the Test Bench. Now every board that sends compass lines gets a **Compass** block on its card, in both apps:
  - Big X / Y / Z and |B| numbers in whole µT (|B| green 25–65, amber, red above 120 or on overflow).
  - Up axis and tilt from the accelerometer, or a red "Accelerometer missing: <reason> (WHO_AM_I n, reset n)".
  - **Start turn** → progress bar "N° of 360°" → **Done** by itself. The angle is measured round a least-squares circle
    fit of the two horizontal axes (the accelerometer's up axis, else the axis that moves least), so a part turn is
    not over-counted. Done needs ≥ 350° and both swings within 30 % of each other.
  - Result in words: swing vs the expected 2 × 22.2 µT (Ljubljana horizontal field, WMM2025) → "scaling OK: the big |B|
    is metal in the box" / "N× too big: scaling problem" / "unclear"; offset per axis; up-axis movement. **Copy result**.
  - `compass` failure lines are errors in the log but no longer fill "Last error" (the block shows them).
- POC Console only: board-card rows now wrap instead of pushing the page sideways at 412 px (as the Test Bench already did).
- Tests: `pocconsoletest` 189/189 on index.html, 179/179 on POC_Console.html (new compass block, 22 checks). Other suites
  as V2.5.0. Chromium 412 / 780 with a compass board: no sideways scroll, no page errors, numbers fit their tiles.

## Test Bench V2.5.0 + POC Console V1.6.0 — 2026-12-10 (signed firmware update over Bluetooth, firmware S13)
- `firmware/`: signed S13-0.14.0 and S13-0.14.2 (YGC power fixes); `manifest.json` points at S13-0.14.2.
- **Owner:** the Wi-Fi update must be more secure and easier. Boards on firmware S13-0.14.0 or newer now get
  **Update firmware** (one click) and **From file…** on their card when connected over Bluetooth:
  - Update firmware fetches `firmware/manifest.json` and the signed file it names from this site, checks size and
    SHA-256, asks once (versions, pairing code, rollback), then sends the file over the Bluetooth link
    (service `5e4e0300…`, at most 8 kB past the board's last ack; 20-byte writes when the link's packets are small).
  - The board itself checks the signature against the owner's key and refuses anything else; the page only transports.
  - First time from a computer: it asks for the 6-digit code on the board's screen. A refused pairing is named as such.
  - Card rows: progress (% and kB/s), accepted / FAILED with the board's reason, "on trial" for the first minute after
    an update, "ROLLED BACK" when the board went back to its previous firmware (status `slot`).
- Boards on S11/S12 keep the Wi-Fi **Update firmware** button; that is how they get S13 (one last time).
- POC Console V1.5.0 (compass step 1, from the compass work) is rebuilt on V1.4.1 so the update-page link and the
  `ygc_raw` noise filter from V1.4.1 are back; V1.6.0 builds on it.
- Command tab note: S13 has no `ota` command.
- Tests: `pocconsoletest` 167/167 on index.html (count updated below), 157/157 on POC_Console.html (new S13 block: simulated S13 board,
  exact bytes, flow window, progress, trial / rolled-back rows, same version, refused signature, damaged download,
  odd file name in the list, unpaired, small packets, link lost + abort, From file…, no HTML). Other suites as V2.4.0
  (benchmodtest 43/44 known Main drift, flashtest 34/35 known fixture). Chromium 412 / 780: no sideways scroll.

## Test Bench V2.4.0 — 2026-12-10 (Knob tab: SEN Companion phone link, knob firmware C2-0.2.0)
- **New Knob tab** for the SEN Companion (Waveshare ESP32-S3 round knob). Owner go 2026-12-10 ("go plus 3"):
  the link is proven in Lab first (LAB-07); Main V2.20.0 builds the table from the real session later.
- **Connect knob…** (chooser: `SEN-Companion…` or service `5e4e0400…`). First use pairs: the knob shows a 6-digit
  code, the phone's prompt takes it; the bond is kept. Firmware text from INFO, then STATE read + notify.
- **Send DEMO table** (Queen .25 G7 0.128, 280 m/s, 3 m/s from the right, 10–150 m every 5 m, Main V2.19.1 solver,
  same numbers as the knob's own DEMO) and **Send test pattern** (10–300 m every 10 m, U d/100 and L d/1000 mrad:
  checks scale and signs end to end). Optional session distance; the knob snaps to the nearest row.
- Tiles: knob distance (live as the knob turns), table in use, battery (V, unverified divider), age of the last report.
- One GATT operation at a time; one STATE listener per characteristic (Chrome reuses it on reconnect).
- Protocol: SEN-Companion-BLE-Handoff-V1.md (Project knowledge). Text only, no HTML sinks.
- Tests: new `knobtest.js` 42/42 (simulated knob with pairing, refused code, old firmware, Chrome-like overlap
  rejection, independent TABLE decoder, DEMO rows = the firmware's table via `fixtures/companion-demo.json`).
  All other suites as V2.3.2 (benchmodtest 43/44 known drift; flashtest not run: needs the SEN-Backup images,
  Flash tab untouched). Chromium 412 / 780: no sideways scroll, no page errors, 9 tab labels fit.

## Test Bench V2.3.2 + POC Console V1.4.1 — 2026-12-08 (update page link)
- **Owner:** the console should link to the board's Wi-Fi update page. A board in update mode now has an **Upload**
  row with **Open update page · 192.168.4.1** (new tab) and "join SEN-OTA-<id> first", while starting / ready /
  receiving / failed; gone once done.
- The link is always the fixed `http://192.168.4.1/` (the board's own hotspot), never an address sent by the board.
- Tests: `pocconsoletest` 144/144 on index.html, 134/134 on POC_Console.html (link, fixed address against a hostile
  `url`, hidden when done). All other suites as V2.3.1; Chromium 412 / 780 clean.

## Test Bench V2.3.1 — 2026-12-08 (Calypso speed is mph: converted to m/s)
- **Bug (owner reference test):** the Calypso's `:WU` speeds are **mph**, not m/s, whatever unit its app is set to.
  CFM Master 8901 / 8906 and the YGC agreed at ≈ 4 m/s while the Calypsos read 9.2; every value ever logged sits on
  the grid "0.1 m/s steps written in mph" (1.1, 1.3, 1.6, 1.8, 2.0, 2.2, 2.5 …). Every Calypso speed shown by the
  Devices card, the log and the Lane was 2.24× too high.
- **Fix:** `calMs()` converts × 0.44704 and rounds to 0.1 m/s (gives back the unit's own value exactly), in the one
  place `:WU` is read. The log shows m/s plus the sent mph.
- Boards tab: unchanged; boards on firmware S11-0.12.1 already send m/s (older firmware still shows mph values).
- Main has the same error; fixed with the Main / Sandbox merge (owner ruling).
- Tests: `probetest` + `unlocktest` expect 1.5 m/s for the simulated 3.4 mph; new grid round-trip check
  (0..60 m/s, 9.2 mph = 4.1 m/s). All suites as V2.3.0 (benchmodtest 43/44 known drift, flashtest 34/35 fixture).

## Test Bench V2.3.0 — 2026-12-08 (Boards: Update firmware over Wi-Fi, firmware S11)
- **Boards → Update firmware** on a board's card (same as POC Console V1.4.0): only for a board connected over
  Bluetooth or USB that runs S11-0.12.0 or newer (command characteristic `5e4e0202…`). After an OK it sends `ota`;
  the card shows the state, hotspot `SEN-OTA-<id>`, the 8-digit password and `http://192.168.4.1`.
- **Flash tab fix for S11:** an app update at 0x10000 now also blanks the boot-slot record (otadata, 0xE000–0xFFFF),
  as `flash-all.sh` does. Without it, a board that was last updated over Wi-Fi keeps booting its old app.
- Command tab note: S11 firmware takes `ota`. `ygc_raw` lines go with the frames filter.
- Tests: `pocconsoletest.js` 141/141 on index.html (8 new), 131/131 on POC_Console.html; `flashtest.js` 34/35 with
  the otadata check (the "full image: all 8 MB" check fails the same way on V2.2.0 with the owner's trimmed 856 kB
  full image: fixture, not this change); all other suites green (benchmodtest 43/44 known drift, maindatatest 13/13).
  Chromium 412 / 780: no sideways scroll, no page errors.

## POC Console V1.4.0 — 2026-12-08 (firmware S11: Update firmware over Wi-Fi)
Standalone `POC_Console.html`; the Test Bench Boards tab got the same in V2.3.0 (above).
- **Update firmware** button on a board's card, shown only when that board is connected over Bluetooth or USB and
  runs S11-0.12.0 or newer (it has the new command characteristic `5e4e0202…`). After an OK it sends `ota`; the
  board restarts into its own hotspot `SEN-OTA-<id>`. The card shows the state, the hotspot, the 8-digit password
  and `http://192.168.4.1`; the next boot clears it. Upload the `-update@0x10000.bin` there.
- The button reacts on press (pointerdown), so the 300 ms redraw can't swallow the click.
- `ygc_raw` lines (S11 YGC diagnostics, one per second) go with the "wind / tx / Calypso / YGC raw frames" box.
- First write from this console: nothing is written to a board without the button + OK.
- Tests: `pocconsoletest.js` on `POC_Console.html` 131/131 (7 new: button only on S11, cancel writes nothing,
  exactly `ota` written, Wi-Fi rows, failed state as text, cleared on boot, ygc_raw filter; version checks no longer
  hardcoded). `index.html` untouched: 133/133.

## Test Bench V2.2.0 — 2026-12-06 (Boards: statistics per sensor)
- **New Sensors table** in the Boards tab, one row per wind sensor: a board with a Calypso and a YGC gets two rows
  (e.g. "S1 200A · Calypso B1F9A6" and "S1 200A · YGC"). Columns: role (main / second wind), source, readings in
  the window (count, rate, gaps > 3 s), now, vector mean speed + direction (as Main CALC-20), lull – gust, speed SD
  (n−1), steadiness (vector ÷ scalar mean), health.
- **Health:** Calypso battery, RSSI, :NA, frames; YGC ok / total (success %), timeouts, CRC, other, last error, air
  (T, RH, station pressure). Through the Hub only wind, Calypso battery and air are sent, so the YGC error counters
  and Calypso RSSI / :NA need that board on USB or Bluetooth (said in the row).
- **Sources:** direct readings (Calypso `wu` lines; YGC from the 1 Hz status line, counted only when its ok counter
  rises) and the Hub's wind packets (main wind + YGC second wind). Direct is used while it is live (< 5 s), then
  the row falls back to the Hub, so nothing is counted twice.
- **Calypso vs YGC** on the same board: difference in mean speed (m/s and %) and mean direction over the same
  window (each relative to its own mark).
- Window 1 / 5 / 15 min, Reset (only readings after it), Clear empties it. No firmware change.
- Tests: new `sensortest.js` 24/24 (statistics against an independent calculation incl. a direction wrapping through
  north, no double counting, fallback to the Hub, gaps, health, comparison, window, Reset, Clear; fails on V2.1.0).
  All other suites green (benchmodtest 43/44 known drift); Chromium 412 / 780 clean.

## Test Bench V2.1.0 — 2026-12-05 (Boards log: board filter fixed, several boards at once)
- **Bug (owner):** picking a board in the Boards log filter did nothing useful. Every line was tagged with the board
  of the *connection* it came in on, so with only the Hub connected all lines were "Hub": picking S1 / S2 showed
  nothing of theirs, picking the Hub showed everything.
- **Fix:** a line matches a board if it came from that board **or is about it**: wind lines the Hub reports for a
  station, recovered / test-drop lines naming the station, relayed lines (station and carrier) and readings a
  Remote carries for another station (`lineBoards`).
- **Several boards at once:** the dropdown is now a row of chips (All boards, HUB …, S1 …, S2 …); tick any
  number, tap again to untick, "All boards" clears. Kept while cards refresh and new boards appear; reset by
  Clear. Log and CSV exports still save every line (unfiltered), as before.
- Tests: pocconsoletest 123 → 133 (10 new board-filter checks; they fail on V2.0.0), still passes on
  `POC_Console.html` (its V1.3.0 dropdown kept). All other suites unchanged and green (benchmodtest 43/44 known
  drift). Chromium 412 / 780 clean.

## Test Bench V2.0.0 — 2026-11-30 (replaces Probe V1.9.0 and POC Console V1.3.0)
One app for testing, debugging and troubleshooting. Major version: two apps merged into one page.
- **Probe + POC Console in one page.** All Probe tabs are unchanged. The POC Console is the new **Boards** tab,
  with the same code in its own scope (element ids prefixed `pc-`, styles scoped to the tab). Its system lines
  (connect, disconnect, errors) also appear in the **Log** tab. `POC_Console.html` stays as it was, for rollback and the Mac launcher.
- **Command tab (new).** Send text or hex to anything connected: SEN boards on USB (one line on the serial port
  the Boards tab opened) and any writable BLE characteristic. Nothing is sent without the Send button *and* the
  "Allow writes" tick; the tick clears whenever the target changes. Line ending per target (USB `\n`, Calypso
  `\r\r`, unknown devices none). Per-target log (what was sent + replies), Clear view, last 10 commands kept
  (`sen_lab_cmdhist`, Lab namespace). The board firmware does not take commands yet: board commands come with a later firmware.
  The per-device Manual write shares the same encoder (`cmdBytes`).
- **Flash tab (new), replaces the esptool-js web page and `flash-all.sh`.** esptool-js 0.7.1 (Espressif,
  Apache-2.0) is built into the file and works offline (see THIRD-PARTY-NOTICES.md). Same rules as `flash-all.sh`:
  `…@0x10000.bin` = app update, settings kept; any other `.bin` = full image at 0x0, settings erased, only after
  an explicit tick. Address can be overridden. Boards are flashed one after another at 921600 baud (460800 or 115200 selectable).
  The image's chip id must match the board (an ESP32-C3 board is refused before anything is written). Each write is
  verified with the chip's MD5 against the file. Afterwards the board is restarted the way esptool 4.8.1 does it
  for USB boards (RTS 200 ms, DTR off). A board open in Boards is released first and opened again afterwards
  (option). Flash log saved as .txt. Needs Chrome or Edge on a computer: Android only gets USB serial with Android 17.
- **Shell:** title / manifest "SEN Test Bench" (short name "SEN Bench"; same install id, so the installed Probe
  app updates in place); 8 tabs (Devices, Boards, Command, Flash, Capture, Lane, Log, Data), labels at 9 px on
  the outer screen so all fit; fold layout: Boards / Command / Flash full width with ◧ Log.
- Tests: new `benchtest.js` 28/28 (merge + Command) and `flashtest.js` 35/35. flashtest runs the real built-in
  esptool-js against simulated ESP32-S3 boards written from the serial-protocol spec: SLIP, ROM + stub,
  USB-JTAG reset model, zlib-inflated writes into an 8 MB flash, MD5. It uses the real S10-0.11.0 images: the
  update is byte-exact at 0x10000 with NVS and bootloader untouched, the full 8 MB image is byte-exact, and a
  corrupted write, a wrong chip and a dead board each fail on their own. `pocconsoletest.js` now runs on
  `index.html` (123/123) and still passes on `POC_Console.html`. All other suites unchanged and green.
  Chromium at 412 / 780 px: every tab plus a filled Boards tab, no sideways scroll, no errors.


## POC Console V1.3.0 — 2026-11-29 (Probe unchanged at V1.9.0)
For firmware S10 (YGC-CSM sensor, alone or next to the Calypso on the same board). Older firmware reads as before.
- **Board cards:** a YGC-only station's wind is labelled `YGC ·`; a board with both sensors shows the YGC wind as a
  second line under the Calypso wind. New rows: **YGC** (live / stale / no reply, main or second wind, TX/RX swapped,
  ok / timeouts / CRC / other counters, last error) and **Air** (°C · %RH · hPa **station** pressure, — = not fitted).
  Stations seen only through the Hub get the same rows from the Hub's station table.
- **Log:** Hub wind lines add `YGC main`, `YGC 3.42 m/s from 264°` and `air …`; TX lines `+ YGC wind` / `+ air`
  (and no longer call every packet longer than 18 bytes "+ position"); boot lines name the YGC.
- **CSV:** 7 new columns at the end: `wind_source`, `ygc_live`, `ygc_speed_ms`, `ygc_dir_from_deg`, `air_temp_c`,
  `air_rh_pct`, `air_station_p_hpa`.
- Tests: `pocconsoletest.js` 123/123 (13 new S10 checks); Chrome at 412 / 780 / 1280 px: no sideways scroll, no errors.

## POC Console V1.2.0 — 2026-11-29 (Probe unchanged at V1.9.0)
For firmware S8 (relay) and S9 (Hub beacon). Shows relayed data clearly; older firmware reads as before.
- **New "Relay" section:** per station over the last 60 s — path now (direct / via S2 / no signal), direct %,
  relayed %, total %, which station carried it (and how many), median relay delay, and the Hub's since-boot
  direct / relayed / holes-filled counts. Above it: Hub beacon on/off and the relay plan in words.
- **Log:** relayed readings start with `↪ RELAYED via S2 (+70 ms)` and show how strongly the relay heard them;
  Remote TX lines show `↪ CARRIED S1#529 (+60 ms)`; relay plan, recovered holes and test drops have their own lines;
  all relay lines in purple; new **relay only** filter.
- **Board cards:** stations get a "Path" row (direct / via S2 with the relayed share); Remotes a "Relay" row (OFF,
  carries everything, carries S1 by Hub plan, or standby); the Hub a "Beacon" row.
- **Positions:** a purple arrow from a station to the one carrying it (last 10 s), on the plot and on the map.
- **Slot timing** now ignores relayed copies (they arrive in the carrier's slot, not the station's).
- **CSV:** new `via` and `relay_age_ms` columns.
- Tests: `pocconsoletest.js` 110/110 (fixtures include real S8 relayed lines from the 2026-11-29 field log);
  Chrome at 412 / 780 / 1280 px: no sideways scroll.

## POC Console V1.1.1 — 2026-11-28 (Probe unchanged at V1.9.0)
For firmware S6-0.7.1. Older firmware still reads as before.
- **Settling positions.** A board whose GPS position isn't settled yet (fewer than 30 averaged fixes, or HDOP above 2) shows "settling (n/30)" in the positions table. Remotes send their position to the Hub only once it has settled.
- **PWR button.** The log shows "PWR held", "PWR released: power-off cancelled" and "POWER OFF (PWR button)" with the battery voltage; the power-off line is marked as a warning.
- **Slot diagnostics.** TX lines show the ms from the Remote's PPS pulse to the send and how late it was against its slot. Hub wind lines show the ms from the Hub's PPS pulse to the end of the packet.
- **Radio line** shows the TX power (22 dBm from S6-0.7.1).
- Tests: `pocconsoletest.js` 92/92 (fixtures regenerated from the S6-0.7.1 format strings).

## POC Console V1.1.0 — 2026-11-28 (Probe unchanged at V1.9.0)
- **GPS positions (needs firmware S6-0.7.0).** Each board averages its own GPS fix while it stands still. Remotes send their position to the Hub in every 10th LoRa packet. The console now shows:
  - **Table:** for each board, the position, distance and bearing (true) from the Hub, accuracy (HDOP and averaged fixes, or "via Hub") and age. Below it, the distance between stations.
  - **North-up plot:** metres from the Hub, with grid and labels. It needs no internet.
  - **OpenStreetMap view on request ("Show map"):** Leaflet 1.9.4 from unpkg, pinned by Subresource Integrity, loaded only when asked. Offline, it falls back to the plot with a message.
  - **Board cards:** a "Position" row.
  - **Log and wind CSV:** the position appears in the log and in new `lat, lon` CSV columns.
- **Geometry:** east/north offsets use the WGS84 meridian and prime-vertical radii. Checked against GeographicLib's geodesic: 0.00 cm at 50 m, 300 m and 1 km, 0.02 cm at 5 km; bearing within 0.002° up to 1 km.
- **Tests:** `pocconsoletest.js` 68 → 85. The fixtures (renamed `fixtures/poc-lines.json`) now include the S6 lines generated from the firmware's own format strings, and reference distances from GeographicLib. Other suites unchanged (benchmodtest 43/44 known). Real Chrome at 412 / 780 / 1280 px with the map open: no sideways scroll, three markers.

## POC Console V1.0.1 — 2026-11-28 (Probe unchanged at V1.9.0)
- **Fix: roles from the real firmware.** Firmware S5-0.6.0 sends `"role":"Hub"` / `"Remote"`; V1.0.0 expected lower case. Found in the owner's first USB session (all three boards on USB), where it caused three problems:
  - the Hub's card was titled "S1" instead of HUB,
  - the Remotes were not filled in from the Hub's station table,
  - the Remotes showed "LoRa RX" instead of their TX counters.

  Roles are now matched case-insensitively.
- **Tests:** `pocconsoletest.js` 65 → 68. The fixtures now use the firmware's real role names, and three checks replay real status lines from the owner's log. V1.0.0 fails them.

## POC Console V1.0.0 — 2026-11-28 (new page; the Probe is unchanged at V1.9.0)
- **New page `POC_Console.html`** (+ `POC_Console-V1.0.0.html` for rollback) for debugging the LoRa wind POC (LAB-06) from the Mac. Chrome or Edge, from GitHub Pages or localhost. `index.html`, `sw.js` and the manifest are unchanged.
- **Connections.**
  - USB through Web Serial (115200). The Hub alone gives every station.
  - Bluetooth through the new debug service on every board (`5e4e0200…`, notify `5e4e0201…`). Several boards can be connected at once. A board on firmware older than S5 is reported as such.
- **Board cards.**
  - Each card shows battery (V, %, charging, USB, LOW, charge settings applied), GPS fix / satellites / PPS, Calypso state, battery, RSSI, frames, `:NA` count, Calypso firmware, LoRa TX (sent / failed / duty / slotted) or RX, and what the Hub hears (RSSI, SNR, loss, age).
  - It also shows the last boot with its reset reason (brown-out and watchdog in red) and the last error.
  - A Remote seen only through the Hub still shows battery, satellites, Calypso state and wind. S4 boards show "n/a".
- **Slot timing at the Hub.** Shows per station:
  - arrival phase within the Hub's second,
  - interval and rate in ppm against the Hub clock, from consecutive slotted packets,
  - jitter,
  - the gap to the next station's slot.

  It was added for the S1 drift seen on 2026-11-27 (about 60 ppm, 5 ms in 82 s).
- **Log.** Readable one-line summaries, or raw JSON on request. Filters: per board, errors and warnings only, status lines, wind / tx / Calypso frames, and search. Pause.
- **Export.** Full log as text, with source and board on every line. Wind CSV with the Hub's ms, packet version, board battery, satellites, USB and charging.
- **Tests:** new `pocconsoletest.js`, PASS 65 / FAIL 0. Its fixtures are generated from the firmware's own format strings. All other suites unchanged: probetest ALL PASS, capturetest 20/20, unlocktest ALL PASS, lanetest 23/23, rftest 21/21, foldtest 25/25, matchtest 11/11, profiletest 30/30, hubtest 54/54, maindatatest 13/13, benchmodtest 43/44 (known Module_Bench drift). Real Chrome at 412 / 780 / 1280 px: no sideways scroll, no errors.

## V1.9.0 — 2026-11-27
- **Real time for every hub reading (record v2, hub firmware S4-0.5.0+).**
  - **Problem.** Found in the owner's first phone test of V1.8.0. While the Probe was in the background, Android kept the Bluetooth link up but held the notifications. When the owner came back, 852 records (8 minutes of both stations) arrived within 0.75 s and were all stamped with that moment. In real use that would show 8-minute-old wind as LIVE, put it into the "last 10 s" mean, and give the CSV wrong times.
  - **Record v2.** The hub firmware now stamps each reading with its own clock at the moment the reading arrived: 24-bit ms, in the bytes of the old spare byte and `rx` counter. The record is still 20 bytes.
  - **Placing readings on the phone clock.** The Probe maps the hub clock to the phone clock through the smallest arrival-minus-hub-time it has seen, i.e. from readings that arrived promptly. Each reading is then placed at its real time:
    - LIVE, age and the 10 s mean all use that time.
    - Readings placed more than 2 s before arrival are counted in a new **Arrived late** tile and logged with how late they were.
    - The CSV keeps their real times.
  - **Clock edge cases.** The 24-bit wrap (every 4.66 h) is unwrapped. A hub clock going back more than 10 s means a restart and resets the mapping. Every (re)connect also resets it, because a hub restart always drops the link.
  - **v1 records** (hub firmware S3) are still accepted, with arrival time as before.
- **Loss % for v2 records.** Measured since connecting, as Δlost / Δseq, because v2 no longer carries `rx`. Rebased when a station restarts. v1 keeps the hub's own lost / (lost + rx).
- **Calm.** Below 0.2 m/s, "From" shows **calm**, the 10 s mean shows "· calm", and the tag reads **LIVE · calm**. The Calypso repeats its last direction when the cups are still; the owner's V1.8.0 log has "0.00 m/s from 201°" for minutes on end. The CSV keeps the raw direction.
- **CSV.** Four columns added at the end: `hub_ms, arrival_utc, late_s, record_v`. `time_utc` is now the reading's real time.
- **Tests:** `hubtest.js` 35 → 54 checks. New v2 reference records come from the firmware struct, and the test builder is checked against them byte for byte. Mocked page clock (`Date.now`) for:
  - 8-minute backlog in one burst: LIVE from the newest reading only; 10 s mean 2.00 @ 90 and not the old 9 m/s; 477 late; CSV real times
  - 24-bit wrap
  - hub restart
  - reconnect after a hub reboot
  - loss since connect (0.4 % for 2 of 483)
  - calm

  Changed on purpose: station 0 at 0.00 m/s now shows calm; record v2 is no longer rejected (v3 is); CSV rows carry the four new columns. Against V1.8.0 the new checks fail (15 fails, then a crash on the v2 CSV). probetest ALL PASS, capturetest 20/20, unlocktest ALL PASS, lanetest 23/23, rftest 21/21, foldtest 25/25, matchtest 11/11, profiletest 30/30, hubtest 54/54, maindatatest 13/13 (Main V2.18.1). Real Chromium 412 / 780 px with v2 records: no sideways scroll, no errors.
- **Known, unchanged:** `benchmodtest.js` still 43/44 (Module_Bench core drift vs Main V2.18.1, see V1.8.0).
- **Open item for Main:** Main's direct Calypso driver also stamps readings by arrival. The same Android background hold-back could make old wind look live on resume, which matters for the stale-wind indicator and the wind-average window. The Calypso has no clock of its own, so the fix there would be discarding or flagging a backlog burst on resume. Not changed here.

## V1.8.0 — 2026-11-27
- **SEN LoRa Hub profile (LAB-06 POC).** Connects to the T-Beam Supreme wind hub (`SEN-HUB-xxxx`, firmware S3-0.4.0+) and shows every wind station it hears over LoRa, plus the hub's own Calypso as station 0.
  - **Matching.** By name (`SEN-HUB-…`) or by its own service (`5e4e0100-…`). The service is now built into the chooser, so it connects with the wide service net off.
  - **Record format.** One 20-byte record per station update on `5e4e0101` (notify). It fits the default ATT MTU, so no MTU exchange is needed. Layout is `HubRecord` v1 in the firmware's `proto.h`, little-endian:
    - station number, board ID, LoRa sequence
    - flags: wind live / GPS fix / slotted / local
    - Calypso state, Calypso battery
    - RSSI, SNR × 4
    - speed in 0.01 m/s, direction FROM in 0.1°
    - lost and received counts

    Hub info (`5e4e0102`, read) is JSON `{fw,id,rec,max}`. It is whitelisted to those four fields and shown as text only.
  - **Card.** Hub ID, firmware, station count, record count. Per station:
    - instant speed, direction FROM (relative to that Calypso's mark; no compass heading yet), 10 s vector mean of the instant readings (computed here; same method as the firmware OLED)
    - LoRa RSSI/SNR (BLE RSSI for station 0), loss %, age
    - Calypso state, battery
    - tag: LIVE, NO WIND · state, or LoRa LOST n s after 3 s without a record
  - **Export CSV.** One row per record: UTC time, station, board, seq, live, speed, direction, Calypso, battery, RSSI, SNR, lost, rx, GPS, slotted, local.
  - **Malformed records** (wrong length or version) are rejected and logged. A hub announcing a record version other than 1 gets a warning.
- **Writes.** None. The hub is read-only from the Lab.
- **Tests:** new `tests/hubtest.js` (35 checks). The simulated hub replays records generated on the host from the firmware's own `HubRecord` struct, so Lab and firmware are checked against the same bytes. It covers:
  - every decoded field, including the extremes (−118 dBm, SNR −12.5, battery unknown, lost 65535, rx 40000)
  - loss %, station order
  - vector-mean known answers: steady, 350°/10° wrap, opposed, window edge, empty
  - stale → LoRa LOST → back to LIVE
  - CSV rows
  - hostile hub info rendered as text
  - zero writes, service in the chooser with the wide net on and off, no HTML sinks, no errors

  Results: probetest ALL PASS, capturetest 20/20, unlocktest ALL PASS, lanetest 23/23, rftest 21/21, foldtest 25/25, matchtest 11/11, profiletest 30/30, hubtest 35/35, maindatatest 13/13 (against Main V2.18.1). Real Chromium at 412 and 780 px with three stations on the card: no sideways scroll, no errors.
- **Known, not part of this release.** `benchmodtest.js` fails 1 of 44 against Main V2.18.1: "physics core verbatim in Main". Main's `wxPres` line changed after Module_Bench V1.0.0 copied the core. `Module_Bench.html` is untouched here, and it needs a re-sync with Main before it graduates.

## Module_Bench V1.0.0 — 2026-11-17
New separate page: `Module_Bench.html` (current) + `Module_Bench-V1.0.0.html` (rollback copy). The probe (`index.html`, V1.7.0), `sw.js` and the manifest are unchanged; the existing service worker caches the page on first open (HTML network-first).
- **Flight view (BENCH-09, Lab first).** Animated flow around a slug flying to the right. The shape is the Design Bench geometry (`benchGeom`). Shows a laminar nose, the boundary layer tripping at the engraved band (owner ruling: smooth slug, but engraved by the barrel), separation on the boat tail, the recirculation bubble and the wake.
- **Twist.** Engraving drawn at the real rifling helix (2.25° for .25 at 1:20″), spin in the rifle's twist direction, and a "view from behind" inset with the nose's precession/nutation epicycle. Fast:slow ratio from linear theory and Sg. Yaw size is illustrative: the launch disturbance is assumed and there's no damping until dynamic stability exists. Sg < 1 → tumbles.
- **Stability along the range.** Range scrubber with velocity, Mach, Reynolds, spin and Sg (Miller and McGyro) at every distance from the calculator's RK4 engine. Sg shown as a band: no spin decay vs spin decay with an assumed roll damping C_lp (editable, default −0.010). Includes a chart of Sg vs range with lines at 1.0 and 1.5.
- **A/B compare** (owner): two slots, each a Bench design or a real projectile with its own twist (rifles from the calculator, Mora standards, custom) and its own MV. Air and range shared.
- **BC penalty** (owner): BC·(Sg/1.5)^0.4 from the muzzle Miller Sg, the same function and rule as the calculator. Trued BCs never get a penalty.
- **Boat tail on real projectiles** (owner: length and angle): entered here per projectile; base Ø = d − 2·L·tan θ. If the profile already has a base Ø, the length alone gives the angle. A mismatch over 0.02 mm is flagged, never silently resolved. Stored in the Lab namespace only. The projectile form gets these fields when the module graduates to Main.
- **Designs** have no BC (BENCH-04 parked): an ASSUMED G7 BC can be typed for the range view. It is never stored on the design.
- **Data.** Reads the calculator's data read-only through the CORE-09 contract (never creates `sen_main`). Settings in `sen_lab_bench_v1`, sanitised on load. No calculator data → the Altaros Queen .25 reference (real Berger anchor data, drawn as a schematic). No SEN design is used as data (§10A).
- **Physics.** Core copied unchanged from Main V2.16.3 (`rk4traj`, Miller, McGyro, air density, `benchGeom`/`benchMass`, BC penalty). New and EST until anchored for Main (§20A): moment of inertia from geometry, spin decay p = p₀·exp(ρSd²C_lp·s/2I_x), Sg downrange (Miller scaled by (p/p₀)²(V₀/V)²; McGyro at the local Mach with the effective twist), Reynolds number (Sutherland), epicycle ratio. Flow, separation and yaw size are illustrative.
- **Units.** Metric only in the Lab; CORE-15 units and EU number format come with graduation.
- **Tests:** new `tests/benchmodtest.js` (44 checks). It covers: the copied core is still verbatim in Main (216 lines); Main anchors (Berger 1.181, ρ 1.1516, penalty ×0.933); new physics against independent Python known answers (I_x of solid and hollow cylinders, spin decay, ODE cross-check, Reynolds, helix, epicycle); real-DOM slots, scrubber, tail/BC inputs, gaps, garbage settings, read-only Main data; and the real Main snapshot (106 projectiles, 3 rifles). All Lab suites green (probetest ALL PASS, capturetest 20/20, unlocktest ALL PASS, lanetest 23/23, rftest 21/21, foldtest 25/25, matchtest 11/11, profiletest 30/30, maindatatest 13/13). Real Chromium at 412 and 780 px: no sideways scroll, no errors.

## V1.7.0 — 2026-10-31
- **Device profiles from the owner's captures.** Each device's card now shows decoded values instead of raw hex.
  - **Element Titan 3K / Helix 1.5K (LAB-04).** Matched by name, or by the Nordic UART service. Each `F5` frame becomes one ranging: distance in metres (0.1 m, always metres over Bluetooth) plus whole degrees. Each ranging also shows in yards. Reproduces the five confirmed rangings, 25.0 / 5.9 / 42.9 / 39.8 / 1134.5 m at −1 / −13 / +31 / +5 / +5°. Keep the unit in LOS: it sends the distance of the mode on its display and no flag says which.
  - **AEA BC1500 (LAB-05).** Matched by name (`AEA…`). Accepts both formats seen, the `HTZGDDist` / `HTZGDAngle` text lines and the `#point#{…}` JSON line, buffered to CR LF across notifications. Yards are converted to metres. A distance whose angle never arrives is kept without an angle. Broken JSON is ignored. Still open: what switches the format, and whether the distance is line-of-sight or horizontal.
  - **LabRadar LX.** Matched by its own service (`da2b84f1…`).
    - Sends the LabRadar app's own start sequence: enable byte, cmd 06, cmd 1A with the fixed 64-byte app key, then a status poll every 10 s. The key was byte-identical in two sessions a day apart.
    - Card tiles: App key accepted / REJECTED, Radar armed / stopped, Series, Status polls.
    - Live shots from event 0x20: V0, V at the first distance point and projectile mass in the shot table; series, shot number and power factor in the log. Values match the LabRadar CSV export.
    - Frames are reassembled across notifications and CRC-checked. The CRC is the reflected CCITT polynomial, init 0xBEEF, final XOR 0xFFFF. It was found from the snoops and holds on all 341 captured frames. Frames with a bad CRC are dropped.
    - Note on the card: the LabRadar extrapolates V at the distance point when its track ends short of it, so check the track length before truing BC.
- **Writes.** Element and AEA are read-only: nothing is ever written. The LabRadar is written to only with "Auto-initialise known profiles" ticked or with its **Send start sequence** button, and only commands 06 / 1A / 01.
- DSPS and the LabRadar service are now built into the chooser, so both connect with the wide service net off.
- **Tests:** new `tests/profiletest.js` (30 checks), with simulated devices replaying the real captures. The simulated LabRadar checks the CRC of every frame the Lab sends, using a CRC written independently in the test, and accepts only the real key. The frame builder reproduces the app's real frames byte for byte. `rftest.js`: the simulated ASCII rangefinder was renamed from "BC1500" to "ASCII-RF", because the new AEA profile name in every card's profile list made the old name match the wrong card. probetest ALL PASS, capturetest 20/20, unlocktest ALL PASS, lanetest 23/23, rftest 21/21, foldtest 25/25, matchtest 11/11, maindatatest 13/13. Real Chromium at 412 and 780 px with LabRadar and AEA cards filled: no sideways scroll, shot tables fit, no errors.

## V1.6.1 — 2026-10-31
- **Fix: the Calypso profile could write to other devices.** It was picked by name (`WDOT-…`) *or* by shape (FFF1 + FFF2). FFF1/FFF2 on the ISSC service is a stock module layout, and the Vector Paragon 7x25 Gen III rangefinder (SCRF-S24) has it too. With "Auto-initialise known profiles" ticked, the Lab sent the full Calypso handshake to the Vector.
  - The Calypso is now picked **by name only**. Every other device gets the generic profile, which is read-only.
  - Choosing Calypso by hand on a card still sends the handshake. That is a deliberate choice, and the log marks it as manual.
  - The "untick Auto-initialise" workaround is no longer needed.
- **Garmin multi-link service built in** (`6a4e2800-667b-11e3-949a-0800200c9a66`, Xero C1 snoop 2026-10-30). It is named in the chooser with or without the wide service net, so the service is visible. Nothing is written to it. The Xero C1 sends no live data and stays manual/CSV.
- **Tests:** new `tests/matchtest.js` (11 checks). Against V1.6.0 it fails 6, which reproduces the bug: the Vector gets the Calypso profile and receives the full handshake. probetest ALL PASS, capturetest 20/20, unlocktest ALL PASS, lanetest 23/23, rftest 21/21, foldtest 25/25, maindatatest 13/13 (against Main V2.8.0).

## V1.6.0 — 2026-10-30
- **Fold-aware layout (Honor Magic V5 inner screen), same rules as Main's CORE-18.** Unfolded, the Lab shows two halves: the tab on the left, and on the right what helps with that tab.
  - **Devices:** the live log, so connections and discovery scroll by next to the device cards.
  - **Capture:** the capture results (the "where the numbers are" finder, the byte-change table, the GATT dump) with the log under them. Markers and Mark range go on the left; you see which bytes moved on the right.
  - **Lane / Data:** full width, with a **◧ Log** button to bring the log in.
  - **Log:** full width in its own tab.
- **Switch at the top of the right half** (Log | Capture results, or Hide | Log), remembered per tab (`sen_lab_panes`, Lab namespace; unknown values fall back to the tab default).
- The device status strip also shows at the top of the right half.
- **Where two halves apply:** the inner screen in both orientations, and desktop/tablet screens at least 560 px tall. The outer screen and landscape phones stay single column, exactly as before.
- **Blocks are moved, never copied,** so device connections, the log and a running capture carry on untouched. Everything goes back to its exact place on every tab change and on folding, including in the middle of a capture.
- **Tests:** new `tests/foldtest.js` (25 checks). probetest ALL PASS, capturetest 20/20, unlocktest ALL PASS, lanetest 23/23, rftest 21/21, maindatatest 13/13. Real Chromium at 412 × 915, 780 × 880 and 880 × 780, every tab: no sideways scroll, no errors.

## V1.5.0 — 2026-10-30
- **Rangefinder prep (LAB-04 Vector Optics Paragon 7x25 Gen III / LAB-05 AEA HD7W-BC1500).** Neither maker publishes its Bluetooth protocol (the Vector talks to Applied Ballistics' Synapse SORD app, the AEA app is listed for iPhone only), so this release is about discovery.
- **Wide service net (Add device, on by default):** Web Bluetooth only exposes services named before connecting. The chooser now names every 16-bit service in 1800–18FF, FE00–FEFF and FF00–FFFF, plus the 128-bit services of common BLE-serial modules (Dialog DSPS, u-blox, Laird VSP, Microchip MLDP, Silicon Labs BGX, Telink, Nordic template) — 780 in total. Blocklisted UUIDs are dropped by the browser itself (Web Bluetooth spec; WPT test `blocklisted-service-in-optionalServices`). Untick it if a chooser ever fails.
- **Advertised but not reachable:** a device's advertised service UUIDs are compared with what GATT exposed. Missing ones show on its card with **Add them to the service list**; the list is kept (`sen_lab_extrasvc`) for the next + Add device. Service-data adverts are now recorded in captures too.
- **Capture → Rangefinder preset** (power on, ranged near/far, aim up/down, unit and mode buttons, scan mode, Bluetooth button).
- **Mark range + number finder:** after each ranging, type the distance the display shows (m or yd) and the angle, then tap **Mark range**. The finder searches what every ticked device sent since the previous range mark (max 60 s back, up to 2 s after) for that number in every common encoding:
  - ASCII (decimal, or an integer ×10/×100);
  - unsigned 16/24/32-bit integers LE/BE at ×1/×10/×100 (±1);
  - BCD;
  - float32 LE/BE.

  It looks in the unit shown and the other unit (m ↔ yd), and for the angle signed. A table lists device · characteristic · byte position · encoding, with how many rangings matched; positions that match every time are highlighted. Range at least two different distances. The ranges and the finder result go into the JSON export.
- Read-only as before: nothing is written to any device.
- **Tests:** new `tests/rftest.js` (21 checks). Its simulated browser behaves like Chrome (unnamed services are hidden), with a binary FFE0 rangefinder and an ASCII rangefinder on an unlisted, advertised 128-bit service. probetest ALL PASS, capturetest 20/20, unlocktest ALL PASS, lanetest 23/23, maindatatest 13/13 (against Main V2.8.0). Real Chromium at 412 and 780 px: no sideways scroll, no errors.

## V1.4.0 — 2026-10-26
- **Wind lane (new Lane tab, CORE-17 preview).** An animated top-down lane: firing point at the bottom and the target at the top, with two wind stations beside it (default S1 on the left at 10 %, S2 on the right at 60 %). Each station has a live arrow and coloured wind streaks across its part of the lane. A bullet dot runs along the sideways path, which each station's wind bends. The impact shows at the target in mm, MOA and mrad, together with time of flight and each station's share (drift with the other station calm).
- **Settings:** lane length, MV, BC G7, and **Nearest station / Blend (linear)** between stations (an open CORE-17 question, now visible side by side).
- **Per station:** name, side, distance % and wind source. The source is either **Live** (any connected Calypso, using its rolling average; a reading older than 3 s drops to calm and is flagged LOST) or **Manual** (speed and direction sliders, plus optional simulated gusts).
- **Scale:** distances are to scale; sideways drift is exaggerated, and the factor is shown on the picture. Settings are remembered in `sen_lab_lane` (Lab namespace), clamped and whitelisted on load.
- **Physics, illustrative and not dope:** a point-mass RK4 on the bullet's velocity relative to the local wind. It uses Main's G7 table and V1.24.2 drag form, with fixed Ljubljana default air and no gravity or zero (top view only). For a uniform crosswind it reproduces the lag-time rule w·(t − R/V0) (35.42 mm both ways at 3 m/s, 100 m, Queen .25 at 280 m/s). The multi-station model itself is not §20A-verified; that belongs to CORE-17 in Main.
- The Calypso decoder now keeps each unit's last `:WU` (average, direction, time) for the lane. Nothing is written to any device.
- **Tests:** new `tests/lanetest.js` (23 checks: lag-rule match, symmetry, near-muzzle wind weighs more, head/tailwind, Calypso convention, nearest/blend mapping, equal stations = uniform wind (bit-identical), shares add up, live feed and stale drop, gusts, tab/animation start-stop, storage clamp, no HTML sinks). probetest ALL PASS (25), capturetest 20/20, maindatatest 13/13, unlocktest 13/13 (version-pinned check dropped). Checked in real Chromium at 412 px (outer screen) and 780 px (inner screen): no sideways scroll, no errors.

## V1.3.1 — 2026-10-26
- **Per-unit Calypso unlock.** The `:DU` sentence is a fixed per-device unlock token, not a clock-set (HCI snoop of Anemotracker, 2026-10-26): until a unit gets *its own* token it answers `:NA` to `:CC` and never streams `:WU`. New `CAL_UNLOCK` table keyed by device name: `WDOT-B1F9A6` → `:DU,1668647648,A7`, `WDOT-E2896A` → `:DU,1802347072,AF`. The handshake sends the unit's own token first; an unlisted unit gets every known token in turn until one is `:AK`'d (log says to add it to the table), and if none works the log says to capture it once via Anemotracker + HCI snoop. Step-1 button on each Calypso card shows that unit's token. Confirmed on hardware: both units streaming at once on the Honor Magic V5.
- **Discovery retry:** a service that returns no characteristics on the first try is asked once more after 300 ms (unit #1's battery service came back empty with two devices connecting at once, so 2A19 was never subscribed).
- Tests: new `tests/unlocktest.js` (14 checks: own token per unit, both live together, keepalive accepted after unlock, fallback, no-token hint, battery retry). `probetest.js` simulator now token-aware (its rejecting unit is an unlisted `WDOT-0A0A0A`); `capturetest.js` reads the version from the page. probetest ALL PASS (25), capturetest 20/20, maindatatest 13/13, unlocktest 14/14.

## V1.3.0 — 2026-10-25
- **Tabs:** Devices · Capture · Log · Data, as sections of one page (Web Bluetooth connections would drop on a page change, so devices stay connected whichever tab is showing). Bottom tab bar like the calculator; the last tab is remembered (`sen_lab_tab`, Lab namespace). A status strip under the title shows every device with its connection dot on every tab; tap a chip to jump to its card.
- **Capture sessions (LAB-03):** tick devices, pick a test — *FX angle test* (Level, Pitch up/down ~10°, Cant left/right ~10°, Shot), *Environment hunt* (indoors/outdoors/warm), or *Free* — and start. Records every notification (also those the log collapses), every advert and on-demand reads, with time-stamped markers (preset buttons or your own text). The summary table shows per characteristic: count, last value, and **which byte positions changed since the last marker** — the field that follows a pitch or cant stands out. Optional re-read of every readable characteristic every 2 s; *Read all now*; *GATT dump* (services, characteristics, properties, subscriptions). Export as JSON (devices, characteristics, markers, events) or chronological text. Nothing is ever written to a device.
- Tests: new `tests/capturetest.js` (20 checks, simulated FX with an extra notify stream and a readable sensor value); `probetest.js` (25) and `maindatatest.js` (13) unchanged and green. Real Chromium at phone width: no sideways scroll.

## V1.2.0 — 2026-10-23
- **Main app data (CORE-09).** New panel showing the SEN calculator's data on this phone, read over the shared `sprukk.github.io` origin: where it was found (IndexedDB, or Main's localStorage fallback), profile counts, and the active session (rifle, profile MV, projectile, BC for the session's drag model, weather). Refresh button; re-reads automatically when you return to the app.
- **Read-only by construction** (`SenMainData`): opens Main's `sen_main` database without a version and aborts if it doesn't exist (never creates it — that would break Main's first launch), read-only transactions only, closes the connection immediately (never blocks a Main upgrade), refuses snapshots with a schema newer than it knows, reports unreadable data instead of throwing.
- **Chrono vs profile MV:** every chronograph card shows the shot-string average against the active Main rifle's profile MV, in m/s and %.
- Storage contract with Main: Main owns `sen_main` / `sen_platform_*` / `sen-ballistics-*`; the Lab owns `sen_lab` / `sen_lab_*` / `sen-ble-probe-*`. Main V1.25.1 stops deleting this app's offline cache on its own releases.
- Tests now live in the repo: `tests/probetest.js` (the 25 V1.1.0 device checks, recovered) and new `tests/maindatatest.js` (13 checks against the real Main app). Verified: node --check; probetest ALL PASS (25); maindatatest 13/13; real Chromium with both apps on one origin reads Main's data.

## V1.1.1 — 2026-10-18
- Installable as its own app: added `manifest.json` (id `/sen-ble-probe-sprukk/`, scope `./`), probe icons with a BLE badge, and `sw.js` (network-first HTML, offline fallback, cache `sen-ble-probe-*`, separate from the calculator).
- Fixes Chrome reporting the probe as "already installed" (no manifest, so Chrome had no separate app identity on the shared sprukk.github.io origin).
- Verified: 25/25 DOM tests unchanged; headless Chromium shows manifest parsed with no errors, SW controlling, app id distinct from the calculator.

## V1.1.0 — 2026-10-18
- Multi-device: unlimited simultaneous devices, each with its own card, state, GATT op queue, keepalive and colour label.
- Device profiles (auto-detected, manually overridable):
  - Calypso Mini (wind): handshake, keepalive, step buttons, `:NA` rejection counter, `:GK` field 2 no longer assumed to be battery (2A19 is the battery source).
  - FX Pocket Pro (chrono, GATT): VRS service `5445883a-…5a2c`, notify `…5a2d` ASCII `fps,angle,bc,bc_type`.
  - FX True Ballistic (radar, GATT): service `00001623-88ec-…`, shot packets 0x0A/0x0B/0x0C, fitted 0/50/100 m velocities on 162B.
  - FX Pocket V2/D1 (chrono, broadcast): manufacturer data company 0x0059, via `watchAdvertisements()`.
  - Generic: raw hex/ASCII logging for unknown devices (rangefinder candidates).
- Shot string stats per chrono: avg, ES, SD (sample, n−1) in m/s, coloured against ES ≤ 5 / SD ≤ 1.5 m/s targets.
- Advertisement watcher, "Reconnect known devices" via `getDevices()`, browser-capability report.
- Timeline log with device filter; export always includes every device and a device table.
- FX protocol details from the community MIT client github.com/jtfiskar/flutter-fx-pocket-chrono — not confirmed by FX.
- Verified: node --check; 25/25 real-DOM jsdom click tests against simulated devices (2 Calypsos incl. one returning :NA, Pocket Pro, True Ballistic, V2 broadcast, generic) running concurrently.

## V1.0.0 — 2026-10-17
- Single-device Calypso probe: discovery, handshake, step-by-step replies, manual writes, log export.
