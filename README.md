# KolmoGrove

1–18 player `@pinkaphant/kolmo@0.24.0` town vertical slice deployed on Cloudflare Workers + `PartyServer` (`hibernate: true`) + Durable Object SQLite.

## Stack & Features
- **Engine (`@pinkaphant/kolmo@0.24.0`):** `<Game>`, `<Terrain>`, `<Settlement>`, `<Water>`, `<Actor>`, `<Vehicle>`, `<Toolgun>`, `<Hud actorId="pilot" />`.
- **Vehicles & 20-Byte Damage:** `grove_pickup.glb` (drivable `CLICK-CLACK` doors + repairable hull) and `grove_sedan.glb` (`rollDeterministicJunkWreck(42069)` salvageable wreck) using `VehicleDamageTrait` + `DamageDirty` + `DecalRingMesh`.
- **Hotbar (`1`–`4`):** `[1] Toolgun` (BVH bullet decals + 2-stage Voronoi glass shatter), `[2] Salvage Crowbar`, `[3] Bright Saber`, `[4] Fight Knucks`.
- **Town & NPCs:** `@khr3/c12@0.4.1` town square with hinged doors and 3 rigged 73-bone villagers (`Teala_Rigged.glb`, `TurnipWizard_Rigged.glb`, `ScrapBlacksmith_Rigged.glb`).
- **Multiplayer (`PartyServer` + DO SQLite):** `32-byte` binary player pose stream, `20-byte` `VehicleDamageWords` sync, server-authoritative `seat_claim` exclusivity, and persistent vehicle damage / salvaged part transfers across hibernation.

## Controls
| Input | Action |
| --- | --- |
| `W A S D` / `Space` / `Shift` | Move / Jump / Sprint |
| `1`–`4` or Scroll Wheel | Switch Toolgun / Crowbar / Bright Saber / Fight Knucks |
| `LMB` / `RMB` | Primary / Heavy Swing or Toolgun Fire |
| `E` | Enter/Exit Vehicle or Talk to Villager |
| `F` | Salvage Wreck / Repair Pickup |
| `V` | Toggle FPS / TPS Camera |
| `N` | Cycle Skybox (`day` / `dusk` / `night`) |
| `Tab` | Open `<ToolgunStudio>` Asset Gate |

## Commands
```bash
npm run dev        # Vite client + Worker dev proxy
npm run typecheck  # tsc --noEmit && tsc -p tsconfig.worker.json --noEmit
npm test           # node --import tsx --test "test/**/*.test.ts"
npm run build      # vite build -> dist/
npm run deploy     # npm run build && npx wrangler deploy
```
