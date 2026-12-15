import { bodySpec, math, moduleCentre, moduleOutline, type ModuleSpec } from "../sim/index.js";
import { describeStep, snapStep, type Camera } from "../render/camera.js";
import { arrowLabel } from "../render/canvas2d.js";
import { ICON_PX, LONG_ICON_SCALE } from "../render/icons.js";
import { ROTATE_ARM_PX } from "./handles.js";
import { drawTurnArrow, outline } from "./overlay.js";

/** What the fleet editor draws over the fleet: selection, faults, the turn arrow and which way is forward. */

const { cos, sin, TAU } = math;

// The ship editor's colours, so a selected ship reads as a selected module
// does and a group of ships as a group of modules.
const SELECTION = "#e9c05f";
const SELECTION_LINKED = "#e9c05fcc";
const GROUP_SELECTION = "#7fd4ff";
const GROUP_LINKED = "#7fd4ffcc";
const GROUP_CONTEXT = "#7fd4ff66";
const GROUP_BOX_MARGIN_PX = 7;
const FAULT_FILL = "rgba(255, 107, 94, 0.32)";
const FAULT_LINE = "rgba(255, 107, 94, 0.8)";
const SPREAD = "#7f93aa99";
const HANDLE_EDGE = "#1b1f27";
const FORWARD = "#7f93aa55";
const LABEL = "#7f93aa";
const LINE_PX = 1.5;
const FORWARD_PX = 40;
const FORWARD_LINE_PX = 4;
/** The ring at the formation's centre, the arrow's root. */
const CENTRE_PX = 7;
/** Below this on screen a hull outline is lost, so a ring is drawn round it too. */
const RING_PX = 10;
/** The ring's radius: clear of the ship's icon, which the battle view draws over a ship this small. */
const RING_DRAWN_PX = (ICON_PX * LONG_ICON_SCALE) / 2 + 3;

export interface FleetOverlayView {
    hulls: readonly (readonly ModuleSpec[])[];
    /** Each ship's centre and radius, null where it will not compile. */
    circles: readonly ({ x: number; y: number; radius: number } | null)[];
    faulty: readonly number[];
    /** How far from the fleet's origin its ships may reach, as a skirmish limits it; null for no limit. */
    spread: number | null;
    /** Ships reaching past it. */
    outside: readonly number[];
    /** Selected ships, one entry per drawn copy; the primary one is the copy an edit is framed by. */
    ships: readonly { ships: readonly number[]; primary: boolean }[];
    /**
     * Boxes round groups: the selected one (solid where it is the copy being
     * edited, dashed for its other copies) and, faintly, the one a selection
     * has stepped into.
     */
    boxes: readonly { ships: readonly number[]; angle: number; style: "primary" | "linked" | "context" }[];
    /** The turn arrow and the origin its arm runs from, or null when there is none to show. */
    turnArrow: { x: number; y: number; fromX: number; fromY: number } | null;
    /** Device pixels to a CSS pixel; every size here is in CSS pixels, so the marks look the same on any screen. */
    pixelRatio?: number;
}

/** Where the turn arrow sits for an entry: ahead of it, just beyond its reach. */
export function turnArrowFor(x: number, y: number, angle: number, reach: number, scale: number): { x: number; y: number } {
    const arm = reach + ROTATE_ARM_PX / scale;
    return { x: x + arm * cos(angle), y: y + arm * sin(angle) };
}

export function drawFleetOverlay(ctx: CanvasRenderingContext2D, view: FleetOverlayView, device: Camera, heightPx: number): void {
    const ratio = view.pixelRatio ?? 1;
    // CSS pixels per metre, for the sizes of the marks.
    const camera = ratio === 1 ? device : { ...device, scale: device.scale / ratio };
    const px = 1 / camera.scale;
    // Under the rest, which marks what is being worked on.
    drawForward(ctx, px);

    if (view.spread !== null) {
        ctx.save();
        ctx.strokeStyle = view.outside.length > 0 ? FAULT_LINE : SPREAD;
        ctx.lineWidth = LINE_PX * px;
        ctx.setLineDash([6 * px, 6 * px]);
        ctx.beginPath();
        ctx.arc(0, 0, view.spread, 0, TAU);
        ctx.stroke();
        ctx.restore();
    }

    for (const i of new Set([...view.faulty, ...view.outside])) {
        for (const placed of view.hulls[i] ?? []) {
            const spec = bodySpec(placed);
            if (!(spec.length > 0) || !(spec.width > 0)) continue;
            const mid = moduleCentre(spec);
            ctx.save();
            ctx.translate(mid.x, mid.y);
            ctx.rotate(spec.angle ?? 0);
            ctx.fillStyle = FAULT_FILL;
            outline(ctx, spec);
            ctx.fill();
            ctx.restore();
        }
        ring(ctx, view.circles[i], camera, FAULT_FILL);
    }

    const line = LINE_PX * px;
    ctx.lineWidth = line;
    for (const copy of view.ships) {
        ctx.strokeStyle = copy.primary ? SELECTION : SELECTION_LINKED;
        if (!copy.primary) ctx.setLineDash([line * 4, line * 3]);
        for (const i of copy.ships) {
            for (const placed of view.hulls[i] ?? []) {
                const spec = bodySpec(placed);
                const mid = moduleCentre(spec);
                ctx.save();
                ctx.translate(mid.x, mid.y);
                ctx.rotate(spec.angle ?? 0);
                outline(ctx, spec);
                ctx.stroke();
                ctx.restore();
            }
            ring(ctx, view.circles[i], camera, null);
        }
        ctx.setLineDash([]);
    }

    for (const box of view.boxes) drawBox(ctx, view.hulls, box, line, GROUP_BOX_MARGIN_PX * px);

    const arrow = view.turnArrow;
    if (arrow !== null) {
        ctx.strokeStyle = SELECTION;
        ctx.lineWidth = line;
        ctx.beginPath();
        ctx.moveTo(arrow.fromX, arrow.fromY);
        ctx.lineTo(arrow.x, arrow.y);
        ctx.stroke();
        drawTurnArrow(ctx, arrow.x, arrow.y, arrow.fromX, arrow.fromY, px, SELECTION, HANDLE_EDGE);
    }

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = LABEL;
    ctx.font = "11px ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.fillText(`snaps to ${describeStep(snapStep(camera.scale))}`, 16, heightPx / ratio - 16);
}

/**
 * The formation's centre, ringed, and an arrow from it along the fleet's own +x,
 * the way it will face the enemy, labelled so it is not taken for a ship. Its
 * parts do not overlap, as a faint colour drawn twice is darker there.
 */
function drawForward(ctx: CanvasRenderingContext2D, px: number): void {
    const len = FORWARD_PX * px;
    const root = CENTRE_PX * px;
    const line = FORWARD_LINE_PX * px;
    const base = len * 0.7;
    ctx.strokeStyle = FORWARD;
    ctx.lineWidth = line;
    ctx.beginPath();
    ctx.arc(0, 0, root, 0, TAU);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(root + line / 2, 0);
    ctx.lineTo(base, 0);
    ctx.stroke();
    ctx.fillStyle = FORWARD;
    ctx.beginPath();
    ctx.moveTo(base, len * 0.16);
    ctx.lineTo(len, 0);
    ctx.lineTo(base, -len * 0.16);
    ctx.closePath();
    ctx.fill();
    arrowLabel(ctx, "forward", len, 0, 1, 0, LABEL);
}

/** A ring round a ship too small on screen to see outlined, filled or stroked in the current style. */
function ring(
    ctx: CanvasRenderingContext2D,
    circle: { x: number; y: number; radius: number } | null | undefined,
    camera: Camera,
    fill: string | null,
): void {
    if (circle == null || circle.radius * camera.scale >= RING_PX) return;
    ctx.beginPath();
    ctx.arc(circle.x, circle.y, RING_DRAWN_PX / camera.scale, 0, TAU);
    if (fill === null) ctx.stroke();
    else {
        ctx.fillStyle = fill;
        ctx.fill();
    }
}

/**
 * A rectangle round everything a copy of a group holds, square to that copy's
 * heading, so a turned line of ships gets a box its own shape rather than one
 * as wide as its diagonal.
 */
function drawBox(
    ctx: CanvasRenderingContext2D,
    hulls: readonly (readonly ModuleSpec[])[],
    box: FleetOverlayView["boxes"][number],
    line: number,
    margin: number,
): void {
    const c = cos(box.angle);
    const s = sin(box.angle);
    let minU = Infinity;
    let minV = Infinity;
    let maxU = -Infinity;
    let maxV = -Infinity;
    const corners: number[] = [];
    for (const i of box.ships) {
        for (const spec of hulls[i] ?? []) {
            const count = moduleOutline(spec, corners);
            for (let k = 0; k < count * 2; k += 2) {
                const x = corners[k]!;
                const y = corners[k + 1]!;
                // Into the box's own frame.
                const u = x * c + y * s;
                const v = -x * s + y * c;
                minU = Math.min(minU, u);
                maxU = Math.max(maxU, u);
                minV = Math.min(minV, v);
                maxV = Math.max(maxV, v);
            }
        }
    }
    if (!(maxU >= minU)) return;
    ctx.save();
    ctx.rotate(box.angle);
    ctx.strokeStyle = box.style === "primary" ? GROUP_SELECTION : box.style === "linked" ? GROUP_LINKED : GROUP_CONTEXT;
    ctx.lineWidth = line;
    if (box.style !== "primary") ctx.setLineDash([line * 4, line * 3]);
    ctx.strokeRect(minU - margin, minV - margin, maxU - minU + margin * 2, maxV - minV + margin * 2);
    ctx.restore();
}
