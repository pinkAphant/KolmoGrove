import { useMemo } from "react";
import { Game, Hud } from "@pinkaphant/kolmo";
import { GroveHud } from "./components/GroveHud.js";
import { GroveWorld } from "./components/GroveWorld.js";
import { resolveGroveRoomId } from "./net/useGroveRoom.js";

export default function App() {
  const room = useMemo(() => resolveGroveRoomId(), []);

  return (
    <>
      <Game skybox="day">
        <GroveWorld room={room} />
        <Hud actorId="pilot" />
      </Game>
      <GroveHud room={room} />
    </>
  );
}
