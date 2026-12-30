import { shapesOf } from "./blocks.js";
import {
    ABDOMEN,
    ABDOMEN_FACETS,
    cellLevel,
    EYES,
    eyeAt,
    type Facet,
    GAUGE_CELLS,
    gaugeCell,
    HEAD,
    HEAD_FACETS,
    JOINTS,
    LEG_WIDTH,
    legOf,
    LEGS,
    place,
    TIP_WIDTH,
    TOOL_WIDTH,
    toolsOf,
    type CompanionPose,
    type Shell,
} from "./companion.js";
import { DEFAULT_LIGHT, shadowTint, type Light } from "./light.js";
import { isFighterModule } from "./moduleFills.js";
import { lightSlope } from "./shading.js";
import { rgba } from "./sprites.js";
import type { ShipView } from "../sim/index.js";

/**
 * The companion (render/companion.ts) as the 2D view draws it, from above:
 * its shadow on the hulls under it, its legs, its head, and its abdomen with
 * its gauges over that. Shaded panel by panel in the battle's light.
 */

/** What it is painted in: its side's colour for its shells and joints, and its gauges'. */
export interface CompanionColours {
    readonly shell: string;
    readonly charge: string;
    readonly metal: string;
    /** An empty cell. */
    readonly empty: string;
}

/** Its legs, bare metal, and the joints at their hips and feet. */
export const LEG_COLOUR = "#53657a";
export const JOINT_COLOUR = "#8296ab";
/** Its tools' tips. */
export const TIP_COLOUR = "#d5dde6";
export const EYE_COLOUR = "#0d1626";
export const GLINT_COLOUR = "#ffffff";

/** Pixels a metre below which its panels, joints and gauges are too small to tell apart, and it is drawn as plain shapes. */
const DETAIL_PX = 14;
/** How dark a panel turned from the light goes, and how much of white one facing it takes. */
const DARKEST = 0.27;
const BRIGHTEST = 0.55;
/** How much of the light's colour it is seen in: not all, as it must stand out on a dim hull. */
const TINTED = 0.35;
/** How dark its shadow is at the least: in a soft light, as in a nebula, it must still be seen to stand clear of its hull. */
const LEAST_SHADOW = 0.45;
/** Corners round its shadow. */
const SHADOW_CORNERS = 28;

const at = new Float64Array(3);
const leg = new Float64Array(9);

/** `colour` as lit by `light`, on a surface facing (`nx`, `ny`, `nz`): as it is where that is straight up, as the flat hull is. */
export function litShade(colour: string, light: Light, nx: number, ny: number, nz: number): string {
    const lit = litColour(colour, light, nx, ny, nz);
    return `#${lit.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

/** The same, as three numbers from 0 to 255. */
export function litColour(colour: string, light: Light, nx: number, ny: number, nz: number): [number, number, number] {
    const { across, up } = lightSlope(light);
    const taken = Math.max(0, (nx * Math.cos(light.from) + ny * Math.sin(light.from)) * across + nz * up);
    const [r, g, b] = rgba(colour);
    const [lr, lg, lb] = rgba(light.colour);
    const shade = (c: number, l: number): number => {
        const seen =
            taken <= up
                ? c * (DARKEST + (1 - DARKEST) * (taken / up))
                : c + (255 - c) * BRIGHTEST * ((taken - up) / Math.max(1e-6, 1 - up));
        return seen * (1 - TINTED + (TINTED * l) / 255);
    };
    return [shade(r, lr), shade(g, lg), shade(b, lb)];
}

/** Paint the companion as `pose` holds it, in the world's frame, `charge` and `metal` its shares left, `metresToPx` across the screen. */
export function paintCompanion(
    ctx: CanvasRenderingContext2D,
    pose: CompanionPose,
    charge: number,
    metal: number,
    colours: CompanionColours,
    metresToPx: number,
    light: Light = DEFAULT_LIGHT,
): void {
    const detailed = metresToPx >= DETAIL_PX;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let k = 0; k < LEGS; k++) paintLeg(ctx, pose, k, colours, detailed, light);
    if (detailed) paintTools(ctx, pose, light);
    paintShell(ctx, pose, HEAD, HEAD_FACETS, colours.shell, detailed, light);
    for (let k = 0; k < EYES.length; k++) {
        const { r } = EYES[k]!;
        for (const side of [1, -1]) {
            const eye = eyeAt(k, side);
            place(pose, eye[0], eye[1], eye[2], at);
            dot(ctx, at[0]!, at[1]!, r, EYE_COLOUR);
            // A glint on the side the light comes from.
            if (detailed)
                dot(ctx, at[0]! + 0.35 * r * Math.cos(light.from), at[1]! + 0.35 * r * Math.sin(light.from), 0.28 * r, GLINT_COLOUR);
        }
    }
    paintShell(ctx, pose, ABDOMEN, ABDOMEN_FACETS, colours.shell, detailed, light);
    if (detailed) {
        for (let k = 0; k < GAUGE_CELLS; k++) {
            for (const side of [1, -1]) {
                paintFacet(ctx, pose, gaugeCell(side, k), colours.empty);
                const level = cellLevel(side > 0 ? charge : metal, k);
                if (level > 0) paintFacet(ctx, pose, gaugeCell(side, k, level), side > 0 ? colours.charge : colours.metal);
            }
        }
    }
    ctx.restore();
}

const tools = new Float64Array(18);

function paintTools(ctx: CanvasRenderingContext2D, pose: CompanionPose, light: Light): void {
    toolsOf(pose, tools);
    for (let t = 0; t < 2; t++) {
        for (let j = 0; j < 2; j++) {
            const at = 9 * t + 3 * j;
            ctx.strokeStyle = litShade(j === 0 ? JOINT_COLOUR : TIP_COLOUR, light, 0, 0, 1);
            ctx.lineWidth = j === 0 ? TOOL_WIDTH : TIP_WIDTH;
            ctx.beginPath();
            ctx.moveTo(tools[at]!, tools[at + 1]!);
            ctx.lineTo(tools[at + 3]!, tools[at + 4]!);
            ctx.stroke();
        }
    }
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string): void {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
}

function paintLeg(
    ctx: CanvasRenderingContext2D,
    pose: CompanionPose,
    k: number,
    colours: CompanionColours,
    detailed: boolean,
    light: Light,
): void {
    legOf(pose, k, leg);
    const line = (from: number, to: number, width: number, colour: string, dx = 0, dy = 0): void => {
        ctx.strokeStyle = colour;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(leg[from]! + dx, leg[from + 1]! + dy);
        for (let j = from + 3; j <= to; j += 3) ctx.lineTo(leg[j]! + dx, leg[j + 1]! + dy);
        ctx.stroke();
    };
    if (!detailed) {
        line(0, 6, LEG_WIDTH * 1.4, litShade(LEG_COLOUR, light, 0, 0, 1));
        return;
    }
    // A rod: its dark edge, its body, and the light along the side towards it.
    line(0, 6, LEG_WIDTH * 1.25, litShade(LEG_COLOUR, light, 0, 0, 0.1));
    line(0, 3, LEG_WIDTH, litShade(LEG_COLOUR, light, 0, 0, 0.9));
    line(3, 6, LEG_WIDTH * 0.8, litShade(LEG_COLOUR, light, 0, 0, 0.7));
    const { across } = lightSlope(light);
    const dx = 0.25 * LEG_WIDTH * across * Math.cos(light.from);
    const dy = 0.25 * LEG_WIDTH * across * Math.sin(light.from);
    const lit = litShade(LEG_COLOUR, light, Math.cos(light.from) * 0.6, Math.sin(light.from) * 0.6, 0.8);
    line(0, 3, LEG_WIDTH * 0.35, lit, dx, dy);
    line(3, 6, LEG_WIDTH * 0.25, lit, dx, dy);
    for (let j = 0; j < 3; j++) {
        const colour = j === 1 ? colours.shell : JOINT_COLOUR;
        const r = JOINTS[j]!;
        const [x, y] = [leg[3 * j]!, leg[3 * j + 1]!];
        dot(ctx, x, y, r, litShade(colour, light, -0.5 * Math.cos(light.from), -0.5 * Math.sin(light.from), 0.75));
        dot(ctx, x + r * 0.2 * Math.cos(light.from), y + r * 0.2 * Math.sin(light.from), r * 0.7, litShade(colour, light, 0, 0, 1));
    }
}

/** One of its shells: every panel facing up, over its own outline so no seam between them shows what is under it. */
function paintShell(
    ctx: CanvasRenderingContext2D,
    pose: CompanionPose,
    shell: Shell,
    facets: readonly Facet[],
    colour: string,
    detailed: boolean,
    light: Light,
): void {
    place(pose, shell.x, 0, 0, at);
    // From above, tipped nose down, it is as long as its outline's shadow straight down.
    const long = Math.sqrt((shell.a * Math.cos(pose.tilt)) ** 2 + (shell.c * Math.sin(pose.tilt)) ** 2);
    const inside = detailed ? 0.93 : 1;
    ctx.fillStyle = litShade(colour, light, 0, 0, detailed ? 0.8 : 1);
    ctx.beginPath();
    ctx.ellipse(at[0]!, at[1]!, long * inside, shell.b * inside, pose.heading, 0, 2 * Math.PI);
    ctx.fill();
    if (!detailed) return;
    const ct = Math.cos(pose.tilt);
    const st = Math.sin(pose.tilt);
    const c = Math.cos(pose.heading);
    const s = Math.sin(pose.heading);
    for (const facet of facets) {
        const [fx, fy, fz] = facet.normal;
        const nz = fz * ct - fx * st;
        if (nz <= 0) continue;
        const ahead = fx * ct + fz * st;
        paintFacet(ctx, pose, facet, litShade(colour, light, ahead * c - fy * s, ahead * s + fy * c, nz));
    }
}

function paintFacet(ctx: CanvasRenderingContext2D, pose: CompanionPose, facet: Facet, colour: string): void {
    // Tipped away, it is not seen from above.
    if (facet.normal[2] * Math.cos(pose.tilt) - facet.normal[0] * Math.sin(pose.tilt) <= 0) return;
    ctx.fillStyle = colour;
    ctx.beginPath();
    for (let k = 0; k < facet.points.length; k += 3) {
        place(pose, facet.points[k]!, facet.points[k + 1]!, facet.points[k + 2]!, at);
        if (k === 0) ctx.moveTo(at[0]!, at[1]!);
        else ctx.lineTo(at[0]!, at[1]!);
    }
    ctx.closePath();
    ctx.fill();
}

/**
 * The companion's shadow, on every hull of `ships` near it and nowhere else,
 * so it falls away over open space: further from it the higher it stands. Where
 * the models cast shadows of their own, only what those lack, laid on each
 * module at the height `raise` sets.
 */
export function paintCompanionShadow(
    ctx: CanvasRenderingContext2D,
    pose: CompanionPose,
    ships: readonly ShipView[],
    count: number,
    light: Light = DEFAULT_LIGHT,
    raise: ((ship: ShipView, module: number) => void) | null = null,
): void {
    const slant = light.slant ?? 1;
    const dx = -slant * Math.cos(light.from);
    const dy = -slant * Math.sin(light.from);
    const body = shadowOutline(pose, dx, dy);
    const [r, g, b] = shadowTint(light);
    const own = 1 - (r + g + b) / 3;
    const dark = raise !== null ? 1 - (1 - LEAST_SHADOW) / (1 - own) : Math.max(LEAST_SHADOW, own);
    if (!(dark > 0.01)) return;
    // Everywhere it or its shadow could be, for the outside of the body's shadow.
    const reach = 3 + (pose.height + 1) * slant;
    for (let i = 0; i < count; i++) {
        const ship = ships[i]!;
        const design = ship.currentStructure;
        if (Math.hypot(ship.x - pose.x, ship.y - pose.y) > design.radius + reach) continue;
        const lay = (only: number): void => {
            ctx.save();
            if (raise !== null) raise(ship, only);
            if (clipToHull(ctx, ship, pose.x, pose.y, reach, only)) {
                fillShadow(ctx, pose, body, dx, dy, dark, reach);
            }
            ctx.restore();
        };
        if (raise === null) lay(-1);
        else for (let m = 0; m < design.modules.length; m++) lay(m);
    }
}

/** Its shadow, `body` its shells' outline, wherever the context is clipped to. */
function fillShadow(
    ctx: CanvasRenderingContext2D,
    pose: CompanionPose,
    body: readonly number[],
    dx: number,
    dy: number,
    dark: number,
    reach: number,
): void {
    ctx.fillStyle = ctx.strokeStyle = `rgba(0, 0, 0, ${dark})`;
    ctx.beginPath();
    outline(ctx, body);
    ctx.fill();
    // The legs' outside the body's, so nowhere is darkened twice.
    ctx.beginPath();
    ctx.rect(pose.x - 2 * reach, pose.y - 2 * reach, 4 * reach, 4 * reach);
    outline(ctx, body);
    ctx.clip("evenodd");
    ctx.lineWidth = LEG_WIDTH;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let k = 0; k < LEGS; k++) {
        legOf(pose, k, leg);
        ctx.beginPath();
        for (let j = 0; j < 9; j += 3) {
            const up = Math.max(0, leg[j + 2]!);
            if (j === 0) ctx.moveTo(leg[j]! + dx * up, leg[j + 1]! + dy * up);
            else ctx.lineTo(leg[j]! + dx * up, leg[j + 1]! + dy * up);
        }
        ctx.stroke();
    }
}

function outline(ctx: CanvasRenderingContext2D, points: readonly number[]): void {
    ctx.moveTo(points[0]!, points[1]!);
    for (let k = 2; k < points.length; k += 2) ctx.lineTo(points[k]!, points[k + 1]!);
    ctx.closePath();
}

/** Clip to the modules of `ship` within `reach` of (`x`, `y`), or to module `only` of it. Says whether there are any. */
function clipToHull(ctx: CanvasRenderingContext2D, ship: ShipView, x: number, y: number, reach: number, only: number): boolean {
    const design = ship.currentStructure;
    if ((ship.ghost ?? 1) < 1) return false;
    const c = Math.cos(ship.angle);
    const s = Math.sin(ship.angle);
    let any = false;
    ctx.beginPath();
    for (let m = 0; m < design.modules.length; m++) {
        if ((only >= 0 && m !== only) || ship.drawn?.[m] === false || isFighterModule(design, m)) continue;
        const module = design.modules[m]!;
        const mx = ship.x + module.x * c - module.y * s;
        const my = ship.y + module.x * s + module.y * c;
        const size = (module.spec.length + module.spec.width) / 2;
        if (Math.hypot(mx - x, my - y) > reach + size) continue;
        const mc = Math.cos(ship.angle + module.angle);
        const ms = Math.sin(ship.angle + module.angle);
        for (const shape of shapesOf(module.spec)) {
            any = true;
            for (let k = 0; k < shape.length; k += 2) {
                const px = mx + shape[k]! * mc - shape[k + 1]! * ms;
                const py = my + shape[k]! * ms + shape[k + 1]! * mc;
                if (k === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
            ctx.closePath();
        }
    }
    if (any) ctx.clip();
    return any;
}

/** The outline round both shells' shadows, falling (`dx`, `dy`) for each metre up: the convex hull of the two. */
export function shadowOutline(pose: CompanionPose, dx: number, dy: number): number[] {
    const points: [number, number][] = [];
    const c = Math.cos(pose.heading);
    const s = Math.sin(pose.heading);
    const ct = Math.cos(pose.tilt);
    const st = Math.sin(pose.tilt);
    for (const shell of [HEAD, ABDOMEN]) {
        place(pose, shell.x, 0, 0, at);
        const up = Math.max(0, at[2]!);
        // Each of its three half axes, as they fall on the hull.
        const axis = (x: number, y: number, z: number): [number, number] => {
            const ahead = x * ct + z * st;
            const lift = z * ct - x * st;
            return [ahead * c - y * s + dx * lift, ahead * s + y * c + dy * lift];
        };
        const [p, q, r] = [axis(shell.a, 0, 0), axis(0, shell.b, 0), axis(0, 0, shell.c)];
        for (let k = 0; k < SHADOW_CORNERS; k++) {
            const a = (k / SHADOW_CORNERS) * 2 * Math.PI;
            const [ux, uy] = [Math.cos(a), Math.sin(a)];
            // The furthest an ellipsoid's shadow reaches this way.
            const [u, v, w] = [p[0] * ux + p[1] * uy, q[0] * ux + q[1] * uy, r[0] * ux + r[1] * uy];
            const far = Math.sqrt(u * u + v * v + w * w);
            points.push([
                at[0]! + dx * up + (p[0] * u + q[0] * v + r[0] * w) / far,
                at[1]! + dy * up + (p[1] * u + q[1] * v + r[1] * w) / far,
            ]);
        }
    }
    return convexHull(points);
}

/** The convex hull of `points`, anticlockwise, as x and y in turn. */
function convexHull(points: [number, number][]): number[] {
    points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (list: [number, number][]): [number, number][] => {
        const kept: [number, number][] = [];
        for (const p of list) {
            while (kept.length >= 2) {
                const [a, b] = [kept[kept.length - 2]!, kept[kept.length - 1]!];
                if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
                kept.pop();
            }
            kept.push(p);
        }
        kept.pop();
        return kept;
    };
    return [...half(points), ...half([...points].reverse())].flat();
}
