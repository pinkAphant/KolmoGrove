import React, { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { useRapier } from "@react-three/rapier";
import { damp } from "maath/easing";
import { usePilotSession, type EcctrlHandle } from "@pinkaphant/kolmo";
import { getOrAttachDecalRingMesh } from "@pinkaphant/kolmo/decals";
import { activeSlotSignal, type HotbarSlot } from "../state/groveSignals.js";
import { groveAudio } from "../audio/groveAudio.js";

const MELEE_MODELS: Readonly<Record<2 | 3 | 4, { src: string; restPos: [number, number, number]; restRot: [number, number, number]; targetLenM: number }>> = {
    2: {
        src: "/models/KolmoCrowbar.glb",
        restPos: [0.28, -0.24, -0.48],
        restRot: [0.35, -0.4, 0.15],
        targetLenM: 0.55,
    },
    3: {
        src: "/models/KolmoBrightSaber.glb",
        restPos: [0.28, -0.22, -0.50],
        restRot: [0.28, -0.25, 0.1],
        targetLenM: 0.72,
    },
    4: {
        src: "/models/KolmoFightKnucks.glb",
        restPos: [0.24, -0.20, -0.40],
        restRot: [0.1, -0.2, 0.0],
        targetLenM: 0.24,
    },
};

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();
const _aimOrigin = new THREE.Vector3();
const _aimDir = new THREE.Vector3();
const _hitNormal = new THREE.Vector3();
const _normalMatrix = new THREE.Matrix3();
const _raycaster = new THREE.Raycaster();

export interface MeleeHitPayload {
    readonly slot: 2 | 3 | 4;
    readonly mesh: THREE.Mesh;
    readonly point: THREE.Vector3;
    readonly normal: THREE.Vector3;
    readonly aimDir: THREE.Vector3;
}

export interface MeleeHotbarProps {
    readonly actorRef?: React.RefObject<EcctrlHandle | null>;
    readonly onMeleeHit?: (hit: MeleeHitPayload) => void;
}

function ViewModelSlot({
    slot,
    activeSlotRef,
    swingTargetRef,
    swingCurRef,
}: {
    readonly slot: 2 | 3 | 4;
    readonly activeSlotRef: React.MutableRefObject<HotbarSlot>;
    readonly swingTargetRef: React.MutableRefObject<number>;
    readonly swingCurRef: React.MutableRefObject<number>;
}): React.JSX.Element {
    const cfg = MELEE_MODELS[slot];
    const gltf = useGLTF(cfg.src);
    const groupRef = useRef<THREE.Group>(null);
    const camera = useThree((s) => s.camera);
    const session = usePilotSession();

    const normalizedModel = useMemo(() => {
        const clone = gltf.scene.clone(true);
        clone.updateMatrixWorld(true);
        _box.setFromObject(clone);
        const span = _box.isEmpty() ? 1 : Math.max(_box.getSize(_size).x, _box.getSize(_size).y, _box.getSize(_size).z, 0.01);
        const scale = cfg.targetLenM / span;
        clone.scale.setScalar(scale);
        clone.updateMatrixWorld(true);
        _box.setFromObject(clone);
        _box.getCenter(_center);
        clone.position.sub(_center);
        clone.traverse((obj) => {
            obj.raycast = () => null;
            if ((obj as THREE.Mesh).isMesh) {
                obj.castShadow = false;
                obj.receiveShadow = false;
            }
        });
        return clone;
    }, [gltf.scene, cfg.targetLenM]);

    useFrame((_, rawDt) => {
        const g = groupRef.current;
        if (!g) return;
        const visible = session.mode === "foot" && session.perspective === "fps" && activeSlotRef.current === slot;
        g.visible = visible;
        if (!visible) return;

        const dt = Math.min(Math.max(rawDt, 0), 0.05);
        g.position.copy(camera.position);
        g.quaternion.copy(camera.quaternion);

        const swing = swingCurRef.current;
        g.translateX(cfg.restPos[0] - swing * 0.18);
        g.translateY(cfg.restPos[1] + Math.sin(swing * Math.PI) * 0.06);
        g.translateZ(cfg.restPos[2] - swing * 0.24);
        g.rotateX(cfg.restRot[0] - swing * 1.15);
        g.rotateY(cfg.restRot[1] + swing * 0.45);
        g.rotateZ(cfg.restRot[2] + swing * 0.35);

        void dt;
        void swingTargetRef;
    });

    return (
        <group ref={groupRef} visible={false}>
            <primitive object={normalizedModel} dispose={null} />
        </group>
    );
}

export function MeleeHotbar({ actorRef, onMeleeHit }: MeleeHotbarProps): React.JSX.Element {
    const camera = useThree((s) => s.camera);
    const scene = useThree((s) => s.scene);
    const gl = useThree((s) => s.gl);
    const { rapier, world: rapierWorld } = useRapier();
    const session = usePilotSession();

    const activeSlotRef = useRef<HotbarSlot>(activeSlotSignal.value);
    const swingTargetRef = useRef(0);
    const swingCurRef = useRef(0);
    const swingRecoverTimerRef = useRef(0);
    const pendingHitRef = useRef(false);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.repeat) return;
            if (e.code === "Digit1") activeSlotSignal.value = 1;
            else if (e.code === "Digit2") activeSlotSignal.value = 2;
            else if (e.code === "Digit3") activeSlotSignal.value = 3;
            else if (e.code === "Digit4") activeSlotSignal.value = 4;
            activeSlotRef.current = activeSlotSignal.value;
        };
        const onWheel = (e: WheelEvent) => {
            if (Math.abs(e.deltaY) < 4) return;
            const dir = e.deltaY > 0 ? 1 : -1;
            const next = (((activeSlotSignal.value - 1 + dir + 4) % 4) + 1) as HotbarSlot;
            activeSlotSignal.value = next;
            activeSlotRef.current = next;
        };
        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("wheel", onWheel, { passive: true });
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            window.removeEventListener("wheel", onWheel);
        };
    }, []);

    useEffect(() => {
        const onPointerDown = (e: PointerEvent) => {
            if (session.mode !== "foot") return;
            const slot = activeSlotSignal.value;
            activeSlotRef.current = slot;
            if (slot === 1) return;
            if (e.button !== 0 && e.button !== 2) return;
            // First mouse left-click on canvas locks pointer; don't misfire a swing before lock.
            if (e.pointerType === "mouse" && e.button === 0 && !document.pointerLockElement) return;
            swingTargetRef.current = 1;
            swingRecoverTimerRef.current = 0.14;
            pendingHitRef.current = true;
            groveAudio.playMeleeSwing(e.button === 2);
        };
        gl.domElement.addEventListener("pointerdown", onPointerDown);
        return () => gl.domElement.removeEventListener("pointerdown", onPointerDown);
    }, [gl, session.mode]);

    useFrame((_, rawDt) => {
        const dt = Math.min(Math.max(rawDt, 0), 0.05);
        activeSlotRef.current = activeSlotSignal.value;

        if (swingRecoverTimerRef.current > 0) {
            swingRecoverTimerRef.current = Math.max(0, swingRecoverTimerRef.current - dt);
            if (swingRecoverTimerRef.current === 0) {
                swingTargetRef.current = 0;
            }
        }
        damp(swingCurRef, "current", swingTargetRef.current, 0.045, dt);

        if (pendingHitRef.current && activeSlotRef.current !== 1) {
            pendingHitRef.current = false;
            const slot = activeSlotRef.current;
            const reachM = slot === 3 ? 3.2 : slot === 2 ? 2.8 : 2.3;
            camera.getWorldPosition(_aimOrigin);
            camera.getWorldDirection(_aimDir).normalize();

            // Rapier impulse against dynamic physics props / crates (exclude player's own collider & body!)
            const ray = new rapier.Ray(
                { x: _aimOrigin.x, y: _aimOrigin.y, z: _aimOrigin.z },
                { x: _aimDir.x, y: _aimDir.y, z: _aimDir.z },
            );
            const selfCollider = actorRef?.current?.collider ?? undefined;
            const selfBody = actorRef?.current?.body ?? null;
            const rHit = rapierWorld.castRay(ray, reachM, true, undefined, undefined, selfCollider, selfBody ?? undefined);
            if (rHit) {
                const col = rHit.collider;
                const body = col.parent();
                if (body && body.isDynamic() && (!selfBody || body.handle !== selfBody.handle)) {
                    const impulseMag = slot === 3 ? 42 : slot === 2 ? 32 : 24;
                    body.applyImpulse(
                        {
                            x: _aimDir.x * impulseMag,
                            y: _aimDir.y * impulseMag + 6,
                            z: _aimDir.z * impulseMag,
                        },
                        true,
                    );
                }
            }

            // Three.js mesh raycast for DecalRingMesh + glass / vehicle damage hooks (skip UIKit HUD & viewmodels)
            _raycaster.set(_aimOrigin, _aimDir);
            _raycaster.far = reachM;
            const hits = _raycaster.intersectObjects(scene.children, true);
            const hit = hits.find((h) => {
                const m = h.object as THREE.Mesh;
                if (!m.isMesh || m.name.startsWith("Kolmo_Decal_") || m.name === "Kolmo_GhostSnapPreview") return false;
                let p: THREE.Object3D | null = m;
                while (p) {
                    if ((p as THREE.Camera).isCamera || p.name === "KhrBody_ViewModel" || "properties" in p || "panelMaterial" in p) {
                        return false;
                    }
                    p = p.parent;
                }
                return true;
            });
            if (hit) {
                const hitMesh = hit.object as THREE.Mesh;
                if (hit.face) {
                    _normalMatrix.getNormalMatrix(hitMesh.matrixWorld);
                    _hitNormal.copy(hit.face.normal).applyMatrix3(_normalMatrix).normalize();
                } else {
                    _hitNormal.copy(_aimDir).negate();
                }
                const ring = getOrAttachDecalRingMesh(hitMesh);
                ring.stamp(hitMesh, hit.point, _hitNormal, {
                    sizeM: slot === 3 ? 0.24 : 0.16,
                });
                onMeleeHit?.({
                    slot,
                    mesh: hitMesh,
                    point: hit.point,
                    normal: _hitNormal,
                    aimDir: _aimDir,
                });
            }
        }
    });

    return (
        <>
            <ViewModelSlot slot={2} activeSlotRef={activeSlotRef} swingTargetRef={swingTargetRef} swingCurRef={swingCurRef} />
            <ViewModelSlot slot={3} activeSlotRef={activeSlotRef} swingTargetRef={swingTargetRef} swingCurRef={swingCurRef} />
            <ViewModelSlot slot={4} activeSlotRef={activeSlotRef} swingTargetRef={swingTargetRef} swingCurRef={swingCurRef} />
        </>
    );
}
