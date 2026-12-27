# Monster League Arcade (`monster-league-arcade`)

A retro-modern 16-bit/32-bit Halloween monster sports arcade hub for the web, built with **Phaser 4, TypeScript, and Vite** and hosted on the **Cat Herding Games hub** (`games.cat-herding.net`).

Inspired by the 1993 Sega Genesis classic _Mutant League Football_ (and _Mutant League Hockey_) with modern arcade physics, lighting, and responsiveness inspired by _Tape to Tape_.

## Games & Routes

- **`/` — Monster League Arcade Hub ("GSN 66.6 Broadcast Cabinet")**: Select your sport, inspect the 4 Monster Factions (Skeletons, Zombies, Vampires, Ghouls), configure CRT scanlines & audio, and test controllers.
- **`/football/` — Halloween Monster League Football**: 7-on-7 satirical monster gridiron featuring Nasty Audibles (Pumpkin Bomb Pass, Dynamite Pitch, Bat-Wing Boost, Ghoul Gas, QB Crypt Blitz), Field Hazards (landmines, open graves, lava pits, ectoplasm sludge), Bribe Ref, Kill Ref, and Forfeit-by-Carnage rules.
- **`/hockey/` — Monster League Hockey (full match)**: 3 skaters plus a goalie a side, three 60-second periods, face-offs, loose pucks, board rebounds, pass/shoot/check/turbo, Easy/Normal/Nasty CPU, one or two local players, a penalty-for-carnage rule and a short shootout for ties. Start from the match setup screen, pause with `P` or the Pause button, and finish at the results screen with Play Again / Change Setup / Arcade Hub. A match takes four to six minutes: goals and penalties get shorter breaks once they have used up their time, and a period that starts early opens with a rush in which goals count while the clock waits.

## Controls

All game input routes through the shared `InputManager` (Genesis 3-button arcade model: **A / B / C / Start**). Keyboard, gamepad, and touch all drive the same edge-buffered input snapshot.

| Action    | Keyboard (P1)   | Keyboard (P2) | Gamepad            |
| --------- | --------------- | ------------- | ------------------ |
| Move      | `W` `A` `S` `D` | Arrow keys    | D-pad / left stick |
| **A**     | `J` or `Space`  | `Z`           | South (A)          |
| **B**     | `K`             | `X`           | East (B)           |
| **C**     | `L`             | `C`           | West (X)           |
| **Start** | `P`             | `Enter`       | Start              |

- **Huddle**: `A`/`B`/`C` call a play; `C` opens the Nasty Drawer.
- **Pre-snap**: `A` audible, `B` shift, `C` hike.
- **Passing**: `C` opens receiver windows, then `A`/`B`/`C` throw (tap lob, hold bullet).
- **Ball carrier**: `A` dive, `B` spin/stiff-arm, `C` turbo.
- **Defense**: `A` big hit, `B` switch defender, `C` strip/burst.
- **Hockey, one player**: `WASD`/arrows or drag to skate, `Space`/`J` shoot, `E`/`K` pass, `Shift`/`L` check and hold for turbo, `Q` switch skater, `P` pause. Shoot also skips the wait between periods.
- **Hockey, two players**: P1 `WASD` + `J` shoot, `K` pass, `L` check/turbo, `Q` switch (`Space`/`E`/left `Shift` still work); P2 arrows + `Z` shoot, `X` pass, `C` (or right `Shift`) check/turbo, `V` switch. Controllers 1 and 2 drive P1 and P2. Touch drives P1 only.
- **Hockey on a gamepad**: stick/d-pad skate, `A` shoot, `B` pass, `C` check/turbo, the top face button switches skater, `Start` pause. The menus take stick/d-pad, `A` choose and `B` back.
- **Hockey on a phone**: hold a finger on the ice to steer; Switch, Check, Turbo, Pass and Shoot are buttons under the rink, or beside it when the phone is sideways. Pause is in the toolbar.
- **Hockey menus**: `WASD`/arrows move, `J`/`Space`/`Enter` choose, `Esc` goes back.

## Art & sound provenance

No paid, generated or third-party assets were added for the full hockey match. The rink, scoreboard and the setup, pause and results screens (with the shootout attempts) are drawn in code with the repo's existing pixel-art CSS system (see `packages/shared-core/src/theme/styles.css` and `packages/hockey/src/scene/rinkArt.ts`). Team crests and monsters reuse the four sprites already committed under `public/assets/sprites/` (produced by earlier art-pipeline cards; nothing fetched or generated here). All new cues reuse the repo's existing synthesised SFX ids in `packages/hockey/src/scene/hockeyAudio.ts` (`puck-shot`, `crowd-roar`); no new audio files, stock libraries or network fetches are used.

## Status

- **Phase**: MVP in active Kanban development (`monster-league-arcade` board).
- **Architecture & Art Bible**: See [`PLAN.md`](./PLAN.md) for the complete clean-room specification, unified _16-Bit Midnight Broadcast_ art/UI design system, and card roadmap.
- **Module boundaries & file-size contract**: See [`ARCHITECTURE.md`](./ARCHITECTURE.md).
- **Live**: <https://games.cat-herding.net/monster-league-arcade/>. The [Cat Herding Games hub](https://github.com/ianlintner/cat-herding-games) builds `main` with `--base=/monster-league-arcade/` and deploys it; this repo has no deploy workflow of its own. All runtime URLs resolve from `import.meta.env.BASE_URL` (`assetUrl()` in `@monster-league/shared-core`), never root-absolute.
- **Production check**: `.github/workflows/verify-production.yml` (daily) builds with the hub's base and runs `scripts/verify-deployment.mjs` against the live URL (routes, security headers, asset sha256 parity).

## Development

```sh
npm install
npm run check                 # assets, typecheck, lint, format, 236+ unit tests, build
npx playwright test           # local multi-page E2E + screenshots
npx playwright test --config playwright.subpath.config.ts   # sub-path (--base=/monster-league-arcade/) smoke
node scripts/verify-deployment.mjs https://games.cat-herding.net/monster-league-arcade/   # after building with that base
```

## License

MIT License — see [`LICENSE`](./LICENSE).
