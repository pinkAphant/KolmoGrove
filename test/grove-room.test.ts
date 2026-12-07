import test from "node:test";
import assert from "node:assert/strict";
import {
    createPristineVehicleDamage,
    ratchetVehicleImpact,
    rollDeterministicJunkWreck,
} from "@khr3/core";
import {
    GroveRoomArbiter,
    MAX_GROVE_PLAYERS,
    PLAYER_POSE_BYTES,
    POSE_MODE_VEHICLE,
    VEHICLE_DAMAGE_BYTES,
    decodePlayerPose,
    decodeVehicleDamageFrame,
    encodePlayerPose,
    encodeVehicleDamageFrame,
} from "../worker/protocol.ts";

test("32-byte player pose binary codec round-trip", () => {
    const out = new Uint8Array(PLAYER_POSE_BYTES);
    const encoded = encodePlayerPose(
        {
            playerSlot: 11,
            mode: POSE_MODE_VEHICLE,
            weaponIdx: 2,
            flags: 5,
            x: -14.25,
            y: 2.5,
            z: 38.75,
            yaw: 1.5707964,
            pitch: -0.25,
            swingPhase: 0.75,
            speedMps: 18.5,
        },
        out,
    );
    assert.equal(encoded.byteLength, 32);
    const decoded = decodePlayerPose(encoded);
    assert.ok(decoded);
    assert.equal(decoded.playerSlot, 11);
    assert.equal(decoded.mode, POSE_MODE_VEHICLE);
    assert.equal(decoded.weaponIdx, 2);
    assert.equal(decoded.flags, 5);
    assert.ok(Math.abs(decoded.x - -14.25) < 1e-6);
    assert.ok(Math.abs(decoded.y - 2.5) < 1e-6);
    assert.ok(Math.abs(decoded.z - 38.75) < 1e-6);
    assert.ok(Math.abs(decoded.yaw - 1.5707964) < 1e-6);
    assert.ok(Math.abs(decoded.pitch - -0.25) < 1e-6);
    assert.ok(Math.abs(decoded.swingPhase - 0.75) < 1e-6);
    assert.ok(Math.abs(decoded.speedMps - 18.5) < 1e-6);

    assert.equal(decodePlayerPose(new Uint8Array(31)), null);
});

test("20-byte VehicleDamageWords binary sync round-trip", () => {
    const base = createPristineVehicleDamage(77);
    const impacted = ratchetVehicleImpact(base, [0.58, 0.08, 2.05], [0, 0, -1], 14000);
    const wreck = rollDeterministicJunkWreck(42069);

    for (const sample of [impacted, wreck]) {
        const bytes = encodeVehicleDamageFrame(sample);
        assert.equal(bytes.byteLength, VEHICLE_DAMAGE_BYTES);
        assert.equal(bytes.byteLength, 20);
        const decoded = decodeVehicleDamageFrame(bytes);
        assert.deepEqual(decoded, sample);
    }

    assert.equal(decodeVehicleDamageFrame(new Uint8Array(19)), null);
});

test("GroveRoomArbiter enforces 18-player room cap and slot recycling", () => {
    const arbiter = new GroveRoomArbiter(MAX_GROVE_PLAYERS);
    assert.equal(MAX_GROVE_PLAYERS, 18);

    const assignedSlots = new Set<number>();
    for (let i = 0; i < 18; i++) {
        const res = arbiter.join(`player-${i}`);
        assert.equal(res.ok, true);
        if (res.ok) assignedSlots.add(res.slot);
    }
    assert.equal(assignedSlots.size, 18);

    const overflow = arbiter.join("player-18");
    assert.deepEqual(overflow, { ok: false, code: "ROOM_FULL" });

    // Leaving frees slot 5 for a new player
    const left = arbiter.leave("player-5");
    assert.equal(left.slot, 5);
    const rejoin = arbiter.join("player-18");
    assert.deepEqual(rejoin, { ok: true, slot: 5 });
});

test("GroveRoomArbiter enforces same-tick 2-player seat_claim race exclusivity", () => {
    const arbiter = new GroveRoomArbiter();
    arbiter.join("p1");
    arbiter.join("p2");

    const claim1 = arbiter.claimSeat("p1", "grove-pickup");
    const claim2 = arbiter.claimSeat("p2", "grove-pickup");

    assert.deepEqual(claim1, { accepted: true, ownerId: "p1" });
    assert.deepEqual(claim2, { accepted: false, ownerId: "p1" });

    // Disconnect of p1 releases seat so p2 can claim it
    const left = arbiter.leave("p1");
    assert.deepEqual(left.releasedVehicles, ["grove-pickup"]);
    const claim2After = arbiter.claimSeat("p2", "grove-pickup");
    assert.deepEqual(claim2After, { accepted: true, ownerId: "p2" });
});
