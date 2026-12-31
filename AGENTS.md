# Fleetboard

A wall display for T3 Code machines: a small Node hub (`src/`) and one page (`public/`),
with themes in `themes/`. No runtime dependencies; Node 24 runs the TypeScript directly.

- **Check your work:** `npm run check` and `npm test`; `npm run build` compiles what gets
  published. Agents on the owner's machine don't run these there but send them to the build
  server: `forge-bs run --on linux -- 'npm ci && npm run check && npm test && npm run build'`.
  Everyone else runs the plain npm commands.
- **TV apps** (`apps/`, build steps in [apps/README.md](apps/README.md)): the build server
  can't build them yet. It lacks Android SDK Platform 36, the Tizen CLI and `zip`. Agents on
  the owner's machine say so in their report and don't build them there.
- **Run it:** `npm start`, then open the address it prints. `/?demo` needs no machines.
- **Themes:** read [themes/README.md](themes/README.md) before making or changing one. A
  theme lives in its own folder and touches nothing outside it. Look at it with
  `npm run shot -- <theme>`, which writes screenshots of every layout to `fleetboard-shots/`.
- **The page is shared by every theme.** `public/wall.css` holds layout only, never a colour
  or a font. Change `public/` only when every theme should change.
- **Tokens are secrets.** `~/.fleetboard/machines.json` and `data/` hold read tokens. Never
  print, copy or commit them.
- Do not commit unless asked.
