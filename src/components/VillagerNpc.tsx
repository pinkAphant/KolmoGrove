import React, { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { SkeletonUtils } from "three-stdlib";
import { Container, Text, withOpacity } from "@react-three/uikit";
import { preserveNearestTextures } from "@pinkaphant/kolmo";
import { activeDialogueSignal, promptTextSignal } from "../state/groveSignals.js";
import type { VillagerSpawn } from "../world/groveLayout.js";

const EXCLUDE_RAY_USERDATA = Object.freeze({
    ecctrl: { excludeRay: true, excludeVehicleRay: true },
});

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _npcPos = new THREE.Vector3();
const _toCam = new THREE.Vector3();

export interface VillagerNpcProps {
    readonly villager: VillagerSpawn;
    readonly isNearRef?: React.MutableRefObject<string | null>;
}

export function VillagerNpc({ villager }: VillagerNpcProps): React.JSX.Element {
    const gltf = useGLTF(villager.src);
    const camera = useThree((s) => s.camera);
    const rootRef = useRef<THREE.Group>(null);
    const tagRef = useRef<THREE.Group>(null);
    const lineIdxRef = useRef(0);
    const nearRef = useRef(false);
    const phaseRef = useRef(villager.position[0] * 0.37 + villager.position[2] * 0.21);

    const { clonedScene, soleOffsetY, headBone, spineBone, tagHeightM } = useMemo(() => {
        const cloned = SkeletonUtils.clone(gltf.scene);
        cloned.scale.set(1, 1, 1);
        cloned.updateMatrixWorld(true);
        _box.setFromObject(cloned);
        const minY = !_box.isEmpty() && Number.isFinite(_box.min.y) ? _box.min.y : 0;
        const heightM = !_box.isEmpty() ? _box.getSize(_size).y : 1.75;

        let head: THREE.Object3D | null = null;
        let spine: THREE.Object3D | null = null;
        cloned.traverse((obj) => {
            obj.userData = EXCLUDE_RAY_USERDATA;
            if ((obj as THREE.Mesh).isMesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
            }
            const low = obj.name.toLowerCase();
            if (!head && (low === "head" || low === "mixamorighead" || low.includes("head"))) {
                head = obj;
            } else if (!spine && (low === "spine" || low === "spine1" || low.includes("chest"))) {
                spine = obj;
            }
        });
        preserveNearestTextures(cloned, false);
        return {
            clonedScene: cloned,
            soleOffsetY: -minY,
            headBone: head as THREE.Object3D | null,
            spineBone: spine as THREE.Object3D | null,
            tagHeightM: Math.max(1.85, heightM + 0.35),
        };
    }, [gltf.scene]);

    const baseHeadY = useRef(0);
    const baseSpineX = useRef(0);
    useEffect(() => {
        if (headBone) baseHeadY.current = headBone.rotation.y;
        if (spineBone) baseSpineX.current = spineBone.rotation.x;
    }, [headBone, spineBone]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.code !== "KeyE" || e.repeat || !nearRef.current) return;
            const line = villager.lines[lineIdxRef.current % villager.lines.length]!;
            lineIdxRef.current += 1;
            activeDialogueSignal.value = { speaker: `${villager.name} (${villager.role})`, line };
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [villager]);

    useFrame((_, rawDt) => {
        const dt = Math.min(Math.max(rawDt, 0), 0.05);
        phaseRef.current += dt;

        const root = rootRef.current;
        if (root) {
            _npcPos.set(villager.position[0], villager.position[1], villager.position[2]);
            const dist = _npcPos.distanceTo(camera.position);
            const isNear = dist < 3.5;
            if (isNear && !nearRef.current) {
                nearRef.current = true;
                promptTextSignal.value = `[E] Talk to ${villager.name}`;
            } else if (!isNear && nearRef.current) {
                nearRef.current = false;
                if (promptTextSignal.value === `[E] Talk to ${villager.name}`) {
                    promptTextSignal.value = "";
                }
                if (activeDialogueSignal.value?.speaker.startsWith(villager.name)) {
                    activeDialogueSignal.value = null;
                }
            }

            if (headBone && dist < 10) {
                _toCam.subVectors(camera.position, _npcPos);
                const targetYaw = Math.atan2(_toCam.x, _toCam.z) - villager.yaw;
                let wrapped = targetYaw;
                while (wrapped > Math.PI) wrapped -= Math.PI * 2;
                while (wrapped < -Math.PI) wrapped += Math.PI * 2;
                const clamped = Math.max(-0.55, Math.min(0.55, wrapped));
                headBone.rotation.y += (baseHeadY.current + clamped - headBone.rotation.y) * Math.min(1, dt * 6);
            }
        }

        if (spineBone) {
            spineBone.rotation.x = baseSpineX.current + Math.sin(phaseRef.current * 1.9) * 0.025;
        }

        if (tagRef.current) {
            tagRef.current.quaternion.copy(camera.quaternion);
        }
    });

    return (
        <group
            ref={rootRef}
            name={`KolmoGrove_Villager_${villager.id}`}
            position={villager.position}
            rotation={[0, villager.yaw, 0]}
            userData={EXCLUDE_RAY_USERDATA}
        >
            <group position={[0, soleOffsetY, 0]} userData={EXCLUDE_RAY_USERDATA}>
                <primitive object={clonedScene} dispose={null} />
            </group>
            <group ref={tagRef} position={[0, tagHeightM, 0]}>
                <Container
                    pixelSize={0.0045}
                    flexDirection="column"
                    alignItems="center"
                    paddingX={10}
                    paddingY={5}
                    borderRadius={6}
                    borderWidth={1}
                    borderColor={withOpacity("#38bdf8", 0.65)}
                    backgroundColor={withOpacity("#090d16", 0.84)}
                >
                    <Text fontSize={16} fontWeight="bold" color="#f8fafc">
                        {villager.name}
                    </Text>
                    <Text fontSize={12} color="#94a3b8">
                        {villager.role}
                    </Text>
                </Container>
            </group>
        </group>
    );
}
