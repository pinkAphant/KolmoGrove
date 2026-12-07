import { signal } from "@preact/signals-core";
import { getZoneCrushStep, type VehicleDamageWords } from "@khr3/core";

export type HotbarSlot = 1 | 2 | 3 | 4;

export interface VillagerDialogue {
    readonly speaker: string;
    readonly line: string;
}

export const activeSlotSignal = signal<HotbarSlot>(1);
export const promptTextSignal = signal<string>("");
export const salvageCountSignal = signal<number>(0);
export const pickupDamageStepsSignal = signal<number>(0);
export const activeDialogueSignal = signal<VillagerDialogue | null>(null);
export const wreckSeedSignal = signal<number>(42069);
export const audioMutedSignal = signal<boolean>(false);
export const evolvedGeneSignal = signal<number | null>(null);

export function countTotalCrushSteps(dmg: VehicleDamageWords): number {
    let total = 0;
    for (let z = 0; z < 12; z++) {
        total += getZoneCrushStep(dmg, z);
    }
    return total;
}
