import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { effect } from "@preact/signals-core";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { ConvexHullCollider, CuboidCollider, RigidBody } from "@react-three/rapier";
import type { Entity } from "koota";
import {
    GLASS_PANE,
    createPristineVehicleDamage,
    disposeKhrBundle,
    getGlassPaneState,
    getZoneCrushStep,
    ratchetGlassHit,
    repairVehicleZoneStep,
    rollDeterministicJunkWreck,
    type VehicleDamageWords,
} from "@khr3/core";
import {
    Actor,
    DamageDirty,
    PersistentPartTrait,
    Prop,
    RoadRibbon,
    Settlement,
    Terrain,
    Toolgun,
    Vehicle,
    VehicleDamageTrait,
    VehicleTrait,
    Water,
    readPilotTelemetry,
    usePilotSession,
    useWorld,
    type EcctrlHandle,
    type PilotLiveTelemetry,
} from "@pinkaphant/kolmo";
import { createMathCarTemplateBundle } from "@khr3/world";
import { compileKolmogorovCarBundle, formatKolmogorovGene } from "@pinkaphant/kolmo/cars";
import {
    ECCTRL_EXCLUDE_RAY_USERDATA,
    applyLaminatedGlassShader,
    createLaminatedGlassUniforms,
    ensureMeterTangentUv2,
    fractureGlassPaneVoronoi,
    stampLaminatedGlassCrack,
    type GlassVoronoiShard,
    type LaminatedGlassUniforms,
} from "@pinkaphant/kolmo/shatter";
import { useGroveRoom } from "../net/useGroveRoom.js";
import {
    activeSlotSignal,
    countTotalCrushSteps,
    pickupDamageStepsSignal,
    promptTextSignal,
    salvageCountSignal,
    wreckSeedSignal,
} from "../state/groveSignals.js";
import {
    GROVE_TERRAIN_SEGMENTS,
    GROVE_TERRAIN_SIZE_M,
    GROVE_WATER_LEVEL_M,
    createGroveWorldLayout,
    type GlassPaneSpawn,
    type GroveWorldLayout,
} from "../world/groveLayout.js";
import { MeleeHotbar, type MeleeHitPayload } from "./MeleeHotbar.js";
import { RemotePlayers } from "./RemotePlayers.js";
import { VillagerNpc } from "./VillagerNpc.js";
import { groveAudio } from "../audio/groveAudio.js";

const _poseCamDir = new THREE.Vector3();
const _actorPos = new THREE.Vector3();
const _wreckPos = new THREE.Vector3();
const _localHit = new THREE.Vector3();
const _shardWorldPos = new THREE.Vector3();
const _shardWorldQuat = new THREE.Quaternion();
const _shardOffset = new THREE.Vector3();

interface ActiveGlassShard {
    readonly key: string;
    readonly shard: GlassVoronoiShard;
    readonly position: [number, number, number];
    readonly quaternion: [number, number, number, number];
    readonly linearVelocity: [number, number, number];
}

function BreakableGlassPane({
    pane,
    onShardBurst,
}: {
    readonly pane: GlassPaneSpawn;
    readonly onShardBurst: (shards: readonly ActiveGlassShard[]) => void;
}): React.JSX.Element {
    const meshRef = useRef<THREE.Mesh>(null);
    const dmgRef = useRef<VehicleDamageWords>(createPristineVehicleDamage(0x31));
    const [shattered, setShattered] = useState(false);

    const { geometry, material, uniforms } = useMemo(() => {
        const geo = new THREE.BoxGeometry(pane.widthM, pane.heightM, 0.016, 2, 2, 1);
        ensureMeterTangentUv2(geo);
        const u: LaminatedGlassUniforms = createLaminatedGlassUniforms();
        const mat = new THREE.MeshPhysicalMaterial({
            color: "#dbeafe",
            roughness: 0.12,
            metalness: 0.05,
            transmission: 0.55,
            transparent: true,
            opacity: 0.78,
        });
        applyLaminatedGlassShader(mat, u);
        return { geometry: geo, material: mat, uniforms: u };
    }, [pane.widthM, pane.heightM]);

    useEffect(() => {
        const mesh = meshRef.current;
        if (!mesh) return;
        mesh.userData.__kolmoGlassStrike = (worldPoint: THREE.Vector3, aimDir: THREE.Vector3) => {
            if (shattered) return;
            const next = ratchetGlassHit(dmgRef.current, GLASS_PANE.Windshield, 85, true);
            dmgRef.current = next;
            const st = getGlassPaneState(next, GLASS_PANE.Windshield);
            _localHit.copy(worldPoint);
            mesh.worldToLocal(_localHit);

            if (st < 3) {
                stampLaminatedGlassCrack(uniforms, _localHit.x, _localHit.y, 0.34, 1.0);
                groveAudio.playGlassCrack();
                return;
            }

            groveAudio.playGlassShatter();

            const result = fractureGlassPaneVoronoi({
                widthM: pane.widthM,
                heightM: pane.heightM,
                impactPoint: [_localHit.x, _localHit.y],
                seedCount: 16,
                rngSeed: 1337,
            });
            mesh.getWorldPosition(_shardWorldPos);
            mesh.getWorldQuaternion(_shardWorldQuat);
            const burst: ActiveGlassShard[] = result.shards.map((sh, idx) => {
                _shardOffset.set(sh.localOffset[0], sh.localOffset[1], sh.localOffset[2]).applyQuaternion(_shardWorldQuat);
                return {
                    key: `${pane.id}-shard-${idx}-${Date.now()}`,
                    shard: sh,
                    position: [
                        _shardWorldPos.x + _shardOffset.x,
                        _shardWorldPos.y + _shardOffset.y,
                        _shardWorldPos.z + _shardOffset.z,
                    ],
                    quaternion: [_shardWorldQuat.x, _shardWorldQuat.y, _shardWorldQuat.z, _shardWorldQuat.w],
                    linearVelocity: [
                        _shardOffset.x * 3.5 + aimDir.x * 4.5,
                        Math.max(1.2, _shardOffset.y * 3.5 + 2.0),
                        _shardOffset.z * 3.5 + aimDir.z * 4.5,
                    ],
                };
            });
            setShattered(true);
            onShardBurst(burst);
        };
        return () => {
            delete mesh.userData.__kolmoGlassStrike;
        };
    }, [pane, shattered, uniforms, onShardBurst]);

    useEffect(() => {
        return () => {
            geometry.dispose();
            material.dispose();
        };
    }, [geometry, material]);

    if (shattered) return <></>;

    return (
        <RigidBody type="fixed" colliders={false} position={pane.position} rotation={[0, pane.rotationY, 0]}>
            <CuboidCollider args={[pane.widthM * 0.5, pane.heightM * 0.5, 0.015]} />
            <mesh ref={meshRef} name={`glass_${pane.id}`} geometry={geometry} material={material} castShadow receiveShadow />
        </RigidBody>
    );
}

export interface GroveWorldProps {
    readonly room?: string;
    readonly evolvedGene?: number | null;
    readonly layout?: GroveWorldLayout;
}

export function GroveWorld({ room, evolvedGene = null, layout: providedLayout }: GroveWorldProps): React.JSX.Element {
    const world = useWorld();
    const camera = useThree((s) => s.camera);
    const session = usePilotSession();
    const actorRef = useRef<EcctrlHandle | null>(null);
    const layout = useMemo(() => providedLayout ?? createGroveWorldLayout(73), [providedLayout]);
    const [glassShards, setGlassShards] = useState<readonly ActiveGlassShard[]>([]);
    const [toolgunEquipped, setToolgunEquipped] = useState<boolean>(() => activeSlotSignal.value === 1);

    useEffect(() => {
        return effect(() => {
            setToolgunEquipped(activeSlotSignal.value === 1);
        });
    }, []);

    const gt380Bundle = useMemo(() => createMathCarTemplateBundle(), []);
    const gt380MountsRef = useRef(0);
    useEffect(() => {
        gt380MountsRef.current += 1;
        return () => {
            gt380MountsRef.current -= 1;
            queueMicrotask(() => {
                if (gt380MountsRef.current === 0) {
                    disposeKhrBundle(gt380Bundle, { disposeTemplate: true });
                }
            });
        };
    }, [gt380Bundle]);

    const evolvedBundle = useMemo(
        () => (evolvedGene != null ? compileKolmogorovCarBundle(evolvedGene >>> 0, { armorScale: 0.85 }) : null),
        [evolvedGene],
    );
    const evolvedMountsRef = useRef(0);
    useEffect(() => {
        if (!evolvedBundle) return;
        evolvedMountsRef.current += 1;
        return () => {
            evolvedMountsRef.current -= 1;
            queueMicrotask(() => {
                if (evolvedMountsRef.current === 0) {
                    disposeKhrBundle(evolvedBundle, { disposeTemplate: true });
                }
            });
        };
    }, [evolvedBundle]);

    const wreckInitializedRef = useRef(false);
    const nearWreckRef = useRef(false);
    const poseClockRef = useRef(0);
    const dmgSyncClockRef = useRef(0);
    const lastSentW0Ref = useRef(0);
    const prevPickupStepsRef = useRef(0);
    const lastPilotedRef = useRef("");
    const telemetryScratchRef = useRef<PilotLiveTelemetry>({
        mode: "foot",
        vehicleLabel: "",
        speedKmh: 0,
        rpm: 0,
        gear: 1,
        throttle: 0,
        slip: 0,
        position: [0, 0, 0],
        quaternion: [0, 0, 0, 1],
        linearVelocity: [0, 0, 0],
    });

    const findVehicleEntity = useCallback(
        (vehicleId: string): Entity | undefined => {
            for (const ent of world.query(VehicleTrait)) {
                if (ent.get(VehicleTrait)?.id === vehicleId) return ent;
            }
            return undefined;
        },
        [world],
    );

    const applyRemoteDamage = useCallback(
        (vehicleId: string, words: VehicleDamageWords) => {
            const ent = findVehicleEntity(vehicleId);
            if (!ent || !ent.isAlive()) return;
            ent.set(VehicleDamageTrait, words);
            if (!ent.has(DamageDirty)) ent.add(DamageDirty);
            if (vehicleId === "grove-pickup") {
                pickupDamageStepsSignal.value = countTotalCrushSteps(words);
            }
        },
        [findVehicleEntity],
    );

    const roomHandle = useGroveRoom({
        roomId: room,
        onRoomSnapshot: (snap) => {
            for (const [vehId, words] of Object.entries(snap.vehicleDamage)) {
                applyRemoteDamage(vehId, words);
            }
        },
        onVehicleDamage: (msg) => {
            applyRemoteDamage(msg.vehicleId, msg.words);
        },
    });

    const handleShardBurst = useCallback((burst: readonly ActiveGlassShard[]) => {
        setGlassShards((prev) => [...prev.slice(-36), ...burst]);
    }, []);

    const handleMeleeHit = useCallback((hit: MeleeHitPayload) => {
        const strike = hit.mesh.userData.__kolmoGlassStrike as ((pt: THREE.Vector3, dir: THREE.Vector3) => void) | undefined;
        if (strike) {
            strike(hit.point, hit.aimDir);
        } else {
            groveAudio.playMeleeHit(hit.slot !== 4);
        }
    }, []);

    // Salvage Wrench [F]: unbolt/salvage from grove-wreck & repair 1 damage step on grove-pickup
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.code !== "KeyF" || e.repeat || !nearWreckRef.current) return;
            const pickupEnt = findVehicleEntity("grove-pickup");
            const wreckEnt = findVehicleEntity("grove-wreck");
            if (!pickupEnt || !pickupEnt.isAlive()) return;

            const cur = pickupEnt.get(VehicleDamageTrait) ?? createPristineVehicleDamage();
            let repairedZone = -1;
            let next = cur;
            for (let z = 0; z < 12; z++) {
                if (getZoneCrushStep(cur, z) > 0) {
                    next = repairVehicleZoneStep(cur, z, 1);
                    repairedZone = z;
                    break;
                }
            }
            if (next !== cur) {
                pickupEnt.set(VehicleDamageTrait, next);
                if (!pickupEnt.has(DamageDirty)) pickupEnt.add(DamageDirty);
                pickupDamageStepsSignal.value = countTotalCrushSteps(next);
                roomHandle.sendVehicleDamage("grove-pickup", next);
            }

            const count = salvageCountSignal.value + 1;
            salvageCountSignal.value = count;
            world.spawn(
                PersistentPartTrait({
                    partId: `salvage-bolt-${count}`,
                    donorVehicleId: wreckEnt?.get(VehicleTrait)?.id ?? "grove-wreck",
                    socketName: "Socket_Door_FL",
                    damageRevision: count,
                }),
            );
            roomHandle.sendPartTransfer("grove-wreck", "grove-pickup", `salvage-bolt-${count}`, repairedZone >= 0 ? repairedZone : undefined);
            groveAudio.playSalvageRatchet(repairedZone >= 0);
            promptTextSignal.value = repairedZone >= 0 ? `Salvaged & repaired zone ${repairedZone}!` : `Salvaged part #${count}!`;
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [findVehicleEntity, roomHandle, world]);

    useFrame((_, rawDt) => {
        const dt = Math.min(Math.max(rawDt, 0), 0.1);

        // Initialize grove-wreck with deterministic 20-byte junk wreck once spawned
        if (!wreckInitializedRef.current) {
            const wreckEnt = findVehicleEntity("grove-wreck");
            if (wreckEnt && wreckEnt.isAlive()) {
                wreckInitializedRef.current = true;
                wreckEnt.set(VehicleDamageTrait, rollDeterministicJunkWreck(wreckSeedSignal.value));
                if (!wreckEnt.has(DamageDirty)) wreckEnt.add(DamageDirty);
            }
        }

        // Seat claim/release sync
        if (session.pilotedVehicleId !== lastPilotedRef.current) {
            if (lastPilotedRef.current) roomHandle.releaseSeat(lastPilotedRef.current);
            if (session.pilotedVehicleId) roomHandle.claimSeat(session.pilotedVehicleId);
            lastPilotedRef.current = session.pilotedVehicleId;
        }

        // Salvage proximity check (< 4.5 m to grove-wreck)
        const actor = actorRef.current;
        if (actor && session.mode === "foot") {
            _actorPos.copy(actor.currPos);
            _wreckPos.set(layout.wreckPose.position[0], layout.wreckPose.position[1], layout.wreckPose.position[2]);
            const near = _actorPos.distanceTo(_wreckPos) < 4.5;
            if (near && !nearWreckRef.current) {
                nearWreckRef.current = true;
                promptTextSignal.value = "[F] Salvage Wreck & Repair Pickup";
            } else if (!near && nearWreckRef.current) {
                nearWreckRef.current = false;
                if (promptTextSignal.value.startsWith("[F]")) {
                    promptTextSignal.value = "";
                }
            }
        } else if (nearWreckRef.current) {
            nearWreckRef.current = false;
        }

        // 20 Hz binary pose stream
        poseClockRef.current += dt;
        if (poseClockRef.current >= 0.05 && actor) {
            poseClockRef.current = 0;
            camera.getWorldDirection(_poseCamDir);
            const yaw = Math.atan2(_poseCamDir.x, _poseCamDir.z);
            const pitch = Math.asin(Math.max(-1, Math.min(1, _poseCamDir.y)));
            const tel = readPilotTelemetry(world, telemetryScratchRef.current);
            roomHandle.sendPose({
                mode: session.mode === "foot" ? 0 : session.mode === "car" ? 1 : 2,
                weaponIdx: activeSlotSignal.value - 1,
                flags: 0,
                x: actor.currPos.x,
                y: actor.currPos.y,
                z: actor.currPos.z,
                yaw,
                pitch,
                swingPhase: 0,
                speedMps: tel.speedKmh / 3.6,
            });
        }

        // Procedural engine audio + periodic pickup damage broadcast (5 Hz when changed)
        const liveTel = readPilotTelemetry(world, telemetryScratchRef.current);
        groveAudio.updateEngine(session.mode === "car", liveTel.rpm, liveTel.speedKmh, liveTel.slip);

        dmgSyncClockRef.current += dt;
        if (dmgSyncClockRef.current >= 0.2) {
            dmgSyncClockRef.current = 0;
            const pickupEnt = findVehicleEntity("grove-pickup");
            const dmg = pickupEnt?.get(VehicleDamageTrait);
            if (dmg && (dmg.w0 ^ dmg.w1 ^ dmg.w4) !== lastSentW0Ref.current) {
                lastSentW0Ref.current = dmg.w0 ^ dmg.w1 ^ dmg.w4;
                const steps = countTotalCrushSteps(dmg);
                if (steps > prevPickupStepsRef.current) {
                    groveAudio.playImpactCrumple(900 + (steps - prevPickupStepsRef.current) * 320);
                }
                prevPickupStepsRef.current = steps;
                pickupDamageStepsSignal.value = steps;
                roomHandle.sendVehicleDamage("grove-pickup", dmg);
            }
        }
    });

    return (
        <>
            <Terrain
                heights={layout.heights}
                segments={GROVE_TERRAIN_SEGMENTS}
                size={[GROVE_TERRAIN_SIZE_M, GROVE_TERRAIN_SIZE_M]}
            />
            <RoadRibbon road={layout.road} />
            <Settlement batches={layout.batches} />
            <Water level={GROVE_WATER_LEVEL_M} />

            <Actor ref={actorRef} position={layout.playerPos} view="fps" src="/models/Teala_Rigged.glb" />

            <Vehicle
                id="grove-pickup"
                label="Grove Pickup"
                src="/models/grove_pickup.glb"
                position={layout.pickupPose.position}
                quaternion={layout.pickupPose.quaternion}
                buoyant
            />
            <Vehicle
                id="grove-wreck"
                label="Salvage Sedan"
                src="/models/grove_sedan.glb"
                position={layout.wreckPose.position}
                quaternion={layout.wreckPose.quaternion}
            />
            <Vehicle
                id="grove-gt380"
                label="KHR-GT380"
                bundle={gt380Bundle}
                position={evolvedBundle ? [layout.evolvedCarPose.position[0], layout.evolvedCarPose.position[1] + 0.1, layout.evolvedCarPose.position[2] + 8] : layout.evolvedCarPose.position}
                quaternion={layout.evolvedCarPose.quaternion}
                buoyant
            />
            {evolvedBundle && evolvedGene != null ? (
                <Vehicle
                    key={`evolved-${evolvedGene >>> 0}`}
                    id="grove-evolved"
                    label={`Evolved ${formatKolmogorovGene(evolvedGene >>> 0)}`}
                    bundle={evolvedBundle}
                    position={layout.evolvedCarPose.position}
                    quaternion={layout.evolvedCarPose.quaternion}
                    buoyant
                />
            ) : null}

            {layout.props.map((p) => (
                <Prop
                    key={p.id}
                    id={p.id}
                    src={p.src}
                    position={p.position}
                    rotation={[0, p.rotationY, 0]}
                />
            ))}

            {layout.crates.map((c) => (
                <RigidBody key={c.id} type="dynamic" colliders={false} position={c.position} mass={28}>
                    <CuboidCollider args={[c.size[0] * 0.5, c.size[1] * 0.5, c.size[2] * 0.5]} friction={0.72} />
                    <mesh castShadow receiveShadow>
                        <boxGeometry args={[c.size[0], c.size[1], c.size[2]]} />
                        <meshStandardMaterial color={c.color} roughness={0.78} />
                    </mesh>
                </RigidBody>
            ))}

            {layout.glassPanes.map((pane) => (
                <BreakableGlassPane key={pane.id} pane={pane} onShardBurst={handleShardBurst} />
            ))}

            {glassShards.map((s) => (
                <RigidBody
                    key={s.key}
                    type="dynamic"
                    colliders={false}
                    position={s.position}
                    quaternion={s.quaternion}
                    linearVelocity={s.linearVelocity}
                    mass={Math.max(0.25, s.shard.volumeApproxM3 * 2500)}
                    userData={ECCTRL_EXCLUDE_RAY_USERDATA}
                >
                    <ConvexHullCollider args={[s.shard.hullVertices]} friction={0.5} restitution={0.2} />
                    <mesh geometry={s.shard.geometry} userData={ECCTRL_EXCLUDE_RAY_USERDATA} castShadow>
                        <meshPhysicalMaterial
                            color="#dbeafe"
                            roughness={0.12}
                            metalness={0.05}
                            transmission={0.55}
                            transparent
                            opacity={0.78}
                        />
                    </mesh>
                </RigidBody>
            ))}

            {layout.villagers.map((v) => (
                <VillagerNpc key={v.id} villager={v} />
            ))}

            {toolgunEquipped ? <Toolgun actorRef={actorRef} defaultMode="decal" /> : null}
            <MeleeHotbar actorRef={actorRef} onMeleeHit={handleMeleeHit} />
            <RemotePlayers remotePlayersRef={roomHandle.remotePlayersRef} />
        </>
    );
}
