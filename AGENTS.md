# KolmoGrove — Agent Contract (`@pinkaphant/kolmo@0.24.0`)

## Architecture & Invariants
- **`[1, 1, 1]` SI Metres (`+Y` up, `+Z` forward):** All physics roots (`<Actor>`, `<Vehicle>`, `<Prop>`, `<Terrain>`, `<Settlement>`) run at unit `[1, 1, 1]` scale under `<Physics timeStep="vary">`.
- **Frame Loop:** Step all Rapier velocity/impulse/damage-flush/interpolation work inside `useFrame` reading `world.timestep`, drive HUD state with `@preact/signals-core`, project decals with `DecalRingMesh`, and render crisp clear-air skies.
- **Multiplayer (`worker/index.ts` + `src/net/useGroveRoom.ts`):** `GroveRoom` extends `partyserver` `Server` (`static options = { hibernate: true }`) with DO SQLite persistence for `vehicle_damage` and `salvaged_parts`, `MAX_GROVE_PLAYERS = 18`, `32-byte` binary pose frames, `20-byte` `VehicleDamageWords` sync, and server-authoritative `seat_claim`.
- **Verification:** Run `npm run typecheck && npm test && npm run build` before `npm run deploy`.
