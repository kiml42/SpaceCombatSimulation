import { blockCentre, bodySpec, math, moduleCentre, shapeOf, type ModuleSpec, type ShipDesign } from "../sim/index.js";
import { describeStep, snapStep, type Camera } from "../render/camera.js";
import { drawSilhouette } from "../render/canvas2d.js";
import { curveAt, efficiencyAtShare, efficiencyIsp, inUnits, pointedThrust, type Envelopes } from "./stats.js";
import type { AssemblyOutline } from "./document.js";
import { turnArrowArc, type Handle } from "./handles.js";
import { LEFT_OUT_RADIUS_PX, leftOut } from "./edit.js";

const { abs, cos, sin, max, min, PI, TAU } = math;

/**
 * What the editor draws that a battle does not: the selection, the centre of
 * mass, and the shape of the manoeuvring envelope.
 *
 * Everything here goes *on top of* `render/canvas2d.ts` rather than replacing
 * any of it. The ship, its turrets and their firing arcs are drawn by the same
 * code the battle uses, so what the editor shows is what the player will see
 * flying — and the only things added are the ones that exist because somebody
 * is editing.
 *
 * **These marks are measured in pixels, not metres.** None of them is a thing
 * in the world: an outline says *this one is selected*, and that statement is
 * the same statement on a three-metre drone as on a Star Destroyer. A width
 * held in metres says it differently at every zoom — a hairline nobody can see
 * on the big ship, a stripe wider than the module on the small one — so every
 * line width and standoff below is in CSS pixels, divided by `camera.scale` on the way out
 * and none of them has a floor in world units. The one thing that must stay in
 * metres is which module a mark is *on*, and that comes from the layout.
 */

const SELECTION = "#e9c05f";
/** How far a core reaches, and what is beyond every core's reach. */
const CONTROL_REACH_LINE = "#5fb3e9aa";
const CONTROL_DASH_PX = 6;
const OUT_OF_REACH = "#b48cff";
const OUT_OF_REACH_FILL = "#b48cff40";
const SELECTION_LINKED = "#e9c05fcc";
/**
 * An assembly is outlined in a different colour from a module, and once around
 * everything it holds rather than separately around each part.
 *
 * Both cues say the same thing, deliberately. The colour says *what kind of
 * thing* is selected, which is what decides what an edit will do — dragging a
 * assembly moves the assembly. The single box says *how many things* are selected,
 * which a selection of several modules and a selection of one assembly could
 * otherwise look identical about: five outlines either way, and a drag that
 * behaves quite differently.
 */
const GROUP_SELECTION = "#7fd4ff";
/** The assembly's other copies, which a drag of the selected one leaves where they are. */
const GROUP_LINKED = "#7fd4ffcc";
/** The assembly a selected module sits in: context rather than selection, so it is faint. */
const GROUP_CONTEXT = "#7fd4ff66";
/** How far the assembly's box stands off what it contains, pixels. */
const GROUP_BOX_MARGIN_PX = 7;
/**
 * A module some problem names, tinted red over its own shape.
 *
 * The problems list already says what is wrong; what it cannot say is *which*
 * module, on a ship of forty where "module 23" is a number nobody can count
 * to. The two halves are deliberately different kinds of statement — the list
 * explains, the canvas points.
 *
 * A tint rather than a ring, because a tint is the one mark that has no size
 * to get wrong: it covers the module whatever the zoom, and being a fill
 * rather than an outline it cannot be painted over by the selection outline
 * that sits on the very same box — which is what a ring had to be pushed
 * outside the module to survive, at a standoff that was itself a distance in
 * metres and so wrong at every zoom but one.
 */
const FAULT_FILL = "rgba(255, 107, 94, 0.32)";
/** The marker of a module too small to be part of the ship (`drawLeftOut`). */
const LEFT_OUT = "rgb(255, 107, 94)";
const LEFT_OUT_DASH_PX = 3;
/**
 * A refit from the design as it was opened (`refitPlan`): what would be built
 * tinted green over its own shape, and what would be taken down drawn where
 * it stood, a dashed outline with no module of the new design under it.
 */
const REFIT_BUILT_FILL = "rgba(127, 214, 160, 0.28)";
const REFIT_DOWN = "#e9915f";
const REFIT_DOWN_FILL = "rgba(233, 145, 95, 0.14)";
/** Dash and gap of the outline of a module a refit takes down, pixels. */
const REFIT_DASH_PX = 5;
/** The grab points on the selected module, in the selection's own colour. */
const HANDLE_FILL = "#e9c05f";
const HANDLE_EDGE = "#1b1f27";
const CENTRE_OF_MASS = "#7fd6a0";
/** The ship's centre line, faint until something being dragged is on it. */
const CENTRE_LINE = "rgba(127, 147, 170, 0.35)";
const CENTRE_LINE_ON = "#7fd4ff";
const CENTRE_LINE_DASH_PX = 8;
/** The mark where the centre line leaves the view ahead of the ship, saying which way is its bow. */
const BOW = "rgba(160, 178, 198, 0.9)";
const BOW_BACK = "rgba(11, 15, 22, 0.75)";
const BOW_PX = 9;
const BOW_GAP_PX = 10;
/** What a face being sized lined up with. */
const GUIDE = "#e9c05fcc";
const GUIDE_DASH_PX = 4;
/** How thick the editor's own lines are drawn, pixels. */
const SELECTION_WIDTH_PX = 1.5;
const HANDLE_EDGE_WIDTH_PX = 1;
/** Radius of the centre-of-mass ring, pixels; its arms reach 1.6 times that. */
const CENTRE_OF_MASS_RADIUS_PX = 6;
const ENVELOPE = "#5b8dd6";
const ENVELOPE_FILL = "rgba(91, 141, 214, 0.22)";
/** The least the holding curve is drawn across, pixels, so a ship that pushes only one way still shows it. */
const ENVELOPE_LEAST_WIDTH_PX = 5;
/** The attack rosette's rim, a reference rather than a capability, so drawn as one. */
const ENVELOPE_FREE = "rgba(91, 141, 214, 0.55)";
/** The holding curve's colour and a full turn's, which the push past it is shaded between by how hard it turns the ship. */
const ENVELOPE_RGB = [91, 141, 214] as const;
const TURN_RGB = [235, 72, 64] as const;
/** How fast the arrows showing a turn spin, radians a second, whatever the turn. */
const TURN_SPIN = 1.2;
/** Radius of those arrows round the centre of mass, pixels. */
const TURN_RADIUS_PX = 30;
const ENVELOPE_LABEL = "#7f93aa";
/** How well each push uses its fuel, on a scale of its own: the rim is every engine at its best exhaust. */
const ENVELOPE_EFFICIENCY = "rgba(214, 178, 91, 0.85)";
/** The same at the part thrust the pointer asks for. */
const ENVELOPE_PART_EFFICIENCY = "rgba(232, 128, 80, 0.9)";

/** The last part-thrust efficiency curve worked out, kept while the design and the share stay put. */
let partCurve: { design: ShipDesign; envelope: Envelopes; share: number; values: Float64Array } | null = null;

/** `efficiencyAtShare`, worked out again only when the design or the share moves. */
function partEfficiency(design: ShipDesign, envelope: Envelopes, share: number): Float64Array {
    if (partCurve === null || partCurve.design !== design || partCurve.envelope !== envelope || partCurve.share !== share) {
        partCurve = { design, envelope, share, values: efficiencyAtShare(design, envelope, share) };
    }
    return partCurve.values;
}

/** Radius of the envelope rosette on screen, pixels, and while the pointer is over it. */
const ENVELOPE_RADIUS_PX = 54;
const ENVELOPE_EXPANDED_PX = 160;
const ENVELOPE_MARGIN_PX = 16;
/** Room kept below each rosette for its caption, pixels. */
const ENVELOPE_CAPTION_PX = 18;

/**
 * The bearings that bring the most main guns to bear. A deep crimson rather
 * than the orange-red of a trigger mask or a fault, which mean "would hit own
 * ship" and "something is wrong".
 */
const ATTACK = "#e0305a";
/** A sector's fill, as `rgba(…, alpha)`: fuller the more of the most main guns that bear in it. */
const ATTACK_RGB = "224, 48, 90";
const ATTACK_ALPHA_MOST = 0.42;
const ATTACK_ALPHA_LEAST = 0.08;
/** The bearing pointed at, light so it shows over the wedges. */
const ATTACK_POINTED = "#f0f4f8";
/** The gap between the attack rosette and the thrust rosette, pixels. */
const ROSETTE_GAP_PX = 16;
/** The share of a rosette's radius the ship is drawn across. */
const SILHOUETTE_SHARE = 0.35;
const SILHOUETTE = "#a0b0c4";
const SILHOUETTE_ALPHA = 0.55;
/** The narrowest a sector is drawn, radians, so a gun that does not train still shows. */
const ATTACK_MIN_WEDGE = 0.06;

/** A stretch of bearings, body frame, and how many main guns bear in it. */
export interface AttackSector {
    from: number;
    width: number;
    guns: number;
}

/** What the attack rosette shows: where the most main guns bear, where any do, and how many it has. */
export interface AttackRosette {
    sectors: readonly AttackSector[];
    coverage: readonly AttackSector[];
    total: number;
    /** Secondary turrets, which go for a bearing too but are not shaded. */
    secondaries: number;
}

export interface OverlayView {
    design: ShipDesign | null;
    modules: readonly ModuleSpec[];
    /**
     * Indices of the drawn modules picked individually; the first is the one
     * grabbed. Assemblies are not among them — they come through `assemblies`.
     */
    selected: readonly number[];
    /** One box per drawn copy of a selected assembly, and of the assembly a selected module is in. */
    assemblies: readonly AssemblyOutline[];
    /** Indices of the drawn modules a problem names: overlapping, adrift, or unbuildable. */
    faulty: readonly number[];
    /** Indices of the drawn modules a refit from the design as opened would build. */
    refitBuilt?: readonly number[];
    /** The modules of the design as opened a refit would take down, where they stood. */
    refitDown?: readonly ModuleSpec[];
    /**
     * The grab points on the selected module — corners that size it and a turn arrow
     * that turns it — or empty when the selection is not one module.
     *
     * Worked out by the caller rather than here, because the pointer has to hit
     * exactly what is drawn: one set of handles, used twice.
     */
    handles: readonly Handle[];
    /** Whether dragging the selection snaps it onto the hull rather than on the grid. */
    hullSnap?: boolean;
    /** What a face being sized lined up with, as `x0, y0, x1, y1` runs. */
    guides?: readonly number[];
    /** Whether what is being dragged is on the centre line, which is drawn brighter while it is. */
    onCentreLine?: boolean;
    /**
     * The manoeuvring envelopes, or null when there is no design to have any.
     *
     * Passed in rather than derived here, because the holding curve costs
     * thousands of allocations and depends only on the layout. Panning and
     * zooming redraw; they do not re-measure the ship.
     */
    envelope: Envelopes | null;
    /** A bearing on the envelope being pointed at, radians from the bow, or null. */
    envelopeBearing?: number | null;
    /** Whether the pointer is over the rosette, which is drawn larger while it is. */
    envelopeExpanded?: boolean;
    /** How far out the pointer is on the envelope, over its radius (`envelopeReachAt`). */
    envelopeReach?: number;
    /** What the burn shown for the bearing pointed at costs (`burnFigures`), and how it turns the ship (`burnTurn`), or null. */
    envelopeBurn?: { isp: number; endurance: number; turn: number } | null;
    /** Seconds on any clock, turning the arrows that show a burn's turn. */
    time?: number;
    /** The attack rosette, or null when there is no design. */
    attack?: AttackRosette | null;
    /** A bearing on the attack rosette being pointed at, radians from the bow, or null. */
    attackBearing?: number | null;
    /** Whether the pointer is over the attack rosette. */
    attackExpanded?: boolean;
    /** How many main guns, and how many secondaries, bear on `attackBearing`. */
    attackBearingGuns?: number;
    attackBearingSecondaries?: number;
    /** Device pixels along the canvas's foot covered by something over it, which the rosettes and the grid caption sit above. */
    bottomInsetPx?: number;
    /** Device pixels to a CSS pixel; every size here is in CSS pixels, so the marks look the same on any screen. */
    pixelRatio?: number;
}

/** Room above a grown rosette for the value at the bearing pointed at, pixels. */
const POINTED_LABEL_PX = 60;
/** Between the lines of what is pointed at, pixels. */
const POINTED_LINE_PX = 14;
/** How far a grown rosette's window stands off what it holds, pixels. */
const WINDOW_PAD_PX = 8;
const WINDOW_FILL = "rgba(14, 17, 23, 0.82)";
const WINDOW_EDGE = "rgba(127, 147, 170, 0.45)";

/** A rosette as drawn: its centre and radius, device pixels. */
interface Disc {
    x: number;
    y: number;
    radius: number;
    /** How much further its window reaches either side than above and below, pixels. */
    side?: number;
}

/** How much wider the grown thrust rosette's window is either side, so a push straight ahead or astern is easy to point at past the rim. */
const ENVELOPE_SIDE_PX = 40;

/** A rosette's radius: larger while pointed at, though never past `right` or the canvas. */
function rosetteRadius(right: number, heightPx: number, expanded: boolean): number {
    if (!expanded) return ENVELOPE_RADIUS_PX;
    const room = Math.min(right - ENVELOPE_MARGIN_PX, heightPx - 2 * ENVELOPE_MARGIN_PX - ENVELOPE_CAPTION_PX - POINTED_LABEL_PX) / 2;
    return Math.max(ENVELOPE_RADIUS_PX, Math.min(ENVELOPE_EXPANDED_PX, room));
}

/** A rosette whose bottom-right corner stays put at `right` as it grows. */
function rosette(right: number, heightPx: number, expanded: boolean): Disc {
    const radius = rosetteRadius(right, heightPx, expanded);
    return { x: right - radius, y: heightPx - radius - ENVELOPE_MARGIN_PX - ENVELOPE_CAPTION_PX, radius };
}

/** Where the attack rosette's room ends on the right, device pixels: left of the thrust rosette at rest. */
function attackRight(widthPx: number): number {
    return widthPx - ENVELOPE_MARGIN_PX - 2 * ENVELOPE_RADIUS_PX - ROSETTE_GAP_PX;
}

function envelopeDisc(widthPx: number, heightPx: number, expanded: boolean): Disc {
    if (!expanded) return rosette(widthPx - ENVELOPE_MARGIN_PX, heightPx, false);
    return { ...rosette(widthPx - ENVELOPE_MARGIN_PX - ENVELOPE_SIDE_PX, heightPx, true), side: ENVELOPE_SIDE_PX };
}

function attackDisc(widthPx: number, heightPx: number, expanded: boolean): Disc {
    return rosette(attackRight(widthPx), heightPx, expanded);
}

/** The window round a grown rosette: its disc, the value pointed at above it and its caption below. */
function windowOf(disc: Disc): { left: number; top: number; right: number; bottom: number } {
    return {
        left: disc.x - disc.radius - WINDOW_PAD_PX - (disc.side ?? 0),
        top: disc.y - disc.radius - POINTED_LABEL_PX - WINDOW_PAD_PX,
        right: disc.x + disc.radius + WINDOW_PAD_PX + (disc.side ?? 0),
        bottom: disc.y + disc.radius + ENVELOPE_CAPTION_PX + WINDOW_PAD_PX,
    };
}

/**
 * Whether a point is on a rosette: on its disc at rest, or anywhere in its
 * window once grown, which holds the disc it grew from, so it cannot shrink
 * back from under a pointer that has not moved.
 */
function over(disc: Disc, expanded: boolean, x: number, y: number): boolean {
    if (!expanded) return Math.sqrt((x - disc.x) ** 2 + (disc.y - y) ** 2) <= disc.radius;
    const box = windowOf(disc);
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

/** The bearing from a rosette's centre to a point on it, radians from the bow anticlockwise, or null. */
function bearingOn(disc: Disc, expanded: boolean, x: number, y: number): number | null {
    if (!over(disc, expanded, x, y)) return null;
    const dx = x - disc.x;
    const dy = disc.y - y;
    if (Math.sqrt(dx * dx + dy * dy) < 2) return null;
    return Math.atan2(dy, dx);
}

/** Whether a point is on the attack rosette, as drawn at that size. */
export function overAttack(widthPx: number, heightPx: number, x: number, y: number, expanded = false): boolean {
    return over(attackDisc(widthPx, heightPx, expanded), expanded, x, y);
}

/** The bearing on the attack rosette under a point, radians from the bow, or null when off it. */
export function attackBearingAt(widthPx: number, heightPx: number, x: number, y: number, expanded = false): number | null {
    return bearingOn(attackDisc(widthPx, heightPx, expanded), expanded, x, y);
}

/** Where the thrust rosette is drawn, device pixels: at rest with its caption, or grown, its whole window. */
export function envelopeBox(
    widthPx: number,
    heightPx: number,
    expanded: boolean,
): { left: number; top: number; right: number; bottom: number } {
    const disc = envelopeDisc(widthPx, heightPx, expanded);
    if (expanded) return windowOf(disc);
    return {
        left: disc.x - disc.radius,
        top: disc.y - disc.radius,
        right: disc.x + disc.radius,
        bottom: disc.y + disc.radius + ENVELOPE_CAPTION_PX,
    };
}

/** Whether a point is on the thrust rosette, as drawn at that size. */
export function overEnvelope(widthPx: number, heightPx: number, x: number, y: number, expanded = false): boolean {
    return over(envelopeDisc(widthPx, heightPx, expanded), expanded, x, y);
}

/**
 * The bearing on the thrust rosette under a point, radians from the bow
 * anticlockwise in the ship's frame, or null when the point is off it.
 */
export function envelopeBearingAt(widthPx: number, heightPx: number, x: number, y: number, expanded = false): number | null {
    return bearingOn(envelopeDisc(widthPx, heightPx, expanded), expanded, x, y);
}

/** How far, in pixels across the line to it, a pointer snaps to a direction the ship can push holding its heading. */
const ENVELOPE_SNAP_PX = 16;
/** And at most this far round, so a pointer by the centre does not snap a quarter turn. */
const ENVELOPE_SNAP_MOST = PI / 6;
/** How many times as hard as the pointer's own bearing a direction must push to be snapped to. */
const ENVELOPE_SNAP_GAIN = 1.5;

/**
 * The bearing on the grown thrust rosette a point stands for, or null off it:
 * the one under it, or where that gives little, the nearest sampled direction
 * within a few pixels that gives more holding its heading. A layout that
 * pushes only fore and aft draws its holding curve as a line no wider than
 * the pointer; this makes it as easy to point at as a wide one.
 */
export function envelopeSnapAt(envelope: Envelopes, widthPx: number, heightPx: number, x: number, y: number): number | null {
    const disc = envelopeDisc(widthPx, heightPx, true);
    const bearing = bearingOn(disc, true, x, y);
    if (bearing === null) return null;
    return snapBearing(envelope, bearing, Math.sqrt((x - disc.x) ** 2 + (disc.y - y) ** 2));
}

/**
 * `bearing`, or the nearest of the envelope's samples that pushes at least
 * `ENVELOPE_SNAP_GAIN` times as hard holding its heading as `bearing` can at
 * all, whose line passes within `ENVELOPE_SNAP_PX` of a point `distancePx`
 * out along `bearing`. Radians from the bow, −π to π.
 */
export function snapBearing(envelope: Envelopes, bearing: number, distancePx: number): number {
    const own = pointedThrust(envelope, bearing, 1).most;
    let snapped = bearing;
    let nearest = Infinity;
    for (let i = 0; i < envelope.samples; i++) {
        const holding = envelope.holding[i]!;
        if (!(holding > 0) || holding < ENVELOPE_SNAP_GAIN * own) continue;
        const angle = (TAU * i) / envelope.samples;
        const off = abs(((((bearing - angle) % TAU) + TAU + PI) % TAU) - PI);
        if (off > ENVELOPE_SNAP_MOST || distancePx * sin(off) > ENVELOPE_SNAP_PX || off >= nearest) continue;
        nearest = off;
        snapped = angle > PI ? angle - TAU : angle;
    }
    return snapped;
}

/** How far from the thrust rosette's centre a point is, over its radius: 1 at its rim, more past it. */
export function envelopeReachAt(widthPx: number, heightPx: number, x: number, y: number, expanded = false): number {
    const disc = envelopeDisc(widthPx, heightPx, expanded);
    return Math.sqrt((x - disc.x) ** 2 + (disc.y - y) ** 2) / disc.radius;
}

/** The window a grown rosette is drawn in, over the ship. */
function drawWindow(ctx: CanvasRenderingContext2D, disc: Disc): void {
    const box = windowOf(disc);
    ctx.fillStyle = WINDOW_FILL;
    ctx.strokeStyle = WINDOW_EDGE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(box.left, box.top, box.right - box.left, box.bottom - box.top, 6);
    ctx.fill();
    ctx.stroke();
}

/**
 * Draw the editor's own marks. Call it straight after `draw`, which leaves the
 * world-to-screen transform in place.
 */
export function drawOverlay(ctx: CanvasRenderingContext2D, view: OverlayView, device: Camera, widthPx: number, heightPx: number): void {
    const ratio = view.pixelRatio ?? 1;
    // CSS pixels per metre, for the sizes of the marks.
    const camera = ratio === 1 ? device : { ...device, scale: device.scale / ratio };
    drawCentreLine(ctx, camera, (widthPx + heightPx) / device.scale, view.onCentreLine === true);
    drawRefit(ctx, view, camera);
    drawFaults(ctx, view);
    drawLeftOut(ctx, view, camera);
    if (view.design !== null) drawControl(ctx, view.design, camera);
    drawSelection(ctx, view, camera);
    drawGuides(ctx, view.guides ?? [], camera);
    drawHandles(ctx, view, camera);
    if (view.design !== null) drawCentreOfMass(ctx, view.design, camera);
    drawBow(ctx, widthPx, heightPx, ratio);

    // The rosette is a screen-space widget, so the world transform has to go
    // before it is drawn — and with it the y flip, which would otherwise draw
    // every label upside down.
    ctx.save();
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    // The rosettes and the caption are laid out in the canvas above what covers its foot.
    const roomPx = (heightPx - (view.bottomInsetPx ?? 0)) / ratio;
    widthPx /= ratio;
    drawGridCaption(ctx, camera, roomPx, view.hullSnap === true);
    const thrust = (): void => {
        if (view.envelope !== null) {
            drawEnvelope(ctx, view, view.envelope, widthPx, roomPx, view.envelopeBearing ?? null, view.envelopeExpanded === true);
        }
    };
    const attack = (): void => {
        if (view.attack != null && view.design !== null) {
            drawAttack(ctx, view, view.design, view.attack, widthPx, roomPx);
        }
    };
    thrust();
    // The thrust rosette grows over this one, so it gives way while it does.
    if (view.envelopeExpanded !== true) attack();
    ctx.restore();
    // Over the rosette's window, which can cover the centre of mass.
    if (view.design !== null && view.envelopeBurn != null) drawTurn(ctx, view.design, camera, view.envelopeBurn.turn, view.time ?? 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** A bearing in whole degrees, positive to port, as the report gives them. */
function degrees(bearing: number): string {
    return `${Math.round((bearing * 180) / Math.PI)}°`;
}

/** The value at the bearing pointed at, above the rosette's right edge, in the pointer's colour. */
/** A run of a label's line in a colour of its own. */
type Run = { readonly text: string; readonly colour: string };

/** Lines right-aligned above a rosette, each plain, in one colour, or in runs of several. */
function pointedLabel(ctx: CanvasRenderingContext2D, lines: readonly (string | Run | readonly Run[])[], right: number, top: number): void {
    const y = Math.max(11 + POINTED_LINE_PX * (lines.length - 1), top - 6);
    ctx.font = "11px ui-monospace, monospace";
    ctx.textAlign = "right";
    lines.forEach((line, i) => {
        const runs: readonly Run[] = typeof line === "string" ? [{ text: line, colour: ATTACK_POINTED }] : "text" in line ? [line] : line;
        // From the right, the last run first.
        let x = right;
        for (let k = runs.length - 1; k >= 0; k--) {
            const text = runs[k]!.text;
            // Pixi's text drops trailing spaces, so they are left out and stepped over instead.
            const drawn = text.trimEnd();
            const width = ctx.measureText(text).width;
            ctx.fillStyle = runs[k]!.colour;
            ctx.fillText(drawn, x - (width - ctx.measureText(drawn).width), y - POINTED_LINE_PX * (lines.length - 1 - i));
            x -= width;
        }
    });
}

/**
 * Seconds as a clock, hours:minutes:seconds, each field always its full width,
 * so in a monospace font the digits keep their places as the figure changes.
 */
function clock(seconds: number): string {
    const s = Math.round(seconds);
    const two = (n: number): string => String(n).padStart(2, "0");
    return `${two(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}

/** The ship from above in a rosette, about its centre of mass, which the rosette's bearings are measured from. */
function silhouette(ctx: CanvasRenderingContext2D, design: ShipDesign, cx: number, cy: number, radius: number): void {
    ctx.save();
    ctx.globalAlpha = SILHOUETTE_ALPHA;
    drawSilhouette(ctx, design, cx, cy, 2 * radius * SILHOUETTE_SHARE, SILHOUETTE);
    ctx.restore();
}

/**
 * Which way round the ship fights, as red wedges round it seen from above:
 * the sectors that bring the most main guns to bear (`bestAttackBearings`).
 * In a corner rather than as lines across the ship, which a ship with several
 * tied sectors covered.
 */
function drawAttack(
    ctx: CanvasRenderingContext2D,
    view: OverlayView,
    design: ShipDesign,
    attack: AttackRosette,
    widthPx: number,
    heightPx: number,
): void {
    const expanded = view.attackExpanded === true;
    const disc = attackDisc(widthPx, heightPx, expanded);
    const { x: cx, y: cy, radius } = disc;

    ctx.save();
    if (expanded) drawWindow(ctx, disc);
    ctx.strokeStyle = ENVELOPE_FREE;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);

    // Bearings run anticlockwise from the bow in the ship's frame; screen y is
    // flipped, so a bearing a is drawn at -a.
    const wedge = (sector: AttackSector): void => {
        const pad = Math.max(0, ATTACK_MIN_WEDGE - sector.width) / 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        if (sector.width >= TAU) ctx.arc(cx, cy, radius, 0, TAU);
        else ctx.arc(cx, cy, radius, -(sector.from - pad), -(sector.from + sector.width + pad), true);
        ctx.closePath();
    };
    const most = attack.sectors.reduce((m, s) => max(m, s.guns), 0);
    // Shaded by how many guns bear. A gun that does not train bears on one
    // bearing alone, so it is drawn a narrow wedge, outlined to show at all.
    for (const sector of attack.coverage) {
        if (!(sector.guns > 0) || !(most > 0)) continue;
        const share = Math.min(1, sector.guns / most);
        wedge(sector);
        ctx.fillStyle = `rgba(${ATTACK_RGB}, ${ATTACK_ALPHA_LEAST + (ATTACK_ALPHA_MOST - ATTACK_ALPHA_LEAST) * share})`;
        ctx.fill();
        if (sector.width > 0) continue;
        ctx.strokeStyle = ATTACK;
        ctx.lineWidth = 1;
        ctx.stroke();
    }

    silhouette(ctx, design, cx, cy, radius);
    crosshair(ctx, cx, cy, 2.5, 1);

    const bearing = view.attackBearing ?? null;
    if (bearing !== null) {
        ctx.strokeStyle = ATTACK_POINTED;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + cos(bearing) * radius, cy - sin(bearing) * radius);
        ctx.stroke();
    }

    ctx.fillStyle = ENVELOPE_LABEL;
    ctx.font = "11px ui-monospace, monospace";
    ctx.textAlign = "right";
    ctx.fillText(attack.total > 0 ? `max ${most}/${attack.total} main guns` : "no main guns", cx + radius, cy + radius + 14);
    if (bearing !== null) {
        const lines = [`${degrees(bearing)}: Main ${view.attackBearingGuns ?? 0}/${attack.total}`];
        if (attack.secondaries > 0) lines.push(`Secondary ${view.attackBearingSecondaries ?? 0}/${attack.secondaries}`);
        pointedLabel(ctx, lines, cx + radius, cy - radius);
    }
    ctx.textAlign = "left";
    ctx.restore();
}

/**
 * What the snap grid is currently worth, in the corner.
 *
 * The step follows the zoom, so it is the one number on the page that the
 * player changes without meaning to — and a drag that moves in five-metre
 * jumps when they expected centimetres is baffling until they know why. The
 * footer cannot hold it: text that changes length there rewraps and resizes
 * the canvas under the ship.
 */
function drawGridCaption(ctx: CanvasRenderingContext2D, camera: Camera, heightPx: number, hull: boolean): void {
    ctx.fillStyle = ENVELOPE_LABEL;
    ctx.font = "11px ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.fillText(
        hull ? "snaps to the hull: zoom in to place by hand" : `snaps to ${describeStep(snapStep(camera.scale))}`,
        ENVELOPE_MARGIN_PX,
        heightPx - ENVELOPE_MARGIN_PX,
    );
}

/** What a refit from the design as opened would build, tinted, and what it would take down, outlined. */
function drawRefit(ctx: CanvasRenderingContext2D, view: OverlayView, camera: Camera): void {
    const shape = (placed: ModuleSpec, paint: () => void): void => {
        const spec = bodySpec(placed);
        if (!(spec.length > 0) || !(spec.width > 0)) return;
        const mid = moduleCentre(spec);
        ctx.save();
        ctx.translate(mid.x, mid.y);
        ctx.rotate(spec.angle ?? 0);
        outline(ctx, spec);
        paint();
        ctx.restore();
    };
    for (const index of view.refitBuilt ?? []) {
        const placed = view.modules[index];
        if (placed === undefined) continue;
        shape(placed, () => {
            ctx.fillStyle = REFIT_BUILT_FILL;
            ctx.fill();
        });
    }
    for (const placed of view.refitDown ?? []) {
        shape(placed, () => {
            ctx.fillStyle = REFIT_DOWN_FILL;
            ctx.fill();
            ctx.strokeStyle = REFIT_DOWN;
            ctx.lineWidth = SELECTION_WIDTH_PX / camera.scale;
            ctx.setLineDash([REFIT_DASH_PX / camera.scale, REFIT_DASH_PX / camera.scale]);
            ctx.stroke();
        });
    }
}

/** Tint every module a problem names, over the module's own shape. */
function drawFaults(ctx: CanvasRenderingContext2D, view: OverlayView): void {
    for (const index of view.faulty) {
        const placed = view.modules[index];
        if (placed === undefined) continue;
        // The whole body, barrel and bell included, as it is in the way.
        const spec = bodySpec(placed);
        // A module with no interior has no box to tint; `drawLeftOut` marks it.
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
}

/**
 * A dashed ring with a cross in it where each module the ship leaves out sits,
 * the same size at any zoom, since the module itself is drawn as nothing and
 * this is what there is to click to select it again.
 */
function drawLeftOut(ctx: CanvasRenderingContext2D, view: OverlayView, camera: Camera): void {
    const r = LEFT_OUT_RADIUS_PX / camera.scale;
    const dash = LEFT_OUT_DASH_PX / camera.scale;
    ctx.save();
    ctx.strokeStyle = LEFT_OUT;
    ctx.lineWidth = SELECTION_WIDTH_PX / camera.scale;
    for (const spec of view.modules) {
        if (!leftOut(spec)) continue;
        const at = blockCentre(spec);
        const d = r * 0.5;
        ctx.setLineDash([dash, dash]);
        ctx.beginPath();
        ctx.arc(at.x, at.y, r, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(at.x - d, at.y - d);
        ctx.lineTo(at.x + d, at.y + d);
        ctx.moveTo(at.x - d, at.y + d);
        ctx.lineTo(at.x + d, at.y - d);
        ctx.stroke();
    }
    ctx.restore();
}

/**
 * How far each core reaches, as a dashed circle, and every module that needs
 * a core and is out of reach of all of them, tinted and outlined: it will not
 * work in a battle (`ShipDesign.coveredBy`).
 */
function drawControl(ctx: CanvasRenderingContext2D, design: ShipDesign, camera: Camera): void {
    const lineWidth = SELECTION_WIDTH_PX / camera.scale;
    ctx.save();
    ctx.strokeStyle = CONTROL_REACH_LINE;
    ctx.lineWidth = lineWidth;
    ctx.setLineDash([CONTROL_DASH_PX / camera.scale, CONTROL_DASH_PX / camera.scale]);
    for (const core of design.cores) {
        const module = design.modules[core]!;
        const at = blockCentre(module.spec);
        ctx.beginPath();
        ctx.arc(at.x, at.y, module.stats.controlRadius, 0, TAU);
        ctx.stroke();
    }
    ctx.restore();
    design.coveredBy?.forEach((cores, m) => {
        if (cores === null || cores.length > 0) return;
        const spec = design.modules[m]!.spec;
        const mid = moduleCentre(spec);
        ctx.save();
        ctx.translate(mid.x, mid.y);
        ctx.rotate(spec.angle ?? 0);
        outline(ctx, spec);
        ctx.fillStyle = OUT_OF_REACH_FILL;
        ctx.fill();
        ctx.strokeStyle = OUT_OF_REACH;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
        ctx.restore();
    });
}

/**
 * Outline every copy the selection draws, the grabbed one brightest.
 *
 * Showing the others is the whole point rather than a courtesy: an engine
 * placed eight times moves eight times when it is dragged once, and an editor
 * that let that come as a surprise would be worse than one with no assemblies
 * at all.
 */
function drawSelection(ctx: CanvasRenderingContext2D, view: OverlayView, camera: Camera): void {
    const lineWidth = SELECTION_WIDTH_PX / camera.scale;
    for (let i = 0; i < view.selected.length; i++) {
        const spec = view.modules[view.selected[i]!];
        if (spec === undefined) continue;
        // The block alone, which is what its handles size: a bell or barrel
        // outlined too would put the handle on the face it leaves from in the
        // middle of the outline, where a press meant to move the module lands.
        const mid = blockCentre(spec);
        ctx.save();
        ctx.translate(mid.x, mid.y);
        ctx.rotate(spec.angle ?? 0);
        ctx.strokeStyle = i === 0 ? SELECTION : SELECTION_LINKED;
        ctx.lineWidth = lineWidth;
        if (i > 0) ctx.setLineDash([lineWidth * 4, lineWidth * 3]);
        outline(ctx, spec);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
    }

    drawAssemblies(ctx, view, lineWidth, GROUP_BOX_MARGIN_PX / camera.scale);
}

/**
 * A path round the module, in its own frame: the box it declares, or the
 * corners it is drawn by. Left on the context to be filled or stroked.
 */
export function outline(ctx: CanvasRenderingContext2D, spec: ModuleSpec): void {
    const triangle = shapeOf(spec);
    ctx.beginPath();
    if (triangle === null) {
        ctx.rect(-spec.length / 2, -spec.width / 2, spec.length, spec.width);
        return;
    }
    ctx.moveTo(triangle[0]!, triangle[1]!);
    for (let i = 2; i < triangle.length; i += 2) ctx.lineTo(triangle[i]!, triangle[i + 1]!);
    ctx.closePath();
}

/** How long an arrowhead on it is, pixels. */
const TURN_ARROW_HEAD_PX = 8;
/** How thick its arc is, pixels. */
const TURN_ARROW_LINE_PX = 3;

/**
 * The turn arrow at `x, y`, on an arm from `fromX, fromY`, the point what it
 * is on turns about: a short arc of the circle about that point, through the
 * point grabbed, with a head at each end. `px` is a pixel in the units drawn in.
 */
export function drawTurnArrow(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    fromX: number,
    fromY: number,
    px: number,
    fill: string,
    edge: string,
): void {
    const { radius, along, sweep } = turnArrowArc(x, y, fromX, fromY, 1 / px);
    if (radius === 0) return;
    const start = along - sweep;
    const end = along + sweep;
    ctx.save();
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(fromX, fromY, radius, start, end);
    ctx.strokeStyle = edge;
    ctx.lineWidth = (TURN_ARROW_LINE_PX + 2) * px;
    ctx.stroke();
    ctx.strokeStyle = fill;
    ctx.lineWidth = TURN_ARROW_LINE_PX * px;
    ctx.stroke();
    const head = TURN_ARROW_HEAD_PX * px;
    for (const [angle, way] of [
        [start, -1],
        [end, 1],
    ] as const) {
        const ox = math.cos(angle);
        const oy = math.sin(angle);
        // Along the arc, the way it turns at this end.
        const tx = -oy * way;
        const ty = ox * way;
        const ex = fromX + radius * ox;
        const ey = fromY + radius * oy;
        ctx.beginPath();
        ctx.moveTo(ex + tx * head, ey + ty * head);
        ctx.lineTo(ex - tx * head * 0.4 + ox * head * 0.8, ey - ty * head * 0.4 + oy * head * 0.8);
        ctx.lineTo(ex - tx * head * 0.4 - ox * head * 0.8, ey - ty * head * 0.4 - oy * head * 0.8);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = edge;
        ctx.lineWidth = px;
        ctx.stroke();
    }
    ctx.restore();
}

/**
 * The handles on the selection, each drawn as what dragging it does: on one
 * module a double arrow at each corner and edge, the way it sizes it, and the
 * turn arrow that turns it on a short arm beyond the bow; on two touching
 * modules, a bar on the face they share with an arrow across it.
 *
 * The arm is drawn, not implied. A turn arrow floating off the module says nothing
 * about which module it belongs to on a busy layout, and the line also shows
 * the facing it is about to change — it points the way the module points.
 */
function drawHandles(ctx: CanvasRenderingContext2D, view: OverlayView, camera: Camera): void {
    if (view.handles.length === 0) return;
    const px = 1 / camera.scale;
    const lineWidth = HANDLE_EDGE_WIDTH_PX * px;
    const spec = view.modules[view.selected[0] ?? -1];

    for (const arrow of view.handles) {
        if (arrow.kind !== "rotate") continue;
        const from =
            arrow.fromX !== undefined && arrow.fromY !== undefined
                ? { x: arrow.fromX, y: arrow.fromY }
                : spec === undefined
                  ? null
                  : // What a module turns about: the middle of its block.
                    { x: spec.x, y: spec.y };
        if (from === null) continue;
        ctx.save();
        ctx.strokeStyle = SELECTION;
        ctx.lineWidth = lineWidth;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(arrow.x, arrow.y);
        ctx.stroke();
        ctx.restore();
        drawTurnArrow(ctx, arrow.x, arrow.y, from.x, from.y, 1 / camera.scale, HANDLE_FILL, HANDLE_EDGE);
    }

    // Every symbol's edge first, then every fill, so where two overlap neither's edge cuts across the other.
    for (const pass of [0, 1] as const) {
        for (const handle of view.handles) {
            if (handle.kind === "rotate") continue;
            ctx.save();
            ctx.translate(handle.x, handle.y);
            ctx.beginPath();
            symbol(ctx, handle, px);
            if (pass === 0) {
                ctx.lineJoin = "round";
                ctx.strokeStyle = HANDLE_EDGE;
                ctx.lineWidth = HANDLE_EDGE_WIDTH_PX * 2 * px;
                ctx.stroke();
            } else {
                ctx.fillStyle = HANDLE_FILL;
                ctx.fill();
            }
            ctx.restore();
        }
    }
}

/** Half the length of a handle's arrow, pixels. */
const ARROW_HALF_PX = 8;
/** How long and how wide an arrow's head is, pixels. */
const ARROW_HEAD_PX = 4.5;
/** Half the thickness of an arrow's shaft and of a seam's bar, pixels. */
const ARROW_SHAFT_PX = 1.5;
/** Half the length of a seam's or tip's bar, pixels. */
const BAR_HALF_PX = 7;

/**
 * The path of a handle's symbol about the origin, `px` metres a pixel, saying
 * what dragging it does: a double arrow the way a face or corner moves, a bar
 * with an arrow across it for a seam or tip, a cross for a point moved freely.
 */
function symbol(ctx: CanvasRenderingContext2D, handle: Handle, px: number): void {
    const angle = handle.angle ?? 0;
    if (handle.kind === "vertex" || handle.kind === "step") {
        const half = (ARROW_HALF_PX - 1) * px;
        for (let i = 0; i < 4; i++) arrowPath(ctx, angle + (i * math.PI) / 2, 0, half, px);
        return;
    }
    if (handle.kind === "seam" || handle.kind === "tip") {
        bar(ctx, angle, BAR_HALF_PX * px, ARROW_SHAFT_PX * px);
        const across = angle + math.HALF_PI;
        const half = (ARROW_HALF_PX - 1) * px;
        arrowPath(ctx, across, 0, half, px);
        arrowPath(ctx, across + math.PI, 0, half, px);
        return;
    }
    const half = ARROW_HALF_PX * px;
    arrowPath(ctx, angle, 0, half, px);
    arrowPath(ctx, angle + math.PI, 0, half, px);
}

/** A rectangle `half` long either side of the origin along `angle`, `thick` either side across it. */
function bar(ctx: CanvasRenderingContext2D, angle: number, half: number, thick: number): void {
    const c = cos(angle);
    const s = sin(angle);
    // Wound the way an arrow is, so where they overlap the fill covers both.
    ctx.moveTo(-half * c - thick * s, -half * s + thick * c);
    ctx.lineTo(half * c - thick * s, half * s + thick * c);
    ctx.lineTo(half * c + thick * s, half * s - thick * c);
    ctx.lineTo(-half * c + thick * s, -half * s - thick * c);
    ctx.closePath();
}

/** One arm of an arrow along `angle`, from `from` to its point at `to` from the origin. */
function arrowPath(ctx: CanvasRenderingContext2D, angle: number, from: number, to: number, px: number): void {
    const c = cos(angle);
    const s = sin(angle);
    const shaft = ARROW_SHAFT_PX * px;
    const head = ARROW_HEAD_PX * px;
    const neck = to - head;
    const at = (along: number, across: number) => [along * c - across * s, along * s + across * c] as const;
    const points = [at(from, shaft), at(neck, shaft), at(neck, head), at(to, 0), at(neck, -head), at(neck, -shaft), at(from, -shaft)];
    ctx.moveTo(...points[0]!);
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]!);
    ctx.closePath();
}

/**
 * One box around each drawn copy of a selected assembly, about everything it
 * holds — and a faint one around the assembly a selected module sits in.
 *
 * Corners rather than centres, and every module's own corners after its own
 * rotation, so an assembly of turned parts is boxed by what it actually covers
 * rather than by a rectangle its contents stick out of.
 */
function drawAssemblies(ctx: CanvasRenderingContext2D, view: OverlayView, lineWidth: number, margin: number): void {
    for (const assembly of view.assemblies) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const index of assembly.modules) {
            const placed = view.modules[index];
            if (placed === undefined) continue;
            const spec = bodySpec(placed);
            const angle = spec.angle ?? 0;
            const c = Math.cos(angle);
            const s = Math.sin(angle);
            const halfL = spec.length / 2;
            const halfW = spec.width / 2;
            const triangle = shapeOf(spec);
            const mid = moduleCentre(spec);
            const points: (readonly [number, number])[] = [];
            if (triangle === null) {
                points.push([halfL, halfW], [halfL, -halfW], [-halfL, halfW], [-halfL, -halfW]);
            } else {
                for (let v = 0; v < triangle.length; v += 2) points.push([triangle[v]!, triangle[v + 1]!]);
            }
            for (const [ox, oy] of points) {
                const x = mid.x + ox * c - oy * s;
                const y = mid.y + ox * s + oy * c;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
        if (!(maxX > minX) && !(maxY > minY)) continue;

        ctx.save();
        ctx.strokeStyle = assembly.context ? GROUP_CONTEXT : assembly.primary ? GROUP_SELECTION : GROUP_LINKED;
        ctx.lineWidth = lineWidth;
        // Dashed for everything that is not the copy being edited, so the one a
        // drag would move reads as solid the way a grabbed module does.
        if (!assembly.primary) ctx.setLineDash([lineWidth * 4, lineWidth * 3]);
        ctx.strokeRect(minX - margin, minY - margin, maxX - minX + margin * 2, maxY - minY + margin * 2);
        ctx.setLineDash([]);
        ctx.restore();
    }
}

/**
 * The centre-of-mass mark: a ringed crosshair.
 *
 * Drawn by whatever needs it rather than by one caller, because the same glyph
 * has to appear on the hull and at the centre of the envelope. The envelope's
 * zero *is* the centre of mass — it is the point the accelerations act on —
 * and drawing the identification rather than asserting it in a caption is the
 * cheapest way to say so. Symmetric about both axes, so it reads the same
 * through the renderer's y flip as it does in screen space.
 */
function crosshair(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, lineWidth: number): void {
    ctx.strokeStyle = CENTRE_OF_MASS;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.moveTo(x - r * 1.6, y);
    ctx.lineTo(x + r * 1.6, y);
    ctx.moveTo(x, y - r * 1.6);
    ctx.lineTo(x, y + r * 1.6);
    ctx.stroke();
}

/**
 * Where the ship balances, in the blueprint's own frame.
 *
 * Worth a mark of its own because it is the one derived quantity with a
 * *place*: thrust off the centre of mass turns the ship, so a layout's
 * handling is largely a statement about where this mark sits relative to the
 * engines, and nothing else on the canvas says where it is.
 */
/** The ship's centre line, y = 0, across the whole view: `reach` metres either side of the view's middle. */
function drawCentreLine(ctx: CanvasRenderingContext2D, camera: Camera, reach: number, on: boolean): void {
    ctx.strokeStyle = on ? CENTRE_LINE_ON : CENTRE_LINE;
    ctx.lineWidth = (on ? SELECTION_WIDTH_PX : 1) / camera.scale;
    ctx.setLineDash([CENTRE_LINE_DASH_PX / camera.scale, CENTRE_LINE_DASH_PX / camera.scale]);
    ctx.beginPath();
    ctx.moveTo(camera.x - reach, 0);
    ctx.lineTo(camera.x + reach, 0);
    ctx.stroke();
    ctx.setLineDash([]);
}

function drawGuides(ctx: CanvasRenderingContext2D, guides: readonly number[], camera: Camera): void {
    if (guides.length === 0) return;
    ctx.strokeStyle = GUIDE;
    ctx.lineWidth = 1 / camera.scale;
    ctx.setLineDash([GUIDE_DASH_PX / camera.scale, GUIDE_DASH_PX / camera.scale]);
    ctx.beginPath();
    for (let i = 0; i < guides.length; i += 4) {
        ctx.moveTo(guides[i]!, guides[i + 1]!);
        ctx.lineTo(guides[i + 2]!, guides[i + 3]!);
    }
    ctx.stroke();
    ctx.setLineDash([]);
}

/** Where the centre line leaves the view ahead of the ship, a mark saying that way is its bow. */
function drawBow(ctx: CanvasRenderingContext2D, widthPx: number, heightPx: number, ratio: number): void {
    // The line's height on the screen, from the world transform still in place.
    const m = ctx.getTransform();
    const y = m.f;
    if (!(y > BOW_PX * ratio && y < heightPx - BOW_PX * ratio) || !(m.a > 0)) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `${11 * ratio}px ui-monospace, monospace`;
    ctx.textBaseline = "middle";
    const text = "bow";
    const size = BOW_PX * ratio;
    const tip = widthPx - BOW_GAP_PX * ratio;
    const textWidth = ctx.measureText(text).width;
    const left = tip - size - 4 * ratio - textWidth;
    ctx.fillStyle = BOW_BACK;
    ctx.fillRect(left - 3 * ratio, y - size * 0.8, tip - left + 6 * ratio, size * 1.6);
    ctx.fillStyle = BOW;
    ctx.fillText(text, left, y);
    ctx.beginPath();
    ctx.moveTo(tip, y);
    ctx.lineTo(tip - size, y - size * 0.6);
    ctx.lineTo(tip - size, y + size * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function drawCentreOfMass(ctx: CanvasRenderingContext2D, design: ShipDesign, camera: Camera): void {
    crosshair(ctx, design.centreOfMassX, design.centreOfMassY, CENTRE_OF_MASS_RADIUS_PX / camera.scale, SELECTION_WIDTH_PX / camera.scale);
}

/** The holding curve's colour shaded towards a full turn's by `turn`, 0 to 1, at `alpha`. */
function turnColour(turn: number, alpha = 1): string {
    const t = Math.min(1, Math.abs(turn));
    const [r, g, b] = ENVELOPE_RGB.map((from, k) => Math.round(from + (TURN_RGB[k]! - from) * t));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Two curved arrows round the centre of mass, spinning the way a burn turns
 * the ship, as opaque as the turn is hard: `turn` is its share of the most the
 * ship turns with that way, positive to port.
 */
function drawTurn(ctx: CanvasRenderingContext2D, design: ShipDesign, camera: Camera, turn: number, time: number): void {
    if (turn === 0) return;
    const sense = turn > 0 ? 1 : -1;
    const r = TURN_RADIUS_PX / camera.scale;
    const head = r * 0.35;
    const sweep = 1.9;
    const { centreOfMassX: x, centreOfMassY: y } = design;
    // Never quite invisible, so a slight turn still shows.
    ctx.strokeStyle = ctx.fillStyle = turnColour(1, 0.25 + 0.75 * Math.min(1, Math.abs(turn)));
    ctx.lineWidth = 2.5 / camera.scale;
    for (let k = 0; k < 2; k++) {
        // The world frame is y up, so a positive angle is anticlockwise: to port.
        const from = sense * time * TURN_SPIN + k * math.PI;
        const to = from + sense * sweep;
        ctx.beginPath();
        ctx.arc(x, y, r, from, to, sense < 0);
        ctx.stroke();
        // The head at the leading end, pointing along the arc.
        const tipX = x + cos(to) * r;
        const tipY = y + sin(to) * r;
        const alongX = -sin(to) * sense;
        const alongY = cos(to) * sense;
        ctx.beginPath();
        ctx.moveTo(tipX + alongX * head, tipY + alongY * head);
        ctx.lineTo(tipX + cos(to) * head * 0.6, tipY + sin(to) * head * 0.6);
        ctx.lineTo(tipX - cos(to) * head * 0.6, tipY - sin(to) * head * 0.6);
        ctx.closePath();
        ctx.fill();
    }
}

/**
 * The acceleration available in every direction, as two closed curves.
 *
 * Four numbers on a panel say a ship accelerates hard forwards and poorly
 * sideways; only the curve shows which diagonal it is worst in, and whether a
 * layout is merely weak abeam or has a direction it cannot push at all — the
 * dent that says an engine is missing.
 *
 * **The filled blue curve is what the ship can use holding its heading; past
 * it is all it can push each way if it lets itself turn** (`Envelopes.pushing`),
 * shaded from blue to red by how hard. The gap is what
 * KSP shows as a centre of thrust offset from the centre of mass, in the units
 * that matter here: a lopsided layout either gives up acceleration or turns,
 * and two curves make that a shape the eye reads at a glance.
 *
 * Drawn at a fixed size in the corner rather than over the ship, because it is
 * an acceleration and not a distance, and overlaying it on metres would invite
 * reading it as reach.
 *
 * **In the ship's own orientation**: +x to the right and +y up, exactly as the
 * deck plan beside it is drawn. The curve is read by comparing it against the
 * ship, so any other convention makes it a puzzle — a layout that accelerates
 * hard fore and aft draws a curve long across the same axis its hull is long
 * on, and turning the widget by a right angle turns that agreement into an
 * apparent contradiction.
 *
 * Those two are *thrust*. The third, dotted, is how much of its fuel's worth
 * the holding push gets (`Envelopes.efficiency`), with the rim at every engine
 * burning at its best: a diagonal does worse than either axis it splits, since
 * thrust adds as vectors and propellant as numbers, and so does any direction
 * held by engines pushing against each other.
 *
 * **Small, only the filled blue curve**, scaled to fill the disc: the push past
 * it and the efficiency are for the expanded view.
 */
function drawEnvelope(
    ctx: CanvasRenderingContext2D,
    view: OverlayView,
    envelope: Envelopes,
    widthPx: number,
    heightPx: number,
    bearing: number | null,
    expanded: boolean,
): void {
    let peak = 0;
    let held = 0;
    for (let i = 0; i < envelope.samples; i++) {
        peak = max(peak, envelope.pushing[i]!);
        held = max(held, envelope.holding[i]!);
    }
    if (!(peak > 0)) return;
    // The curves' scale: the most it can push at all, or small, the most it can push holding its heading.
    const scale = expanded || !(held > 0) ? peak : held;

    const disc = envelopeDisc(widthPx, heightPx, expanded);
    const { x: cx, y: cy, radius } = disc;
    if (expanded) {
        drawWindow(ctx, disc);
        // The rim, inside which pointing asks for part of the thrust and beyond which all of it.
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, TAU);
        ctx.strokeStyle = WINDOW_EDGE;
        ctx.lineWidth = 1;
        ctx.stroke();
    }

    if (view.design !== null) silhouette(ctx, view.design, cx, cy, radius);

    /** Trace one curve, scaled against `scale` so the gap is to scale, or against `against`. */
    const trace = (values: Float64Array, against = scale): void => {
        ctx.beginPath();
        for (let i = 0; i < envelope.samples; i++) {
            // Samples run anticlockwise from the bow in the ship's frame. Screen y
            // grows downward where the world's grows up, so only y is negated —
            // which is the same flip `draw` applies to the deck plan.
            const angle = (TAU * i) / envelope.samples;
            const r = (values[i]! / against) * radius;
            const x = cx + cos(angle) * r;
            const y = cy - sin(angle) * r;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.closePath();
    };

    // The push past the holding curve first, between the two, each stretch
    // shaded by how hard it turns the ship.
    const at = (values: Float64Array, i: number): { x: number; y: number } => {
        const angle = (TAU * i) / envelope.samples;
        const r = (values[i % envelope.samples]! / scale) * radius;
        return { x: cx + cos(angle) * r, y: cy - sin(angle) * r };
    };
    for (let i = 0; expanded && i < envelope.samples; i++) {
        const j = (i + 1) % envelope.samples;
        if (!(envelope.pushing[i]! > envelope.holding[i]!) && !(envelope.pushing[j]! > envelope.holding[j]!)) continue;
        const turn = (Math.abs(envelope.turn[i]!) + Math.abs(envelope.turn[j]!)) / 2;
        const [a, b, c, d] = [at(envelope.holding, i), at(envelope.holding, j), at(envelope.pushing, j), at(envelope.pushing, i)];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.lineTo(d.x, d.y);
        ctx.closePath();
        ctx.fillStyle = turnColour(turn, 0.22);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(c.x, c.y);
        ctx.strokeStyle = turnColour(turn);
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }

    trace(envelope.holding);
    ctx.fillStyle = ENVELOPE_FILL;
    ctx.fill();
    // Wide and faint under the edge, so a curve that is all but a line still reads as one.
    ctx.lineJoin = "round";
    ctx.strokeStyle = ENVELOPE_FILL;
    ctx.lineWidth = ENVELOPE_LEAST_WIDTH_PX;
    ctx.stroke();
    ctx.strokeStyle = ENVELOPE;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.lineJoin = "miter";

    if (expanded) {
        trace(envelope.efficiency, 1);
        ctx.strokeStyle = ENVELOPE_EFFICIENCY;
        ctx.lineWidth = 1;
        ctx.setLineDash([1, 2]);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    // The origin, marked as what it is: the ship's centre of mass, with every
    // radius an acceleration of it. Without it the curve has no zero, and a
    // lobed shape with no centre cannot be read as a magnitude at all.
    crosshair(ctx, cx, cy, 3.5, 1.5);

    // The direction being pointed at, out to the edge of the widget, while the
    // ship above burns its engines the way it would to push that way.
    // The acceleration the pointer asks for, as far as the holding curve allows.
    const pointed = bearing === null ? null : pointedThrust(envelope, bearing, view.envelopeReach ?? 1);
    if (bearing !== null && pointed !== null) {
        ctx.strokeStyle = ENVELOPE;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + cos(bearing) * radius, cy - sin(bearing) * radius);
        ctx.stroke();
        const r = min(radius, (pointed.acceleration / scale) * radius);
        ctx.fillStyle = ATTACK_POINTED;
        ctx.beginPath();
        ctx.arc(cx + cos(bearing) * r, cy - sin(bearing) * r, 3, 0, TAU);
        ctx.fill();
    }
    // And at the part thrust the pointer asks for, rounded so a twitch of the pointer does not work it out again.
    const share = pointed === null ? 1 : Math.round(pointed.share * 50) / 50;
    // Past the holding curve even at full thrust, which the dotted curve is not.
    const past = pointed !== null && pointed.most > pointed.holding;
    const part = expanded && view.design !== null && share > 0 && (share < 1 || past);
    if (part) {
        trace(partEfficiency(view.design!, envelope, share), 1);
        ctx.strokeStyle = ENVELOPE_PART_EFFICIENCY;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    // The most it can use, holding its heading; the heading cost is in the report.
    ctx.fillStyle = ENVELOPE_LABEL;
    ctx.font = "11px ui-monospace, monospace";
    ctx.textAlign = "right";
    ctx.fillText(`max ${inUnits([held], "m/s²")}`, widthPx - ENVELOPE_MARGIN_PX, cy + radius + 14);
    if (bearing !== null && pointed !== null) {
        // Each as what is asked for over the most there is, or the most alone at full thrust.
        const full = !part;
        const percent = (share: number): string => `${Math.round(share * 100)}%`;
        // The first slash only: the second is the unit's.
        const thrustText =
            share >= 1 ? inUnits([pointed.most], "m/s²") : inUnits([pointed.acceleration, pointed.most], "m/s²").replace("/", " / ");
        // Efficiency as the specific impulse it amounts to, the part-thrust figure in its own curve's colour.
        const isp = (efficiency: number): string => `${Math.round(view.design === null ? 0 : efficiencyIsp(view.design, efficiency))}`;
        const best = isp(curveAt(envelope.efficiency, bearing));
        const efficiency: Run[] = full
            ? [{ text: `Efficiency: ${best} s`, colour: ENVELOPE_EFFICIENCY }]
            : !(curveAt(envelope.efficiency, bearing) > 0)
              ? [
                    { text: "Efficiency: ", colour: ENVELOPE_EFFICIENCY },
                    { text: `${isp(curveAt(partEfficiency(view.design!, envelope, share), bearing))} s`, colour: ENVELOPE_PART_EFFICIENCY },
                ]
              : [
                    { text: "Efficiency: ", colour: ENVELOPE_EFFICIENCY },
                    { text: isp(curveAt(partEfficiency(view.design!, envelope, share), bearing)), colour: ENVELOPE_PART_EFFICIENCY },
                    { text: ` / ${best} s`, colour: ENVELOPE_EFFICIENCY },
                ];
        const lines: (string | Run | readonly Run[])[] = [
            `${degrees(bearing)}: ${share >= 1 ? "max" : `${percent(share)} / max`}`,
            { text: `Available thrust: ${thrustText}`, colour: ENVELOPE },
            ...(expanded ? [efficiency] : []),
        ];
        const turn = view.envelopeBurn?.turn ?? 0;
        if (turn !== 0) {
            lines.splice(2, 0, {
                text: `Turns it to ${turn > 0 ? "port" : "starboard"}: ${percent(Math.abs(turn))}`,
                colour: turnColour(turn),
            });
        }
        // How long the fuel lasts at the burn pointed at.
        const burn = view.envelopeBurn;
        if (burn != null && Number.isFinite(burn.endurance)) lines.push(`Burns for ${clock(burn.endurance)}`);
        pointedLabel(ctx, lines, widthPx - ENVELOPE_MARGIN_PX, cy - radius);
    }
    ctx.textAlign = "left";
}
