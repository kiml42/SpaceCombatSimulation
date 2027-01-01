import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useRef } from "react";
import { expect } from "storybook/test";
import { DataTexture, FloatType, PerspectiveCamera, RedFormat, Scene, Vector3, WebGLRenderer } from "three";
import { VolumeMesh, Volumes, type FlameHalf } from "~/render/three/volumes";

const SIZE = 120;
/** Canvas pixels a metre, the middle of the canvas at the flame's root. */
const SCALE = 10;
const UNCUT = [2, 2, 2] as const;

interface ShapeProps {
    /** Where the eye is, metres from the flame's root; it looks at `at`. The flame runs 5 m along +x, 1 m either side at its root. */
    readonly eye: readonly [number, number, number];
    readonly at?: readonly [number, number, number];
    readonly cut?: readonly [number, number, number];
    readonly side?: FlameHalf;
    /** A bell's gas instead: its throat's width for its exit's, which is at the far end. */
    readonly throat?: number;
    /** How far off something solid fills the view, metres; nothing does unless set. */
    readonly wall?: number;
}

/** One white flame on black, as the 3D view draws it, so how opaque it is anywhere is how bright it is there. */
function FlameShape({ eye: from, at = [2.5, 0, 0], cut = UNCUT, side = 0, throat = 0, wall }: ShapeProps) {
    const canvas = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const renderer = new WebGLRenderer({ canvas: canvas.current!, preserveDrawingBuffer: true });
        renderer.setSize(SIZE, SIZE, false);
        const eye = new PerspectiveCamera(50, 1, 0.1, 100);
        eye.up.set(0, 0, 1);
        eye.position.set(...from);
        eye.lookAt(...at);
        eye.updateMatrixWorld();
        const { near, far } = eye;
        const ahead = wall === undefined ? 1 : (far / (far - near)) * (1 - near / wall);
        const depth = new DataTexture(new Float32Array([ahead]), 1, 1, RedFormat, FloatType);
        depth.needsUpdate = true;
        const volumes = new Volumes();
        const mid = SIZE / 2;
        const white = [1, 1, 1] as const;
        volumes.flame(mid, mid, mid + 5 * SCALE, mid, 0, SCALE, 1, white, white, cut, side, throat);
        const mesh = new VolumeMesh();
        const scene = new Scene();
        mesh.add(volumes, scene, 0, eye, eye.getWorldDirection(new Vector3()), depth, SIZE, SIZE, SCALE);
        renderer.render(scene, eye);
        return () => {
            mesh.dispose();
            depth.dispose();
            renderer.dispose();
        };
    }, [from, at, cut, side, throat, wall]);
    return <canvas ref={canvas} role="img" aria-label="A flame" width={SIZE} height={SIZE} />;
}

/** How bright the picture is at a share of its width across and its height down, 0 to 1. */
function brightness(root: HTMLElement, across: number, down: number): number {
    const from = root.querySelector("canvas")!;
    const copy = document.createElement("canvas");
    copy.width = copy.height = SIZE;
    const ctx = copy.getContext("2d")!;
    ctx.drawImage(from, 0, 0);
    return ctx.getImageData(Math.round(across * SIZE), Math.round(down * SIZE), 1, 1).data[0]! / 255;
}

const meta = { component: FlameShape } satisfies Meta<typeof FlameShape>;
export default meta;
type Story = StoryObj<typeof meta>;

/** From its side: brightest at its root, thinning to its tip, and nothing beside it. */
export const Across: Story = {
    args: { eye: [2.5, -8, 0] },
    play: async ({ canvasElement }) => {
        const root = brightness(canvasElement, 0.2, 0.5);
        const tip = brightness(canvasElement, 0.75, 0.5);
        await expect(root).toBeGreaterThan(0.7);
        await expect(tip).toBeGreaterThan(0.02);
        await expect(tip).toBeLessThan(root / 2);
        await expect(brightness(canvasElement, 0.2, 0.2)).toBe(0);
    },
};

/** From behind its tip, looking up it: solid, being looked through end to end. */
export const AlongIt: Story = {
    args: { eye: [12, 0, 0], at: [0, 0, 0] },
    play: async ({ canvasElement }) => {
        await expect(brightness(canvasElement, 0.5, 0.5)).toBeGreaterThan(0.95);
        await expect(brightness(canvasElement, 0.9, 0.5)).toBe(0);
    },
};

/** With the eye inside it. */
export const Inside: Story = {
    args: { eye: [0.5, 0, 0], at: [-1, 0, 0] },
    play: async ({ canvasElement }) => void (await expect(brightness(canvasElement, 0.5, 0.5)).toBeGreaterThan(0.1)),
};

/** Landing on something two fifths of the way along. */
export const CutShort: Story = {
    args: { eye: [2.5, -8, 0], cut: [0.4, 0.4, 0.4] },
    play: async ({ canvasElement }) => {
        await expect(brightness(canvasElement, 0.25, 0.5)).toBeGreaterThan(0.6);
        await expect(brightness(canvasElement, 0.6, 0.5)).toBe(0);
    },
};

/** Only what of it is above its axis, as where a thick engine's flame is stopped below. */
export const UpperHalf: Story = {
    args: { eye: [2.5, -8, 0], side: 1 },
    play: async ({ canvasElement }) => {
        await expect(brightness(canvasElement, 0.2, 0.46)).toBeGreaterThan(0.5);
        await expect(brightness(canvasElement, 0.2, 0.54)).toBe(0);
    },
};

/** Behind a wall, and with one through its middle: as much as is this side of it. */
export const Hidden: Story = {
    args: { eye: [2.5, -8, 0], wall: 5 },
    play: async ({ canvasElement }) => void (await expect(brightness(canvasElement, 0.2, 0.5)).toBe(0)),
};
export const HalfHidden: Story = {
    args: { eye: [2.5, -8, 0], wall: 8 },
    play: async ({ canvasElement }) => {
        await expect(brightness(canvasElement, 0.3, 0.5)).toBeGreaterThan(0.2);
        await expect(brightness(canvasElement, 0.3, 0.5)).toBeLessThan(0.6);
    },
};

/** A bell's gas from its side, a third as wide at its throat: narrow there, and as wide as the bell at its exit. */
export const InABell: Story = {
    args: { eye: [2.5, -8, 0], throat: 0.33 },
    play: async ({ canvasElement }) => {
        await expect(brightness(canvasElement, 0.2, 0.5)).toBeGreaterThan(0.7);
        await expect(brightness(canvasElement, 0.2, 0.42)).toBe(0);
        await expect(brightness(canvasElement, 0.8, 0.42)).toBeGreaterThan(0.3);
    },
};

/** Looking up a bell into its throat: nothing of it shows through. */
export const UpABell: Story = {
    args: { eye: [12, 0, 0], at: [0, 0, 0], throat: 0.33 },
    play: async ({ canvasElement }) => void (await expect(brightness(canvasElement, 0.5, 0.5)).toBeGreaterThan(0.95)),
};
