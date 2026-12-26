# Worldsmith for Valheim

**Windows desktop** · Download [Worldsmith.exe](https://github.com/Brokensquirrelgithub/Valheim_Expand_Word_GUI/releases/latest/download/Worldsmith.exe) and double-click it to open the editor with r2modman support. This single file bundles Python and the editor. It uses the Microsoft Edge WebView2 Runtime on 64-bit Windows. Closing the app stops the local server. Save changes before closing.

To rebuild the executable on Windows, install the Node dependencies with `npm ci`, create an isolated x64 Python environment and install `requirements-desktop.txt` there. Run `python build_desktop.py` with that environment. The build fetches a pinned [WinSparkle](https://github.com/vslavik/winsparkle/releases/tag/v0.9.4) archive, checks its SHA-256 digest and caches it in `build/`. The output is `dist/v<VERSION>/Worldsmith.exe`. Run it with `--self-test` for a hidden startup check using a temporary profile directory, a local test feed and isolated update settings.

## Windows updates and privacy

Open **Guide & accuracy** to see the installed version, last successful check, **Check for updates** and the daily check preference. WinSparkle checks the [latest stable release feed](https://github.com/Brokensquirrelgithub/Valheim_Expand_Word_GUI/releases/latest/download/appcast.xml) on launch when due and periodically while running. Daily checks are on by default. After turning checks back on, restart Worldsmith to resume scheduling. Manual checks work independently.

When an update is available, follow the notification to the matching GitHub release. Download the new executable, save your work and close Worldsmith before replacing your old copy. The feed contains a release link only. The app does not run installers. The browser edition and local Python launcher do not check for desktop updates.

Your r2modman profiles, maps, drafts, YAML files, backup archives and folder preferences stay on your computer. The local profile service binds to loopback. No GitHub account or token is needed to check for updates. GitHub receives a normal HTTPS request, including network information and a user agent identifying the app and updater versions. Update preferences are stored at `HKCU\Software\Worldsmith\WinSparkle` for each Windows user.

### Publishing a Windows version

1. Increase `VERSION` in `updates.py` using three numeric components. Commit the release changes. Build from a clean checkout, run the tests and verify `Worldsmith.exe --self-test` returns zero.
2. Push the tested commit and create a stable GitHub release tagged `v<VERSION>` at that commit. Attach exactly `Worldsmith.exe`, `appcast.xml` and `SHA256SUMS.txt` from that version's folder. Keep these asset names fixed. Never upload the whole `dist` directory, local test data or personal projects.
3. Mark it latest after all three assets are uploaded. Check the public feed URL above and confirm it returns the new version and the correct tag link. Prereleases should never replace the latest stable feed.

For **live r2modman profiles**, double-click **[Start Worldsmith.cmd](Start%20Worldsmith.cmd)** on Windows or run `python worldsmith.py` with Python 3.10+. Leave the launcher open while editing. It uses the Python standard library, serves the editor on the loopback interface and opens your browser. Close the launcher window to stop it.

For **standalone editing**, open [index.html](index.html) or the built `dist/Worldsmith.html` directly. This mode runs without Python or a server and supports manual imports and ZIP downloads. WebGL 2 provides the 3D view. Browsers without it get a simplified 2D preview. The original Tk editor remains available in `expand_world_editor.py`.

When an earlier copy of Worldsmith is running, use `python build_desktop.py --name Worldsmith-Spawns` to build `dist/Worldsmith-Spawns.exe` alongside it.

## Watch r2modman profiles

1. In the launcher edition, click **Profiles**. The default is `%APPDATA%\r2modmanPlus-local\Valheim\profiles`. For a custom data location, browse or paste the folder containing your profiles, then click **Watch**. The launcher remembers it in `%LOCALAPPDATA%\Worldsmith\profiles.txt`. The editor checks for profile, mod and file changes every six seconds while connected.
2. **Open live files** reads the selected profile's Expand World YAML, Better Continents settings and linked maps. PNGs inside the profile or directly referenced in the user's Downloads folder can load automatically. If a path is missing, select the correct square PNG. You can still edit YAML without one. **Link current project** attaches an existing project to a profile with no draft.
3. **Save project** or Ctrl+S saves `Worldsmith/project.worldsmith.zip` inside that profile. The previous save is retained as `Worldsmith/previous.worldsmith.zip`. Open the newest draft from Profiles. Download ZIP creates a portable copy. Unlink switches back to standalone saving.
4. Close Valheim and use **Profiles → Apply to profile** to write game files. The default updates changed YAML only. A map mode also writes a new timestamped map folder, points Better Continents at it, updates the supported settings and switches the existing World data flag when present. Existing auxiliary maps in the old folder are not carried over. Check the remaining category flags in the profile. No other profile's settings are changed.
5. Before replacing live files the launcher stores a dated ZIP in `Worldsmith/backups` with originals and a list of new files. Apply never deletes old split files. Review these for conflicts. If external edits are detected, save a portable copy and reopen live files before applying. No automatic merging occurs.

The scan checks for the actual ExpandWorldData and BetterContinents DLLs, package versions where available, disabled package markers, duplicate copies and relevant config switches. Applying YAML requires one enabled Expand World Data installation. Applying a map additionally needs one enabled Better Continents installation and a loaded heightmap. Detection cannot verify game runtime compatibility or mod load order.

## Creature spawns

Open **Spawns** and search by prefab, biome, rule name or file. Select a rule from the list. Its source file and row identify it even if several rules share the same creature. **New rule** lets you choose a destination among loaded spawn files. With no files loaded it creates `expand_spawns.yaml`. Import your existing spawn files first if you want to keep their rules.

Change the chance per attempt, interval in seconds, cap and spacing. Use the day, night and forest checkboxes to restrict habitat. Expand the sections below for custom biomes, level and group ranges, elevation, slope, depth, weather, world keys and player behavior. Spawn distances from the center use meters. **Duplicate** copies the entire rule, including fields only visible through **YAML**. Every change is undoable.

**Test time, weather & progress** filters the preview without altering YAML. Gold shows the share of the world inside the configured radius matching the selected rule, sampled on a 512 × 512 grid. Hover for a reason if an area is excluded. Small patches may fall between samples. Slope uses physical heights, forest uses the estimated forest factor, and mixed zones use approximate corner samples. The preview cannot predict individual spawns, simulate population or player suppression, consume world keys or check local objects, events and lava.

The desktop profile scanner checks for the separate [Expand World Spawns plugin](https://github.com/JereKuusela/valheim-expand_world_spawns/blob/main/README.md) and the integrated [Expand World Data spawn setting](https://github.com/JereKuusela/valheim-expand_world_data/blob/main/docs/spawns.md). Under **Weather & world keys**, choose a format manually for standalone projects. The separate plugin uses a single required key. Integrated rules can have multiple rows, with alternatives separated by commas within a row. Changing the format leaves existing fields intact. Review mixed formats in YAML before applying. The [spawn loader](https://github.com/JereKuusela/valheim-expand_world_spawns/blob/main/ExpandWorldSpawns/Loader.cs) determines the implicit minimum altitude from the maximum altitude.

## Height curves

Open **Terrain → Height curves**. The histogram shows the original height distribution, low to high. The horizontal axis is the original pixel value and the vertical axis is its replacement. Controls use 0–255 for convenience, while the curve operates on all 65,536 levels of a 16-bit map. The curve takes effect before Better Continents height settings and biome adjustments.

Click to add points, drag up to raise terrain or down to lower it, and use input and output fields for precise changes. Place points on the diagonal to anchor unaffected ranges. Use Delete to remove an interior point. **Limit to a circle** confines the adjustment to one movable region. Choose **Set center on map** and click the terrain. Feather controls the transition between the two rings. For precise positioning use the 2D view.

**Hold for original** temporarily bypasses the curve. **Reset curve** restores the original height values without changing world settings or paint. **Done** returns to Terrain. Save the project before closing. Project format 2 stores the unmodified source PNG and editable curve separately. Existing format 1 projects still open, using their stored heightmap as the original. Older app versions cannot open format 2. Game map exports contain the adjusted 16-bit PNG. Applying a curved map to a profile also archives its source and curve under `Worldsmith/sources` so opening the corresponding live map can restore the curve. If the live image has changed externally, the editor uses the current image and leaves that archive in place.

## Location preview and world diagnostics

**Boss check** runs in Sites and before export or profile apply. It checks all seven base bosses without revealing their coordinates. Distinct rules for the same boss get independent trials at the selected rule's position in the placement order. The warning distinguishes failed variants, shortages, missing rules and disabled entries. A target of one can pass. The check never moves a boss or changes the difficulty.

Open **Sites** to run a seeded placement estimate from the current heightmap, biome rules, paint, forest and loaded `expand_locations*.yaml`. Enter the preview seed and click **Validate world** to change it. The same seed drives the biome and forest previews. It is stored in saved projects. Use that seed separately when creating the game world. Without location rows, Worldsmith displays illustrative rules that never enter the game files.

- Pins and coordinates are hidden by default, including in downloaded reports. Use **Reveal simulated locations** to opt in. You can toggle starts, bosses, traders, dungeons and other locations. Click a pin for coordinates. Categories use prefab names and dungeon fields. Choose **Browse sites** to search by prefab, name, biome or file.
- **Define search area** adjusts a selected rule’s inner and outer distances from the world center and optional allowed biomes. The rings show the proposed limits. **Update rule** changes that row in the draft and reruns validation. **All areas** clears distance and biome restrictions when applied. Valheim chooses positions during generation. Simulated pins never become fixed coordinates in the game files.
- Compare simulated counts and targets. **Invalid rule** identifies a configuration error. **No samples** means none of the sampled points passed the terrain checks. **Placement failed** and **Shortfall** mean the simulated attempts did not meet the target after zone and spacing checks. None of these establishes whether the game placed an altar. Missing milestone rules can also mean a partial import or replacement by a mod.
- **Check each requirement** shows how many samples remain after each filter. Green points show eligible terrain before competition. When no point survives, orange shows candidates just before the failing check if any. Dashed rings mark distance limits. **Edit placement rule** opens the exact YAML entry. Return to Sites to check the effect.
- For a repeated prefab the preview initially uses the first enabled entry in filename and row order, with a selector to compare variants. Clones with different suffixes remain separate. The selection lasts for the open session. It does not alter YAML, remove duplicates or assert that the game uses the same precedence. **Report** saves a JSON snapshot of targets, source rows, checks and simulated coordinates.

The offline worker samples one seeded point per 64 m zone within the world radius, with a coarser stride on very large worlds. It estimates biome edges from zone corners and terrain variation from height samples around the exterior radius (10 m fallback, 2–80 m bounds). Checks include forest thresholds, optional scaled altitudes, priority, center-first order, single-zone occupancy and proximity groups. The model caps unique entries at one, uses bounded attempt counts and does not reproduce Unity's random stream. It omits alternative biome masks, vegetation masks, other mods' quantity adjustments and existing save data. See [Expand World location rules](https://github.com/JereKuusela/valheim-expand_world_data/blob/main/docs/locations.md).

## Custom biomes

Open **Biomes → Create biome** or select an existing custom biome and choose **Edit biome**. The wizard edits a draft. One Undo reverses the whole operation, including changes to linked files.

1. **Terrain** sets the display name, biome ID, base terrain, map and terrain colors, height offset, height scale, water depth and forest factor. Choose manual painting or insert a first-priority elevation rule. The rule uses altitude before biome adjustments. Edit its order and boundaries in **Rules**. The map and terrain colors are independent of the six-digit Better Continents code in the exported PNG and legend.
2. **Weather** lists environments and relative weights. Weights 3 and 1 give shares of 75% and 25% when both are eligible. Conditional keys and overrides on existing entries are retained. The weather list combines common names with loaded environment definitions. Check additional names in game.
3. **Life** searches existing vegetation and creature rules. A checked rule includes this biome in its list. Global rules are shown as read-only. If removing a link would delete a whole rule, the wizard asks first. You can also add a prefab with an inside/outside forest filter for plants or a spawn chance for creatures. Use **YAML** for detailed quantities, limits and conditions.

Choose **Map**, **Terrain** or **Forest** to inspect placement. **Dim other biomes** isolates the selected area and its tree indicators. **Try across the whole map** temporarily previews a biome even before placement. The simulation leaves saved paint, rules, coverage totals and exports untouched. **Paint forest** limits brush strokes to the selected biome's actual placement. The forest mask is a raster, so its painted areas stay fixed if biome boundaries change later.

The [Expand World Data biome format](https://github.com/JereKuusela/valheim-expand_world_data/blob/main/docs/biomes.md) supports up to 23 additional definitions. Turn on Biome data and the relevant vegetation, spawn and environment settings in the profile. Choose **Full biome map** for painted biome placement. Choose **In-game rules** for placement by YAML only.

**Biome checks** scans loaded files for duplicate IDs, invalid terrain or weather values, missing references and orphaned paint. Click an issue to jump to its entry. Warnings can reflect external mod definitions or files skipped during import. Errors block applicable game exports. Project drafts remain saveable. Renaming an ID in the wizard updates matching names in loaded biome lists, terrain, nature and world seeds, and keeps the paint slot. Files skipped during import, numerical biome IDs and external mod configurations need separate review. Resolve duplicate YAML keys on import before editing a profile that uses those files.

## Forest and vegetation

Choose **Forest** to paint a separate Better Continents `forestmap.png`. Grow paints the chosen grayscale value. Clear paints black. The first stroke initializes the whole image to approximate the current input outside the painted area. A new map uses up to 2048 pixels per side, and imported 8/16-bit square maps keep their own resolution. The upload and download icons import and export the forest map. Remove forest map returns to the procedural estimate. Save keeps the mask and settings. Both game map modes export the mask as 16-bit grayscale when present.

Green indicates forest factor below 1.15 and tan shows clearings. The cursor reports the factor. The tree toggle also works in 3D and on the Terrain layer. Tiny trees use estimated woodland, with a stricter 0.8 cutoff on Plains. Search for a prefab, biome or placement to preview a specific entry in gold. **Edit placement rule** jumps to the matching YAML entry. **Preview habitat** returns to the map.

The vegetation form writes the keys used by [Expand World Data](https://github.com/JereKuusela/valheim-expand_world_data/blob/main/docs/vegetation.md). Anywhere disables `inForest`. Inside and Outside enable it and set `forestTresholdMin` and `forestTresholdMax` to 0–1.15 or 1.15–2 respectively. Custom ranges are editable. Better Continents can override some vanilla tree thresholds. The preview models the map multiply, add and offset operations with estimated procedural input. Gold symbols sample eligibility using enabled state, biome, altitude and forest range. Density, slope, collision, zoning, other mods and exact seeded object locations are not simulated.

## First world

1. Start with **South Asia**, or click the heightmap thumbnail to open your own square PNG. Prefer 16-bit grayscale. RGB input is converted to luminance, alpha is ignored, and 8-bit input keeps its existing precision. Replacing the map keeps the rules and world settings but clears paint, with undo.
2. Set **Heightmap amount** and **Sea level adjustment**. The sample starts at 2× and 41% to expose its low coastal plains. The mod's neutral values are 1× and 50%. The map readout gives X, Z and height in metres relative to water. Land coverage is sampled. Set vertical exaggeration to 1× for true scale.
3. Drag to orbit in 3D, right-drag or Shift-drag to pan, and scroll to zoom. Use **F** to fit the map. The side controls toggle a 1 km grid and 10 m contours. The camera button saves a PNG of the view.
4. In **Rules**, click the map to open the first matching rule. Move narrower rules above broad ones. Add fields for altitude, distance, direction, rectangle size, rotation, noise or boundary wiggle. Distance is a fraction of the world radius. A sector starts at south and passes west, north and east at 0.25, 0.5 and 0.75 turns. Amount controls a noise threshold, so 0.5 does not mean 50% coverage.
5. In **Paint**, choose a biome and drag in 2D. Reduce opacity to see the coastline. Erase reveals the underlying rule. Switch to 3D to inspect the Biomes layer. The brush edits a separate full-resolution mask. The import button accepts an exact-colour RGB or RGBA biome PNG of matching dimensions. Black means no override.
6. **Save project** downloads a reopenable `.worldsmith.zip` with the heightmap, YAML, settings, palette and editable mask. Use **Open** to return to it. Changes are in memory until saved. Ctrl+S saves, Ctrl+O opens, and Ctrl+Z / Ctrl+Y undo and redo up to 50 changes.

## Working with an existing profile

Use **Open → Import expand_world folder** on `BepInEx/config/expand_world`, or choose individual YAML files. Import all desired world files together because a world import replaces the rule set. Other imports replace matching names. Supported flat `expand_*.yaml` lists include world, biomes, spawns, locations, vegetation, clutter and environments, including split files. Other categories and disabled files are skipped. Nested directories with identical filenames are ambiguous, so select one folder at a time.

**YAML** lets you filter, duplicate, reorder or delete entries, edit nested weather lists and colours, and add fields. Add entry starts from an editable example. Check prefab and environment names against your installed mods. Existing fields are preserved through the YAML document model. Formatting can change on edits. Repeated keys open a review dialog for choosing the value in the working copy. Unsupported files are reported or counted. The code icon displays and downloads the current YAML file.

**Open → Import BetterContinents.cfg values** reads world and edge radii, sea adjustment, heightmap amount, blend, add and mask. Supply the matching PNG separately. Export creates a fresh configuration for the supported terrain mode. Other profile settings are not copied.

## Game export

Use **Export world** and choose the Better Continents configuration layout for your installation. The portable ZIP includes a setup guide. Start with a fresh test profile and back up any files you intend to replace.

| Mode | Use it when | Set in Expand World Data |
| --- | --- | --- |
| Full biome map | You painted biomes or want to freeze the preview's random shapes. The editor evaluates all pixels and writes opaque RGBA `biomemap.png` and `biomemap.txt`. | Disable World data to let Better Continents drive distribution. Enable Biome data for custom biomes. World rules remain available for editing. |
| In-game rules | You want the game to evaluate `expand_world*.yaml`. No paint is allowed. | Enable World data. Use a fresh maps folder without a previous biome map. |
| YAML only | You want only the supported Expand World files. | Enable the categories you use. No heightmap or paint is included. |

Extract the `maps` folder to a dedicated path. Enter its absolute path in the export dialog or in Better Continents' Directory setting. Merge the exported `BepInEx/config` files into the test profile. Enable the relevant data categories, select **From Config** in Better Continents, and create a new world. These are configuration assets, not a game save or plugin binaries. Built-in validation checks common mistakes and does not verify every mod-specific field or installed prefab.

## Model and limits

Land and water percentages sample the playable radius. The outer drop-off is excluded. The spawn overlay rechecks the local altitude and water depth as it draws. A land rule starting at zero stays above the waterline, even when one sample covers both sides of a shore. Explicit negative altitude ranges can include water for shoreline, aquatic and other special rules.

- The supported configuration targets Better Continents 0.7.29 and 0.7.31 with V3 generation, an empty noise stack, **Heightmap Override All**, centre mountains allowed, edge drop-off on, and no alpha, rivers, ocean channels or polar gaps. Source checks used [Better Continents settings](https://github.com/JereKuusela/BetterContinents/blob/d7fd9b6/BetterContinents.BetterContinentsSettings.cs), [world generation](https://github.com/JereKuusela/BetterContinents/blob/d7fd9b6/BetterContinents.WorldGeneratorPatch.cs) and [biome colours](https://jerekuusela.github.io/BetterContinents-Docs/settings/biomemap.html).
- The north-up image spans twice the sum of radius and edge size, 21,000 m by default. Heights use bilinear samples. Before the edge falloff, normalized luminance `h` gives `base = h × (amount × blend × (1 − mask + mask × h) + add)`. Height above water is `200 × (base − 0.15 + 1 − 2 × sea) − 30`, with sea expressed from 0 to 1. Preview exaggeration never changes this value.
- [Expand World Data 1.87 world rules](https://github.com/JereKuusela/valheim-expand_world_data/blob/374d390/ExpandWorldData/features/Biomes.cs) are evaluated in filename and entry order using default stretch and wiggle settings. Check split-file precedence on your installation. Rule selection uses the base altitude, even for painted pixels. The preview seed only varies a deterministic approximation of Unity noise. It does not reproduce seed-only vanilla worlds. Use full biome export for reproducible image inputs.
- Terrain colours adapt the supplied Blender height ramps. The beach band and snow fade are visual guides. Snow uses the first Mountain minimum altitude, or 50 m when absent. The 3D mesh is sampled on a 600 × 600 grid with finer texture shading. The interactive rule overlay is limited to 1280 pixels per side. Export evaluates at source resolution. The game can blend or resample sector edges.
- The preview applies [biome height adjustments](https://github.com/JereKuusela/valheim-expand_world_data/blob/374d390/ExpandWorldData/features/Height.cs) after Better Continents height and biome selection. Actual patch order may vary. The editor treats terrain color as a tint and multiplies the estimated forest factor by the biome multiplier, with lower values showing more woodland. Game material channels, biome-specific terrain algorithms, territory effects, live weather, lava, alternate biomes, exact spawns and structures are outside the simulation. Verify custom biome behavior in game before distribution.

## Development

Use Node.js 20+ and run the following from the repository root.

```sh
npm ci
npm run build
npm test
npm run test:browser
npm run test:profiles
python -m unittest discover -s tests
```

The build updates the browser bundle and creates a portable single file at `dist/Worldsmith.html`. The end-to-end test uses an isolated headless Edge profile and saves test artifacts under `build/`. Set `BROWSER_CHANNEL=chrome` for installed Chrome. The optional 4096-pixel test runs when the local Norseway map is available.

- `studio/world.js` handles sampling, elevation, rule matching and rasterization.
- `studio/view.js` holds the terrain shader, camera, point picking and 2D fallback.
- `studio/files.js` handles PNG, YAML, project archives and game exports.
- `studio/editor.js` builds the entry forms. `studio/app.js` connects the interface, brush, history and file operations.

The original project license is in [LICENSE](LICENSE). The bundle includes third-party notices in [studio.bundle.js.LEGAL.txt](studio.bundle.js.LEGAL.txt). The example PNG was supplied with the project.
