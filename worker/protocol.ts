import {
    VEHICLE_DAMAGE_BYTE_LENGTH,
    packVehicleDamageBytes,
    unpackVehicleDamageBytes,
    type VehicleDamageWords,
} from "@khr3/core";

export const MAX_GROVE_PLAYERS = 18;
export const PLAYER_POSE_BYTES = 32;
export const VEHICLE_DAMAGE_BYTES = VEHICLE_DAMAGE_BYTE_LENGTH; // 20 bytes

export const POSE_MODE_FOOT = 0;
export const POSE_MODE_VEHICLE = 1;

export interface PlayerPoseFrame {
    readonly playerSlot: number;
    readonly mode: number;
    readonly weaponIdx: number;
    readonly flags: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yaw: number;
    readonly pitch: number;
    readonly swingPhase: number;
    readonly speedMps: number;
}

/**
 * Encodes a 32-byte little-endian binary player pose frame:
 * `[0]: playerSlot (u8), [1]: mode (u8), [2]: weaponIdx (u8), [3]: flags (u8),`
 * `[4..28]: x, y, z, yaw, pitch, swingPhase, speedMps (7 x f32)`.
 */
export function encodePlayerPose(
    frame: PlayerPoseFrame,
    out: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(PLAYER_POSE_BYTES)),
): Uint8Array<ArrayBuffer> {
    const view = new DataView(out.buffer, out.byteOffset, PLAYER_POSE_BYTES);
    view.setUint8(0, frame.playerSlot & 0xff);
    view.setUint8(1, frame.mode & 0xff);
    view.setUint8(2, frame.weaponIdx & 0xff);
    view.setUint8(3, frame.flags & 0xff);
    view.setFloat32(4, frame.x, true);
    view.setFloat32(8, frame.y, true);
    view.setFloat32(12, frame.z, true);
    view.setFloat32(16, frame.yaw, true);
    view.setFloat32(20, frame.pitch, true);
    view.setFloat32(24, frame.swingPhase, true);
    view.setFloat32(28, frame.speedMps, true);
    return out;
}

/** Decodes a 32-byte little-endian binary player pose frame (`null` if shorter than 32 bytes). */
export function decodePlayerPose(bytes: ArrayBuffer | ArrayBufferView): PlayerPoseFrame | null {
    const view =
        bytes instanceof ArrayBuffer
            ? new DataView(bytes)
            : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.byteLength < PLAYER_POSE_BYTES) return null;
    return {
        playerSlot: view.getUint8(0),
        mode: view.getUint8(1),
        weaponIdx: view.getUint8(2),
        flags: view.getUint8(3),
        x: view.getFloat32(4, true),
        y: view.getFloat32(8, true),
        z: view.getFloat32(12, true),
        yaw: view.getFloat32(16, true),
        pitch: view.getFloat32(20, true),
        swingPhase: view.getFloat32(24, true),
        speedMps: view.getFloat32(28, true),
    };
}

/** Packs 20-byte `VehicleDamageWords` (`w0..w4`) into a binary `Uint8Array(20)`. */
export function encodeVehicleDamageFrame(words: VehicleDamageWords, out?: Uint8Array): Uint8Array {
    const packed = packVehicleDamageBytes(words);
    if (out) {
        out.set(packed.subarray(0, VEHICLE_DAMAGE_BYTES));
        return out;
    }
    return packed;
}

/** Unpacks a 20-byte binary `VehicleDamageWords` frame (`null` if shorter than 20 bytes). */
export function decodeVehicleDamageFrame(bytes: ArrayBuffer | ArrayBufferView): VehicleDamageWords | null {
    const u8 =
        bytes instanceof ArrayBuffer
            ? new Uint8Array(bytes)
            : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (u8.byteLength < VEHICLE_DAMAGE_BYTES) return null;
    return unpackVehicleDamageBytes(u8);
}

export interface RoomPlayerSummary {
    readonly id: string;
    readonly slot: number;
}

export interface SalvagedPartRecord {
    readonly id: string;
    readonly sourceVehicleId: string;
    readonly targetVehicleId: string;
    readonly partName: string;
}

export type GroveClientMessage =
    | { readonly type: "seat_claim"; readonly vehicleId: string }
    | { readonly type: "seat_release"; readonly vehicleId: string }
    | { readonly type: "vehicle_damage"; readonly vehicleId: string; readonly words: VehicleDamageWords }
    | {
          readonly type: "part_transfer";
          readonly sourceVehicleId: string;
          readonly targetVehicleId: string;
          readonly partName: string;
          readonly repairedZone?: number;
      }
    | {
          readonly type: "decal_hit";
          readonly targetId: string;
          readonly point: readonly [number, number, number];
          readonly normal: readonly [number, number, number];
          readonly sizeM?: number;
      }
    | {
          readonly type: "glass_hit";
          readonly targetId: string;
          readonly paneIdx: number;
          readonly energyJoules: number;
          readonly uv2?: readonly [number, number];
      };

export type GroveServerMessage =
    | {
          readonly type: "room_snapshot";
          readonly selfId: string;
          readonly selfSlot: number;
          readonly maxPlayers: number;
          readonly onlineCount: number;
          readonly players: readonly RoomPlayerSummary[];
          readonly seats: Readonly<Record<string, string>>;
          readonly vehicleDamage: Readonly<Record<string, VehicleDamageWords>>;
          readonly salvagedParts: readonly SalvagedPartRecord[];
      }
    | { readonly type: "player_joined"; readonly id: string; readonly slot: number; readonly onlineCount: number }
    | { readonly type: "player_left"; readonly id: string; readonly slot: number; readonly onlineCount: number }
    | {
          readonly type: "seat_state";
          readonly vehicleId: string;
          readonly ownerId: string | null;
          readonly accepted?: boolean;
          readonly requesterId?: string;
      }
    | { readonly type: "vehicle_damage"; readonly vehicleId: string; readonly words: VehicleDamageWords }
    | {
          readonly type: "part_transfer";
          readonly id: string;
          readonly sourceVehicleId: string;
          readonly targetVehicleId: string;
          readonly partName: string;
          readonly repairedZone?: number;
      }
    | {
          readonly type: "decal_hit";
          readonly targetId: string;
          readonly point: readonly [number, number, number];
          readonly normal: readonly [number, number, number];
          readonly sizeM?: number;
          readonly senderId: string;
      }
    | {
          readonly type: "glass_hit";
          readonly targetId: string;
          readonly paneIdx: number;
          readonly energyJoules: number;
          readonly uv2?: readonly [number, number];
          readonly senderId: string;
      }
    | { readonly type: "error"; readonly code: string; readonly message: string };

/**
 * Pure authoritative room arbiter for player slots (`0..17`), seat exclusivity, and damage/part state.
 * Shared by `GroveRoom` DO and Node unit tests (zero `cloudflare:workers` dependency).
 */
export class GroveRoomArbiter {
    readonly maxPlayers: number;
    readonly slots = new Map<string, number>();
    readonly seats = new Map<string, string>();
    readonly vehicleDamage = new Map<string, VehicleDamageWords>();
    readonly salvagedParts: SalvagedPartRecord[] = [];

    constructor(maxPlayers = MAX_GROVE_PLAYERS) {
        this.maxPlayers = maxPlayers;
    }

    join(playerId: string): { ok: true; slot: number } | { ok: false; code: "ROOM_FULL" } {
        const existing = this.slots.get(playerId);
        if (existing !== undefined) return { ok: true, slot: existing };
        if (this.slots.size >= this.maxPlayers) {
            return { ok: false, code: "ROOM_FULL" };
        }
        const used = new Set(this.slots.values());
        let freeSlot = 0;
        while (used.has(freeSlot) && freeSlot < this.maxPlayers) freeSlot++;
        this.slots.set(playerId, freeSlot);
        return { ok: true, slot: freeSlot };
    }

    leave(playerId: string): { slot: number | null; releasedVehicles: string[] } {
        const slot = this.slots.get(playerId) ?? null;
        this.slots.delete(playerId);
        const releasedVehicles: string[] = [];
        for (const [vehicleId, ownerId] of this.seats.entries()) {
            if (ownerId === playerId) {
                this.seats.delete(vehicleId);
                releasedVehicles.push(vehicleId);
            }
        }
        return { slot, releasedVehicles };
    }

    claimSeat(playerId: string, vehicleId: string): { accepted: boolean; ownerId: string } {
        const currentOwner = this.seats.get(vehicleId);
        if (!currentOwner || currentOwner === playerId) {
            this.seats.set(vehicleId, playerId);
            return { accepted: true, ownerId: playerId };
        }
        return { accepted: false, ownerId: currentOwner };
    }

    releaseSeat(playerId: string, vehicleId: string): boolean {
        if (this.seats.get(vehicleId) !== playerId) return false;
        this.seats.delete(vehicleId);
        return true;
    }
}
