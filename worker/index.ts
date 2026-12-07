import type { DurableObjectNamespace, Fetcher } from "@cloudflare/workers-types";
import { routePartykitRequest, Server, type Connection } from "partyserver";
import type { VehicleDamageWords } from "@khr3/core";
import {
    GroveRoomArbiter,
    MAX_GROVE_PLAYERS,
    decodePlayerPose,
    encodePlayerPose,
    type GroveClientMessage,
    type GroveServerMessage,
    type RoomPlayerSummary,
    type SalvagedPartRecord,
} from "./protocol.ts";

export interface Env {
    readonly GROVE_ROOM: DurableObjectNamespace<GroveRoom>;
    readonly ASSETS: Fetcher;
}

interface ConnectionMeta {
    readonly slot: number;
}

export class GroveRoom extends Server<Env> {
    static options = { hibernate: true };

    private readonly arbiter = new GroveRoomArbiter(MAX_GROVE_PLAYERS);
    private readonly poseScratch = new Uint8Array(32);

    onStart(): void {
        this.sql`
            CREATE TABLE IF NOT EXISTS vehicle_damage (
                vehicle_id TEXT PRIMARY KEY,
                w0 INTEGER NOT NULL,
                w1 INTEGER NOT NULL,
                w2 INTEGER NOT NULL,
                w3 INTEGER NOT NULL,
                w4 INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
        `;
        this.sql`
            CREATE TABLE IF NOT EXISTS salvaged_parts (
                id TEXT PRIMARY KEY,
                source_vehicle_id TEXT NOT NULL,
                target_vehicle_id TEXT NOT NULL,
                part_name TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            )
        `;
        this.sql`
            CREATE TABLE IF NOT EXISTS seat_claims (
                vehicle_id TEXT PRIMARY KEY,
                owner_id TEXT NOT NULL
            )
        `;

        // Hydrate arbiter from SQLite after DO wakeup from hibernation
        const dmgRows = this.sql<{
            vehicle_id: string;
            w0: number;
            w1: number;
            w2: number;
            w3: number;
            w4: number;
        }>`SELECT vehicle_id, w0, w1, w2, w3, w4 FROM vehicle_damage`;
        for (const row of dmgRows) {
            this.arbiter.vehicleDamage.set(row.vehicle_id, {
                w0: row.w0 >>> 0,
                w1: row.w1 >>> 0,
                w2: row.w2 >>> 0,
                w3: row.w3 >>> 0,
                w4: row.w4 >>> 0,
            });
        }

        const partRows = this.sql<{
            id: string;
            source_vehicle_id: string;
            target_vehicle_id: string;
            part_name: string;
        }>`SELECT id, source_vehicle_id, target_vehicle_id, part_name FROM salvaged_parts ORDER BY updated_at ASC`;
        for (const row of partRows) {
            this.arbiter.salvagedParts.push({
                id: row.id,
                sourceVehicleId: row.source_vehicle_id,
                targetVehicleId: row.target_vehicle_id,
                partName: row.part_name,
            });
        }

        const seatRows = this.sql<{ vehicle_id: string; owner_id: string }>`SELECT vehicle_id, owner_id FROM seat_claims`;
        for (const row of seatRows) {
            this.arbiter.seats.set(row.vehicle_id, row.owner_id);
        }

        for (const conn of this.getConnections<ConnectionMeta>()) {
            const st = conn.state;
            if (st && typeof st.slot === "number") {
                this.arbiter.slots.set(conn.id, st.slot);
            }
        }
    }

    onConnect(connection: Connection<ConnectionMeta>): void {
        const joined = this.arbiter.join(connection.id);
        if (!joined.ok) {
            const errMsg: GroveServerMessage = {
                type: "error",
                code: "ROOM_FULL",
                message: `Room is full (${MAX_GROVE_PLAYERS}/${MAX_GROVE_PLAYERS})`,
            };
            connection.send(JSON.stringify(errMsg));
            connection.close(1008, "Room full");
            return;
        }

        connection.setState({ slot: joined.slot });

        const players: RoomPlayerSummary[] = [];
        for (const [id, slot] of this.arbiter.slots.entries()) {
            players.push({ id, slot });
        }
        const seats: Record<string, string> = {};
        for (const [vehId, ownerId] of this.arbiter.seats.entries()) {
            seats[vehId] = ownerId;
        }
        const vehicleDamage: Record<string, VehicleDamageWords> = {};
        for (const [vehId, words] of this.arbiter.vehicleDamage.entries()) {
            vehicleDamage[vehId] = words;
        }

        const snapshot: GroveServerMessage = {
            type: "room_snapshot",
            selfId: connection.id,
            selfSlot: joined.slot,
            maxPlayers: MAX_GROVE_PLAYERS,
            onlineCount: this.arbiter.slots.size,
            players,
            seats,
            vehicleDamage,
            salvagedParts: this.arbiter.salvagedParts,
        };
        connection.send(JSON.stringify(snapshot));

        const joinedNotice: GroveServerMessage = {
            type: "player_joined",
            id: connection.id,
            slot: joined.slot,
            onlineCount: this.arbiter.slots.size,
        };
        this.broadcast(JSON.stringify(joinedNotice), [connection.id]);
    }

    onMessage(connection: Connection<ConnectionMeta>, message: string | ArrayBuffer | ArrayBufferView): void {
        if (typeof message !== "string") {
            const pose = decodePlayerPose(message);
            if (!pose) return;
            const slot = connection.state?.slot ?? this.arbiter.slots.get(connection.id) ?? 0;
            const stamped = encodePlayerPose({ ...pose, playerSlot: slot }, this.poseScratch);
            this.broadcast(stamped, [connection.id]);
            return;
        }

        let parsed: GroveClientMessage | null = null;
        try {
            parsed = JSON.parse(message) as GroveClientMessage;
        } catch {
            return;
        }
        if (!parsed || typeof parsed !== "object") return;

        if (parsed.type === "seat_claim") {
            const res = this.arbiter.claimSeat(connection.id, parsed.vehicleId);
            if (res.accepted) {
                this.sql`INSERT OR REPLACE INTO seat_claims (vehicle_id, owner_id) VALUES (${parsed.vehicleId}, ${connection.id})`;
                const msg: GroveServerMessage = {
                    type: "seat_state",
                    vehicleId: parsed.vehicleId,
                    ownerId: res.ownerId,
                    accepted: true,
                    requesterId: connection.id,
                };
                this.broadcast(JSON.stringify(msg));
            } else {
                const msg: GroveServerMessage = {
                    type: "seat_state",
                    vehicleId: parsed.vehicleId,
                    ownerId: res.ownerId,
                    accepted: false,
                    requesterId: connection.id,
                };
                connection.send(JSON.stringify(msg));
            }
            return;
        }

        if (parsed.type === "seat_release") {
            if (this.arbiter.releaseSeat(connection.id, parsed.vehicleId)) {
                this.sql`DELETE FROM seat_claims WHERE vehicle_id = ${parsed.vehicleId} AND owner_id = ${connection.id}`;
                const msg: GroveServerMessage = {
                    type: "seat_state",
                    vehicleId: parsed.vehicleId,
                    ownerId: null,
                };
                this.broadcast(JSON.stringify(msg));
            }
            return;
        }

        if (parsed.type === "vehicle_damage") {
            const words: VehicleDamageWords = {
                w0: parsed.words.w0 >>> 0,
                w1: parsed.words.w1 >>> 0,
                w2: parsed.words.w2 >>> 0,
                w3: parsed.words.w3 >>> 0,
                w4: parsed.words.w4 >>> 0,
            };
            this.arbiter.vehicleDamage.set(parsed.vehicleId, words);
            this.sql`
                INSERT OR REPLACE INTO vehicle_damage (vehicle_id, w0, w1, w2, w3, w4, updated_at)
                VALUES (${parsed.vehicleId}, ${words.w0}, ${words.w1}, ${words.w2}, ${words.w3}, ${words.w4}, ${Date.now()})
            `;
            const msg: GroveServerMessage = {
                type: "vehicle_damage",
                vehicleId: parsed.vehicleId,
                words,
            };
            this.broadcast(JSON.stringify(msg), [connection.id]);
            return;
        }

        if (parsed.type === "part_transfer") {
            const partId = `${parsed.sourceVehicleId}:${parsed.partName}:${Date.now()}`;
            const rec: SalvagedPartRecord = {
                id: partId,
                sourceVehicleId: parsed.sourceVehicleId,
                targetVehicleId: parsed.targetVehicleId,
                partName: parsed.partName,
            };
            this.arbiter.salvagedParts.push(rec);
            this.sql`
                INSERT OR REPLACE INTO salvaged_parts (id, source_vehicle_id, target_vehicle_id, part_name, updated_at)
                VALUES (${partId}, ${parsed.sourceVehicleId}, ${parsed.targetVehicleId}, ${parsed.partName}, ${Date.now()})
            `;
            const msg: GroveServerMessage = {
                type: "part_transfer",
                ...rec,
                repairedZone: parsed.repairedZone,
            };
            this.broadcast(JSON.stringify(msg), [connection.id]);
            return;
        }

        if (parsed.type === "decal_hit") {
            const msg: GroveServerMessage = {
                type: "decal_hit",
                targetId: parsed.targetId,
                point: parsed.point,
                normal: parsed.normal,
                sizeM: parsed.sizeM,
                senderId: connection.id,
            };
            this.broadcast(JSON.stringify(msg), [connection.id]);
            return;
        }

        if (parsed.type === "glass_hit") {
            const msg: GroveServerMessage = {
                type: "glass_hit",
                targetId: parsed.targetId,
                paneIdx: parsed.paneIdx,
                energyJoules: parsed.energyJoules,
                uv2: parsed.uv2,
                senderId: connection.id,
            };
            this.broadcast(JSON.stringify(msg), [connection.id]);
        }
    }

    onClose(connection: Connection<ConnectionMeta>): void {
        const { slot, releasedVehicles } = this.arbiter.leave(connection.id);
        for (const vehId of releasedVehicles) {
            this.sql`DELETE FROM seat_claims WHERE vehicle_id = ${vehId} AND owner_id = ${connection.id}`;
            const seatMsg: GroveServerMessage = {
                type: "seat_state",
                vehicleId: vehId,
                ownerId: null,
            };
            this.broadcast(JSON.stringify(seatMsg));
        }

        if (slot !== null) {
            const leftMsg: GroveServerMessage = {
                type: "player_left",
                id: connection.id,
                slot,
                onlineCount: this.arbiter.slots.size,
            };
            this.broadcast(JSON.stringify(leftMsg));
        }
    }
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const url = new URL(request.url);
        if (url.pathname === "/api/health") {
            return Response.json({
                ok: true,
                app: "KolmoGrove",
                engine: "@pinkaphant/kolmo@0.24.0",
                maxPlayers: MAX_GROVE_PLAYERS,
            });
        }
        if (url.pathname.startsWith("/parties/")) {
            const partyResponse = await routePartykitRequest(request, env);
            if (partyResponse) return partyResponse;
            return new Response("Party not found", { status: 404 });
        }
        return (await env.ASSETS.fetch(request as never)) as unknown as Response;
    },
};
