import { useCallback, useEffect, useRef, useState } from "react";
import { effect } from "@preact/signals-core";
import {
  onlineCountSignal,
  roomIdSignal,
  roomStatusSignal,
} from "../net/useGroveRoom.js";
import { MAX_GROVE_PLAYERS } from "../../worker/protocol.js";
import { formatKolmogorovGene } from "@pinkaphant/kolmo/cars";
import { groveAudio } from "../audio/groveAudio.js";
import {
  activeDialogueSignal,
  activeSlotSignal,
  audioMutedSignal,
  pickupDamageStepsSignal,
  promptTextSignal,
  salvageCountSignal,
  type HotbarSlot,
} from "../state/groveSignals.js";

const HOTBAR_ITEMS: ReadonlyArray<{ slot: HotbarSlot; label: string }> = [
  { slot: 1, label: "Toolgun" },
  { slot: 2, label: "Crowbar" },
  { slot: 3, label: "Saber" },
  { slot: 4, label: "Knucks" },
];

export const KOLMO_HUB_URL = "https://kolmo.optimuspi.workers.dev/";
export const KHR_WORLD_URL = "https://khr-world.optimuspi.workers.dev/";
export const GARAGE_EVOLUTION_URL = "https://khr-garage.optimuspi.workers.dev/?mode=evolve";

export interface GroveHudProps {
  readonly room?: string;
  readonly evolvedGene?: number | null;
}

export function GroveHud({ room, evolvedGene = null }: GroveHudProps) {
  const activeRoomId = room ?? roomIdSignal.value;
  const onlineRef = useRef<HTMLSpanElement>(null);
  const statusDotRef = useRef<HTMLSpanElement>(null);
  const salvageRef = useRef<HTMLSpanElement>(null);
  const hullRef = useRef<HTMLSpanElement>(null);
  const promptRef = useRef<HTMLDivElement>(null);
  const muteBtnRef = useRef<HTMLButtonElement>(null);
  const dialogueBoxRef = useRef<HTMLDivElement>(null);
  const dialogueSpeakerRef = useRef<HTMLSpanElement>(null);
  const dialogueLineRef = useRef<HTMLSpanElement>(null);
  const slotRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dispose = effect(() => {
      const online = onlineCountSignal.value;
      const status = roomStatusSignal.value;
      const slot = activeSlotSignal.value;
      const salvage = salvageCountSignal.value;
      const dmgSteps = pickupDamageStepsSignal.value;
      const prompt = promptTextSignal.value;
      const dialogue = activeDialogueSignal.value;
      const muted = audioMutedSignal.value;

      if (onlineRef.current) {
        onlineRef.current.textContent = `${online}/${MAX_GROVE_PLAYERS}`;
      }
      if (statusDotRef.current) {
        statusDotRef.current.style.background =
          status === "connected"
            ? "var(--grove-good)"
            : status === "connecting"
              ? "var(--grove-warn)"
              : "var(--grove-muted)";
      }
      if (salvageRef.current) {
        salvageRef.current.textContent = `Salvage ${salvage}`;
      }
      if (hullRef.current) {
        hullRef.current.textContent = dmgSteps === 0 ? "Hull OK" : `Dents ${dmgSteps}`;
        hullRef.current.style.color = dmgSteps === 0 ? "var(--grove-good)" : "var(--grove-warn)";
      }
      if (promptRef.current) {
        promptRef.current.style.display = prompt ? "inline-flex" : "none";
        promptRef.current.textContent = prompt;
      }
      if (dialogueBoxRef.current) {
        dialogueBoxRef.current.style.display = dialogue ? "inline-flex" : "none";
      }
      if (dialogue && dialogueSpeakerRef.current && dialogueLineRef.current) {
        dialogueSpeakerRef.current.textContent = dialogue.speaker;
        dialogueLineRef.current.textContent = dialogue.line;
      }
      if (muteBtnRef.current) {
        muteBtnRef.current.textContent = muted ? "Muted" : "Audio";
      }
      for (let i = 0; i < HOTBAR_ITEMS.length; i++) {
        const el = slotRefs.current[i];
        if (!el) continue;
        el.classList.toggle("active", HOTBAR_ITEMS[i]!.slot === slot);
      }
    });
    return dispose;
  }, []);

  const copyInviteLink = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("room", roomIdSignal.value || activeRoomId);
    void navigator.clipboard?.writeText(url.toString());
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }, [activeRoomId]);

  return (
    <div className="grove-hud">
      <div className="grove-top-center">
        <div className="grove-bar">
          <span
            ref={statusDotRef}
            style={{ width: 6, height: 6, display: "inline-block" }}
          />
          <span ref={onlineRef}>1/{MAX_GROVE_PLAYERS}</span>
          <span style={{ opacity: 0.35 }}>|</span>
          <span ref={salvageRef}>Salvage 0</span>
          <span style={{ opacity: 0.35 }}>|</span>
          <span ref={hullRef}>Hull OK</span>
          {evolvedGene != null ? (
            <>
              <span style={{ opacity: 0.35 }}>|</span>
              <span style={{ color: "var(--grove-good)" }}>{formatKolmogorovGene(evolvedGene)}</span>
            </>
          ) : null}
        </div>
        <button type="button" className="grove-btn" onClick={copyInviteLink}>
          {copied ? "Copied" : "Invite"}
        </button>
        <a href={KOLMO_HUB_URL} target="_blank" rel="noreferrer" className="grove-btn">
          Hub ↗
        </a>
        <button
          ref={muteBtnRef}
          type="button"
          className="grove-btn"
          onClick={() => groveAudio.toggleMuted()}
        >
          Audio
        </button>
      </div>

      <div className="grove-bottom-center">
        <div ref={dialogueBoxRef} className="grove-bar" style={{ display: "none", maxWidth: 460 }}>
          <strong ref={dialogueSpeakerRef} style={{ color: "var(--grove-accent)" }} />
          <span ref={dialogueLineRef} />
        </div>

        <div ref={promptRef} className="grove-bar" style={{ display: "none", color: "var(--grove-accent)" }} />

        <div className="grove-hotbar">
          {HOTBAR_ITEMS.map((item, idx) => (
            <button
              key={item.slot}
              ref={(el) => {
                slotRefs.current[idx] = el;
              }}
              type="button"
              className={`grove-slot${item.slot === 1 ? " active" : ""}`}
              onClick={() => {
                activeSlotSignal.value = item.slot;
              }}
            >
              <span style={{ opacity: 0.55 }}>{item.slot}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
