import { useCallback, useEffect, useRef } from "react";
import { PartySocket } from "partysocket";
import { batch, signal } from "@preact/signals-core";
import type { VehicleDamageWords } from "@khr3/core";
import {
    MAX_GROVE_PLAYERS,
    PLAYER_POSE_BYTES,
    decodePlayerPose,
    encodePlayerPose,
    type GroveClientMessage,
    type GroveServerMessage,
    type PlayerPoseFrame,
} from "../../worker/protocol.ts";

export type GroveRoomStatus = "connecting" | "connected" | "offline";

export interface RemotePlayerState {
    readonly slot: number;
    readonly id: string;
    mode: number;
    weaponIdx: number;
    flags: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    swingPhase: number;
    speedMps: number;
    lastSeenMs: number;
}

export interface UseGroveRoomOptions {
    readonly roomId?: string;
    readonly onRoomSnapshot?: (msg: Extract<GroveServerMessage, { type: "room_snapshot" }>) => void;
    readonly onSeatState?: (msg: Extract<GroveServerMessage, { type: "seat_state" }>) => void;
    readonly onVehicleDamage?: (msg: Extract<GroveServerMessage, { type: "vehicle_damage" }>) => void;
    readonly onPartTransfer?: (msg: Extract<GroveServerMessage, { type: "part_transfer" }>) => void;
    readonly onDecalHit?: (msg: Extract<GroveServerMessage, { type: "decal_hit" }>) => void;
    readonly onGlassHit?: (msg: Extract<GroveServerMessage, { type: "glass_hit" }>) => void;
}

export interface GroveRoomHandle {
    readonly roomId: string;
    readonly maxPlayers: number;
    readonly remotePlayersRef: React.MutableRefObject<Map<string, RemotePlayerState>>;
    readonly sendPose: (frame: Omit<PlayerPoseFrame, "playerSlot">) => void;
    readonly claimSeat: (vehicleId: string) => void;
    readonly releaseSeat: (vehicleId: string) => void;
    readonly sendVehicleDamage: (vehicleId: string, words: VehicleDamageWords) => void;
    readonly sendPartTransfer: (
        sourceVehicleId: string,
        targetVehicleId: string,
        partName: string,
        repairedZone?: number,
    ) => void;
    readonly sendDecalHit: (
        targetId: string,
        point: readonly [number, number, number],
        normal: readonly [number, number, number],
        sizeM?: number,
    ) => void;
    readonly sendGlassHit: (
        targetId: string,
        paneIdx: number,
        energyJoules: number,
        uv2?: readonly [number, number],
    ) => void;
}

export const roomStatusSignal = signal<GroveRoomStatus>("offline");
export const onlineCountSignal = signal<number>(1);
export const roomIdSignal = signal<string>("main-grove");
export const selfIdSignal = signal<string>("local");
export const selfSlotSignal = signal<number>(0);
export const seatOwnersSignal = signal<Record<string, string>>({});

export function resolveGroveRoomId(): string {
    if (typeof window === "undefined") return "main-grove";
    const param = new URLSearchParams(window.location.search).get("room")?.trim();
    return param && param.length > 0 ? param.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "main-grove" : "main-grove";
}

export function useGroveRoom(options: UseGroveRoomOptions = {}): GroveRoomHandle {
    const resolvedRoomId = options.roomId ?? resolveGroveRoomId();
    const socketRef = useRef<PartySocket | null>(null);
    const remotePlayersRef = useRef<Map<string, RemotePlayerState>>(new Map());
    const slotToIdRef = useRef<Map<number, string>>(new Map());
    const poseBufRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(new ArrayBuffer(PLAYER_POSE_BYTES)));
    const callbacksRef = useRef(options);
    callbacksRef.current = options;

    useEffect(() => {
        roomIdSignal.value = resolvedRoomId;
        if (typeof window === "undefined") return;

        roomStatusSignal.value = "connecting";
        const socket = new PartySocket({
            host: window.location.host,
            party: "grove-room",
            room: resolvedRoomId,
        });
        socket.binaryType = "arraybuffer";
        socketRef.current = socket;

        const onOpen = (): void => {
            roomStatusSignal.value = "connected";
        };

        const onClose = (): void => {
            batch(() => {
                roomStatusSignal.value = "offline";
                onlineCountSignal.value = 1;
            });
        };

        const onMessage = (ev: MessageEvent): void => {
            if (ev.data instanceof ArrayBuffer) {
                const pose = decodePlayerPose(ev.data);
                if (!pose) return;
                const peerId = slotToIdRef.current.get(pose.playerSlot) ?? `slot-${pose.playerSlot}`;
                if (peerId === selfIdSignal.value) return;
                const map = remotePlayersRef.current;
                const existing = map.get(peerId);
                const now = performance.now();
                if (existing) {
                    existing.mode = pose.mode;
                    existing.weaponIdx = pose.weaponIdx;
                    existing.flags = pose.flags;
                    existing.x = pose.x;
                    existing.y = pose.y;
                    existing.z = pose.z;
                    existing.yaw = pose.yaw;
                    existing.pitch = pose.pitch;
                    existing.swingPhase = pose.swingPhase;
                    existing.speedMps = pose.speedMps;
                    existing.lastSeenMs = now;
                } else {
                    map.set(peerId, {
                        slot: pose.playerSlot,
                        id: peerId,
                        mode: pose.mode,
                        weaponIdx: pose.weaponIdx,
                        flags: pose.flags,
                        x: pose.x,
                        y: pose.y,
                        z: pose.z,
                        yaw: pose.yaw,
                        pitch: pose.pitch,
                        swingPhase: pose.swingPhase,
                        speedMps: pose.speedMps,
                        lastSeenMs: now,
                    });
                }
                return;
            }

            if (typeof ev.data !== "string") return;
            let msg: GroveServerMessage;
            try {
                msg = JSON.parse(ev.data) as GroveServerMessage;
            } catch {
                return;
            }

            if (msg.type === "room_snapshot") {
                slotToIdRef.current.clear();
                for (const p of msg.players) {
                    slotToIdRef.current.set(p.slot, p.id);
                }
                for (const key of Array.from(remotePlayersRef.current.keys())) {
                    if (!msg.players.some((p) => p.id === key)) {
                        remotePlayersRef.current.delete(key);
                    }
                }
                batch(() => {
                    selfIdSignal.value = msg.selfId;
                    selfSlotSignal.value = msg.selfSlot;
                    onlineCountSignal.value = Math.max(1, msg.onlineCount);
                    seatOwnersSignal.value = { ...msg.seats };
                    roomStatusSignal.value = "connected";
                });
                callbacksRef.current.onRoomSnapshot?.(msg);
                return;
            }

            if (msg.type === "player_joined") {
                slotToIdRef.current.set(msg.slot, msg.id);
                onlineCountSignal.value = Math.max(1, msg.onlineCount);
                return;
            }

            if (msg.type === "player_left") {
                slotToIdRef.current.delete(msg.slot);
                remotePlayersRef.current.delete(msg.id);
                onlineCountSignal.value = Math.max(1, msg.onlineCount);
                return;
            }

            if (msg.type === "seat_state") {
                const next = { ...seatOwnersSignal.value };
                if (msg.ownerId) {
                    next[msg.vehicleId] = msg.ownerId;
                } else {
                    delete next[msg.vehicleId];
                }
                seatOwnersSignal.value = next;
                callbacksRef.current.onSeatState?.(msg);
                return;
            }

            if (msg.type === "vehicle_damage") {
                callbacksRef.current.onVehicleDamage?.(msg);
                return;
            }

            if (msg.type === "part_transfer") {
                callbacksRef.current.onPartTransfer?.(msg);
                return;
            }

            if (msg.type === "decal_hit") {
                callbacksRef.current.onDecalHit?.(msg);
                return;
            }

            if (msg.type === "glass_hit") {
                callbacksRef.current.onGlassHit?.(msg);
            }
        };

        socket.addEventListener("open", onOpen);
        socket.addEventListener("close", onClose);
        socket.addEventListener("message", onMessage);

        return () => {
            socket.removeEventListener("open", onOpen);
            socket.removeEventListener("close", onClose);
            socket.removeEventListener("message", onMessage);
            socket.close();
            socketRef.current = null;
            remotePlayersRef.current.clear();
            slotToIdRef.current.clear();
        };
    }, [resolvedRoomId]);

    const sendJson = useCallback((msg: GroveClientMessage) => {
        const s = socketRef.current;
        if (!s || s.readyState !== WebSocket.OPEN) return;
        s.send(JSON.stringify(msg));
    }, []);

    const sendPose = useCallback((frame: Omit<PlayerPoseFrame, "playerSlot">) => {
        const s = socketRef.current;
        if (!s || s.readyState !== WebSocket.OPEN) return;
        const buf = encodePlayerPose(
            {
                ...frame,
                playerSlot: selfSlotSignal.value,
            },
            poseBufRef.current,
        );
        s.send(buf);
    }, []);

    const claimSeat = useCallback(
        (vehicleId: string) => {
            sendJson({ type: "seat_claim", vehicleId });
        },
        [sendJson],
    );

    const releaseSeat = useCallback(
        (vehicleId: string) => {
            sendJson({ type: "seat_release", vehicleId });
        },
        [sendJson],
    );

    const sendVehicleDamage = useCallback(
        (vehicleId: string, words: VehicleDamageWords) => {
            sendJson({ type: "vehicle_damage", vehicleId, words });
        },
        [sendJson],
    );

    const sendPartTransfer = useCallback(
        (sourceVehicleId: string, targetVehicleId: string, partName: string, repairedZone?: number) => {
            sendJson({ type: "part_transfer", sourceVehicleId, targetVehicleId, partName, repairedZone });
        },
        [sendJson],
    );

    const sendDecalHit = useCallback(
        (
            targetId: string,
            point: readonly [number, number, number],
            normal: readonly [number, number, number],
            sizeM?: number,
        ) => {
            sendJson({ type: "decal_hit", targetId, point, normal, sizeM });
        },
        [sendJson],
    );

    const sendGlassHit = useCallback(
        (targetId: string, paneIdx: number, energyJoules: number, uv2?: readonly [number, number]) => {
            sendJson({ type: "glass_hit", targetId, paneIdx, energyJoules, uv2 });
        },
        [sendJson],
    );

    return {
        roomId: resolvedRoomId,
        maxPlayers: MAX_GROVE_PLAYERS,
        remotePlayersRef,
        sendPose,
        claimSeat,
        releaseSeat,
        sendVehicleDamage,
        sendPartTransfer,
        sendDecalHit,
        sendGlassHit,
    };
}
