import {
    ACTOR_GROUND_CLEARANCE,
    computeSplineSpawnPose,
    radarFootprintsFromBatches,
    radarRoadFromSpline,
    settlementShoulderWidth,
    type KolmoC12Batch,
    type RadarSpec,
} from "@pinkaphant/kolmo";
import { instanceBatches, planSettlement } from "@khr3/c12";
import {
    frontage,
    makeTerrain,
    roadFromPoints,
    sampleRapierHeightfield,
    type Road,
    type Terrain,
    type V3,
} from "@khr3/roads";

export const GROVE_TERRAIN_SIZE_M = 576;
export const GROVE_TERRAIN_SEGMENTS = 160;
export const GROVE_WATER_LEVEL_M = -1.5;

export interface VillagerSpawn {
    readonly id: string;
    readonly name: string;
    readonly role: string;
    readonly src: string;
    readonly position: [number, number, number];
    readonly yaw: number;
    readonly lines: readonly string[];
}

export interface CrateSpawn {
    readonly id: string;
    readonly position: [number, number, number];
    readonly size: readonly [number, number, number];
    readonly color: string;
}

export interface GlassPaneSpawn {
    readonly id: string;
    readonly position: [number, number, number];
    readonly rotationY: number;
    readonly widthM: number;
    readonly heightM: number;
}

export interface PropSpawn {
    readonly id: string;
    readonly label: string;
    readonly src: string;
    readonly position: [number, number, number];
    readonly rotationY: number;
}

export interface GroveWorldLayout {
    readonly road: Road;
    readonly terrain: Terrain;
    readonly heights: Float32Array;
    readonly batches: readonly KolmoC12Batch[];
    readonly radarSpec: RadarSpec;
    readonly groundY: (x: number, z: number) => number;
    readonly playerPos: [number, number, number];
    readonly pickupPose: ReturnType<typeof computeSplineSpawnPose>;
    readonly evolvedCarPose: ReturnType<typeof computeSplineSpawnPose>;
    readonly wreckPose: ReturnType<typeof computeSplineSpawnPose>;
    readonly villagers: readonly VillagerSpawn[];
    readonly crates: readonly CrateSpawn[];
    readonly glassPanes: readonly GlassPaneSpawn[];
    readonly props: readonly PropSpawn[];
}

function buildGroveLoopPoints(): V3[] {
    const pts: V3[] = [];
    const rx = 128;
    const rz = 176;
    const steps = 40;
    for (let i = 0; i < steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        const bend = Math.sin(theta * 2) * 12;
        const x = Math.sin(theta) * (rx + bend);
        const z = Math.cos(theta) * rz;
        // Keep town square side elevated above lake (-1.5 m) and dip slightly on the lakeside arc
        const y = 1.6 + Math.sin(theta * 2 - 0.3) * 1.4 + Math.cos(theta) * 0.8;
        pts.push([x, y, z]);
    }
    return pts;
}

export function createGroveWorldLayout(seed = 73): GroveWorldLayout {
    const road = roadFromPoints(buildGroveLoopPoints(), 6.0, 2.0);
    const settlement = planSettlement(road, "town", seed, { centerS: 88, setback: 3 });
    const batches = instanceBatches(settlement.pieces);
    const shoulder = settlementShoulderWidth("town", 3);

    const terrain = makeTerrain(seed, road, {
        amplitude: 9.5,
        noise: { wavelength: 140, octaves: 4, gain: 0.5, lacunarity: 2 },
        maxSlope: 0.45,
        minShoulder: shoulder,
        verge: 5,
    });

    const half = GROVE_TERRAIN_SIZE_M * 0.5;
    const heights = sampleRapierHeightfield(
        terrain,
        [-half, 0, -half],
        GROVE_TERRAIN_SIZE_M,
        GROVE_TERRAIN_SEGMENTS,
    );
    const groundY = (x: number, z: number): number => terrain.height(x, z);

    const pickupPose = computeSplineSpawnPose(road, 24, 0, -0.72, 0.25);
    const evolvedCarPose = computeSplineSpawnPose(road, 36, 0, -0.72, 0.25);
    const wreckPose = computeSplineSpawnPose(road, 54, 0, -0.72, 0.25);

    const sPlayer = road.at(16);
    const px = sPlayer.pos[0] + (sPlayer.left?.[0] ?? 1) * 4.5;
    const pz = sPlayer.pos[2] + (sPlayer.left?.[2] ?? 0) * 4.5;
    const playerPos: [number, number, number] = [px, groundY(px, pz) + ACTOR_GROUND_CLEARANCE, pz];

    const lots = frontage(road, { spacing: 20, setback: 6.5 });
    const lotA = lots[1] ?? lots[0];
    const lotB = lots[2] ?? lots[0];
    const sWreck = road.at(54);

    const tealaX = lotA ? lotA.front[0] : px + 5.5;
    const tealaZ = lotA ? lotA.front[2] : pz + 3.5;
    const wizX = lotB ? lotB.front[0] : px - 6.0;
    const wizZ = lotB ? lotB.front[2] : pz + 7.0;
    const smithX = sWreck.pos[0] + (sWreck.left?.[0] ?? 1) * 4.8;
    const smithZ = sWreck.pos[2] + (sWreck.left?.[2] ?? 0) * 4.8;

    const villagers: VillagerSpawn[] = [
        {
            id: "teala",
            name: "Teala",
            role: "Grove Mechanic",
            src: "/models/Teala_Rigged.glb",
            position: [tealaX, groundY(tealaX, tealaZ), tealaZ],
            yaw: lotA ? Math.atan2(lotA.facing[0], lotA.facing[2]) : Math.PI,
            lines: [
                "Welcome to KolmoGrove! Grab the pickup or test the CLICK-CLACK doors.",
                "Press [F] by the wrecked sedan down the road to salvage parts and hammer dents out.",
            ],
        },
        {
            id: "turnip-wizard",
            name: "Turnip Wizard",
            role: "Glass & Shatter Sage",
            src: "/models/TurnipWizard_Rigged.glb",
            position: [wizX, groundY(wizX, wizZ), wizZ],
            yaw: lotB ? Math.atan2(lotB.facing[0], lotB.facing[2]) : 0.4,
            lines: [
                "Press [1] for the Toolgun (Tab -> Decal/Shatter) or [3] for the Bright Saber!",
                "Strike the tempered glass panes twice: first cobweb, then Voronoi shards.",
            ],
        },
        {
            id: "scrap-blacksmith",
            name: "Scrap Blacksmith",
            role: "Salvage Quartermaster",
            src: "/models/ScrapBlacksmith_Rigged.glb",
            position: [smithX, groundY(smithX, smithZ), smithZ],
            yaw: Math.atan2(sWreck.pos[0] - smithX, sWreck.pos[2] - smithZ),
            lines: [
                "That sedan's packing a 20-byte damage record. Press [F] to salvage bolts & repair your pickup!",
                "Every dent snaps cleanly to the 2^-7 m dyadic grid.",
            ],
        },
    ];

    // Smash yard near the player spawn
    const yardX = sPlayer.pos[0] - (sPlayer.left?.[0] ?? 1) * 7.5;
    const yardZ = sPlayer.pos[2] - (sPlayer.left?.[2] ?? 0) * 7.5;
    const crates: CrateSpawn[] = [
        { id: "crate-1", position: [yardX, groundY(yardX, yardZ) + 0.45, yardZ], size: [0.85, 0.85, 0.85], color: "#b45309" },
        { id: "crate-2", position: [yardX + 1.1, groundY(yardX + 1.1, yardZ) + 0.45, yardZ], size: [0.85, 0.85, 0.85], color: "#92400e" },
        { id: "crate-3", position: [yardX + 0.55, groundY(yardX + 0.55, yardZ) + 1.35, yardZ], size: [0.8, 0.8, 0.8], color: "#d97706" },
        { id: "crate-4", position: [yardX - 1.2, groundY(yardX - 1.2, yardZ + 1.2) + 0.45, yardZ + 1.2], size: [0.9, 0.9, 0.9], color: "#78350f" },
    ];

    const glassX = yardX + 3.2;
    const glassZ = yardZ + 2.2;
    const glassPanes: GlassPaneSpawn[] = [
        {
            id: "pane-1",
            position: [glassX, groundY(glassX, glassZ) + 1.0, glassZ],
            rotationY: 0.25,
            widthM: 1.8,
            heightM: 1.4,
        },
        {
            id: "pane-2",
            position: [glassX + 2.4, groundY(glassX + 2.4, glassZ - 0.8) + 1.0, glassZ - 0.8],
            rotationY: -0.35,
            widthM: 1.8,
            heightM: 1.4,
        },
    ];

    const pBaseX = px + 2.2;
    const pBaseZ = pz + 2.4;
    const props: PropSpawn[] = [
        {
            id: "prop-rambutan-chest",
            label: "Rambutan Treasure Chest",
            src: "/models/rmb_rambutan_treasure_chest.glb",
            position: [pBaseX, groundY(pBaseX, pBaseZ) + 0.04, pBaseZ],
            rotationY: -0.45,
        },
        {
            id: "prop-espresso-lever",
            label: "Crimson Espresso Machine",
            src: "/models/pom_crimson_espresso_lever.glb",
            position: [pBaseX + 1.9, groundY(pBaseX + 1.9, pBaseZ - 0.8) + 0.04, pBaseZ - 0.8],
            rotationY: -0.75,
        },
        {
            id: "prop-mango-arcade",
            label: "Neon Mango Arcade",
            src: "/models/mng_neon_mango_arcade_cab.glb",
            position: [pBaseX - 1.8, groundY(pBaseX - 1.8, pBaseZ + 1.9) + 0.04, pBaseZ + 1.9],
            rotationY: 0.35,
        },
        {
            id: "prop-glass-beaker",
            label: "Beaker Glass Piece",
            src: "/models/bong_beaker_base.glb",
            position: [pBaseX + 0.8, groundY(pBaseX + 0.8, pBaseZ + 2.1) + 0.04, pBaseZ + 2.1],
            rotationY: 0.15,
        },
    ];

    const radarSpec: RadarSpec = {
        range: 144,
        headingUp: true,
        roads: [radarRoadFromSpline(road, { id: "grove-loop", maxStep: 8 })],
        footprints: radarFootprintsFromBatches(batches),
    };

    return {
        road,
        terrain,
        heights,
        batches,
        radarSpec,
        groundY,
        playerPos,
        pickupPose,
        evolvedCarPose,
        wreckPose,
        villagers,
        crates,
        glassPanes,
        props,
    };
}
