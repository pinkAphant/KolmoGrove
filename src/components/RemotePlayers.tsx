import React, { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { damp3 } from "maath/easing";
import { Container, Text, withOpacity } from "@react-three/uikit";
import { MAX_GROVE_PLAYERS } from "../../worker/protocol.ts";
import type { RemotePlayerState } from "../net/useGroveRoom.js";

const _targetPos = new THREE.Vector3();
const _slotColors = [
    "#38bdf8", "#f472b6", "#34d399", "#fbbf24", "#a78bfa", "#fb7185",
    "#2dd4bf", "#f97316", "#60a5fa", "#c084fc", "#4ade80", "#facc15",
    "#22d3ee", "#e879f9", "#86efac", "#fdba74", "#93c5fd", "#fda4af",
];

function RemoteAvatarSlot({
    slot,
    remotePlayersRef,
}: {
    readonly slot: number;
    readonly remotePlayersRef: React.MutableRefObject<Map<string, RemotePlayerState>>;
}): React.JSX.Element {
    const groupRef = useRef<THREE.Group>(null);
    const badgeRef = useRef<THREE.Group>(null);
    const camera = useThree((s) => s.camera);
    const color = _slotColors[slot % _slotColors.length]!;

    useFrame((_, rawDt) => {
        const g = groupRef.current;
        if (!g) return;

        let found: RemotePlayerState | null = null;
        for (const p of remotePlayersRef.current.values()) {
            if (p.slot === slot) {
                found = p;
                break;
            }
        }
        if (!found) {
            g.visible = false;
            return;
        }
        g.visible = true;
        const dt = Math.min(Math.max(rawDt, 0), 0.1);
        _targetPos.set(found.x, found.y, found.z);
        if (g.position.lengthSq() === 0) g.position.copy(_targetPos);
        else damp3(g.position, _targetPos, 0.08, dt);
        g.rotation.y = found.yaw;

        if (badgeRef.current) {
            badgeRef.current.quaternion.copy(camera.quaternion);
        }
    });

    return (
        <group ref={groupRef} visible={false}>
            <mesh position={[0, 0.05, 0]} castShadow>
                <capsuleGeometry args={[0.26, 0.72, 6, 12]} />
                <meshStandardMaterial color={color} roughness={0.45} metalness={0.2} />
            </mesh>
            <mesh position={[0, 0.62, 0]} castShadow>
                <sphereGeometry args={[0.17, 12, 10]} />
                <meshStandardMaterial color="#e2e8f0" roughness={0.3} metalness={0.35} />
            </mesh>
            <group ref={badgeRef} position={[0, 1.05, 0]}>
                <Container
                    pixelSize={0.004}
                    paddingX={8}
                    paddingY={3}
                    borderRadius={5}
                    borderWidth={1}
                    borderColor={withOpacity(color, 0.8)}
                    backgroundColor={withOpacity("#090d16", 0.85)}
                >
                    <Text fontSize={14} fontWeight="bold" color="#f8fafc">
                        {`P${slot + 1}`}
                    </Text>
                </Container>
            </group>
        </group>
    );
}

export interface RemotePlayersProps {
    readonly remotePlayersRef: React.MutableRefObject<Map<string, RemotePlayerState>>;
}

export function RemotePlayers({ remotePlayersRef }: RemotePlayersProps): React.JSX.Element {
    const slots = useMemo(() => Array.from({ length: MAX_GROVE_PLAYERS }, (_, i) => i), []);
    return (
        <group name="KolmoGrove_RemotePlayers">
            {slots.map((slot) => (
                <RemoteAvatarSlot key={slot} slot={slot} remotePlayersRef={remotePlayersRef} />
            ))}
        </group>
    );
}
