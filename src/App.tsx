import { useMemo } from "react";
import { Game, Hud } from "@pinkaphant/kolmo";
import { parseKolmogorovGene } from "@pinkaphant/kolmo/cars";
import { GroveHud } from "./components/GroveHud.js";
import { GroveWorld } from "./components/GroveWorld.js";
import { resolveGroveRoomId } from "./net/useGroveRoom.js";

function readGeneParam(): number | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("gene");
  return raw ? parseKolmogorovGene(raw) : null;
}

export default function App() {
  const room = useMemo(() => resolveGroveRoomId(), []);
  const evolvedGene = useMemo(() => readGeneParam(), []);

  return (
    <>
      <Game skybox="day">
        <GroveWorld room={room} evolvedGene={evolvedGene} />
        <Hud actorId="pilot" />
      </Game>
      <GroveHud room={room} evolvedGene={evolvedGene} />
    </>
  );
}
