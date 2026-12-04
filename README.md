# Coastal Racer

A 3D arcade racing game for the browser: one coastal circuit, three laps, five rivals.

Play it: https://liuzraymond.github.io/coastal-racer/

## Run it

```bash
npm install
npm run dev
```

Then open the address the command prints.

## Controls

| Key | Action |
| --- | --- |
| Up / Down | Accelerate, brake and reverse |
| Left / Right | Steer |
| Z | Drift, which fills the nitro bar |
| X | Nitro. Press again inside the marked zone for a stronger boost, or outside it to stop and keep what is left |
| C | Shockwave, when the bar is full |
| Esc | Pause |

Menus use Up, Down and Z.

## Working on it

- `npm test` runs the test suite, including full three-lap bot races on each difficulty.
- `npm run build` typechecks and builds to `dist/`.
- Every tuning number is in `src/config.ts`.
- `tools/` holds diagnostics that print lap times and race balance: `npx vitest run --config tools/vitest.diag.ts tools/balance.test.ts`.
- The design is in `racing-game-design.md` and the build plan in `racing-game-plan.md`.
