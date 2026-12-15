import { Snapshot, type Blueprint, type Fleet } from "../sim/index.js";
import { ALL_PARTS, draw, markers, type Arcs } from "../render/canvas2d.js";
import { pixiView, type PixiView } from "../render/pixiView.js";
import { STOCK, sidesOf, withSides } from "../render/teams.js";
import type { Light } from "../render/light.js";
import { NO_TEAM } from "../editor/preview.js";
import { fleetSnapshot } from "../editor/fleetPreview.js";
import { pictureOf } from "./fleetPicture.js";

/**
 * A design or fleet drawn by the battle's own renderer and made into an icon:
 * cropped to what was drawn, fitted to a square, outlined and set on a
 * background, at whatever sizes are asked for.
 */

/** The colours it is drawn in: its own livery, one of the four sides', or grey. */
export type IconSide = "own" | "0" | "1" | "2" | "3" | "grey";

export type IconBackground = "none" | "square" | "rounded" | "circle";

export type IconArrowhead = "off" | "faded" | "solid";

/** What is drawn, and how it is drawn: the renderer's half. */
export interface IconScene {
    /** Which way it points, degrees clockwise from straight up. */
    readonly facing: number;
    readonly side: IconSide;
    /** How hard its engines burn, 0 to 1. */
    readonly throttle: number;
    readonly light: Light;
    /** Pixels across the square it is drawn in before it is cropped: smaller draws thicker lines and blockier parts. */
    readonly detail: number;
    readonly grid: boolean;
    readonly arrowhead: IconArrowhead;
    readonly names: boolean;
    readonly ring: boolean;
    readonly arcs: Arcs;
}

/** How what was drawn is made into an icon: the picture's half. */
export interface IconFrame {
    /** Room left at each edge, as a share of the icon's size. */
    readonly padding: number;
    /** As a share of the icon's size; never thinner than a pixel where there is one at all. */
    readonly outline: number;
    readonly outlineColour: string;
    readonly background: IconBackground;
    readonly backgroundColour: string;
    /** CSS filter amounts, 1 as drawn. */
    readonly saturation: number;
    readonly contrast: number;
}

/** Drawn below this opacity, a pixel is left out of the crop: the faint edge of a glow. */
const CROP_ALPHA = 8;

/** The renderer, started once and kept, drawing on a transparent canvas of its own. */
let view: PixiView | null = null;

function viewNow(): PixiView {
    view ??= pixiView(document.createElement("canvas"), true);
    return view;
}

/** Once the renderer has started, or failed to. */
export function iconRendererStarted(): Promise<boolean> {
    return viewNow().started;
}

/**
 * `entrant` drawn as `scene` asks, cropped to what was drawn: null if the
 * renderer has not started, or nothing was drawn.
 */
export function drawIconScene(entrant: Blueprint | Fleet, scene: IconScene): HTMLCanvasElement | null {
    const pixi = viewNow();
    if (!pixi.ready) return null;
    const picture = pictureOf(entrant);
    // A design points along +x, a quarter turn clockwise of up.
    const turn = ((90 - scene.facing) * Math.PI) / 180;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const ships = picture.view.ships.map((ship) => ({
        ...ship,
        x: ship.x * c - ship.y * s,
        y: ship.x * s + ship.y * c,
        angle: ship.angle + turn,
    }));
    const team = scene.side === "grey" ? NO_TEAM : scene.side === "own" ? 0 : Number(scene.side);
    const shot = fleetSnapshot({ ...picture.view, ships }, new Snapshot(), team);
    const ringed: number[] = [];
    for (let i = 0; i < shot.shipCount; i++) {
        const ship = shot.ships[i]!;
        ship.body = i + 1;
        ship.serial = i + 1;
        ship.throttles.fill(scene.throttle);
        // Fighters riding a carrier are part of it, not ships to ring.
        if (!ship.currentStructure.fighter || shot.shipCount === 1) ringed.push(ship.body);
    }

    const size = Math.max(16, Math.round(scene.detail));
    const across = Math.max(shot.maxX - shot.minX, shot.maxY - shot.minY) || 1;
    // Room round it for a ring, which sits a few pixels outside its hull.
    const eye = { x: (shot.minX + shot.maxX) / 2, y: (shot.minY + shot.maxY) / 2, scale: (size * 0.85) / across };
    const sides = scene.side === "own" ? sidesOf([picture.livery]) : STOCK;
    const drawn = withSides(sides, () => {
        markers.grid = scene.grid;
        markers.icons = scene.arrowhead !== "off";
        markers.names = scene.names;
        try {
            const ctx = pixi.begin(shot, eye, size, size, scene.light);
            if (ctx === null) return null;
            draw(
                ctx as unknown as CanvasRenderingContext2D,
                shot,
                eye,
                size,
                size,
                undefined,
                scene.arcs,
                false,
                -1,
                scene.ring ? ringed : [],
                null,
                true,
                scene.light,
                ALL_PARTS,
                "off",
                scene.arrowhead === "solid",
            );
            pixi.end();
            // Copied straight after rendering, while the drawing buffer still holds the frame.
            const out = canvasOf(size, size);
            out.getContext("2d")!.drawImage(pixi.canvas, 0, 0);
            return out;
        } finally {
            markers.grid = true;
            markers.icons = true;
            markers.names = true;
        }
    });
    return drawn === null ? null : cropped(drawn);
}

/** `drawn` made into a `size` pixel square icon as `frame` asks. */
export function iconOf(drawn: HTMLCanvasElement, size: number, frame: IconFrame): HTMLCanvasElement {
    const out = canvasOf(size, size);
    const ctx = out.getContext("2d")!;
    if (frame.background !== "none") {
        ctx.fillStyle = frame.backgroundColour;
        ctx.beginPath();
        if (frame.background === "circle") ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
        else ctx.roundRect(0, 0, size, size, frame.background === "rounded" ? size * 0.2 : 0);
        ctx.fill();
    }
    const outline = frame.outline > 0 ? Math.max(1, frame.outline * size) : 0;
    const room = size * (1 - 2 * frame.padding) - 2 * outline;
    if (room <= 0) return out;
    const fit = Math.min(room / drawn.width, room / drawn.height);
    const w = Math.max(1, Math.round(drawn.width * fit));
    const h = Math.max(1, Math.round(drawn.height * fit));
    const x = Math.round((size - w) / 2);
    const y = Math.round((size - h) / 2);

    const ship = canvasOf(size, size);
    const shipCtx = ship.getContext("2d")!;
    shipCtx.filter = `saturate(${frame.saturation}) contrast(${frame.contrast})`;
    shipCtx.drawImage(shrunk(drawn, w, h), x, y, w, h);

    if (outline > 0) {
        const silhouette = canvasOf(size, size);
        const sctx = silhouette.getContext("2d")!;
        sctx.drawImage(ship, 0, 0);
        sctx.globalCompositeOperation = "source-in";
        sctx.fillStyle = frame.outlineColour;
        sctx.fillRect(0, 0, size, size);
        // The silhouette stamped all round, filling a disc of the outline's radius.
        const steps = Math.max(16, Math.ceil(outline * 8));
        for (let r = outline; r > 0; r -= 1) {
            for (let k = 0; k < steps; k++) {
                const a = (k / steps) * Math.PI * 2;
                ctx.drawImage(silhouette, Math.cos(a) * r, Math.sin(a) * r);
            }
        }
    }
    ctx.drawImage(ship, 0, 0);
    return out;
}

/** The icon files a page links to as `<link rel="icon">`, in one: PNGs at each size, as an .ico holds them. */
export async function icoOf(icons: readonly HTMLCanvasElement[]): Promise<Blob> {
    const pngs = await Promise.all(icons.map(async (icon) => new Uint8Array(await (await pngOf(icon)).arrayBuffer())));
    const header = new DataView(new ArrayBuffer(6 + 16 * pngs.length));
    header.setUint16(2, 1, true);
    header.setUint16(4, pngs.length, true);
    let offset = header.byteLength;
    pngs.forEach((png, k) => {
        const at = 6 + 16 * k;
        const size = icons[k]!.width;
        // 0 stands for 256 and more, which a byte cannot hold.
        header.setUint8(at, size >= 256 ? 0 : size);
        header.setUint8(at + 1, size >= 256 ? 0 : size);
        header.setUint16(at + 4, 1, true);
        header.setUint16(at + 6, 32, true);
        header.setUint32(at + 8, png.byteLength, true);
        header.setUint32(at + 12, offset, true);
        offset += png.byteLength;
    });
    return new Blob([header.buffer, ...pngs.map((png) => png.buffer as ArrayBuffer)], { type: "image/x-icon" });
}

export function pngOf(icon: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) =>
        icon.toBlob((blob) => (blob === null ? reject(new Error("No PNG drawn")) : resolve(blob)), "image/png"),
    );
}

function canvasOf(width: number, height: number): HTMLCanvasElement {
    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    return out;
}

/** `drawn` cut down to the box round everything drawn on it: null if nothing was. */
function cropped(drawn: HTMLCanvasElement): HTMLCanvasElement | null {
    const { width, height } = drawn;
    const { data } = drawn.getContext("2d")!.getImageData(0, 0, width, height);
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4 + 3]! < CROP_ALPHA) continue;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }
    if (maxX < 0) return null;
    const out = canvasOf(maxX - minX + 1, maxY - minY + 1);
    out.getContext("2d")!.drawImage(drawn, -minX, -minY);
    return out;
}

/** `image` halved until the next halving would pass `width` by `height`: drawn small in one go, a big picture loses its thin lines. */
function shrunk(image: HTMLCanvasElement, width: number, height: number): HTMLCanvasElement {
    let out = image;
    while (out.width / 2 >= width && out.height / 2 >= height) {
        const half = canvasOf(Math.ceil(out.width / 2), Math.ceil(out.height / 2));
        const ctx = half.getContext("2d")!;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(out, 0, 0, half.width, half.height);
        out = half;
    }
    return out;
}
