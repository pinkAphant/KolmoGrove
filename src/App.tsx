import { useMemo } from "react";
import { Game, Hud, Radar } from "@pinkaphant/kolmo";
import { parseKolmogorovGene } from "@pinkaphant/kolmo/cars";
import { GroveHud } from "./components/GroveHud.js";
import { GroveWorld } from "./components/GroveWorld.js";
import { resolveGroveRoomId } from "./net/useGroveRoom.js";
import { createGroveWorldLayout } from "./world/groveLayout.js";

function readGeneParam(): number | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("gene");
  return raw ? parseKolmogorovGene(raw) : null;
}

export default function App() {
  const room = useMemo(() => resolveGroveRoomId(), []);
  const evolvedGene = useMemo(() => readGeneParam(), []);
  const layout = useMemo(() => createGroveWorldLayout(73), []);

  return (
    <>
      <Game skybox="day">
        <GroveWorld room={room} evolvedGene={evolvedGene} layout={layout} />
        <Hud actorId="pilot" />
      </Game>
      <Radar spec={layout.radarSpec} />
      <GroveHud room={room} evolvedGene={evolvedGene} />
    </>
  );
}
