import { audioMutedSignal } from "../state/groveSignals.js";

/**
 * Pure Web Audio API procedural sound synthesizer for KolmoGrove.
 * Safe in SSR/Node tests (`typeof window === "undefined"` guards) with zero external audio assets.
 */
class GroveAudioEngine {
    private ctx: AudioContext | null = null;
    private noiseBuffer: AudioBuffer | null = null;
    private engineMaster: GainNode | null = null;
    private engineFilter: BiquadFilterNode | null = null;
    private engineOscA: OscillatorNode | null = null;
    private engineOscB: OscillatorNode | null = null;
    private unlockBound = false;
    private unlocked = false;

    constructor() {
        this.bindUnlock();
    }

    public bindUnlock(): void {
        if (this.unlockBound || typeof window === "undefined") return;
        this.unlockBound = true;
        const unlock = () => {
            this.unlocked = true;
            const ctx = this.ensureContext();
            if (ctx && ctx.state === "suspended") {
                void ctx.resume();
            }
        };
        window.addEventListener("pointerdown", unlock, { passive: true });
        window.addEventListener("keydown", unlock, { passive: true });
    }

    public toggleMuted(): boolean {
        const next = !audioMutedSignal.value;
        audioMutedSignal.value = next;
        if (next && this.engineMaster && this.ctx) {
            this.engineMaster.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
        }
        return next;
    }

    private ensureContext(): AudioContext | null {
        if (typeof window === "undefined") return null;
        if (!this.unlocked || audioMutedSignal.value) return null;
        if (!this.ctx) {
            const Ctor =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!Ctor) return null;
            this.ctx = new Ctor();
        }
        if (this.ctx.state === "suspended") {
            void this.ctx.resume();
        }
        return this.ctx;
    }

    private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
        if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
            return this.noiseBuffer;
        }
        const len = Math.floor(ctx.sampleRate * 0.45);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
            data[i] = Math.random() * 2 - 1;
        }
        this.noiseBuffer = buf;
        return buf;
    }

    private ensureEngineNodes(ctx: AudioContext): void {
        if (this.engineMaster) return;
        const oscA = ctx.createOscillator();
        const oscB = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const master = ctx.createGain();

        oscA.type = "sawtooth";
        oscB.type = "triangle";
        oscA.frequency.value = 54;
        oscB.frequency.value = 108;

        filter.type = "lowpass";
        filter.frequency.value = 260;
        filter.Q.value = 2.2;

        master.gain.value = 0;

        oscA.connect(filter);
        oscB.connect(filter);
        filter.connect(master);
        master.connect(ctx.destination);

        oscA.start();
        oscB.start();

        this.engineOscA = oscA;
        this.engineOscB = oscB;
        this.engineFilter = filter;
        this.engineMaster = master;
    }

    public updateEngine(active: boolean, rpm: number, speedKmh: number, slip: number): void {
        if (typeof window === "undefined") return;
        if (!this.ctx && (!active || audioMutedSignal.value)) return;
        const ctx = audioMutedSignal.value ? this.ctx : this.ensureContext();
        if (!ctx) return;

        if (!this.engineMaster && !active) return;
        this.ensureEngineNodes(ctx);
        const now = ctx.currentTime;
        if (!this.engineMaster || !this.engineOscA || !this.engineOscB || !this.engineFilter) return;

        if (!active || audioMutedSignal.value || ctx.state !== "running") {
            this.engineMaster.gain.setTargetAtTime(0, now, 0.06);
            return;
        }

        const rpmNorm = Math.max(0, Math.min(1, rpm / 6500));
        const speedNorm = Math.max(0, Math.min(1, Math.abs(speedKmh) / 140));
        const slipNorm = Math.max(0, Math.min(1, Math.abs(slip)));
        const baseFreq = 46 + rpmNorm * 115 + speedNorm * 38;
        const filterFreq = 220 + rpmNorm * 950 + slipNorm * 450;
        const vol = 0.032 + rpmNorm * 0.045 + slipNorm * 0.015;

        this.engineOscA.frequency.setTargetAtTime(baseFreq, now, 0.05);
        this.engineOscB.frequency.setTargetAtTime(baseFreq * 1.99, now, 0.05);
        this.engineFilter.frequency.setTargetAtTime(filterFreq, now, 0.06);
        this.engineMaster.gain.setTargetAtTime(vol, now, 0.06);
    }

    public playMeleeSwing(heavy: boolean): void {
        const ctx = this.ensureContext();
        if (!ctx || ctx.state !== "running") return;
        const now = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = this.getNoiseBuffer(ctx);

        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.Q.value = 1.6;
        filter.frequency.setValueAtTime(heavy ? 320 : 520, now);
        filter.frequency.exponentialRampToValueAtTime(heavy ? 110 : 180, now + 0.14);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(heavy ? 0.16 : 0.11, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(now);
        src.stop(now + 0.16);
    }

    public playMeleeHit(metallic: boolean): void {
        const ctx = this.ensureContext();
        if (!ctx || ctx.state !== "running") return;
        const now = ctx.currentTime;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = metallic ? "triangle" : "sine";
        osc.frequency.setValueAtTime(metallic ? 240 : 155, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);

        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.16);

        if (metallic) {
            const ring = ctx.createOscillator();
            const rGain = ctx.createGain();
            ring.type = "sine";
            ring.frequency.setValueAtTime(680 + Math.random() * 140, now);
            rGain.gain.setValueAtTime(0.07, now);
            rGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
            ring.connect(rGain);
            rGain.connect(ctx.destination);
            ring.start(now);
            ring.stop(now + 0.25);
        }
    }

    public playGlassCrack(): void {
        const ctx = this.ensureContext();
        if (!ctx || ctx.state !== "running") return;
        const now = ctx.currentTime;

        for (let i = 0; i < 2; i++) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(1650 + i * 720 + Math.random() * 180, now + i * 0.015);
            gain.gain.setValueAtTime(0.11, now + i * 0.015);
            gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.015 + 0.09);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + i * 0.015);
            osc.stop(now + i * 0.015 + 0.1);
        }
    }

    public playGlassShatter(): void {
        const ctx = this.ensureContext();
        if (!ctx || ctx.state !== "running") return;
        const now = ctx.currentTime;

        const src = ctx.createBufferSource();
        src.buffer = this.getNoiseBuffer(ctx);
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.setValueAtTime(2200, now);
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.16, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        src.connect(hp);
        hp.connect(nGain);
        nGain.connect(ctx.destination);
        src.start(now);
        src.stop(now + 0.3);

        for (let i = 0; i < 6; i++) {
            const t = now + i * 0.022;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(2100 + Math.random() * 2400, t);
            gain.gain.setValueAtTime(0.07, t);
            gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(t);
            osc.stop(t + 0.15);
        }
    }

    public playSalvageRatchet(repaired: boolean): void {
        const ctx = this.ensureContext();
        if (!ctx || ctx.state !== "running") return;
        const now = ctx.currentTime;

        const steps = repaired ? [440, 587, 740] : [380, 490];
        for (let i = 0; i < steps.length; i++) {
            const t = now + i * 0.045;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "square";
            osc.frequency.setValueAtTime(steps[i]!, t);
            gain.gain.setValueAtTime(0.06, t);
            gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(t);
            osc.stop(t + 0.07);
        }
    }

    public playImpactCrumple(impulseNs: number): void {
        const ctx = this.ensureContext();
        if (!ctx || ctx.state !== "running") return;
        const now = ctx.currentTime;
        const norm = Math.max(0.25, Math.min(1, impulseNs / 2400));

        const src = ctx.createBufferSource();
        src.buffer = this.getNoiseBuffer(ctx);
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(160 + norm * 120, now);
        bp.Q.value = 1.1;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.18 * norm, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

        src.connect(bp);
        bp.connect(gain);
        gain.connect(ctx.destination);
        src.start(now);
        src.stop(now + 0.24);

        const thud = ctx.createOscillator();
        const tGain = ctx.createGain();
        thud.type = "sawtooth";
        thud.frequency.setValueAtTime(98, now);
        thud.frequency.exponentialRampToValueAtTime(34, now + 0.16);
        tGain.gain.setValueAtTime(0.14 * norm, now);
        tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        thud.connect(tGain);
        tGain.connect(ctx.destination);
        thud.start(now);
        thud.stop(now + 0.19);
    }
}

export const groveAudio = new GroveAudioEngine();
