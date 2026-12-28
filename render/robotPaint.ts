import type { Facet, Shell } from "./companion.js";
import { EYE_COLOUR, GLINT_COLOUR, JOINT_COLOUR, litShade, TIP_COLOUR, type CompanionColours } from "./companionPaint.js";
import { shadowTint, type Light } from "./light.js";
import {
    ROBOT_BODY,
    ROBOT_BODY_FACETS,
    ROBOT_EYE,
    ROBOT_HEAD,
    ROBOT_HEAD_FACETS,
    ROBOT_HEIGHT,
    ROBOT_TIP_WIDTH,
    ROBOT_TOOL_WIDTH,
    ROBOT_WINDOWS,
    robotCells,
    robotEye,
    robotTool,
} from "./robot.js";

/**
 * A repair robot (render/robot.ts) as the 2D view draws it, from above, about
 * its own middle and facing along x. What it looks like turns only on which
 * way the light comes to it, so a drawing of it can be kept and used for
 * every robot facing about that way.
 */

/** Which ways round the light a robot is drawn for: as many as pass for smooth on something so small. */
export const ROBOT_TURNS = 24;

/** The nearest of them to a robot facing `heading`: how far round that is, in steps. */
export function robotTurn(heading: number, light: Light): number {
    const turn = Math.round(((heading - light.from) / (2 * Math.PI)) * ROBOT_TURNS) % ROBOT_TURNS;
    return turn < 0 ? turn + ROBOT_TURNS : turn;
}

/** What of `light` a robot's drawing for one turn goes by, as a key: not where it comes from, which the turn is measured from and which changes each frame the view is swung. */
export const lightLook = ({ colour, ambient, ambientColour, slant }: Light): string => `${colour} ${ambient} ${ambientColour} ${slant}`;

/** How dark the shadow under it is at the least, so that it is seen to stand clear of its hull in any light, and at the most, so that many together do not black the hull out. */
const LEAST_SHADOW = 0.4;
const MOST_SHADOW = 0.6;
/** The furthest from it that falls, m: in the lowest light it would be off the hull altogether. */
const SHADOW_REACH = 0.08;

/** Its shadow, close by it: laid down before it, as it falls on the hull and not on the robot. */
export function paintRobotShadow(ctx: CanvasRenderingContext2D, turn: number, light: Light): void {
    const [r, g, b] = shadowTint(light);
    const towards = -(turn / ROBOT_TURNS) * 2 * Math.PI;
    const slant = Math.min(SHADOW_REACH, (light.slant ?? 1) * ROBOT_HEIGHT);
    const dx = -slant * Math.cos(towards);
    const dy = -slant * Math.sin(towards);
    ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(MOST_SHADOW, Math.max(LEAST_SHADOW, 1 - (r + g + b) / 3))})`;
    ctx.beginPath();
    for (let k = 0; k < OUTLINE.length; k += 2) {
        if (k === 0) ctx.moveTo(OUTLINE[0]! + dx, OUTLINE[1]! + dy);
        else ctx.lineTo(OUTLINE[k]! + dx, OUTLINE[k + 1]! + dy);
    }
    ctx.closePath();
    ctx.fill();
}

/**
 * Round both its shells from above, x then y a corner: one outline, as two
 * overlapping shapes would be darker where they do.
 */
const OUTLINE = ((): readonly number[] => {
    const corners = 40;
    const out: number[] = [];
    // From the middle of its body, along each way out, as far as the further edge of either.
    const past = ROBOT_HEAD.x - ROBOT_BODY.x;
    for (let k = 0; k < corners; k++) {
        const t = (2 * Math.PI * k) / corners;
        const [c, s] = [Math.cos(t), Math.sin(t)];
        const body = 1 / Math.sqrt((c / ROBOT_BODY.a) ** 2 + (s / ROBOT_BODY.b) ** 2);
        const [u, w] = [(c / ROBOT_HEAD.a) ** 2 + (s / ROBOT_HEAD.b) ** 2, (past * c) / ROBOT_HEAD.a ** 2];
        const across = w * w - u * ((past / ROBOT_HEAD.a) ** 2 - 1);
        const far = across > 0 ? Math.max(body, (w + Math.sqrt(across)) / u) : body;
        out.push(ROBOT_BODY.x + far * c, far * s);
    }
    return out;
})();

/** Its shells, eyes, tools and empty gauges, in the light as it falls on one `turn` round from it. */
export function paintRobot(ctx: CanvasRenderingContext2D, turn: number, colours: CompanionColours, light: Light): void {
    const heading = light.from + (turn / ROBOT_TURNS) * 2 * Math.PI;
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    const shell = (shape: Shell, facets: readonly Facet[]): void => {
        // Under its panels, so no seam between them shows what is beneath.
        ctx.fillStyle = litShade(colours.shell, light, 0, 0, 0.8);
        ctx.beginPath();
        ctx.ellipse(shape.x, 0, shape.a * 0.93, shape.b * 0.93, 0, 0, 2 * Math.PI);
        ctx.fill();
        for (const facet of facets) {
            const [nx, ny, nz] = facet.normal;
            if (nz > 0) panel(ctx, facet, litShade(colours.shell, light, nx * c - ny * s, nx * s + ny * c, nz));
        }
    };
    ctx.lineCap = "round";
    for (const side of [1, -1]) {
        const [from, mid, tip] = robotTool(side);
        rod(ctx, from, mid, ROBOT_TOOL_WIDTH, litShade(JOINT_COLOUR, light, 0, 0, 1));
        rod(ctx, mid, tip, ROBOT_TIP_WIDTH, litShade(TIP_COLOUR, light, 0, 0, 1));
    }
    shell(ROBOT_HEAD, ROBOT_HEAD_FACETS);
    for (const side of [1, -1]) {
        const [x, y] = robotEye(side);
        dot(ctx, x, y, ROBOT_EYE, EYE_COLOUR);
        // A glint on the side the light comes from.
        const towards = light.from - heading;
        dot(ctx, x + 0.35 * ROBOT_EYE * Math.cos(towards), y + 0.35 * ROBOT_EYE * Math.sin(towards), 0.28 * ROBOT_EYE, GLINT_COLOUR);
    }
    shell(ROBOT_BODY, ROBOT_BODY_FACETS);
    for (const window of ROBOT_WINDOWS) panel(ctx, window, colours.empty);
}

/** What its gauges show, over the rest of it. */
export function paintRobotGauges(ctx: CanvasRenderingContext2D, charge: number, metal: number, colours: CompanionColours): void {
    robotCells(charge, metal, (cell, side) => panel(ctx, cell, side > 0 ? colours.charge : colours.metal));
}

/** All of it too small to tell its panels apart: its two shells and nothing on them. */
export function paintPlainRobot(ctx: CanvasRenderingContext2D, colours: CompanionColours, light: Light): void {
    for (const [{ x, a, b }, up] of [
        [ROBOT_HEAD, 0.6],
        [ROBOT_BODY, 1],
    ] as const) {
        ctx.fillStyle = litShade(colours.shell, light, 0, 0, up);
        ctx.beginPath();
        ctx.ellipse(x, 0, a, b, 0, 0, 2 * Math.PI);
        ctx.fill();
    }
}

function panel(ctx: CanvasRenderingContext2D, { points }: Facet, colour: string): void {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(points[0]!, points[1]!);
    for (let k = 3; k < points.length; k += 3) ctx.lineTo(points[k]!, points[k + 1]!);
    ctx.closePath();
    ctx.fill();
}

function rod(ctx: CanvasRenderingContext2D, from: readonly number[], to: readonly number[], width: number, colour: string): void {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(from[0]!, from[1]!);
    ctx.lineTo(to[0]!, to[1]!);
    ctx.stroke();
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string): void {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
}
