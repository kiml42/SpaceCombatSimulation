import { Allocation, Snapshot, type Blueprint, type Fleet, type ShipDesign, type ShipView } from "../sim/index.js";
import { ALL_PARTS, draw, markers, type Arcs } from "../render/canvas2d.js";
import { pixiView, type PixiView } from "../render/pixiView.js";
import { STOCK, sidesOf, withSides } from "../render/teams.js";
import type { Light } from "../render/light.js";
import { NO_TEAM } from "../editor/preview.js";
import { fleetSnapshot } from "../editor/fleetPreview.js";
import { pictureOf } from "./fleetPicture.js";
import { drawFiring } from "./iconFiring.js";
import { Flashes } from "../render/flashes.js";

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
    /** Which way it is pushing, degrees clockwise from its nose. */
    readonly pushAngle: number;
    /** How hard it is pushing, as a share of the most it can push that way: 0 to 1. */
    readonly push: number;
    /** How hard it is turning, as a share of the most it can: clockwise above 0, anticlockwise below. */
    readonly turn: number;
    /** Which way each gun points, in the design's turret order, degrees clockwise from its nose, as near as its arc lets it; at rest where null or left out. */
    readonly guns: readonly (number | null)[];
    /** How long ago each gun started firing, seconds, in the same order; not firing where null, 0 or left out. */
    readonly fired: readonly (number | null)[];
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
    /** Room left at each edge round the ship, not its flames, as a share of the icon's size; below 0, zoomed in past them. */
    readonly padding: number;
    /** How far it is moved from the middle, right and down, as shares of the icon's size. */
    readonly offsetX: number;
    readonly offsetY: number;
    /** As a share of the icon's size; never thinner than a pixel where there is one at all. */
    readonly outline: number;
    readonly outlineColour: string;
    readonly background: IconBackground;
    readonly backgroundColour: string;
    /** How far across the icon the background reaches, centred: 1 to its edges. */
    readonly backgroundSize: number;
    /** CSS filter amounts, 1 as drawn. */
    readonly saturation: number;
    readonly contrast: number;
}

/** Drawn below this opacity, a pixel is left out of the crop: the faint edge of a glow. */
const CROP_ALPHA = 8;

/** How opaque a flame must be drawn, beyond the hull, before it clears the outline under it. */
const FLAME_FROM = 64;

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

/** What an icon is made from, each cropped to the same box. */
export interface IconDrawing {
    readonly picture: HTMLCanvasElement;
    /** It drawn with its engines cold: what the outline goes round, since a flame outlined looks like a solid thing. */
    readonly hull: HTMLCanvasElement;
    /** Where its flames and their glow are drawn outside its hull, as alpha: no outline is drawn there, so none crosses a nozzle's mouth. */
    readonly flames: HTMLCanvasElement | null;
    /** The box round what is drawn of it with its engines cold and no markers, px on `picture`: what an icon is fitted and centred on, so neither flames nor markers move it. */
    readonly framed: Box;
}

/**
 * `entrant` drawn as `scene` asks, cropped to what was drawn: null if the
 * renderer has not started, or nothing was drawn.
 */
export function drawIconScene(entrant: Blueprint | Fleet, scene: IconScene): IconDrawing | null {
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
        aimGuns(ship, scene.guns);
        ship.serial = i + 1;
        // Fighters riding a carrier are part of it, not ships to ring.
        if (!ship.currentStructure.fighter || shot.shipCount === 1) ringed.push(ship.body);
    }

    const size = Math.max(16, Math.round(scene.detail));
    const across = Math.max(shot.maxX - shot.minX, shot.maxY - shot.minY) || 1;
    // Room round it for a ring, which sits a few pixels outside its hull.
    const eye = { x: (shot.minX + shot.maxX) / 2, y: (shot.minY + shot.maxY) / 2, scale: (size * 0.85) / across };
    const sides = scene.side === "own" ? sidesOf([picture.livery]) : STOCK;
    const flashes = new Flashes();
    shot.time = FIRING_CLOCK;
    const render = (burning: boolean, px: number, marked = true): HTMLCanvasElement | null => {
        shot.projectileCount = 0;
        shot.beamCount = 0;
        flashes.clear();
        for (let i = 0; i < shot.shipCount; i++) {
            const ship = shot.ships[i]!;
            if (burning) {
                burn(ship, scene);
                drawFiring(shot, flashes, ship, scene.fired);
            } else ship.throttles.fill(0);
        }
        markers.grid = marked && scene.grid;
        markers.icons = marked && scene.arrowhead !== "off";
        markers.names = marked && scene.names;
        try {
            const ctx = pixi.begin(shot, eye, px, px, scene.light);
            if (ctx === null) return null;
            draw(
                ctx as unknown as CanvasRenderingContext2D,
                shot,
                eye,
                px,
                px,
                flashes,
                marked ? scene.arcs : "none",
                false,
                -1,
                marked && scene.ring ? ringed : [],
                null,
                true,
                scene.light,
                ALL_PARTS,
                "off",
                marked && scene.arrowhead === "solid",
            );
            pixi.end();
            // Copied straight after rendering, while the drawing buffer still holds the frame.
            const out = canvasOf(px, px);
            out.getContext("2d")!.drawImage(pixi.canvas, 0, 0);
            return out;
        } finally {
            markers.grid = true;
            markers.icons = true;
            markers.names = true;
        }
    };
    // Engines burning or guns firing: what the cold drawings leave out, for the outline and the framing.
    const burning = scene.push > 0 || scene.turn !== 0 || scene.fired.some((since) => since !== null && since > 0);
    const marked = scene.grid || scene.arrowhead !== "off" || scene.names || scene.ring || scene.arcs !== "none";
    const once = (px: number): { picture: HTMLCanvasElement; hull: HTMLCanvasElement; bare: HTMLCanvasElement } | null => {
        // The ship alone, engines cold and no markers: what it is framed on.
        const bare = marked ? render(false, px, false) : null;
        const hull = render(false, px);
        if (hull === null) return null;
        if (!burning) return { picture: hull, hull, bare: bare ?? hull };
        // Twice, as a frame is lit by the lights its view saw the frame before: its flames'.
        render(true, px);
        const picture = render(true, px);
        return picture === null ? null : { picture, hull, bare: bare ?? hull };
    };
    return withSides(sides, () => {
        // On a canvas grown at the same scale until nothing reaches its edge, so a
        // long flame is drawn whole rather than cut off; the grid reaches every edge however big.
        let px = size;
        let drawn = once(px);
        while (drawn !== null && !scene.grid && px * 2 <= MOST_PX && reachesEdge(drawn.picture)) {
            px *= 2;
            drawn = once(px);
        }
        return drawn === null ? null : cropped(drawn, burning);
    });
}

/** What a picture's clock reads, seconds: anything past every gun's longest firing, so no flash was born before 0. */
const FIRING_CLOCK = 1000;

/** The largest canvas a scene is grown to, px: past this, what reaches out further is cut off. */
const MOST_PX = 4096;

/** Whether anything is drawn on `drawn`'s outermost pixels. */
function reachesEdge(drawn: HTMLCanvasElement): boolean {
    const { width, height } = drawn;
    const ctx = drawn.getContext("2d")!;
    // Read the four edges alone: the whole of a large canvas is slow to read back.
    for (const [x, y, w, h] of [
        [0, 0, width, 1],
        [0, height - 1, width, 1],
        [0, 0, 1, height],
        [width - 1, 0, 1, height],
    ] as const) {
        const { data } = ctx.getImageData(x, y, w, h);
        for (let i = 3; i < data.length; i += 4) if (data[i]! >= CROP_ALPHA) return true;
    }
    return false;
}

/** Point each of `ship`'s turrets as `guns` says, or the end of its arc nearer it; at rest where it says nothing. */
function aimGuns(ship: ShipView, guns: readonly (number | null)[]): void {
    const turrets = ship.currentStructure.turrets;
    const aim = ship.turretAim;
    for (let t = 0; t < turrets.length; t++) {
        const said = guns[t];
        if (said === null || said === undefined) continue;
        const { restBearing = 0, leftArc = Math.PI, rightArc = Math.PI } = turrets[t]!.mount;
        const world = ship.angle + withinArc((-said * Math.PI) / 180, restBearing, leftArc, rightArc);
        ship.turretBearings[t] = world;
        if (aim !== undefined) aim[t] = world;
    }
}

/** `bearing` held to the arc from `right` clockwise of `rest` to `left` anticlockwise of it, as the turrets hold their own. */
function withinArc(bearing: number, rest: number, left: number, right: number): number {
    if (left + right >= 2 * Math.PI) return bearing;
    const offset = wrapped(bearing - rest);
    // Either way round, as an arc may reach past half a circle on one side.
    if ((offset >= -right && offset <= left) || offset - 2 * Math.PI >= -right || offset + 2 * Math.PI <= left) return bearing;
    const toLeft = Math.abs(wrapped(bearing - (rest + left)));
    const toRight = Math.abs(wrapped(bearing - (rest - right)));
    return toLeft < toRight ? rest + left : rest - right;
}

/** `angle` brought into -π to π. */
function wrapped(angle: number): number {
    return angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
}

const allocation = new Allocation();

/** Set `ship`'s throttles as its engines would be allocated to push and turn as `scene` asks. */
function burn(ship: ShipView, scene: IconScene): void {
    const layout = ship.currentStructure.engineLayout;
    const throttles = new Float64Array(layout.count);
    // Body frame: x along the nose, y to its left, torque anticlockwise.
    const a = (scene.pushAngle * Math.PI) / 180;
    const dx = Math.cos(a);
    const dy = -Math.sin(a);
    const force = scene.push * layout.maxThrustAlong(dx, dy);
    const sense = scene.turn > 0 ? -1 : 1;
    const torque = sense * Math.abs(scene.turn) * layout.maxTorque(sense);
    layout.allocate(force * dx, force * dy, torque, throttles, allocation);
    ship.throttles.length = throttles.length;
    for (let i = 0; i < throttles.length; i++) ship.throttles[i] = throttles[i]!;
}

/** `drawn` made into a `size` pixel square icon as `frame` asks. */
export function iconOf(drawn: IconDrawing, size: number, frame: IconFrame): HTMLCanvasElement {
    const out = canvasOf(size, size);
    const ctx = out.getContext("2d")!;
    if (frame.background !== "none") {
        ctx.fillStyle = frame.backgroundColour;
        ctx.beginPath();
        const across = size * frame.backgroundSize;
        const edge = (size - across) / 2;
        if (frame.background === "circle") ctx.arc(size / 2, size / 2, across / 2, 0, Math.PI * 2);
        else ctx.roundRect(edge, edge, across, across, frame.background === "rounded" ? across * 0.2 : 0);
        ctx.fill();
    }
    const outline = frame.outline > 0 ? Math.max(1, frame.outline * size) : 0;
    const room = size * (1 - 2 * frame.padding) - 2 * outline;
    if (room <= 0) return out;
    const { picture, framed } = drawn;
    // Fitted and centred on the ship, its flames left to run out of the frame.
    const fit = Math.min(room / framed.w, room / framed.h);
    const w = Math.max(1, Math.round(picture.width * fit));
    const h = Math.max(1, Math.round(picture.height * fit));
    const x = Math.round(size / 2 + frame.offsetX * size - (framed.x + framed.w / 2) * fit);
    const y = Math.round(size / 2 + frame.offsetY * size - (framed.y + framed.h / 2) * fit);
    const placed = (image: HTMLCanvasElement, filter = "none"): HTMLCanvasElement => {
        const at = canvasOf(size, size);
        const atCtx = at.getContext("2d")!;
        atCtx.filter = filter;
        atCtx.drawImage(shrunk(image, w, h), x, y, w, h);
        return at;
    };
    const ship = placed(picture, `saturate(${frame.saturation}) contrast(${frame.contrast})`);

    if (outline > 0) {
        const hull = placed(drawn.hull).getContext("2d")!.getImageData(0, 0, size, size).data;
        const flames = drawn.flames === null ? null : placed(drawn.flames).getContext("2d")!.getImageData(0, 0, size, size).data;
        ctx.drawImage(ringOf(hull, flames, size, outline, frame.outlineColour), 0, 0);
    }
    ctx.drawImage(ship, 0, 0);
    return out;
}

/** Drawn this opaque at an icon's size, a pixel of the hull is one the outline goes round. */
const OUTLINE_FROM = 64;

/**
 * An outline `width` pixels wide round the hull whose alpha is in `hull`'s
 * every fourth byte, cleared where `flames` are: every pixel within `width`
 * of the hull, found by one distance transform rather than by stamping the
 * hull all round, which took seconds at the larger sizes.
 */
function ringOf(hull: Uint8ClampedArray, flames: Uint8ClampedArray | null, size: number, width: number, colour: string): HTMLCanvasElement {
    const n = size * size;
    const far = (size * 2) ** 2;
    const d = new Float64Array(n);
    for (let i = 0; i < n; i++) d[i] = hull[i * 4 + 3]! >= OUTLINE_FROM ? 0 : far;
    squaredDistances(d, size);
    const out = canvasOf(size, size);
    const octx = out.getContext("2d")!;
    octx.fillStyle = colour;
    octx.fillRect(0, 0, 1, 1);
    const [r, g, b] = octx.getImageData(0, 0, 1, 1).data;
    const ring = octx.createImageData(size, size);
    for (let i = 0; i < n; i++) {
        // Anti-aliased at its edge: half a pixel of fade either side of `width`.
        let a = Math.min(1, Math.max(0, width + 0.5 - Math.sqrt(d[i]!)));
        if (flames !== null) a *= 1 - flames[i * 4 + 3]! / 255;
        if (a <= 0) continue;
        ring.data[i * 4] = r!;
        ring.data[i * 4 + 1] = g!;
        ring.data[i * 4 + 2] = b!;
        ring.data[i * 4 + 3] = Math.round(a * 255);
    }
    octx.putImageData(ring, 0, 0);
    return out;
}

/** Each of `d`'s `size` by `size` cells, 0 inside and large outside, made its squared distance to the nearest inside one: Felzenszwalb and Huttenlocher's transform, by columns then rows. */
function squaredDistances(d: Float64Array, size: number): void {
    const line = new Float64Array(size);
    const result = new Float64Array(size);
    const v = new Int32Array(size);
    const z = new Float64Array(size + 1);
    const pass = (start: number, stride: number): void => {
        for (let k = 0; k < size; k++) line[k] = d[start + k * stride]!;
        let top = 0;
        v[0] = 0;
        z[0] = -Infinity;
        z[1] = Infinity;
        for (let q = 1; q < size; q++) {
            let cut = (line[q]! + q * q - (line[v[top]!]! + v[top]! * v[top]!)) / (2 * q - 2 * v[top]!);
            while (cut <= z[top]!) {
                top--;
                cut = (line[q]! + q * q - (line[v[top]!]! + v[top]! * v[top]!)) / (2 * q - 2 * v[top]!);
            }
            top++;
            v[top] = q;
            z[top] = cut;
            z[top + 1] = Infinity;
        }
        top = 0;
        for (let q = 0; q < size; q++) {
            while (z[top + 1]! < q) top++;
            result[q] = (q - v[top]!) ** 2 + line[v[top]!]!;
        }
        for (let k = 0; k < size; k++) d[start + k * stride] = result[k]!;
    };
    for (let x = 0; x < size; x++) pass(x, size);
    for (let y = 0; y < size; y++) pass(y * size, 1);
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

/**
 * `picture` and `hull` cut down to the box round everything drawn on
 * `picture`, with where `picture` is drawn and `hull` is not where there are
 * `flames`, and the box round `bare` to frame it on: null if nothing was drawn.
 */
function cropped(
    { picture, hull, bare }: { picture: HTMLCanvasElement; hull: HTMLCanvasElement; bare: HTMLCanvasElement },
    flames: boolean,
): IconDrawing | null {
    const all = boxOf(picture);
    if (all === null) return null;
    const cut = (from: HTMLCanvasElement): HTMLCanvasElement => {
        const out = canvasOf(all.w, all.h);
        out.getContext("2d")!.drawImage(from, -all.x, -all.y);
        return out;
    };
    const out = { picture: cut(picture), hull: cut(hull) };
    const cold = boxOf(bare === hull ? out.hull : cut(bare)) ?? { x: 0, y: 0, w: all.w, h: all.h };
    if (!flames) return { ...out, flames: null, framed: cold };
    const mask = canvasOf(all.w, all.h);
    const lit = out.picture.getContext("2d")!.getImageData(0, 0, mask.width, mask.height).data;
    const unlit = out.hull.getContext("2d")!.getImageData(0, 0, mask.width, mask.height).data;
    const ctx = mask.getContext("2d")!;
    const alpha = ctx.createImageData(mask.width, mask.height);
    // Only where a flame is strong: its faint glow beside the hull keeps the outline there.
    for (let i = 3; i < lit.length; i += 4) alpha.data[i] = Math.min(255, Math.max(0, (lit[i]! - unlit[i]! - FLAME_FROM) * 4));
    ctx.putImageData(alpha, 0, 0);
    return { ...out, flames: mask, framed: cold };
}

/** A gun's traverse as a slider shows it: degrees clockwise from the nose, from `min` to `max`, at rest at `rest`. */
export interface GunTraverse {
    readonly rest: number;
    readonly min: number;
    readonly max: number;
}

/** Turret `t` of `design`'s traverse, as `GunTraverse` gives it. */
export function gunTraverse(design: ShipDesign, t: number): GunTraverse {
    const { restBearing = 0, leftArc = Math.PI, rightArc = Math.PI } = design.turrets[t]!.mount;
    // Bearings are anticlockwise, the sliders clockwise: the left arc is the lower end.
    const rest = Math.round((-restBearing * 180) / Math.PI);
    if (leftArc + rightArc >= 2 * Math.PI) return { rest, min: rest - 180, max: rest + 180 };
    return { rest, min: Math.ceil(rest - (leftArc * 180) / Math.PI), max: Math.floor(rest + (rightArc * 180) / Math.PI) };
}

/** A box on a canvas, px. */
export interface Box {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/** The box round everything drawn on `drawn`: null if nothing is. */
function boxOf(drawn: HTMLCanvasElement): Box | null {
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
    return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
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
