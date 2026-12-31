import {
    CompanionTask,
    approachesOf,
    approachTurn,
    hullMountGeometry,
    BEAM_STALK_WIDTH,
    lensDiscRadius,
    IMPACT_BEAM,
    IMPACT_BURST,
    IMPACT_EXIT,
    IMPACT_MUZZLE,
    IMPACT_ROUND,
    BAY_CRAFT_BUILDING,
    BAY_CRAFT_READY,
    BAY_CRAFT_SERVICING,
    BAY_FIELD_REACH,
    bayDoor,
    bayDoorLeaves,
    bayInside,
    bayWall,
    isDomed,
    isHullMount,
    LANCE_BASE_SHARE,
    LANCE_PRONG_SHARE,
    UNPAINTED,
    math,
    nozzleOffset,
    nozzleReach,
    HEIGHTS,
    HULL_LAYER,
    landedIndex,
    layerCount,
    OWN_LAYERS,
    plumeIntensity,
    plumeLayers,
    WEAPONS_LAYER,
    PLUME_POWER_PER_NEWTON,
    PLUME_RAYS,
    SHELL_CALIBRES,
    engineGeometry,
    isMagnetic,
    type GunStats,
    type ModuleSpec,
    originOf,
    type ShipDesign,
    type Livery,
    type ShipView,
    Snapshot,
    type JumpView,
    insetTriangle,
    fillOf,
    shapeOf,
    ROBOT_VIEW_STRIDE,
    ROBOT_BERTH_PITCH,
    BATTERY_ENERGY_PER_VOLUME,
    FUEL_DENSITY,
    GENERATOR_POWER_PER_VOLUME,
    METAL_DENSITY,
    type ModuleStats,
    berthGrid,
    berthsRobots,
    COMPANION_BERTH,
    COMPANION_SCALE,
    COMPANION_VIEW_STRIDE,
    isCompanionCore,
    edgeFade,
    DUD_INTEGRITY,
    PROBE_RADIUS,
    TubeFlow,
} from "../sim/index.js";
import { BACKGROUND, BEYOND, bubbleOf, bubbleSegments, GRID, Segments, WELL, WELL_ARM_PX, WELL_PULLS } from "./backdrop.js";
import { barrelLines, drawBarrels, MIN_BARREL_PX } from "./barrels.js";
import { capEdge, hullBlockPolygon, hullFrontPolygon } from "./hullMountShape.js";
import { DEFAULT_LIGHT, fighterHeight, shadowTint, THICK_SHADOW_M, type Light } from "./light.js";
import { RoundedParts, type Level } from "./roundedLights.js";
import {
    BEVEL_DARK,
    BEVEL_LIGHT,
    BEVEL_OF_RADIUS,
    BEVEL_STRIDE,
    bevelQuad,
    bevelsOf,
    drawnMounts,
    isBevelled,
    MIN_BEVEL_LIT,
    MIN_BEVEL_PX,
} from "./bevels.js";
import { COMPANION_MIN_PX, companionsOf, scrapesOf } from "./companionPoses.js";
import { ROBOT_GLOW, ROBOT_WORKS_AT, robotFlicker, robotLight, robotSparks } from "./robotWork.js";
import { scrapeSparks, SPARK_TRAIL, workLight, workSparks } from "./companionWork.js";
import { paintCompanion, paintCompanionShadow, type CompanionColours } from "./companionPaint.js";
import { ROBOT_LENGTH } from "./robot.js";
import { lightLook, paintPlainRobot, paintRobot, paintRobotGauges, paintRobotShadow, robotTurn } from "./robotPaint.js";
import { cylinderShade, domeShade, lightSlope, sphereShade } from "./shading.js";
import { engineLayout } from "./engineLayout.js";
import { gridStep, type Camera } from "./camera.js";
import {
    armFills,
    fillAlpha,
    fillColour,
    isFighterModule,
    isFitted,
    moduleFills,
    padMark,
    paintedSide,
    PORT_COLLAR_SHARE,
    PORT_COLLAR_WIDTH,
    drawnExit,
    BARREL,
    CLAW_ARM,
    CLAW_KNUCKLE,
    ringBars,
    ringThickness,
    type Fill,
    warheadLines,
} from "./moduleFills.js";
import {
    describeRange,
    insetAt,
    insetFor,
    insetsFor,
    labelAlong,
    labelBeside,
    onScreen,
    type Inset,
    type InsetArea,
    type InsetShip,
    type LabelAt,
    type ViewPoint,
} from "./inset.js";
import {
    hullReach,
    stripsFor,
    type StripZoom,
    stripTileAt,
    stripTileUnder,
    type StripColumn,
    type StripLosses,
    type StripShip,
    type Strips,
    type StripTile,
} from "./fleetStrip.js";
import { fighterColours, markerOf, NEUTRAL, shipColours, teamLivery, teamName } from "./teams.js";
import { armKnuckles, armLinks, clawFront } from "./clawArms.js";
import { clawPose, hasArms, poseClawsIn, tubeTipAt, type ClawPose } from "./clawPose.js";
import {
    TUBE_BORE,
    TUBE_COLLAR,
    TUBE_FUEL,
    TUBE_GLASS,
    TUBE_GLASS_SHOWS,
    TUBE_HEAT,
    TUBE_FLECK_DARK,
    TUBE_FLECK_LIGHT,
    TUBE_TIP,
    tubeNozzle,
    tubeRadius,
    tubeSparks,
    tubeFlecks,
} from "./clawTube.js";
import { RESOURCE_COLOURS } from "./resources.js";
import { tilePattern } from "./tilePattern.js";
import { forgetPatternTile, patternColour, patternTile, patternTransform, tileKey } from "./livery.js";
import {
    forgetWearTile,
    SOOT,
    SOOT_ALPHA,
    turretWearLie,
    turretWearTransform,
    wearLevel,
    wearSeed,
    wearShows,
    wearTile,
    wearTransform,
} from "./wear.js";

export { teamColour } from "./teams.js";
import { beamAlpha, BEAM_GLOW_ALPHA, flooredFade, legibleWidth, plumeAlpha, tracerAlpha } from "./strokes.js";
import { glowOpacity, glowShare, roundBrightness, roundTemperature, subPixelFade } from "./heat.js";
import { flashExtent, flashFade, flashPosition, muzzleWedge, type Flashes } from "./flashes.js";
import { clipToStart, exposureEnds, flashSamples, shutterWeight, shutterWeightSince } from "./exposure.js";
import { flameSprite, rgba, SHARDS, sprite, WEDGE_HEADROOM, WEDGE_STEPS, wedgeBox, wedgeSprite } from "./sprites.js";
import { drawGlows, Lights, type Transform } from "./glows.js";
import { Overshadowed } from "./blocks.js";
import { Income, incomeText } from "./income.js";
import { LIGHT_GAIN, LightField, type Seen } from "./lightField.js";
import { FILL_KEPT } from "../sim/fuel.js";
import { LEAK_LINGER } from "../sim/snapshot.js";
import { eachCloudPuff, eachPuff, type Cloud, type Fills, type Hole, type Pose, type Puff } from "./vapour.js";
import { Poses } from "./poses.js";
import { bit, bitCount, seedOf, spark, sparkColour, sparkCount, sparkFade, sprayOf, type Bit, type Spark } from "./particles.js";
import type { PixiCanvas } from "./pixiCanvas.js";
import { coastPath, frameOf, PATH_POINTS, type Paths } from "./planning.js";
import type { Solid3D } from "./solid3d.js";
import {
    drawJump,
    drawProbe,
    drawProbeCircle,
    drawPushes,
    jumpFlash,
    lightComing,
    probeCountdown,
    PROBE_GLOW,
    PROBE_LIGHT,
    PROBE_LIGHT_REACH,
    PROBE_WHITE,
    probeScale,
} from "./probe.js";
import {
    iconAlpha,
    ICON_MAX_ALPHA,
    ICON_OUTLINE,
    ICON_PX,
    iconShape,
    isWreckage,
    LONG_ICON_OUTLINE,
    LONG_ICON_SCALE,
    SQUARE_ICON_HALF,
    tooSmall,
} from "./icons.js";

const { cos, floor, sin, length, max, min, PI, sqrt, TAU } = math;

/**
 * A snapshot drawn as calls on a Canvas2D context.
 *
 * On screen the context is `PixiCanvas`, a Canvas-shaped facade over Pixi, so
 * this file is the one source for what everything looks like, drawn in its true
 * order; what is hot moves out to shared geometry (`hullLayer.ts`) one thing at
 * a time (ROADMAP.md §8 step 17). It is a function of a snapshot, with no access
 * to the simulation and no state of its own beyond the camera.
 *
 * It knows no game rules. Everything it draws, it draws because the snapshot
 * says so: module boxes from the design, barrels from turret bearings, tracers
 * from projectile velocity. It never asks who is winning.
 */

/**
 * Colours, chosen so the three layers of a turret always separate. The sides'
 * own palettes are in `teams.ts`.
 *
 * A mount is drawn as its module box, then the sector it can traverse through,
 * then the barrel — and the ordering of *values* is what makes all three
 * legible rather than the ordering of hues. The sweep is a pale wash, so it
 * shows over the dark field as well as over the hull; the barrel is dark, so
 * it shows against that wash. A barrel never leaves its own sector — the two
 * share a radius — so it only ever has to contrast with the sweep, which is
 * why it can afford to be the darkest thing on the ship.
 *
 * The sweep is deliberately not team-tinted. It marks where a gun *could*
 * point rather than anything belonging to the ship, and colouring it by team
 * made it read as hull.
 */
const TRACER = "#ffe6a8";
const TRACER_GLOW = "#ffb2a888";
/** A shattered module's fragments, flying on: unlit steel. */
const WRECKAGE = "#8a8f94";
/**
 * A round passing through a hull, drawn as though seen through it. Null hides
 * that part, leaving only the flashes along its path.
 */
const TRACER_INSIDE: string | null = "#ffe6a840";
const TRACER_GLOW_INSIDE: string | null = null;

/**
 * Where a gun or a weapon engine will fire, faintly: on target and about to,
 * not yet, and pointing into its own ship where it will not.
 */
const TRIGGER_ON = "#ffd76a2e";
const TRIGGER_OFF = "#9fb6d61a";
const TRIGGER_FOULED = "#ff5a5a24";
/** A band's fill and edge colours. */
interface BandColours {
    readonly fill: string;
    readonly edge: string;
}
/** The band of ranges a ship's doctrine closes to, against the enemy it wants. */
const ATTACK_BAND: BandColours = { fill: "#ff9a3c14", edge: "#ff9a3c66" };
/** The band a ship stays inside round what it is escorting. */
const ESCORT_BAND: BandColours = { fill: "#7fd6c214", edge: "#7fd6c266" };
/** Where a ship turns its target to, out to the band. */
const ATTACK_LINE = "#7fd6c2b0";
const ATTACK_DASH_PX = 6;
const ATTACK_LINE_PX = 1.5;

/** Where a gun's barrel is pointing now, along its wedge, in battle. */
const BARREL_LINE = "#e6edf566";
const BARREL_LINE_PX = 1;
/** The narrowest a firing wedge's sides are drawn, in pixels; a gun's are a calibre wide otherwise. */
const MIN_TRIGGER_PX = 3;

/**
 * Which arcs a ship is drawn with: none, where each gun may point, or that and
 * where each gun and weapon engine will fire, with the band a ship's doctrine
 * closes to where it is known.
 */
export type Arcs = "none" | "firing" | "trigger" | "threat";

/** The next of `Arcs`, as the key that cycles them steps through: `threat` only `withThreat`, as a battle has. */
export function nextArcs(arcs: Arcs, withThreat = false): Arcs {
    if (arcs === "none") return "firing";
    if (arcs === "firing") return "trigger";
    return arcs === "trigger" && withThreat ? "threat" : "none";
}

/** The arcs each ship is drawn with: none of its own where the view shows the threat (`render/planning.ts`) instead. */
export function shipArcs(arcs: Arcs): Arcs {
    return arcs === "threat" ? "none" : arcs;
}

/** What a button cycling `Arcs` reads. */
export const ARC_LABELS: Record<Arcs, string> = {
    none: "Arcs: off",
    firing: "Arcs: where guns point",
    trigger: "Arcs: where guns fire",
    threat: "Arcs: where enemy guns reach",
};

/** What that button's tooltip says each setting draws. */
export const ARC_TITLES: Record<Arcs, string> = {
    none: "No arcs drawn. Press for where guns point, then where guns fire (A)",
    firing: "Where guns point: a grey fan round each gun, over every bearing it can turn to, red-orange where its own ship is in the way. Press for where guns fire (A)",
    trigger:
        "Where guns fire: where each gun can point, a wedge out to its reach where it will fire, the band of ranges the ship closes to and the bearings it fights on. Press to turn arcs off (A)",
    threat: "Where enemy guns reach",
};

/**
 * One colour of a key beside the view, and what it marks, as it is drawn: a
 * translucent `colour` over the canvas with `edge` round it, or a dashed line
 * in `edge`.
 */
export interface KeyEntry {
    readonly label: string;
    readonly colour: string;
    readonly edge: string;
    readonly line?: boolean;
}

/** The key that cycles `Arcs`: alone in the editors, with Ctrl or Cmd on a battle, where alone it picks a side. */
export const ARCS_KEY = "a";

/** The key that toggles rounds and beams between light and their side's colours. */
export const TEAM_SHOTS_KEY = "c";

/** The key that shows and hides each side's ships down the view's edges. */
export const STRIPS_KEY = "t";

const BEAM = "#3df72c";
const BEAM_GLOW = "#a8f132";

/**
 * Width of a round's halo at its widest, in calibres: every round has one,
 * as bright as the round (`glowOpacity`), widest once overexposed (`glowShare`).
 * Proportional to the round, so close up a heavy round's is large and a light
 * one's small.
 */
const GLOW_CALIBRES = 9;

/**
 * Smallest widths anything is drawn at on screen, in pixels.
 *
 * Zoomed out, honest widths go to a fraction of a pixel and detail that
 * carries meaning stops being drawn at all: a barrel — a few centimetres of
 * steel — disappears, taking with it the only indication of where a turret is
 * pointing. Below these floors a stroke is therefore drawn wider than life.
 * Above them the true width wins and what is on screen is to scale.
 *
 * The glow's floor is for a round's widest halo, so that an overexposed round
 * far out still shows one around it.
 */
const MIN_GLOW_PX = 6;
/** A beam's halo, in its widths, and its floor on screen: kept apart from a tracer's. */
const BEAM_GLOW_WIDTHS = 5;
/** How far a beam's glow reaches to either side, as a share of `BEAM_GLOW_WIDTHS` of it: past the half, as it fades out to its edge. */
const BEAM_GLOW_REACH = 0.8;
/** Its brightness at the middle beside the flat stroke it replaced, which was as bright edge to edge. */
const BEAM_GLOW_BOOST = 1.2;
/** The glow where a beam leaves its emitter: its reach as a share of the beam's glow's width, and how bright beside the beam. */
const BEAM_EMITTER_REACH = 0.6;
const BEAM_EMITTER_BRIGHTNESS = 0.6;
/** Pixels across a beam is drawn as a rod lit across it, under which it is a line. */
const MIN_ROD_PX = 2;
const MIN_BEAM_GLOW_PX = 3;
/** Wreckage's floor. */
const MIN_TRACER_PX = 0.1;
/** A hot round narrower than this is drawn this wide and dimmed for it (`roundBrightness`), its light spread over a pixel. */
const MIN_ROUND_PX = 1;
/** Fainter than this, a round is not drawn: too dim to see. */
const MIN_ROUND_BRIGHTNESS = 0.01;
/** A flash is never smaller than this on screen, however far out the camera is. */
const MIN_FLASH_PX = 1;

/** A tank's wall as drawn round the fuel in it, as a share of its smaller side. */
const TANK_INSET = 0.15;
/** About how far in from every side of a convex outline its middle is: twice its area over its perimeter, m. */
function innerRadius(vertices: readonly number[]): number {
    let area = 0;
    let perimeter = 0;
    const n = vertices.length / 2;
    for (let k = 0; k < n; k++) {
        const ax = vertices[2 * k]!;
        const ay = vertices[2 * k + 1]!;
        const bx = vertices[(2 * k + 2) % vertices.length]!;
        const by = vertices[(2 * k + 3) % vertices.length]!;
        area += ax * by - bx * ay;
        perimeter += Math.hypot(bx - ax, by - ay);
    }
    return perimeter > 0 ? Math.abs(area) / perimeter : 0;
}

/** How far in a gauge sits past the bevel round its store, in bevels. */
const GAUGE_BEVEL_CLEAR = 1.25;
/** The furthest in a gauge is ever set, as a share of its store's smaller side, so a wide bevel never hides it. */
const GAUGE_MOST_INSET = 0.3;
/** A store's gauge: its whole capacity in this, and what it holds over it. */
const FUEL_TRACK = "#1a1d22";
/**
 * What a store holds, in its cost's colour (`RESOURCE_COLOURS`), taken this
 * far towards its track: flat colour on a lit, shaded hull reads as glowing.
 */
const GAUGE_DIM = 0.3;
/** Metal further, being grey: dimmed as little as the others it reads as bare light. */
const METAL_DIM = 0.45;
const FUEL = towardsTrack(RESOURCE_COLOURS.fuel, GAUGE_DIM);
const METAL = towardsTrack(RESOURCE_COLOURS.metal, METAL_DIM);
/** Charge, the third store: electric violet, the other hue the sides leave free. */
const CHARGE = towardsTrack("#9b7bff", GAUGE_DIM);

/** `colour` taken `share` of the way to the gauges' track, as `#rrggbb`. */
function towardsTrack(colour: string, share: number): string {
    const from = rgba(colour);
    const to = rgba(FUEL_TRACK);
    const byte = (k: number): string =>
        Math.round(from[k]! + (to[k]! - from[k]!) * share)
            .toString(16)
            .padStart(2, "0");
    return `#${byte(0)}${byte(1)}${byte(2)}`;
}
/** How much of a generator's smaller side its disc is drawn across. */
const GENERATOR_DISC = 0.55;

/** How much of a berth's square its round pad fills across, as a radius. */
const ROBOT_PAD = 0.38;

/** The same of the companion's, which leaves room for its core's gauges round it. */
const COMPANION_PAD = 0.32;

/** How many numbers a snapshot gives each robot home: its bay, its charge and metal shares, and its berth. */
const ROBOT_DOCK_STRIDE = 4;

/** Pixels long a robot is on screen before it is drawn as itself rather than as a dot, and before its panels, eyes and gauges are told apart. */
export const ROBOT_SHAPE_PX = 4;
const ROBOT_DETAIL_PX = 14;
/** Steps its gauges are seen to move in, so that a drawing of them is kept while they hardly do. */
const ROBOT_GAUGE_STEPS = 24;
/** Pixels long on screen below which a robot is not drawn: a dot any smaller is only a smear of its colour. */
const MIN_ROBOT_PX = 0.5;
/** How round a tank's gauge is drawn at its ends, as a share of the tank's smaller side: enough to read as a tank. */
const TANK_ROUNDING = 0.35;

/** A core's gauges, its own fuel, metal and charge in three of its corners: each this share of its smaller side thick. */
const CORE_GAUGE = 0.18;
/** The core's generator disc, in its fourth corner, is never wider than this many gauges. */
const CORE_DISC_GAUGES = 1.5;
/** How far in from the core's edge they sit, as a share of its smaller side. */
const CORE_GAUGE_INSET = 0.08;
/** How long a core's light flickers going out, s of battle, and the steps it flickers in, lit or not. */
const FLICKER_SECONDS = 0.6;
const FLICKER = [true, false, true, true, false, false, true, false, false, true, false, false];
/** The battle time of the frame being drawn. */
let drawnAt = 0;
/** Each core's light as last drawn, by body and module, and when it went out. */
const coreLights = new Map<string, { lit: boolean; at: number }>();

/** Whether core `m` of `body`'s light shows lit, `lit` being whether it works: flickering for a moment as it goes out. */
function flickered(body: number, m: number, lit: boolean): boolean {
    const key = `${body}:${m}`;
    const was = coreLights.get(key);
    if (was === undefined || drawnAt < was.at || lit) {
        coreLights.set(key, { lit, at: drawnAt });
        return lit;
    }
    if (was.lit) {
        was.lit = false;
        // Last seen lit long ago, as across a seek: it went out unseen, so it does not flicker now.
        was.at = drawnAt - was.at < FLICKER_SECONDS ? drawnAt : drawnAt - FLICKER_SECONDS;
    }
    const since = drawnAt - was.at;
    if (!(since < FLICKER_SECONDS)) return false;
    return FLICKER[Math.floor((since / FLICKER_SECONDS) * FLICKER.length)] ?? false;
}

/** A core's status light, beside its generator disc or in that corner: lit while it flies anything, dark once it does not. */
const CORE_LIGHT_GAUGES = 0.7;

/** Scratch for a module's fills. */
const fills: Fill[] = [];

/** An impact: the white-hot moment, and the warmer flare around it. */
const FLASH_CORE = "#fff6e2";
const FLASH_GLOW = "#ffb257";
/** A beam's, which reads as the beam's own colour boiling the hull away. */
const BEAM_FLASH_CORE = "#eaffd9";
const BEAM_FLASH_GLOW = "#8ef04a";
/** A shell bursting: redder than a hit, since it is fire rather than metal. */
const BURST_FLASH_CORE = "#fff0c8";
const BURST_FLASH_GLOW = "#ff7a2e";
/** How much brighter a burst is than a hit's flash of its size: a blast of hot gas, not a spot. */
const BURST_BRIGHTNESS = 1.5;
/** How far a flash's glow reaches, in its core's radii. */
const FLASH_GLOW_SHARE = 2.2;
/** A muzzle flash's glow, in its core's widths: tight, so the wedge keeps its shape. */
const MUZZLE_GLOW_SHARE = 1.5;
/**
 * How much brighter than its wedge's glow a muzzle flash is as light, at the
 * muzzle itself: a small, very bright point, whose light reaches back along a
 * barrel of 40 to 50 calibres to the front of the gun's block as the flash
 * leaves, and less far as it fades.
 */
const MUZZLE_TIP_BRIGHTNESS = 4;
/** A hit's cone, in a muzzle flash's radii of the same size: a little shorter, as it opens off a face rather than out of a barrel. */
const HIT_CONE_SHARE = 0.6;
/** The hot spot where a hit struck, as a share of its flash's size. */
const HIT_SPOT_SHARE = 0.35;
/** Scratch for the way a hit's cone opens. */
const sprayed = { x: 0, y: 0 };
/** How bright a muzzle flash's glow is at its middle. */
const WEDGE_GLOW = 0.6;
/** How much of a blast's width its bright core fills; the glow is the rest. */
const BLAST_CORE_SHARE = 0.45;

/** The firing arc: a pale wash with an optional edge to define it (currently disabled). */
const SWEEP = "rgba(196, 210, 232, 0.2)";
const SWEEP_EDGE = "rgba(196, 210, 232, 0)";
/** The part of a sweep a mount may not fire into. */
const MASKED = "rgba(226, 110, 84, 0.28)";

/** A `#rrggbbaa` or `rgba()` colour without its alpha, for the edge of a key's swatch. */
function opaque(colour: string): string {
    if (colour.startsWith("#")) return colour.slice(0, 7);
    const [r, g, b] = colour.slice(colour.indexOf("(") + 1).split(",");
    return `rgb(${r!.trim()}, ${g!.trim()}, ${b!.trim()})`;
}

const keyed = (label: string, colour: string, edge = opaque(colour)): KeyEntry => ({ label, colour, edge });
const CAN_POINT = keyed("can point", SWEEP);
const MAY_NOT_FIRE = keyed("may not fire", MASKED);
const WILL_FIRE = keyed("will fire", TRIGGER_ON);
const NOT_YET = keyed("not yet", TRIGGER_OFF);
const HITS_ITSELF = keyed("would hit itself", TRIGGER_FOULED);
const CLOSES_TO = keyed("range it closes to", ATTACK_BAND.fill, ATTACK_BAND.edge);
const FIGHTS_ON: KeyEntry = { label: "bearing it fights on", colour: ATTACK_LINE, edge: ATTACK_LINE, line: true };

/** The colours each setting of `Arcs` draws in, for a key beside its button. */
export const ARC_KEY: Record<Arcs, readonly KeyEntry[]> = {
    none: [],
    firing: [CAN_POINT, MAY_NOT_FIRE],
    trigger: [CAN_POINT, MAY_NOT_FIRE, WILL_FIRE, NOT_YET, HITS_ITSELF, CLOSES_TO, FIGHTS_ON],
    threat: [],
};

/**
 * `ARC_KEY[arcs]`, keeping only what the ships in `snapshot` can be drawn in.
 * Judged on what each ship has rather than on this frame, so a demonstration's
 * guns coming on and off target do not make the key flicker: any gun or weapon
 * engine with a wedge may show either tint, and any gun whose own ship is in
 * its way may be aimed into it.
 */
export function arcKeyOf(arcs: Arcs, snapshot: Snapshot): readonly KeyEntry[] {
    const shown = new Set<KeyEntry>();
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        const design = ship.currentStructure;
        for (let t = 0; t < design.turrets.length; t++) {
            if (ship.drawn?.[design.turrets[t]!.module] === false || ship.turretDisabled?.[t] === true) continue;
            const mask = design.turrets[t]!.mount.mask;
            const masked = mask !== undefined && mask.length > 0;
            shown.add(CAN_POINT);
            if (masked) shown.add(MAY_NOT_FIRE);
            if ((ship.turretTriggerReach?.[t] ?? 0) > 0) {
                shown.add(WILL_FIRE).add(NOT_YET);
                if (masked || ship.turretFouled?.[t] === true) shown.add(HITS_ITSELF);
            }
        }
        for (let t = 0; t < design.engines.length; t++) {
            const engine = design.engines[t]!;
            if (!((ship.engineTriggerReach?.[t] ?? 0) > 0) || design.modules[engine.module ?? -1] === undefined) continue;
            shown.add(WILL_FIRE).add(NOT_YET);
            if ((engine.escaping ?? 1) <= 0) shown.add(HITS_ITSELF);
        }
        for (let w = 0; w < design.warheads.length; w++) {
            const head = design.warheads[w]!;
            if (!((ship.warheadCones?.[4 * w + 2] ?? head.reach) > 0)) continue;
            shown.add((ship.integrity[head.module] ?? 1) <= DUD_INTEGRITY ? HITS_ITSELF : NOT_YET);
        }
        if ((ship.holdMax ?? 0) > 0) {
            shown.add(CLOSES_TO);
            if ((ship.attackBearings?.length ?? 0) > 0) shown.add(FIGHTS_ON);
        }
    }
    return ARC_KEY[arcs].filter((entry) => shown.has(entry));
}

/** A pad's ways in: the arrows on it its fighters come in along. */
const APPROACH_EDGE = "rgba(150, 214, 170, 0.8)";
/** A pad's one longest run, when nothing is clear all the way out. */
const APPROACH_BLOCKED = "rgba(232, 176, 72, 0.9)";

/**
 * How far the arc indicator reaches, as a multiple of the mount's own face.
 *
 * The quantity being shown is an *angle* — where the gun may shoot — and the
 * radius is only there to make that angle readable. Drawn at the mount's own
 * size the wedge is too small to judge, and reads as the volume the mount
 * sweeps rather than the sky it covers. Four times is enough to see the span
 * at a glance while staying well short of the weapon's actual reach, which is
 * measured in kilometres and would swallow the battle.
 *
 * From the mount rather than from the barrel, because a barrel is not a thing
 * every weapon has. A beam mount's emitter housing is about as deep as it is
 * wide, so scaling from that drew a wedge a metre or so across — invisible,
 * and invisible in a way that reads as a mount having no arc rather than as
 * the renderer having nothing to scale by. The mount's smaller face is the
 * same quantity the pivot disc is drawn at and the same one the mount's own
 * footprint is reckoned by, and every weapon has one.
 *
 * The bounds are guards rather than tuning: nothing in the current fleet
 * reaches either, and they are there so that a mount far outside today's range
 * of sizes still draws a wedge that can be read and does not swamp the ship
 * carrying it.
 */
const ARC_RADIUS_SCALE = 4;
const ARC_MIN_RADIUS = 8;
const ARC_MAX_RADIUS = 40;

/** A barrel that is not clear to fire. Dark, because it sits on the pale sweep. */
/** Bracing on a barrel too long to hold itself up: the barrel's colour, darker. */
const BRACE = "#4f3d14";
/**
 * A gun's load display: amber while it reloads, green while it is ready or a
 * beam is firing, on a grey track that shows how full it will get.
 */
const LOAD_TRACK = "#707070";
const LOAD_RELOADING = "#ffb000";
const LOAD_READY = "#4cf24c";
/**
 * Flame colours, as the RGB a gradient fades to transparent from. Orange
 * enough to stay orange once the flame and its glow have added up past full
 * and been tone-mapped (render/toneMap.ts), but no deeper: the flame fades by
 * opacity, so a deep orange edge fades to a dim brown over a dark background.
 */
const PLUME = "255, 200, 120";
const PLUME_CORE = "255, 240, 222";
/** A plasma lance's pulse: blue-white at its core, purple at its edge, and the purple it lights round it. */
const PULSE = "150, 90, 255";
const PULSE_CORE = "225, 235, 255";
const PULSE_GLOW = "#9a5cff";
/** How much brighter a plume's hot core is than its edge. */
const PLUME_CORE_BOOST = 1.8;
/** The glow round a burning nozzle's exit, spilling past its bell: its colour, reach as a multiple of the exit's half-width, and brightness beside the flame's. */
const NOZZLE_GLOW = "#ffc078";
const NOZZLE_GLOW_REACH = 1.8;
const NOZZLE_GLOW_SHARE = 0.35;
/** How long a flame is, in exit widths, when its glow is at full strength. */
const NOZZLE_GLOW_GROWN = 4;
/** A burn on a hull: the flame's colour, hotter at the middle. */
const BURN = "#ffaa5a";
const BURN_CORE = "#ffecc8";

/**
 * Trace a triangle with its corners rounded by up to `radius`. A sharp corner
 * gets less, so the curve never eats more than a fifth of the edges beside it
 * and a prow keeps its point.
 */
function roundedTriangle(ctx: CanvasRenderingContext2D, corners: readonly number[], radius: number): void {
    ctx.moveTo((corners[4]! + corners[0]!) / 2, (corners[5]! + corners[1]!) / 2);
    for (let k = 0; k < 3; k++) {
        const x = corners[2 * k]!;
        const y = corners[2 * k + 1]!;
        const nx = corners[(2 * k + 2) % 6]!;
        const ny = corners[(2 * k + 3) % 6]!;
        const px = corners[(2 * k + 4) % 6]!;
        const py = corners[(2 * k + 5) % 6]!;
        const toNext = length(nx - x, ny - y);
        const toPrev = length(px - x, py - y);
        // The tangent of half the corner's angle, from its cosine.
        const cosine = max(-1, min(1, ((nx - x) * (px - x) + (ny - y) * (py - y)) / (toNext * toPrev)));
        const halfTan = sqrt((1 - cosine) / (1 + cosine));
        const r = max(0, min(radius, 0.2 * min(toNext, toPrev) * halfTan));
        ctx.arcTo(x, y, nx, ny, r);
    }
    ctx.closePath();
}

/** What a core's room past its computing holds, m³ each: its fuel, metal, battery and generator. */
function coreRoom(stats: ModuleStats): { fuel: number; metal: number; charge: number; generator: number } {
    return {
        fuel: stats.fuel / FUEL_DENSITY,
        metal: stats.metal / METAL_DENSITY,
        charge: stats.charge / BATTERY_ENERGY_PER_VOLUME,
        generator: stats.generation / GENERATOR_POWER_PER_VOLUME,
    };
}

/**
 * A repair robot at (`x`, `y`) facing `heading`, `on` radians round from the
 * world as what it is drawn in is, with the shares of its charge and metal it
 * has. Each drawing of one is kept (`keep`) for every other in the same light.
 */
function drawRobot(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    heading: number,
    on: number,
    charge: number,
    metal: number,
    team: number,
    metresToPx: number,
    light: Light = DEFAULT_LIGHT,
): void {
    const colours = companionColours(team);
    const turn = robotTurn(heading + on, light);
    const by = lightLook(light);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(heading);
    keep(ctx, `robot shadow ${turn} ${by}`, () => paintRobotShadow(ctx, turn, light), true);
    if (ROBOT_LENGTH * metresToPx < ROBOT_DETAIL_PX) {
        keep(ctx, `robot plain ${colours.shell} ${by}`, () => paintPlainRobot(ctx, colours, light), true);
    } else {
        keep(ctx, `robot ${colours.shell} ${turn} ${by}`, () => paintRobot(ctx, turn, colours, light), true);
        const step = (share: number): number => Math.round(max(0, min(1, share)) * ROBOT_GAUGE_STEPS) / ROBOT_GAUGE_STEPS;
        const [full, laden] = [step(charge), step(metal)];
        keep(ctx, `robot gauges ${full} ${laden}`, () => paintRobotGauges(ctx, full, laden, colours), true);
    }
    ctx.restore();
}

/** What the companion of `team` is painted in, in either view. */
export function companionColours(team: number): CompanionColours {
    return { shell: shipColours(team).trim, charge: CHARGE, metal: METAL, empty: FUEL_TRACK };
}

/** How wide a spark off its tools is, and the glare at their points, m. */
const WORK_SPARK = 0.025;
const WORK_GLARE = 0.05;

/** The light and sparks of every companion at work, near enough to see. */
function drawCompanionsWork(ctx: CanvasRenderingContext2D, snapshot: Snapshot, camera: Camera): void {
    if (camera.scale < COMPANION_MIN_PX) return;
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        if ((ship.companions?.length ?? 0) === 0) continue;
        companionsOf(ship, (pose) => {
            const light = workLight(pose, snapshot.time);
            if (light === null || !nearShown(light.x - 2, light.y - 2, light.x + 2, light.y + 2)) return;
            // At its tools' points, which are as high as the hull it stands on.
            const top = fx?.surfaceTop(pose.x, pose.y) ?? 0;
            lights.standAt = fx === null ? NaN : top + WORK_GLARE;
            lights.point(ctx.getTransform(), light.x, light.y, light.reach, light.colour, light.bright);
            lights.standAt = NaN;
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            fx?.along(light.x, light.y, light.x, light.y, top + WORK_GLARE);
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(light.x, light.y, WORK_GLARE * light.bright, 0, TAU);
            ctx.fill();
            ctx.lineWidth = WORK_SPARK;
            workSparks(pose, snapshot.time, (x, y, z, vx, vy, _vz, t) => drawSpark(ctx, x, y, top + z, vx, vy, t));
            fx?.flat();
            ctx.restore();
        });
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.lineWidth = WORK_SPARK;
        scrapesOf(ship, (scrape) => {
            if (!nearShown(scrape.x1 - 1, scrape.y1 - 1, scrape.x1 + 1, scrape.y1 + 1)) return;
            const top = fx?.surfaceTop(scrape.x1, scrape.y1) ?? 0;
            scrapeSparks(scrape, (x, y, z, vx, vy, _vz, t) => drawSpark(ctx, x, y, top + z, vx, vy, t));
        });
        fx?.flat();
        ctx.restore();
    }
}

/** How wide a spark off a claw's tube cutting in is, and the glow at its tip, in tube radii. */
const TUBE_SPARK = 0.2;
const TUBE_GLOW = 2.4;
/** How strong the glow is, cutting and melting ice. */
const TUBE_CUT_SHOWS = 0.07;
const TUBE_HEAT_SHOWS = 0.05;

/** Claws' tubes cutting into what they hold, and hot while they melt ice. */
function drawTubesWork(ctx: CanvasRenderingContext2D, snapshot: Snapshot, camera: Camera): void {
    const { time } = snapshot;
    for (let s = 0; s < snapshot.shipCount; s++) {
        const ship = snapshot.ships[s]!;
        const stages = ship.clawTube;
        if (stages === undefined) continue;
        for (let i = 0; i < stages.length; i++) {
            if (!(stages[i]! > 1) || ship.drawn?.[i] === false || !hasArms(ship, i, camera.scale)) continue;
            const { cutting, flow } = clawPose(ship, i).tube;
            const melting = flow === TubeFlow.Ice;
            if (!cutting && !melting) continue;
            const { x, y } = tubeTipAt(ship, i);
            const radius = tubeRadius(ship.currentStructure.modules[i]!.spec);
            const reach = TUBE_GLOW * radius;
            if (!nearShown(x - reach - 1, y - reach - 1, x + reach + 1, y + reach + 1)) continue;
            const seed = ship.body * 31 + i;
            const top = fx?.surfaceTop(x, y) ?? 0;
            const [r, g, b] = rgba(TUBE_HEAT);
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            fx?.on(top + WORK_GLARE);
            const flicker = cutting ? robotFlicker(seed, CompanionTask.Cut, time) : 1;
            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(cutting ? TUBE_CUT_SHOWS : TUBE_HEAT_SHOWS) * flicker})`;
            for (let k = GLOW_DISCS; k > 0; k--) {
                ctx.beginPath();
                ctx.arc(x, y, (reach * k) / GLOW_DISCS, 0, TAU);
                ctx.fill();
            }
            if (cutting) {
                ctx.lineWidth = max(WORK_SPARK, TUBE_SPARK * radius);
                tubeSparks(x, y, radius, seed, time, (sx, sy, z, vx, vy, _vz, t) => drawSpark(ctx, sx, sy, top + z, vx, vy, t));
            }
            fx?.flat();
            ctx.restore();
        }
    }
}

/** Pixels a metre from which a robot's light at work is seen as a point, and from which as a glow with sparks. */
const ROBOT_POINT_PX = 4;
const ROBOT_GLOW_PX = 24;
/** How wide that point is, px, and how wide a spark is, m. */
const ROBOT_POINT = 2;
/** And the glow round it: how many times as wide, and how strong. */
const ROBOT_HALO = 2.4;
const ROBOT_HALO_SHOWS = 0.4;
const ROBOT_SPARK = 0.028;
/** How many discs its glow is laid down in, each smaller than the last, and how strong each is. */
const GLOW_DISCS = 7;
const GLOW_SHOWS = 0.13;

/** The light and sparks of every repair robot at work: over the hull, and lighting nothing on it, as there may be hundreds. */
function drawRobotsWork(ctx: CanvasRenderingContext2D, snapshot: Snapshot, camera: Camera): void {
    if (camera.scale < ROBOT_POINT_PX) return;
    const { time } = snapshot;
    const close = camera.scale >= ROBOT_GLOW_PX;
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        const robots = ship.robots ?? [];
        if (robots.length === 0) continue;
        const c = cos(ship.angle);
        const s = sin(ship.angle);
        for (let r = 0; r + ROBOT_VIEW_STRIDE <= robots.length; r += ROBOT_VIEW_STRIDE) {
            const task = robots[r + 6]! as CompanionTask;
            if (task === CompanionTask.None || robots[r + 5]! > 0) continue;
            const hx = robots[r]! + ROBOT_WORKS_AT * cos(robots[r + 2]!);
            const hy = robots[r + 1]! + ROBOT_WORKS_AT * sin(robots[r + 2]!);
            const x = ship.x + hx * c - hy * s;
            const y = ship.y + hx * s + hy * c;
            if (!nearShown(x - 1, y - 1, x + 1, y + 1)) continue;
            const tag = robots[r + 7]!;
            const bright = robotFlicker(tag, task, time);
            const top = fx?.surfaceTop(x, y) ?? 0;
            if (bright > 0) {
                fx?.on(top + WORK_GLARE);
                ctx.save();
                ctx.translate(x, y);
                if (close) keep(ctx, `robot work ${task} ${bright}`, () => paintRobotGlow(ctx, task, bright), true);
                else keep(ctx, `robot point ${task} ${bright}`, () => paintRobotPoint(ctx, task, bright, camera.scale), true);
                ctx.restore();
            }
            if (!close) continue;
            ctx.lineWidth = ROBOT_SPARK;
            robotSparks(x, y, tag, task, time, (sx, sy, z, vx, vy, _vz, t) => drawSpark(ctx, sx, sy, top + z, vx, vy, t));
        }
    }
    fx?.flat();
}

/** A robot's light from too far off to see more of it than a point. */
function paintRobotPoint(ctx: CanvasRenderingContext2D, task: CompanionTask, bright: number, metresToPx: number): void {
    const [r, g, b] = rgba(robotLight(task));
    const wide = (ROBOT_POINT * (0.6 + 0.4 * bright)) / metresToPx;
    const halo = ROBOT_HALO * wide;
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${ROBOT_HALO_SHOWS * bright})`;
    ctx.fillRect(-halo / 2, -halo / 2, halo, halo);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(-wide / 2, -wide / 2, wide, wide);
}

/** The glow at a robot's tools, about where they meet: brighter towards the middle, and a white point there. */
function paintRobotGlow(ctx: CanvasRenderingContext2D, task: CompanionTask, bright: number): void {
    const [r, g, b] = rgba(robotLight(task));
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${GLOW_SHOWS * bright})`;
    for (let k = GLOW_DISCS; k > 0; k--) {
        ctx.beginPath();
        ctx.arc(0, 0, ROBOT_GLOW * (0.6 + 0.4 * bright) * (k / GLOW_DISCS), 0, TAU);
        ctx.fill();
    }
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, 0, WORK_GLARE * (0.5 + 0.5 * bright), 0, TAU);
    ctx.fill();
}

/** One spark, `t` of the way through its life: yellow-white as it is struck, cooling to orange. */
function drawSpark(ctx: CanvasRenderingContext2D, x: number, y: number, height: number, vx: number, vy: number, t: number): void {
    const [x0, y0] = [x - vx * SPARK_TRAIL, y - vy * SPARK_TRAIL];
    fx?.along(x0, y0, x, y, height);
    ctx.strokeStyle = `rgba(255, ${Math.round(235 - 110 * t)}, ${Math.round(150 - 110 * t)}, ${1 - t * t})`;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x, y);
    ctx.stroke();
}

/**
 * The companions of `ship`, one out working and one home in its berth, over
 * every capital hull with their shadows on whichever are under them. Where
 * ships are solid models so are they, and only what their shadows lack is drawn.
 */
function drawCompanions(ctx: CanvasRenderingContext2D, snapshot: Snapshot, ship: ShipView, metresToPx: number, light?: Light): void {
    const colours = companionColours(ship.team);
    const raise = solid ? (on: ShipView, m: number): void => fx?.on(fx.moduleTop(on, m) + ON_TOP) : null;
    companionsOf(ship, (pose, charge, metal) => {
        paintCompanionShadow(ctx, pose, snapshot.ships, snapshot.shipCount, light, raise);
        fx?.flat();
        if (!solid) paintCompanion(ctx, pose, charge, metal, colours, metresToPx, light);
    });
}

/**
 * One ship's modules and mounts: its capital hull's, or with `fighters` those
 * of fighters, whether it is one or carries them. What belongs to the ship
 * as a whole is drawn with whichever of the two it is.
 */
function drawShip(
    ctx: CanvasRenderingContext2D,
    ship: ShipView,
    metresToPx: number,
    arcs: Arcs,
    fighters: boolean,
    /** Whether the modules' fills are drawn already, underneath. */
    filled = false,
    /** The light its rounded parts are shaded by; flat without one. */
    light?: Light,
): void {
    const design = ship.currentStructure;
    const whole = design.fighter === fighters;
    if (!whole && (!fighters || design.fighterPieces === undefined)) return;

    // Solid, only what is on its hull, as though it were filled already.
    if (solid) filled = true;
    if (!drawPicture(ctx, ship, metresToPx, arcs, fighters, whole, filled))
        drawHull(ctx, ship, metresToPx, arcs, fighters, whole, filled, light);

    // Turrets are drawn in world space: a turret's bearing is a world bearing, so
    // rotating into the hull frame first would apply the hull's angle twice.
    const lineWidth = max(0.6, 1.5 / metresToPx);
    const c = cos(ship.angle);
    const s = sin(ship.angle);

    for (let t = 0; t < design.turrets.length; t++) {
        const module = design.turrets[t]!.module;
        if (ship.drawn?.[module] === false || isFighterModule(design, module) !== fighters) continue;
        const colours = moduleColours(design, module, ship.sides?.[module] ?? ship.team);
        const mount = design.turrets[t]!.mount;
        const mx = ship.x + mount.x * c - mount.y * s;
        const my = ship.y + mount.x * s + mount.y * c;
        const reach = mount.muzzleOffset ?? 0;
        const left = mount.leftArc ?? PI;
        const right = mount.rightArc ?? PI;
        const rest = ship.angle + (mount.restBearing ?? 0);

        // Where the gun may shoot: a mount fouled by its own ship shows a narrow
        // wedge, one with clear sky a full disc. This is the layout's cost made
        // visible — DESIGN.md §3 has arcs derived from where a gun was put rather
        // than authored, and this is what that decision bought or cost, per mount.
        //
        // Asymmetric, because the model is: an obstruction off one beam costs the
        // sweep that way alone. The wedge runs from `rest - rightArc` to
        // `rest + leftArc`, since bearings increase anticlockwise and +y is to
        // port — so the left arc is the *upper* bound. Drawing it the other way
        // round looks perfectly plausible on a symmetric ship and mirrors every
        // gun's arc on an asymmetric one.
        const spec = design.modules[design.turrets[t]!.module]!.spec;
        const face = min(spec.length, spec.width);
        // A wrecked mount shows no arc: the wash says "this gun may shoot here",
        // which is a promise a gun that cannot shoot is not making. The barrel
        // stays, because it is still there.
        if (arcs !== "none" && ship.turretDisabled?.[t] !== true) {
            const scaled = face * ARC_RADIUS_SCALE;
            const span = scaled < ARC_MIN_RADIUS ? ARC_MIN_RADIUS : scaled > ARC_MAX_RADIUS ? ARC_MAX_RADIUS : scaled;
            ctx.fillStyle = SWEEP;
            ctx.strokeStyle = SWEEP_EDGE;
            ctx.lineWidth = lineWidth * 0.8;
            ctx.beginPath();
            if (left + right >= 2 * PI) {
                ctx.arc(mx, my, span, 0, TAU);
            } else {
                ctx.moveTo(mx, my);
                ctx.arc(mx, my, span, rest - right, rest + left);
                ctx.closePath();
            }
            ctx.fill();
            ctx.stroke();

            // Where it may point and may not fire, because its own ship is
            // downrange: the trigger mask, within the sweep.
            const mask = mount.mask;
            if (mask !== undefined && mask.length > 0) {
                const whole = left + right >= 2 * PI;
                ctx.fillStyle = MASKED;
                for (let k = 0; k < mask.length; k += 2) {
                    for (let wrap = -1; wrap <= 1; wrap++) {
                        const from = whole ? mask[k]! : max(mask[k]! + wrap * TAU, -right);
                        const to = whole ? mask[k + 1]! : min(mask[k + 1]! + wrap * TAU, left);
                        if (!(to > from)) continue;
                        ctx.beginPath();
                        ctx.moveTo(mx, my);
                        ctx.arc(mx, my, span, rest + from, rest + to);
                        ctx.closePath();
                        ctx.fill();
                        if (whole) break;
                    }
                }
            }
        }

        // Where it will fire: the bearing it is aiming along, as far either side as
        // it will pull the trigger, out to as far as it is worth shooting at what
        // it is aiming at. Tinted by whether it would fire now — on target, not
        // yet, or pointing into its own ship.
        const triggerReach = ship.turretTriggerReach?.[t] ?? 0;
        // Its sides are lines a calibre wide, floored on screen, so a gun allowed
        // only a hair either side still shows which way it will fire.
        const half = ship.turretTrigger?.[t] ?? 0;
        if (arcs === "trigger" && triggerReach > 0 && ship.turretDisabled?.[t] !== true) {
            const aim = ship.turretAim?.[t] ?? rest;
            const tint = ship.turretFouled?.[t] === true ? TRIGGER_FOULED : ship.turretReady[t] === true ? TRIGGER_ON : TRIGGER_OFF;
            ctx.fillStyle = tint;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.arc(mx, my, triggerReach, aim - half, aim + half);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = tint;
            ctx.lineWidth = legibleWidth(design.turrets[t]!.gun.calibre, MIN_TRIGGER_PX, metresToPx);
            ctx.beginPath();
            ctx.moveTo(mx + cos(aim - half) * triggerReach, my + sin(aim - half) * triggerReach);
            ctx.lineTo(mx, my);
            ctx.lineTo(mx + cos(aim + half) * triggerReach, my + sin(aim + half) * triggerReach);
            ctx.stroke();

            // In battle, where the barrel actually points, so how far it is off its
            // aim shows. A preview has no body, and its barrel is on its aim anyway.
            if (ship.body >= 0) {
                const bearing = ship.turretBearings[t] ?? aim;
                ctx.strokeStyle = BARREL_LINE;
                ctx.lineWidth = BARREL_LINE_PX / metresToPx;
                ctx.beginPath();
                ctx.moveTo(mx, my);
                ctx.lineTo(mx + cos(bearing) * triggerReach, my + sin(bearing) * triggerReach);
                ctx.stroke();
            }
        }

        const bearing = ship.turretBearings[t] ?? 0;
        const dirX = cos(bearing);
        const dirY = sin(bearing);
        const gun = design.turrets[t]!.gun;
        const count = gun.barrelCount;
        const spacing = gun.barrelSpacing;
        const hull = isHullMount(spec.kind) ? hullMountGeometry(spec) : null;
        const beamLenses = spec.kind === "hullBeam";
        // A solid model has its own turret and barrels: what is left is what it does not model.
        if (solid) {
            if (spec.kind === "plasmaLance") drawSparks(ctx, ship, t, design.modules[module]!);
            if (beamLenses && hull !== null) {
                fx?.on(fx.barrelLift(ship, t) - ON_TOP);
                if (light !== undefined) inLight(ctx, light);
                ctx.fillStyle = colours.highlight ?? colours.pivot;
                lensMounts(ctx, hull, count, spacing, mx, my, rest);
                if (light !== undefined) ctx.restore();
                fx?.flat();
            }
            drawLoad(ctx, ship, t, mx, my, bearing);
            continue;
        }

        // A lance has no mount to draw over its module, only the field it is charging.
        if (spec.kind === "plasmaLance") {
            drawSparks(ctx, ship, t, design.modules[module]!);
            drawLoad(ctx, ship, t, mx, my, bearing);
            continue;
        }

        // What it is made of is seen in the battle's light; what it says, its arcs and its load, is not.
        if (light !== undefined) inLight(ctx, light);
        // The rotating part itself. A turret's is a disc at the mount, sized to the
        // module it sits in so a heavy mount looks heavy, and a hull gun's on a
        // platform is a turret's, sized to its platform. Each of a hull beam's
        // lenses has a mount of its own on a stalk out of the face. A livery picks
        // every one out in its highlight.
        const mountColour = colours.highlight ?? colours.pivot;
        ctx.fillStyle = mountColour;
        if (hull === null || hull.dome > 0) {
            const dome = hull === null ? face * 0.5 : hull.dome;
            // A disc looks the same however it is turned, and its light comes from the world: kept, and only moved.
            ctx.save();
            ctx.translate(mx, my);
            keep(ctx, `turret ${mountColour} ${dome} ${light === undefined ? "" : idOf(light)}`, () => {
                ctx.fillStyle = mountColour;
                ctx.beginPath();
                ctx.arc(0, 0, dome, 0, TAU);
                ctx.fill();
                if (light !== undefined) shadeDome(ctx, 0, 0, dome, light);
            });
            // Drawn over the hull's lit fill, so taking all its light: outside the picture, which is kept.
            rounded?.dome(ctx.getTransform(), 0, 0, dome, rgba(mountColour), 0, turretLevel(ship));
            if (wearShows(design.radius, metresToPx)) wearDome(ctx, ship, module, bearing, dome);
            ctx.restore();
        } else if (beamLenses) {
            lensMounts(ctx, hull, count, spacing, mx, my, rest);
        }

        ctx.strokeStyle = BARREL;
        // Barrels are allowed to overlap once the floor has widened them past their
        // own gaps, which happens only when the whole ship is a hundred-odd pixels
        // across. A row that closes into one solid bar still says where the turret
        // is pointing, where holding each barrel inside its gap would shrink them
        // back below the floor and say nothing. Overlap is free: the barrel colours
        // are opaque, so a bar drawn twice looks like a bar.
        // A rail gun's rails lie on top of its block, and a platform's barrels stand
        // over it on their turret, so nothing of them is hidden.
        const hidden = hull !== null && !beamLenses && spec.kind !== "railGun" && hull.dome === 0;
        if (hidden) {
            // Behind the block, so a barrel trained hard over never shows its
            // breech. A pillbox's cap is drawn over its roots below: a clip
            // round the cap as well is not convex, which Pixi cannot cut.
            const placed = design.modules[module]!;
            blockClip(ctx, ship, placed.x, placed.y, placed.angle, hullBlockPolygon(spec), reach + spec.length);
        }
        ctx.beginPath();
        const physicalWidth = barrelLines(ship, t, (x0, y0, x1, y1) => {
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
        });
        ctx.lineWidth = legibleWidth(physicalWidth, MIN_BARREL_PX, metresToPx);
        ctx.stroke();
        if (light !== undefined) {
            const placed = design.modules[module]!;
            const block = hidden ? blockBox(ship, placed.x, placed.y, placed.angle, spec.length, spec.width, hull.blockLength) : null;
            // Nor under a pillbox's cap, which is drawn over the barrels' roots below.
            const cap =
                hidden && hull.cap > 0 ? { x: mx, y: my, ax: cos(rest), ay: sin(rest), along: hull.cap, across: spec.width / 2 } : null;
            shadeBarrels(ctx, ship, t, ctx.lineWidth, light, block, cap);
        }
        if (gun.braceLength > 0) drawBracing(ctx, gun, physicalWidth, mx, my, dirX, dirY);
        if (hidden) ctx.restore();
        if (hidden && hull.cap > 0) {
            // A pillbox's cap over its barrels' roots and all that comes with them,
            // which is what hides them wherever a clip is not honoured.
            const placed = design.modules[module]!;
            const c = cos(ship.angle);
            const s = sin(ship.angle);
            ctx.save();
            ctx.translate(ship.x + placed.x * c - placed.y * s, ship.y + placed.x * s + placed.y * c);
            ctx.rotate(ship.angle + placed.angle);
            const front = hullFrontPolygon(spec)!;
            ctx.fillStyle = fillColour(spec, colours);
            ctx.beginPath();
            ctx.moveTo(front[0]!, front[1]!);
            for (let k = 2; k < front.length; k += 2) ctx.lineTo(front[k]!, front[k + 1]!);
            ctx.closePath();
            ctx.fill();
            // And its bevel round the curve again, which that covered.
            if (light !== undefined) bevel(ctx, design, module, ship.angle + placed.angle, metresToPx, light, true);
            ctx.restore();
        }
        if (light !== undefined) ctx.restore();
        drawLoad(ctx, ship, t, mx, my, bearing);
    }

    if (!whole) return;
    if (arcs === "trigger") {
        drawEngineTriggers(ctx, ship, metresToPx);
        drawWarheadTriggers(ctx, ship, metresToPx);
    }
    drawPlumes(ctx, ship, light);
    drawLeaks(ctx, ship, light);
}

/**
 * Each of a hull beam's lenses on a disc of its own that it turns on, as wide
 * as the lens sweeps, and a stalk back from it to the block's face.
 */
function lensMounts(
    ctx: CanvasRenderingContext2D,
    hull: ReturnType<typeof hullMountGeometry>,
    count: number,
    spacing: number,
    mx: number,
    my: number,
    rest: number,
): void {
    const back = hull.trains - hull.pivot;
    const radius = lensDiscRadius(hull);
    const restX = cos(rest);
    const restY = sin(rest);
    for (let k = 0; k < count; k++) {
        const lat = count > 1 ? (k - (count - 1) * 0.5) * spacing : 0;
        const cx = mx - restY * lat;
        const cy = my + restX * lat;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, TAU);
        ctx.fill();
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rest);
        ctx.fillRect(-back, -hull.outletWidth * BEAM_STALK_WIDTH * 0.5, back, hull.outletWidth * BEAM_STALK_WIDTH);
        ctx.restore();
    }
}

/** Steps a gauge's level is drawn in: each a picture kept between frames (`keep`), so it is redrawn only as it moves a step. */
const GAUGE_STEPS = 64;

function gaugeStep(share: number): number {
    return Math.round(share * GAUGE_STEPS) / GAUGE_STEPS;
}

/** What a robot bay's berth shows: an empty pad, a robot being built on it, or one home. */
const BERTH_EMPTY = 0;
const BERTH_BUILDING = 1;
const BERTH_HOME = 2;
/** Each berth of the bay being drawn: its state, then the build's progress or the robot's charge, then its metal. */
const berthStates: number[] = [];

const ids = new WeakMap<object, number>();
let lastId = 0;

/** A number for `thing`, the same every time, for keys. */
function idOf(thing: object): number {
    let id = ids.get(thing);
    if (id === undefined) ids.set(thing, (id = ++lastId));
    return id;
}

/**
 * `draw`, kept between frames where the context can keep it (render/pixiCanvas.ts),
 * by `key`, which says everything it draws from; drawn as it is where it cannot.
 */
function keep(ctx: CanvasRenderingContext2D, key: string, draw: () => void, many = false): void {
    const keeper = (ctx as unknown as { keep?: (key: string, draw: () => void, many: boolean) => void }).keep;
    if (keeper === undefined) draw();
    else keeper.call(ctx, key, draw, many);
}

/** Pixels across on screen below which a ship's hull is drawn from a picture of it rather than shape by shape. */
const PICTURE_BELOW_PX = 32;
/** Steps a gauge's level or a module's integrity is taken to in a picture's key, so it is not redrawn every frame. */
const PICTURE_STEPS = 4;
/** Pictures kept a design, beyond which they are all let go: a design's damage and gauges only move one way. */
const PICTURES_KEPT = 48;

interface Picture {
    readonly image: HTMLCanvasElement | OffscreenCanvas;
    /** Its pixels a metre. */
    readonly scale: number;
}

/** Each design's hull pictures, by what they show (`pictureKey`), at each size drawn. */
const pictures = new WeakMap<ShipDesign, Map<string, Picture | null>>();

/** A team's colours as a key: by colour rather than team, since a team's colours are its battle's. */
function paletteKey(team: number | undefined): string {
    if (team === undefined) return "";
    const { hull, trim, pivot } = shipColours(team);
    return `${hull}${trim}${pivot}${liveryKey(teamLivery(team))}`;
}

/**
 * Everything `drawHull` draws from, rounded to `PICTURE_STEPS`, with the
 * picture's size in pixels. Not `wearSeed`: this small, wear is under a pixel.
 */
function pictureKey(ship: ShipView, fighters: boolean, filled: boolean, size: number): string {
    const step = (v: number | undefined): number => (v === undefined ? -1 : Math.round(v * PICTURE_STEPS));
    let key = `${size} ${paletteKey(ship.team)} ${fighters ? 1 : 0}${filled ? 1 : 0}${solid ? 1 : 0}`;
    const n = ship.currentStructure.modules.length;
    for (let i = 0; i < n; i++) {
        key +=
            `|${step(ship.integrity?.[i])},${isFitted(ship, i) ? 1 : 0},${ship.drawn?.[i] === false ? 0 : 1},${paletteKey(ship.sides?.[i])},` +
            `${ship.outOfReach?.[i] === true ? 1 : 0},${step(ship.fuel?.[i])},${step(ship.metal?.[i])},${step(ship.charge?.[i])},` +
            `${ship.berthed?.[i] ?? ""},${ship.aboard?.[i] ?? ""}`;
    }
    key += `|${ship.coresWorking?.join(",") ?? ""}|${ship.docked?.length ?? -1}|${ship.builds?.length ?? -1}`;
    return key;
}

/**
 * A small ship's hull drawn from a picture of it, made once for what it shows
 * and stamped at its place and angle: a few pixels across, it shows none of
 * what drawing it shape by shape would. Not with arcs, which reach well past
 * the hull, and not round fighters aboard, drawn in a pass of their own.
 * Whether it was drawn so; if not, it is for `drawHull`.
 */
function drawPicture(
    ctx: CanvasRenderingContext2D,
    ship: ShipView,
    metresToPx: number,
    arcs: Arcs,
    fighters: boolean,
    whole: boolean,
    filled: boolean,
): boolean {
    const design = ship.currentStructure;
    const across = 2 * design.radius * metresToPx;
    if (!(across < PICTURE_BELOW_PX) || arcs !== "none" || !whole || design.fighterPieces !== undefined) return false;
    // In powers of two, so a ship zoomed through a range is drawn at a few sizes, not one a frame.
    const size = Math.max(4, 2 ** Math.ceil(Math.log2(across)));
    const key = pictureKey(ship, fighters, filled, size);
    let kept = pictures.get(design);
    if (kept === undefined) pictures.set(design, (kept = new Map()));
    let picture = kept.get(key);
    if (picture === undefined) {
        if (kept.size >= PICTURES_KEPT) kept.clear();
        picture = makePicture(ship, fighters, filled, size);
        kept.set(key, picture);
    }
    if (picture === null) return false;
    const { image, scale } = picture;
    ctx.save();
    if (fx !== null) fx.on(shipTop(fx, ship) + ON_TOP);
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);
    // The picture's rows run down the screen, the world's y up it.
    ctx.scale(1 / scale, -1 / scale);
    ctx.drawImage(image, -image.width / 2, -image.height / 2);
    fx?.flat();
    ctx.restore();
    return true;
}

/** How high the top of a ship's tallest module is. */
function shipTop(fx: Solid3D, ship: ShipView): number {
    let top = -Infinity;
    for (let i = 0; i < ship.currentStructure.modules.length; i++) if (ship.drawn?.[i] !== false) top = max(top, fx.moduleTop(ship, i));
    return top;
}

/** Pixels round a picture's hull, for the half of an outline drawn outside it. */
const PICTURE_MARGIN_PX = 2;

function makePicture(ship: ShipView, fighters: boolean, filled: boolean, size: number): Picture | null {
    const side = size + 2 * PICTURE_MARGIN_PX;
    const scale = size / (2 * ship.currentStructure.radius);
    const image = hullPicture(ship, fighters, filled, scale, side, side / 2, side / 2);
    return image === null ? null : { image, scale };
}

/** A square canvas `side` pixels across, or null where there are none to be had. */
function blankPicture(side: number): HTMLCanvasElement | OffscreenCanvas | null {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(side, side);
    return typeof document === "undefined" ? null : Object.assign(document.createElement("canvas"), { width: side, height: side });
}

/** As much of a ship's hull, facing right, as is in a picture `side` pixels across with its centre at (`x`, `y`). */
function hullPicture(
    ship: ShipView,
    fighters: boolean,
    filled: boolean,
    scale: number,
    side: number,
    x: number,
    y: number,
): HTMLCanvasElement | OffscreenCanvas | null {
    const image = blankPicture(side);
    const ctx = image?.getContext("2d") as CanvasRenderingContext2D | null | undefined;
    if (ctx === null || ctx === undefined) return null;
    ctx.setTransform(scale, 0, 0, -scale, x, y);
    // Flat, whatever the view it is for draws in.
    const standing = fx;
    fx = null;
    // Unlit: the light's shading follows the ship's angle in the world, and is lost at this size anyway.
    drawHull(ctx, { ...ship, x: 0, y: 0, angle: 0 }, scale, "none", fighters, true, filled, undefined);
    fx = standing;
    return image;
}

/**
 * The ship's hull in its own frame: the doctrine's band, each module's fills
 * and what is on it, and its approaches. Everything `drawShip` draws but the
 * turrets, which turn in the world, and the exhaust.
 */
function drawHull(
    ctx: CanvasRenderingContext2D,
    ship: ShipView,
    metresToPx: number,
    arcs: Arcs,
    fighters: boolean,
    whole: boolean,
    filled: boolean,
    light: Light | undefined,
    /** Only the modules this says to draw, where given: drawn again over what has been drawn since. */
    only: ((i: number) => boolean) | null = null,
): void {
    const design = ship.currentStructure;
    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);

    // Where its doctrine closes to, centre to centre: under everything, so the
    // trigger wedges' tips can be read against it.
    const holdMax = ship.holdMax ?? 0;
    if (whole && arcs === "trigger" && holdMax > 0) {
        drawBand(ctx, 0, 0, ship.holdMin ?? 0, holdMax, design.doctrine.approach.bandFade, metresToPx, ATTACK_BAND);
        ctx.strokeStyle = ATTACK_LINE;
        ctx.lineWidth = ATTACK_LINE_PX / metresToPx;
        ctx.setLineDash([ATTACK_DASH_PX / metresToPx, ATTACK_DASH_PX / metresToPx]);
        for (const bearing of ship.attackBearings ?? []) {
            ctx.save();
            ctx.rotate(bearing);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(holdMax, 0);
            ctx.stroke();
            ctx.restore();
        }
        ctx.setLineDash([]);
    }

    // Lit, every fill first and then every bevel over them, since a bevel
    // mitred into an inside corner reaches into the module beside it.
    if (!filled && light !== undefined) {
        // Seen in the battle's light, as the capital ships' fills are tinted by it in the hull layer.
        inLight(ctx, light);
        for (const bevelled of [false, true]) {
            for (let i = 0; i < design.modules.length; i++) {
                if (ship.drawn?.[i] === false || isFighterModule(design, i) !== fighters || (only !== null && !only(i))) continue;
                const m = design.modules[i]!;
                if (bevelled && !isBevelled(m.spec)) continue;
                ctx.save();
                ctx.translate(m.x, m.y);
                ctx.rotate(m.angle);
                ctx.globalAlpha = fillAlpha(ship, i);
                if (bevelled) bevel(ctx, design, i, ship.angle + m.angle, metresToPx, light);
                else keptFill(ctx, ship, i);
                ctx.restore();
            }
        }
        ctx.restore();
        filled = true;
        if (fighters) lightFighter(ctx, ship, fighters);
    }

    // Module boxes, in the body frame the design already put them in.
    for (let i = 0; i < design.modules.length; i++) {
        if (ship.drawn?.[i] === false || isFighterModule(design, i) !== fighters || (only !== null && !only(i))) continue;
        const m = design.modules[i]!;
        // A piece hooked on from another ship keeps that ship's colours; one being fitted is bare metal.
        const colours = moduleColours(design, i, paintedSide(ship, i));
        const spec = m.spec;
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.rotate(m.angle);
        fx?.on(fx.moduleTop(ship, i) + ON_TOP);
        // Wreckage: still there, still stopping shells, no longer doing its job.
        // Drawn as what it is rather than removed, which is what §4 means by
        // conserving matter — and it is the only way to see a ship being killed
        // module by module rather than simply going quiet.
        // Optional, because a view can be built by hand: the editor's preview and
        // the camera's tests both do, and neither has anything to be damaged.
        const integrity = ship.integrity?.[i] ?? 1;
        // Its lights are out while it is broken, and while its fittings are not all in.
        const working = integrity > 0 && isFitted(ship, i);
        ctx.globalAlpha = fillAlpha(ship, i);
        const halfLength = spec.length / 2;
        const halfWidth = spec.width / 2;
        // Unless Pixi underneath has filled it already (render/pixiView.ts).
        if (!filled) keptFill(ctx, ship, i);
        // Rounded parts' shading, in the battle's light: its highlights are that light.
        // A solid model's engines and ports are round already.
        if (spec.kind === "engine" && light !== undefined && !solid) {
            inLight(ctx, light);
            shadeEngine(
                ctx,
                spec,
                ship.angle + m.angle,
                light,
                drawnMounts(design, i).round,
                rgba(fillColour(spec, colours)),
                fighters,
                colours.hull,
                fillColour(spec, colours),
            );
            ctx.restore();
        }
        if (spec.kind === "port" && light !== undefined && !solid) {
            inLight(ctx, light);
            shadePort(ctx, spec, ship.angle + m.angle, light, rgba(fillColour(spec, colours)), fighters);
            ctx.restore();
        }
        if (spec.kind === "claw" && !solid) {
            // Too small to make out, its arms are not worth posing.
            const pose = hasArms(ship, i, metresToPx) ? clawPose(ship, i) : null;
            if (light !== undefined) inLight(ctx, light);
            if (pose !== null) {
                fillTube(ctx, spec, pose, ship.angle + m.angle, light);
                fillArms(ctx, spec, pose, light === undefined);
            }
            if (light !== undefined) {
                shadeClaw(
                    ctx,
                    spec,
                    ship.angle + m.angle,
                    light,
                    drawnMounts(design, i).round,
                    pose,
                    rgba(fillColour(spec, colours)),
                    fighters || m.weaponsLayer,
                );
                ctx.restore();
            }
        }
        if (spec.kind === "pad") {
            // Its landing square is drawn with its fill (`fillModule`); its lights, lit by its field, here.
            drawPadLights(ctx, spec, working ? (ship.padField?.[i] ?? 0) : 0);
        } else if (spec.kind === "fighterBay") {
            drawBayLights(ctx, ship, i, spec);
            drawBayTrack(ctx, ship, i, spec);
            const open = ship.bayDoor?.[i] ?? 0;
            // The light inside, seen through the doorway as the door opens.
            // Flat, as a 3D model's own leaves and hollow show them there.
            if (working && !solid) drawBayGlow(ctx, spec, open, only === null);
            // Its leaves, unless Pixi underneath has filled and lit them with the rest of it (render/hullLayer.ts).
            if (!filled && !solid) drawBayDoor(ctx, spec, open, fillColour(spec, colours));
            // Its work light, once, not again as its roof is drawn over what lies in it.
            if (only === null && working) bayLight(ctx, ship, i, spec, open);
        } else if (
            spec.kind !== "engine" &&
            !isHullMount(spec.kind) &&
            spec.kind !== "port" &&
            spec.kind !== "slipway" &&
            spec.kind !== "claw"
        ) {
            const triangle = shapeOf(spec);
            if (spec.kind === "tank" || spec.kind === "hold" || spec.kind === "battery" || spec.kind === "warhead") {
                // A gauge, like a gun's load: the whole capacity as a track inside the
                // walls, and what is left in it filling along its longer side, so it
                // moves as far as it can: from the aft end, or the -y one. Drawn at full
                // strength however torn the store, since a wreck's load is still there
                // for a claw to take.
                // Clear of the bevel, which on a big ship is wider than the wall, but never so far in the gauge is lost:
                // a wedge's gauge no further than half its inner radius.
                const side = min(spec.length, spec.width);
                const bevelled = isBevelled(spec) ? BEVEL_OF_RADIUS * originOf(design, i).design.radius : 0;
                const most = triangle === null ? side * GAUGE_MOST_INSET : 0.5 * innerRadius(triangle);
                const inset = min(max(side * TANK_INSET, bevelled * GAUGE_BEVEL_CLEAR), most);
                // Rounded as much for its own width as a gauge set in the usual distance is.
                const rounding = (side - 2 * inset) * ((TANK_ROUNDING - TANK_INSET) / (1 - 2 * TANK_INSET));
                // In 3D, a warhead's gauge lies all but on its top, under the rods standing half out of it.
                if (spec.kind === "warhead") fx?.on(fx.moduleTop(ship, i) + GAUGE_UNDER_RODS);
                const share = gaugeStep(
                    (spec.kind === "tank" || spec.kind === "warhead"
                        ? ship.fuel?.[i]
                        : spec.kind === "hold"
                          ? ship.metal?.[i]
                          : ship.charge?.[i]) ?? fillOf(spec),
                );
                const content = spec.kind === "tank" || spec.kind === "warhead" ? FUEL : spec.kind === "hold" ? METAL : CHARGE;
                ctx.globalAlpha = 1;
                keep(ctx, `gauge ${idOf(spec)} ${content} ${share}`, () => {
                    if (triangle !== null) {
                        // The same band of the tank, kept inside the shape rather than drawn
                        // as the box the corners fit in. Measured from the corner furthest
                        // back along it, so a triangular tank empties the way a rectangular one does.
                        const lining = insetTriangle(triangle, inset);
                        if (lining !== null) {
                            let aft = Infinity;
                            let fore = -Infinity;
                            let low = Infinity;
                            let high = -Infinity;
                            for (let v = 0; v < lining.length; v += 2) {
                                aft = min(aft, lining[v]!);
                                fore = max(fore, lining[v]!);
                                low = min(low, lining[v + 1]!);
                                high = max(high, lining[v + 1]!);
                            }
                            ctx.save();
                            ctx.beginPath();
                            roundedTriangle(ctx, lining, rounding);
                            ctx.fillStyle = FUEL_TRACK;
                            ctx.fill();
                            ctx.clip();
                            ctx.fillStyle = content;
                            if (fore - aft >= high - low) ctx.fillRect(aft, -halfWidth, (fore - aft) * share, spec.width);
                            else ctx.fillRect(-halfLength, low, spec.length, (high - low) * share);
                            ctx.restore();
                        }
                    } else {
                        // Rounded inside a square hull that meets its neighbours, the fuel kept inside the rounding.
                        const inner = spec.length - 2 * inset;
                        const across = spec.width - 2 * inset;
                        ctx.save();
                        ctx.beginPath();
                        ctx.roundRect(-halfLength + inset, -halfWidth + inset, inner, across, max(0, rounding));
                        ctx.fillStyle = FUEL_TRACK;
                        ctx.fill();
                        ctx.clip();
                        ctx.fillStyle = content;
                        if (inner >= across) ctx.fillRect(-halfLength + inset, -halfWidth + inset, inner * share, across);
                        else ctx.fillRect(-halfLength + inset, -halfWidth + inset, inner, across * share);
                        ctx.restore();
                    }
                });
            }
            // A solid model has them as rods of its own.
            if (spec.kind === "warhead" && !solid) drawWarheadLines(ctx, spec, ship.angle + m.angle, light, fighters);
            if (berthsRobots(spec)) {
                // A round pad for each berth, all one size, spread evenly over the
                // bay in the grid its berths make (`berthGrid`), dark once it can no
                // longer tend its robots; a robot home sits on its pad.
                ctx.globalAlpha = 1;
                const { across, down } = berthGrid(spec);
                const cellLength = spec.length / max(1, across);
                const cellWidth = spec.width / max(1, down);
                const companions = isCompanionCore(spec);
                const pad = companions ? COMPANION_BERTH * COMPANION_PAD : ROBOT_BERTH_PITCH * ROBOT_PAD;
                if (companions)
                    keep(ctx, `web ${idOf(spec)} ${idOf(colours)} ${working}`, () =>
                        drawWeb(ctx, spec, pad, working ? colours.trim : FUEL_TRACK),
                    );
                // The robots home here, each on its own berth.
                const docked = ship.docked ?? [];
                const here: number[] = [];
                for (let r = 0; r + ROBOT_DOCK_STRIDE <= docked.length; r += ROBOT_DOCK_STRIDE)
                    if (docked[r] === i) here[docked[r + 3]!] = r;
                const home = ship.berthed?.[i] ?? 0;
                // The pads after every robot aboard are the ones it is building on, in turn.
                const first = ship.aboard?.[i] ?? m.stats.robots;
                const builds = ship.builds ?? [];
                // Each berth's state first, in steps, so the bay is kept (`keep`) until one of them changes.
                const states = berthStates;
                states.length = 0;
                let made = 0;
                const dots = ROBOT_LENGTH * metresToPx < ROBOT_SHAPE_PX;
                let key = `bay ${idOf(spec)} ${idOf(colours)} ${working} ${dots}`;
                for (let k = 0; k < m.stats.robots; k++) {
                    let progress = -1;
                    if (k >= first) {
                        while (made < builds.length && builds[made] !== i) made += 2;
                        if (made < builds.length) {
                            progress = builds[made + 1]!;
                            made += 2;
                        }
                    }
                    let state: number;
                    let charge = 1;
                    let metal = 1;
                    if (progress >= 0) {
                        state = BERTH_BUILDING;
                        charge = gaugeStep(min(1, progress));
                    } else if (ship.docked === undefined ? k >= home : here[k] === undefined) state = BERTH_EMPTY;
                    else {
                        const r = here[k];
                        charge = gaugeStep(r === undefined ? 1 : docked[r + 1]!);
                        metal = gaugeStep(r === undefined ? 1 : docked[r + 2]!);
                        state = BERTH_HOME;
                    }
                    states.push(state, charge, metal);
                    key += state === BERTH_EMPTY || state === BERTH_HOME ? ` ${state}` : ` ${state},${charge},${metal}`;
                }
                keep(ctx, key, () => {
                    ctx.lineWidth = pad * 0.25;
                    for (let k = 0; k < m.stats.robots; k++) {
                        const x = -halfLength + cellLength * ((k % across) + 0.5);
                        const y = -halfWidth + cellWidth * (floor(k / across) + 0.5);
                        const [state, charge] = [states[3 * k]!, states[3 * k + 1]!];
                        if (state === BERTH_BUILDING) {
                            // A loading ring: the pad's circle drawn round as the robot is built.
                            ctx.strokeStyle = FUEL_TRACK;
                            ctx.beginPath();
                            ctx.arc(x, y, pad, 0, TAU);
                            ctx.stroke();
                            ctx.strokeStyle = colours.trim;
                            ctx.beginPath();
                            ctx.arc(x, y, pad, -PI / 2, -PI / 2 + TAU * charge);
                            ctx.stroke();
                            continue;
                        }
                        ctx.strokeStyle = working ? colours.trim : FUEL_TRACK;
                        ctx.beginPath();
                        ctx.arc(x, y, pad, 0, TAU);
                        ctx.stroke();
                        // The companion is drawn over the hulls, home or out (`drawCompanions`).
                        if (companions) continue;
                        if (state === BERTH_HOME && dots) {
                            ctx.fillStyle = colours.trim;
                            ctx.beginPath();
                            ctx.arc(x, y, pad * 0.55, 0, TAU);
                            ctx.fill();
                        }
                    }
                });
                // Those home, parked on their pads. A solid model has them as models of their own.
                if (!companions && !solid && !dots) {
                    for (let k = 0; k < m.stats.robots; k++) {
                        if (states[3 * k] !== BERTH_HOME) continue;
                        const x = -halfLength + cellLength * ((k % across) + 0.5);
                        const y = -halfWidth + cellWidth * (floor(k / across) + 0.5);
                        const team = ship.sides?.[i] ?? ship.team;
                        drawRobot(ctx, x, y, 0, ship.angle + m.angle, states[3 * k + 1]!, states[3 * k + 2]!, team, metresToPx, light);
                    }
                }
            }
            if (spec.kind === "generator") {
                // The plant: a disc of charge, dark once it has stopped making any.
                ctx.globalAlpha = 1;
                keep(ctx, `generator ${idOf(spec)} ${working}`, () => {
                    ctx.fillStyle = working ? CHARGE : FUEL_TRACK;
                    ctx.beginPath();
                    ctx.arc(0, 0, (min(spec.length, spec.width) * GENERATOR_DISC) / 2, 0, TAU);
                    ctx.fill();
                });
            }
            if (spec.kind === "core") {
                const lit = flickered(ship.body, i, ship.coresWorking?.[design.cores.indexOf(i)] ?? working);
                keep(ctx, `coreLight ${idOf(spec)} ${idOf(m.stats)} ${lit}`, () => drawCoreLight(ctx, design, i, spec, lit));
            }
            if (spec.kind === "core" && working) {
                // What the core holds, each in a corner and sized by the square root
                // of its share of the room, so a small share is still seen: fuel and
                // metal forward, charge and the generator aft, the middle left for
                // the ship's name.
                ctx.globalAlpha = 1;
                const fuelShare = gaugeStep(ship.fuel?.[i] ?? fillOf(spec));
                const metalShare = gaugeStep(ship.metal?.[i] ?? fillOf(spec));
                const chargeShare = gaugeStep(ship.charge?.[i] ?? fillOf(spec));
                keep(ctx, `coreGauges ${idOf(spec)} ${idOf(m.stats)} ${fuelShare} ${metalShare} ${chargeShare}`, () =>
                    drawCoreGauges(ctx, spec, m.stats, fuelShare, metalShare, chargeShare),
                );
            }
        }
        fx?.flat();
        ctx.restore();
    }
    // Over the hull, since fighters come in over it.
    if (whole && arcs !== "none") drawApproaches(ctx, ship, metresToPx);
    ctx.restore();
}

/** A ship's robots out on its hull: over every capital hull, under every fighter. */
/**
 * Clip what follows to outside a hull mount's block, `outline`, which is convex,
 * out to `reach` from its middle; the caller restores. In world coordinates, from the module's place
 * in its ship.
 */
function blockClip(
    ctx: CanvasRenderingContext2D,
    ship: ShipView,
    x: number,
    y: number,
    angle: number,
    outline: readonly number[],
    reach: number,
): void {
    const c = cos(ship.angle);
    const s = sin(ship.angle);
    const cx = ship.x + x * c - y * s;
    const cy = ship.y + x * s + y * c;
    const a = ship.angle + angle;
    const ax = cos(a);
    const ay = sin(a);
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - reach, cy - reach, 2 * reach, 2 * reach);
    for (let k = 0; k < outline.length; k += 2) {
        const along = outline[k]!;
        const across = outline[k + 1]!;
        const px = cx + ax * along - ay * across;
        const py = cy + ay * along + ax * across;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.clip("evenodd");
}

/**
 * Whether any of a ship's robots out, or its companion at home, is near the box `halfW` by `halfH` either
 * side of `x`, `y`: one working on a rock it is moored to is well off its own
 * hull, so the hull's being out of view says nothing.
 */
function robotsShown(ship: ShipView, x: number, y: number, halfW: number, halfH: number): boolean {
    const robots = ship.robots ?? [];
    const companions = ship.companions ?? [];
    let reach = 0;
    for (let r = 0; r < companions.length; r += COMPANION_VIEW_STRIDE)
        reach = max(reach, length(companions[r + 2]!, companions[r + 3]!) + 1);
    for (let r = 0; r + ROBOT_VIEW_STRIDE <= robots.length; r += ROBOT_VIEW_STRIDE) {
        reach = max(reach, length(robots[r]!, robots[r + 1]!));
    }
    reach += ROBOT_LENGTH;
    return Math.abs(ship.x - x) - reach <= halfW && Math.abs(ship.y - y) - reach <= halfH;
}

function drawRobots(ctx: CanvasRenderingContext2D, ship: ShipView, metresToPx: number, light?: Light): void {
    const robots = ship.robots ?? [];
    if (robots.length === 0) return;
    const colours = shipColours(ship.team);
    const across = ROBOT_LENGTH * metresToPx;
    if (across < MIN_ROBOT_PX) return;
    if (across < ROBOT_SHAPE_PX) {
        // Too small for its shape to be seen: a dot of its shell's colour.
        ctx.save();
        ctx.translate(ship.x, ship.y);
        ctx.rotate(ship.angle);
        ctx.fillStyle = colours.trim;
        ctx.beginPath();
        for (let r = 0; r + ROBOT_VIEW_STRIDE <= robots.length; r += ROBOT_VIEW_STRIDE) {
            const half = (ROBOT_LENGTH / 2) * (robots[r + 5]! > 0 ? COMPANION_SCALE : 1);
            ctx.rect(robots[r]! - half, robots[r + 1]! - half * 0.6, 2 * half, half * 1.2);
        }
        ctx.fill();
        ctx.restore();
        return;
    }
    // A solid model has them as models of their own.
    if (solid) return;
    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);
    for (let r = 0; r + ROBOT_VIEW_STRIDE <= robots.length; r += ROBOT_VIEW_STRIDE) {
        if (robots[r + 5]! > 0) continue;
        const [x, y, heading, charge, metal] = [robots[r]!, robots[r + 1]!, robots[r + 2]!, robots[r + 3]!, robots[r + 4]!];
        const c = cos(ship.angle);
        const s = sin(ship.angle);
        // One out of view may be on a rock whose ship is in it.
        if (!nearShown(ship.x + x * c - y * s - 1, ship.y + x * s + y * c - 1, ship.x + x * c - y * s + 1, ship.y + x * s + y * c + 1))
            continue;
        drawRobot(ctx, x, y, heading, ship.angle, charge, metal, ship.team, metresToPx, light);
    }
    ctx.restore();
}

/** `colour` lit by a light of `light`'s colour, as the hull's lit fills are: each channel multiplied. */
function litColour(colour: string, light: string): string {
    const [r, g, b] = rgba(colour);
    const [lr, lg, lb] = rgba(light);
    const hex = (c: number, l: number): string =>
        Math.round((c * l) / 255)
            .toString(16)
            .padStart(2, "0");
    return `#${hex(r, lr)}${hex(g, lg)}${hex(b, lb)}`;
}

/** What leaking fuel looks like: vapour, white, in the light it is seen in. */
const LEAK = "#ebf2fa";
const LEAK_RGB = rgba(LEAK);

/**
 * Fuel leaking from a hole: puffs of white vapour (`render/vapour.ts`) widening
 * and thinning as they go, reaching further the faster fuel is going out, so a
 * gash reads from across the battle and a pinhole as a wisp. They leave as fast
 * as the fuel does, far slower than an engine's exhaust, so a new leak grows out
 * of its hole and one closing thins at the hole while what is out drifts on.
 * One batch a ship, laid over what is under it.
 */
function drawLeaks(ctx: CanvasRenderingContext2D, ship: ShipView, light?: Light): void {
    const xs = ship.leakX;
    if (xs === undefined || xs.length === 0) return;
    const image = sprite("halo", "#ffffff");
    const batches = (ctx as Partial<{ particles: PixiCanvas["particles"] }>).particles;
    if (image === null || batches === undefined) return;
    // Set out from where the hull was when each puff left, where that is kept;
    // otherwise in the hull's frame as it is now.
    const tracked = poses.at(ship.body, ship.serial, 0, pose);
    ctx.save();
    if (!tracked) {
        ctx.translate(ship.x, ship.y);
        ctx.rotate(ship.angle);
    }
    const poseAgo = tracked ? (ago: number, into: Pose): boolean => poses.at(ship.body, ship.serial, ago, into) : undefined;
    const [r, g, b] = rgba(light === undefined ? LEAK : litColour(LEAK, light.colour));
    const tint = (r << 16) | (g << 8) | b;
    // In a shadow, only the ambient light, as the hull there is.
    const shaded = light !== undefined && overshadowed.set(ship, light);
    const [dr, dg, db] = light === undefined ? [1, 1, 1] : shadowTint(light);
    const shadowTinted = (Math.round(r * dr) << 16) | (Math.round(g * dg) << 8) | Math.round(b * db);
    const c = Math.cos(ship.angle);
    const s = Math.sin(ship.angle);
    const inShadow = (p: Puff): boolean => {
        if (!tracked) return overshadowed.covers(p.x, p.y);
        // Set out from a past pose, so in the world: into the hull's frame as it is now.
        const dx = p.x - ship.x;
        const dy = p.y - ship.y;
        return overshadowed.covers(dx * c + dy * s, -dx * s + dy * c);
    };
    let batch: ReturnType<PixiCanvas["particles"]> | null = null;
    for (let k = 0; k < xs.length; k++) {
        const width = ship.leakWidth![k]!;
        const age = ship.leakAge?.[k] ?? LONG_OPEN;
        // Shut or run dry, or with nothing left behind it, long enough for its vapour to have drifted off: only its mark is left.
        const stopped = ship.leakLastOut?.[k] ?? ship.leakClosed?.[k];
        if (stopped !== undefined && !(ship.leakRate![k]! > 0) && !(stopped >= 0 && age - stopped < LEAK_LINGER)) continue;
        // What the hole has been, or, for a picture that does not say, as it is now and always was.
        hole.opened = ship.leakOpened?.[k] ?? width;
        hole.closing = ship.leakClosing?.[k] ?? 0;
        hole.floor = ship.leakFloor?.[k] ?? width;
        hole.patched = ship.leakPatched?.[k] ?? -1;
        tankFills.now = ship.leakFill?.[k] ?? 1;
        tankFills.ring = ship.leakFills;
        tankFills.offset = k * FILL_KEPT;
        const dx = ship.leakDirX![k]!;
        const dy = ship.leakDirY![k]!;
        // At deck height, so under the thick modules standing over it; in 3D, puffs at its module's height.
        if (fx === null) batch ??= batches.call(ctx, image, false, true);
        const module = ship.leakModule?.[k] ?? -1;
        const lift = fx === null ? 0 : module >= 0 ? fx.moduleLift(ship, module) : fx.shipLift(ship);
        eachPuff(
            hole,
            xs[k]!,
            ship.leakY![k]!,
            dx,
            dy,
            age,
            tankFills,
            puff,
            (p) => {
                const base = shaded && inShadow(p) ? shadowTinted : tint;
                // In the world, for the light there: set out from a past pose it already is.
                const x = tracked ? p.x : ship.x + p.x * c - p.y * s;
                const y = tracked ? p.y : ship.y + p.x * s + p.y * c;
                const lit = lightUp(base, LEAK_RGB, x, y);
                if (fx !== null) fx.puff(p.x, p.y, p.dirX, p.dirY, p.length, p.radius, lift, lit, p.alpha);
                else batch!.add(p.x, p.y, p.dirX, p.dirY, p.length, 2 * p.radius, lit, p.alpha);
            },
            poseAgo,
        );
    }
    batch?.end();
    ctx.restore();
}

/** Scratch for drawing a leak, so drawing one allocates nothing. */
const hole: Hole = { opened: 0, closing: 0, floor: 0, patched: -1 };
const tankFills: Fills = { now: 1, offset: 0 };
const puff: Puff = { x: 0, y: 0, radius: 0, dirX: 1, dirY: 0, length: 0, alpha: 0 };
const pose: Pose = { x: 0, y: 0, angle: 0, vx: 0, vy: 0 };
/** Whether a puff is in its own ship's shadows. */
const overshadowed = new Overshadowed();
/** Where each leaking ship has been lately, for its vapour to set out from. */
const poses = new Poses();
/** How long a hole is taken to have been open where a picture does not say: long enough for its vapour to have reached its end. */
const LONG_OPEN = 1e6;

/**
 * The bracing on a row of long barrels: a block either side of the row and
 * one filling each gap between neighbours, which share it, out from the root
 * of the barrels.
 */
function drawBracing(
    ctx: CanvasRenderingContext2D,
    gun: GunStats,
    barrelWidth: number,
    mx: number,
    my: number,
    dirX: number,
    dirY: number,
): void {
    const count = gun.barrelCount;
    const half = barrelWidth * 0.5;
    const first = count > 1 ? -(count - 1) * 0.5 * gun.barrelSpacing : 0;
    const last = -first;
    const far = gun.braceLength;
    ctx.fillStyle = BRACE;
    const block = (from: number, to: number): void => {
        ctx.beginPath();
        ctx.moveTo(mx - dirY * from, my + dirX * from);
        ctx.lineTo(mx + dirX * far - dirY * from, my + dirY * far + dirX * from);
        ctx.lineTo(mx + dirX * far - dirY * to, my + dirY * far + dirX * to);
        ctx.lineTo(mx - dirY * to, my + dirX * to);
        ctx.closePath();
        ctx.fill();
    };
    block(first - half - gun.braceWidth, first - half);
    block(last + half, last + half + gun.braceWidth);
    for (let k = 0; k + 1 < count; k++) {
        const lat = first + k * gun.barrelSpacing;
        block(lat + half, lat + gun.barrelSpacing - half);
    }
}

/**
 * A gun's load, as a display on the mount: an arc round the back of a
 * turret's ring, or a bar down the starboard side of a hull mount's block.
 */
function drawLoad(ctx: CanvasRenderingContext2D, ship: ShipView, t: number, mx: number, my: number, bearing: number): void {
    // A view built by hand says nothing of loading, so its guns are ready. A
    // disabled gun is empty, so it never shows a ready light.
    const load = ship.turretDisabled?.[t] === true ? 0 : (ship.turretLoad?.[t] ?? 1);
    const module = ship.currentStructure.modules[ship.currentStructure.turrets[t]!.module]!;
    const spec = module.spec;
    const colour = ship.turretReloading?.[t] === true ? LOAD_RELOADING : LOAD_READY;
    if (isHullMount(spec.kind)) {
        const block = hullMountGeometry(spec).blockLength;
        const thick = min(spec.width * 0.08, block * 0.25);
        const end = block * 0.12;
        const from = -spec.length / 2 + end;
        const span = block - 2 * end;
        const y = -spec.width / 2 + thick;
        ctx.save();
        ctx.translate(ship.x, ship.y);
        ctx.rotate(ship.angle);
        ctx.translate(module.x, module.y);
        ctx.rotate(module.angle);
        ctx.fillStyle = LOAD_TRACK;
        ctx.fillRect(from, y, span, thick);
        ctx.fillStyle = colour;
        ctx.fillRect(from, y, span * load, thick);
        ctx.restore();
        return;
    }
    // Inside the ring's back edge, by about its own thickness.
    const pivot = min(spec.length, spec.width) * 0.5;
    const thick = pivot * 0.14;
    const radius = pivot - 2 * thick;
    const half = PI * 0.3;
    const step = gaugeStep(load);
    // The same ring at any bearing, so kept by how full it is and turned to the barrel's.
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(bearing + PI);
    keep(ctx, `load ${radius} ${thick} ${colour} ${step}`, () => {
        ctx.lineWidth = thick;
        ctx.lineCap = "butt";
        ctx.strokeStyle = LOAD_TRACK;
        ctx.beginPath();
        ctx.arc(0, 0, radius, -half, half);
        ctx.stroke();
        if (step > 0) {
            ctx.strokeStyle = colour;
            ctx.beginPath();
            ctx.arc(0, 0, radius, -half, -half + 2 * half * step);
            ctx.stroke();
        }
    });
    ctx.restore();
}

/**
 * Where each warhead will go off: the cone its fragments must be thrown in at
 * what it is going for, out to their reach, as a gun's wedge is drawn, and a
 * line the way its nose points; for a spray, which throws both ways, one the
 * way its tail points too, and it goes off with either in the cone. At rest,
 * its spread each way it throws. Fouled once its fuze is dead (`DUD_INTEGRITY`).
 */
function drawWarheadTriggers(ctx: CanvasRenderingContext2D, ship: ShipView, metresToPx: number): void {
    const design = ship.currentStructure;
    if (design.warheads.length === 0) return;
    const cones = ship.warheadCones;
    const c = cos(ship.angle);
    const s = sin(ship.angle);
    ctx.save();
    ctx.lineWidth = legibleWidth(0, MIN_TRIGGER_PX, metresToPx);
    for (let w = 0; w < design.warheads.length; w++) {
        const head = design.warheads[w]!;
        const module = design.modules[head.module];
        if (module === undefined) continue;
        const x = ship.x + module.x * c - module.y * s;
        const y = ship.y + module.x * s + module.y * c;
        const tint = (ship.integrity[head.module] ?? 1) <= DUD_INTEGRITY ? TRIGGER_FOULED : TRIGGER_OFF;
        ctx.fillStyle = tint;
        ctx.strokeStyle = tint;
        const nose = ship.angle + module.angle;
        const centre = cones?.[4 * w] ?? nose;
        const half = cones?.[4 * w + 1] ?? (head.spread >= PI ? Infinity : head.spread / 2);
        const reach = cones?.[4 * w + 2] ?? head.reach;
        const live = cones?.[4 * w + 3] === 1;
        const spray = head.spread > 0;
        if (!(reach > 0)) continue;
        for (let side = 0; side < (spray && !live ? 2 : 1); side++) {
            ctx.beginPath();
            // All round, a ring with no edges to draw; else a wedge from the warhead.
            if (half === Infinity) ctx.arc(x, y, reach, 0, TAU);
            else {
                ctx.moveTo(x, y);
                ctx.arc(x, y, reach, centre + side * PI - half, centre + side * PI + half);
                ctx.closePath();
            }
            ctx.fill();
            ctx.stroke();
        }
        for (let side = 0; side < (spray ? 2 : 1); side++) {
            const along = nose + side * PI;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + cos(along) * reach, y + sin(along) * reach);
            ctx.stroke();
        }
    }
    ctx.restore();
}

/**
 * Where each engine used as a weapon will burn: the part of each flame that
 * lands enough to fire for, tinted as a gun's wedge is.
 */
function drawEngineTriggers(ctx: CanvasRenderingContext2D, ship: ShipView, metresToPx: number): void {
    const reaches = ship.engineTriggerReach;
    if (reaches === undefined) return;
    const design = ship.currentStructure;
    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);
    ctx.lineWidth = legibleWidth(0, MIN_TRIGGER_PX, metresToPx);
    for (let t = 0; t < design.engines.length; t++) {
        const reach = reaches[t] ?? 0;
        const engine = design.engines[t]!;
        const module = design.modules[engine.module ?? -1];
        if (!(reach > 0) || module === undefined) continue;
        const tint = (engine.escaping ?? 1) <= 0 ? TRIGGER_FOULED : ship.engineFiring?.[t] === true ? TRIGGER_ON : TRIGGER_OFF;
        const geometry = engineGeometry(module.spec);
        const root = -module.spec.length / 2;
        const half = geometry.exitWidth / 2;
        ctx.save();
        ctx.translate(module.x, module.y);
        ctx.rotate(module.angle);
        ctx.fillStyle = tint;
        ctx.strokeStyle = tint;
        for (let n = 0; n < geometry.nozzles; n++) {
            const across = nozzleOffset(geometry, n);
            ctx.beginPath();
            ctx.moveTo(root, across - half);
            ctx.lineTo(root - reach, across);
            ctx.lineTo(root, across + half);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(root, across - half);
            ctx.lineTo(root - reach, across);
            ctx.lineTo(root, across + half);
            ctx.stroke();
        }
        ctx.restore();
    }
    ctx.restore();
}

/**
 * Whether a nozzle's plume, from its exit out `reach` and as wide as its glow,
 * reaches the box being drawn: `across` from its engine's middle, on module
 * `m` of a ship turned by `sc`, `ss`.
 */
function plumeNear(
    ship: ShipView,
    sc: number,
    ss: number,
    m: { x: number; y: number; angle: number },
    length: number,
    across: number,
    reach: number,
    exitWidth: number,
): boolean {
    const mc = cos(m.angle);
    const ms = sin(m.angle);
    const world = (px: number, py: number): [number, number] => {
        const x = m.x + px * mc - py * ms;
        const y = m.y + px * ms + py * mc;
        return [ship.x + x * sc - y * ss, ship.y + x * ss + y * sc];
    };
    const [x0, y0] = world(-length / 2, across);
    const [x1, y1] = world(-length / 2 - reach, across);
    const pad = exitWidth * NOZZLE_GLOW_REACH;
    return (
        max(x0, x1) + pad >= shownBox.x - shownBox.halfW &&
        min(x0, x1) - pad <= shownBox.x + shownBox.halfW &&
        max(y0, y1) + pad >= shownBox.y - shownBox.halfH &&
        min(y0, y1) - pad <= shownBox.y + shownBox.halfH
    );
}

/** How far the longest plume a ship is burning reaches past its engine, metres; 0 for none. */
export function plumeReach(ship: ShipView): number {
    const design = ship.currentStructure;
    let engine = 0;
    let most = 0;
    for (const m of design.modules) {
        if (m.spec.kind !== "engine") continue;
        const t = engine++;
        const force = (ship.throttles[t] ?? 0) * (design.engines[t]?.maxThrust ?? 0);
        if (force > 0) most = max(most, nozzleReach(engineGeometry(m.spec), force));
    }
    return most;
}

/**
 * Exhaust, in a pass of its own after the turrets.
 *
 * Drawn last of the ship's parts because a plume is in front of the hull, not
 * part of it: sharing the module pass put it *under* the sector a nearby
 * turret sweeps, which dimmed a burning engine to the colour of a shadow.
 */
/** The most sparks a fully charged lance shows between its prongs. */
const MAX_SPARKS = 7;
/** Kinks in each spark. */
const SPARK_KINKS = 4;
/** How many times a second the lightning changes shape. */
const SPARK_RATE = 12;
const SPARK = "rgba(170, 220, 255, 0.9)";

/** A number in [0, 1) that depends on its three arguments alone. */
function sparkNoise(a: number, b: number, c: number): number {
    let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Lightning between a plasma lance's prongs, none when it is empty and more as
 * it fills: it leaks what it holds, and this is the leak. Its shape follows the
 * ship's spark clock, so it holds still while time does and while the view moves.
 */
function drawSparks(
    ctx: CanvasRenderingContext2D,
    ship: ShipView,
    t: number,
    module: { x: number; y: number; angle: number; spec: ModuleSpec },
): void {
    const charge = ship.turretDisabled?.[t] === true ? 0 : (ship.turretSparks?.[t] ?? 0);
    const count = Math.round(charge * charge * MAX_SPARKS);
    if (count === 0) return;
    const { spec } = module;
    const l = spec.length / 2;
    const w = spec.width / 2;
    const from = -l + spec.length * LANCE_BASE_SHARE;
    const edge = w - spec.width * LANCE_PRONG_SHARE;
    const frame = Math.floor((ship.sparkClock ?? 0) * SPARK_RATE);
    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);
    ctx.translate(module.x, module.y);
    ctx.rotate(module.angle);
    ctx.strokeStyle = SPARK;
    ctx.lineWidth = spec.width * 0.03;
    ctx.beginPath();
    for (let k = 0; k < count; k++) {
        const x = from + sparkNoise(frame, t, k * SPARK_KINKS) * (l - from);
        ctx.moveTo(x, -edge);
        for (let j = 1; j < SPARK_KINKS; j++) {
            ctx.lineTo(x + (sparkNoise(frame, t, k * SPARK_KINKS + j) - 0.5) * edge, -edge + (2 * edge * j) / SPARK_KINKS);
        }
        ctx.lineTo(x, edge);
    }
    ctx.stroke();
    ctx.restore();
}

function drawPlumes(ctx: CanvasRenderingContext2D, ship: ShipView, light?: Light): void {
    eachNozzle(
        ctx,
        ship,
        (engine, force, reach, across, landed, split, module, side) => {
            // One flame per nozzle, the same triangles the burn samples its rays
            // across. How hot it burns is its opacity, and it fades to nothing at its
            // tip the way its share of the power does, so the brightest part of the
            // picture is the part doing the most damage.
            const root = -engine.length / 2;
            // As wide as its bell is drawn: a magnetic nozzle's is narrower, its jet the same.
            const gap = engine.geometry.nozzleLength - engine.geometry.bellLength;
            const half = drawnExit(engine.geometry, gap > 0);
            const image = flameSprite(PLUME, PLUME_CORE);
            if (image === null) return;
            const outer = ctx.globalAlpha;
            const whole = min(1, plumeAlpha(plumeIntensity(engine.geometry, force)) * PLUME_CORE_BOOST);
            const brightness = layerAlpha(whole, split);
            // The flame blurred: from the exit, past the bell's sides and back over its
            // mouth, out to where the flame ends or lands; light, so it brightens
            // whatever it is over. Fading in with the flame, so a short one has no
            // glow larger than itself.
            const grown = min(1, reach / (NOZZLE_GLOW_GROWN * 2 * half));
            const g = half * NOZZLE_GLOW_REACH * (0.5 + 0.5 * grown);
            const shown = landed[1]! > 0 ? (1 - landed[1]!) * reach : reach;
            // A magnetic nozzle's jet glows from its bell, through the gap to its ring.
            lights.standAt = fx === null ? NaN : fx.moduleLift(ship, module);
            lights.coneOf(
                ctx.getTransform(),
                root + gap,
                across,
                root - shown,
                across,
                g,
                NOZZLE_GLOW,
                outer * brightness * NOZZLE_GLOW_SHARE * grown,
                heightOf(ship),
            );
            // The sprite's core is its brightest, its edge a little dimmer.
            lights.standAt = NaN;
            if (fx !== null) {
                // A cone, or the half of one in this layer.
                // Its length is from its bell, through the gap to its ring, where what lands is measured from.
                for (let k = 0; k < PLUME_RAYS; k++) {
                    const third = k === 1 ? reach : reach / 3;
                    flameCut[k] = landed[k]! > 0 ? (gap + (1 - landed[k]!) * third) / (gap + reach) : 2;
                }
                ctx.globalAlpha = outer * whole;
                fx.flame(
                    root + gap,
                    across,
                    root - reach,
                    across,
                    fx.moduleLift(ship, module),
                    half,
                    PLUME_RGB,
                    PLUME_CORE_RGB,
                    flameCut,
                    side,
                );
                ctx.globalAlpha = outer;
                return;
            }
            ctx.globalAlpha = outer * brightness;
            // A magnetic nozzle's jet runs straight from its bell through its ring,
            // as the flame's own base does: its last column, stretched over the gap.
            if (gap > 0) ctx.drawImage(image, image.width - 1, 0, 1, image.height, root, across - half, gap, 2 * half);
            let cutAny = false;
            for (let k = 0; k < PLUME_RAYS; k++) if (landed[k]! > 0) cutAny = true;
            if (!cutAny) ctx.drawImage(image, root - reach, across - half, reach, 2 * half);
            else {
                // Each third cut off where it lands on a hull, inside the glow that marks
                // it, by drawing only that much of its third of the sprite. A side third
                // reaches a third as far as the core.
                const { width, height } = image;
                for (let k = 0; k < PLUME_RAYS; k++) {
                    const third = k === 1 ? reach : reach / 3;
                    const cut = landed[k]! > 0 ? (1 - landed[k]!) * third : reach;
                    if (!(cut > 0)) continue;
                    const shown = cut / reach;
                    const strip = (half * 2) / 3;
                    ctx.drawImage(
                        image,
                        width * (1 - shown),
                        (height * k) / 3,
                        width * shown,
                        height / 3,
                        root - cut,
                        across - half + k * strip,
                        cut,
                        strip,
                    );
                }
            }
            ctx.globalAlpha = outer;
            // The ring stands across the jet, in front of it and of its glow: drawn
            // once the glows are (`drawJetRings`), so the jet's light does not fall on it.
            // A solid model has a ring of its own round the jet.
            if (gap > 0 && !solid) {
                const m = ctx.getTransform();
                const ring: JetRing = {
                    m: { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f },
                    x: root,
                    span: engine.geometry.pitch * engine.geometry.nozzles,
                    thickness: ringThickness(engine.geometry),
                    hull: engine.hull,
                    angle: engine.angle,
                    light,
                };
                // Outside a scene there are no glows to wait for.
                if (inScene) jetRings.push(ring);
                else drawJetRing(ctx, ring);
            }
        },
        true,
    );
}

/** Scratch for how far down it each third of a flame reaches. */
const flameCut: [number, number, number] = [0, 0, 0];
/** `"r, g, b"` as shares of full. */
const shares = (colour: string): [number, number, number] => colour.split(",").map((c) => Number(c) / 255) as [number, number, number];
const PLUME_RGB = shares(PLUME);
const PLUME_CORE_RGB = shares(PLUME_CORE);

const CLAW_ARM_RGB = rgba(CLAW_ARM);

/** An engine's bells, chambers and pump shaded as rounded, in its module's frame, the module turned `angle` in the world. */
function shadeEngine(
    ctx: CanvasRenderingContext2D,
    spec: ModuleSpec,
    angle: number,
    light: Light,
    roundPump: boolean,
    /** Its colour, and whether it stands at a thick module's height, as a fighter's does, for the dynamic lights. */
    colour: readonly number[],
    thick: boolean,
    /** The hull's colour, which a magnetic nozzle's ring and bars are in. */
    hull: string,
    /** The engine's own colour, its chambers' fill. */
    fill: string,
): void {
    const m = ctx.getTransform();
    const engine = engineGeometry(spec);
    const layout = engineLayout(spec);
    const l = spec.length / 2;
    const { across, up } = lightSlope(light);
    // The light across a part lying along x, toward its +y side.
    const side = across * sin(light.from - angle);
    const magnetic = isMagnetic(spec);
    const exit = drawnExit(engine, magnetic);
    const mouth = layout.mouth;
    const bell = exit > 0 && mouth + l > 0 ? cylinderShade(side, up, engine.throatWidth / (2 * exit)) : null;
    const r = layout.radius;
    const straight = layout.nose - layout.centre;
    const tube = r > 0 && straight > 0 ? cylinderShade(side, up) : null;
    // Each end of the chamber as a sphere's picture cut to it, the tube between them if there is one.
    const ends: [number, number, number][] =
        straight > 0
            ? [
                  [layout.centre, layout.aft, layout.centre],
                  [layout.nose, layout.nose, layout.fore],
              ]
            : [[layout.centre, layout.aft, layout.fore]];
    for (const y of layout.centres) {
        if (bell === null) continue;
        const end = mouth - engine.bellLength;
        ctx.drawImage(bell, end, y - exit, mouth - end, 2 * exit);
        rounded?.tube(m, end, y, mouth - end, exit, engine.throatWidth / (2 * exit), colour, 1, thick ? "thick" : "deck");
    }
    // A magnetic nozzle's bars, rods along the engine from its ring, pass
    // behind its chambers: painted over the bells beside them, then each
    // chamber painted again over them.
    if (magnetic) {
        const rod = cylinderShade(side, up);
        const root = layout.pumpAft < l ? layout.pumpAft : l;
        const start = -l + ringThickness(engine);
        ctx.fillStyle = hull;
        for (const y of layout.centres) {
            for (const [from, to] of ringBars(engine, y)) {
                ctx.fillRect(start, from, root - start, to - from);
                if (rod !== null) ctx.drawImage(rod, start, from, root - start, to - from);
                rounded?.tube(m, start, (from + to) / 2, root - start, (to - from) / 2, 1, rgba(hull), 1, thick ? "thick" : "deck");
            }
        }
        ctx.fillStyle = fill;
        for (const y of layout.centres) {
            const points = layout.chamber;
            ctx.beginPath();
            for (let k = 0; k < points.length; k += 2) ctx.lineTo(points[k]!, points[k + 1]! + y);
            ctx.closePath();
            ctx.fill();
        }
    }
    for (const y of layout.centres) {
        if (!(r > 0)) continue;
        for (const [x, from, to] of ends) {
            const image = sphereShade(light.from - angle, across, up, (from - x) / r, (to - x) / r);
            if (image !== null) ctx.drawImage(image, from, y - r, to - from, 2 * r);
            rounded?.sphere(m, x, y, r, from, to, colour, 1, thick ? "thick" : "deck");
        }
        if (tube !== null) {
            ctx.drawImage(tube, layout.centre, y - r, straight, 2 * r);
            rounded?.tube(m, layout.centre, y, straight, r, 1, colour, 1, thick ? "thick" : "deck");
        }
    }
    // Its ring round the jet at its aft end, shaded by the battle's light alone:
    // the dynamic lights are mostly its own jet's, which it stands in front of.
    if (magnetic) {
        ctx.fillStyle = hull;
        ctx.fillRect(-l, -spec.width / 2, ringThickness(engine), spec.width);
        shadeRing(ctx, -l, spec.width, ringThickness(engine), angle, light);
    }
    if (roundPump) {
        const pump = cylinderShade(side, up);
        if (pump !== null) ctx.drawImage(pump, layout.pumpAft, -layout.halfWidth, l - layout.pumpAft, 2 * layout.halfWidth);
        rounded?.tube(m, layout.pumpAft, 0, l - layout.pumpAft, layout.halfWidth, 1, colour, 1, thick ? "thick" : "deck");
    }
}

/** A magnetic nozzle's ring over a burning jet, waiting to be drawn over the jet's glow. */
interface JetRing {
    m: { a: number; b: number; c: number; d: number; e: number; f: number };
    x: number;
    span: number;
    thickness: number;
    hull: string;
    angle: number;
    light: Light | undefined;
}

const jetRings: JetRing[] = [];
/** Whether a scene is being drawn, whose glows the rings over its jets wait for. */
let inScene = false;

function drawJetRing(ctx: CanvasRenderingContext2D, ring: JetRing): void {
    ctx.save();
    ctx.setTransform(ring.m.a, ring.m.b, ring.m.c, ring.m.d, ring.m.e, ring.m.f);
    // Its fill in the battle's light too, as a hull's is.
    if (ring.light !== undefined) inLight(ctx, ring.light);
    ctx.fillStyle = ring.hull;
    ctx.fillRect(ring.x, -ring.span / 2, ring.thickness, ring.span);
    if (ring.light !== undefined) {
        shadeRing(ctx, ring.x, ring.span, ring.thickness, ring.angle, ring.light);
        ctx.restore();
    }
    ctx.restore();
}

/** The rings in front of burning jets, over the glows, so a jet's light does not fall on its own ring. */
function drawJetRings(ctx: CanvasRenderingContext2D): void {
    for (const ring of jetRings) drawJetRing(ctx, ring);
    jetRings.length = 0;
}

/** A magnetic nozzle's ring, `span` across at `x`, shaded as round about the jet it encircles. */
function shadeRing(ctx: CanvasRenderingContext2D, x: number, span: number, thickness: number, angle: number, light: Light): void {
    const { across, up } = lightSlope(light);
    const image = cylinderShade(across * sin(light.from - angle), up);
    if (image !== null) ctx.drawImage(image, x, -span / 2, thickness, span);
}

/** A docking port's block and collar shaded as rounded across, in its module's frame, the module turned `angle`. */
function shadePort(
    ctx: CanvasRenderingContext2D,
    spec: ModuleSpec,
    angle: number,
    light: Light,
    colour: readonly number[],
    thick: boolean,
): void {
    const { across, up } = lightSlope(light);
    const image = cylinderShade(across * sin(light.from - angle), up);
    if (image === null) return;
    const l = spec.length / 2;
    const w = spec.width / 2;
    const collar = spec.length * PORT_COLLAR_SHARE;
    ctx.drawImage(image, -l, -w, spec.length - collar, 2 * w);
    ctx.drawImage(image, l - collar, -w * PORT_COLLAR_WIDTH, collar, 2 * w * PORT_COLLAR_WIDTH);
    const m = ctx.getTransform();
    rounded?.tube(m, -l, 0, spec.length - collar, w, 1, colour, 1, thick ? "thick" : "deck");
    rounded?.tube(m, l - collar, 0, collar, w * PORT_COLLAR_WIDTH, 1, colour, 1, thick ? "thick" : "deck");
}

/** The furthest along an arm's first link its shading starts, as a share of its thickness: still under its shoulder's knuckle. */
const SHOULDER_CLEAR = 0.9;

const armShapes: Fill[] = [];

/** A claw's fuel tube from above: what is in it, its clear wall over that, and its steel nozzle and tip. */
function fillTube(ctx: CanvasRenderingContext2D, spec: ModuleSpec, pose: ClawPose, angle: number, light: Light | undefined): void {
    const { tube } = pose;
    const front = clawFront(spec);
    const radius = tubeRadius(spec);
    const nozzle = tubeNozzle(spec);
    const slope = light === undefined ? null : lightSlope(light);
    const image = slope === null ? null : cylinderShade(slope.across * sin(light!.from - angle), slope.up);
    const band = (x0: number, x1: number, half: number, colour: string): void => {
        ctx.fillStyle = colour;
        ctx.fillRect(front + x0, -half, x1 - x0, 2 * half);
    };
    const steel = (x0: number, x1: number): void => {
        const half = TUBE_COLLAR * radius;
        band(x0, x1, half, CLAW_KNUCKLE);
        if (image !== null) ctx.drawImage(image, front + x0, -half, x1 - x0, 2 * half);
    };
    if (tube.tip > nozzle) {
        if (tube.flow !== TubeFlow.None) band(nozzle, tube.tip, TUBE_BORE * radius, TUBE_FUEL);
        tubeFlecks(spec, tube, (x0, x1, round, thick, lighter) => {
            ctx.fillStyle = lighter ? TUBE_FLECK_LIGHT : TUBE_FLECK_DARK;
            ctx.beginPath();
            ctx.ellipse(front + (x0 + x1) / 2, sin(round) * (TUBE_BORE * radius - thick), (x1 - x0) / 2, thick, 0, 0, TAU);
            ctx.fill();
        });
        const shows = ctx.globalAlpha;
        ctx.globalAlpha = shows * TUBE_GLASS_SHOWS;
        band(nozzle, tube.tip, radius, TUBE_GLASS);
        ctx.globalAlpha = shows;
        if (image !== null) ctx.drawImage(image, front + nozzle, -radius, tube.tip - nozzle, 2 * radius);
        steel(max(nozzle, tube.tip - TUBE_TIP * radius), tube.tip);
    }
    steel(0, nozzle);
}

/** A claw's two arms seen from above, posed as `pose`, in their own colours, `knuckled` or left for `shadeClaw` to add its knuckles. */
function fillArms(ctx: CanvasRenderingContext2D, spec: ModuleSpec, pose: ClawPose, knuckled: boolean): void {
    armShapes.length = 0;
    armFills(spec, pose.plus, 1, armShapes, knuckled);
    armFills(spec, pose.minus, -1, armShapes, knuckled);
    for (const fill of armShapes) {
        const points = fill.points;
        ctx.fillStyle = fill.colour;
        ctx.beginPath();
        ctx.moveTo(points[0]!, points[1]!);
        for (let v = 2; v < points.length; v += 2) ctx.lineTo(points[v]!, points[v + 1]!);
        ctx.closePath();
        ctx.fill();
    }
}

/** A claw's block shaded as round across where it is, and its arms, posed as `pose`, each length of them as a tapered rod. */
function shadeClaw(
    ctx: CanvasRenderingContext2D,
    spec: ModuleSpec,
    angle: number,
    light: Light,
    round: boolean,
    pose: ClawPose | null,
    colour: readonly number[],
    thick: boolean,
): void {
    const { across, up } = lightSlope(light);
    const level = thick ? "thick" : "deck";
    const front = clawFront(spec);
    if (round) {
        const image = cylinderShade(across * sin(light.from - angle), up);
        const l = spec.length / 2;
        if (image !== null) ctx.drawImage(image, -l, -spec.width / 2, front + l, spec.width);
        rounded?.tube(ctx.getTransform(), -l, 0, front + l, spec.width / 2, 1, colour, 1, level);
    }
    if (pose === null) return;
    for (const side of [1, -1]) {
        const arm = side > 0 ? pose.plus : pose.minus;
        let shoulder = true;
        armLinks(spec, arm, (x0, r0, x1, r1, thick0, thick1) => {
            const turn = Math.atan2(side * (r1 - r0), x1 - x0);
            const long = Math.hypot(x1 - x0, r1 - r0);
            // The first starts far enough on that no corner of it lies over the block.
            const from = shoulder ? thick0 * min(SHOULDER_CLEAR, Math.abs(Math.tan(turn))) : 0;
            shoulder = false;
            const image = cylinderShade(across * sin(light.from - angle - turn), up, thick1 / thick0);
            ctx.save();
            ctx.translate(front + x0, side * r0);
            ctx.rotate(turn);
            if (image !== null) ctx.drawImage(image, from, -thick0, long - from, 2 * thick0);
            rounded?.tube(ctx.getTransform(), 0, 0, long, thick0, thick1 / thick0, CLAW_ARM_RGB, 1, level);
            ctx.restore();
        });
        // Its knuckles, over the links' shading, and of its shoulder's only what stands out of the block.
        shoulder = true;
        armKnuckles(spec, arm, (x, r, radius) => {
            const back = shoulder ? 0 : -1;
            shoulder = false;
            const image = sphereShade(light.from - angle, across, up, back, 1);
            const turned = back === 0 ? PI / 2 : PI;
            ctx.fillStyle = CLAW_KNUCKLE;
            ctx.beginPath();
            ctx.arc(front + x, side * r, radius, -turned, turned);
            ctx.closePath();
            ctx.fill();
            if (image !== null) ctx.drawImage(image, front + x + back * radius, side * r - radius, (1 - back) * radius, 2 * radius);
        });
    }
}

/**
 * Module `i`'s side's pattern in a colour, laid in its own frame
 * (`patternTransform`), or null where its side has none or it is rock.
 */
function patternOf(
    ctx: CanvasRenderingContext2D,
    design: ShipDesign,
    i: number,
    side: number,
): ((colour: string) => CanvasPattern | null) | null {
    const kind = design.modules[i]!.spec.kind;
    const livery = kind !== "rock" && kind !== "kernel" ? teamLivery(side) : undefined;
    if (livery === undefined || livery.pattern === "none") return null;
    const t = patternTransform(livery, design, i);
    return (colour) => {
        const pattern = tilePattern(
            ctx,
            () => patternTile(livery, colour),
            () => forgetPatternTile(livery, colour),
        );
        pattern?.setTransform({ a: t.a, b: t.b, c: t.c, d: t.d, e: t.e, f: t.f });
        return pattern ?? null;
    };
}

/** What `patternOf` lays on module `i` of side `side`, as a key: empty for nothing. */
function patternKey(design: ShipDesign, i: number, side: number): string {
    const livery = teamLivery(side);
    if (livery === undefined || livery.pattern === "none") return "";
    const origin = originOf(design, i);
    return `${idOf(origin.design)}.${origin.module} ${liveryKey(livery)}`;
}

function liveryKey(livery: Livery | undefined): string {
    if (livery === undefined) return "";
    return `${tileKey(livery, livery.highlight)},${livery.width},${livery.spacing},${livery.offset},${livery.along},${livery.angle}`;
}

/** `fillModule`, kept (`keep`) by what it is filled with. */
function keptFill(ctx: CanvasRenderingContext2D, ship: ShipView, i: number): void {
    const design = ship.currentStructure;
    const m = design.modules[i]!;
    const side = paintedSide(ship, i);
    const colours = moduleColours(design, i, side);
    const integrity = ship.integrity?.[i] ?? 1;
    const colour = fillColour(m.spec, colours);
    keep(
        ctx,
        `fill ${idOf(m.spec)} ${idOf(colours)} ${colour} ${integrity} ${integrity < 1 ? wearSeed(ship) : ""} ${patternKey(design, i, side)} ${drawnMounts(design, i).key}`,
        () => fillModule(ctx, ship, i),
    );
}

/**
 * Module `i`'s fill, in its own frame: a pad's with its landing square marked
 * on it, so where Pixi fills it the square is shadowed too.
 */
function fillModule(ctx: CanvasRenderingContext2D, ship: ShipView, i: number): void {
    const design = ship.currentStructure;
    const m = design.modules[i]!;
    const spec = m.spec;
    const side = paintedSide(ship, i);
    const colours = moduleColours(design, i, side);
    const integrity = ship.integrity?.[i] ?? 1;
    moduleFills(spec, fillColour(spec, colours), colours, integrity, fills, drawnMounts(design, i).polygons);
    const pattern = patternOf(ctx, design, i, side);
    const ground = spec.kind === "rock" || spec.kind === "kernel";
    const burnt = !ground && integrity <= 0;
    const wear = ground ? null : wearPattern(ctx, design, i, wearLevel(integrity), wearSeed(ship));
    for (const fill of fills) {
        const points = fill.points;
        ctx.fillStyle = fill.colour;
        ctx.beginPath();
        ctx.moveTo(points[0]!, points[1]!);
        for (let v = 2; v < points.length; v += 2) ctx.lineTo(points[v]!, points[v + 1]!);
        ctx.closePath();
        ctx.fill();
        const over = pattern === null ? null : patternColour(spec.kind, fill.colour, colours);
        const tiled = over === null ? null : pattern!(over);
        if (tiled !== null) {
            ctx.fillStyle = tiled;
            ctx.fill();
        }
    }
    if (spec.kind === "pad") {
        const mark = padMark(spec);
        ctx.strokeStyle = colours.highlight ?? colours.trim;
        ctx.lineWidth = mark.line;
        ctx.strokeRect(mark.x, mark.y, mark.width, mark.height);
    }
    if (!burnt && wear === null) return;
    for (const fill of fills) {
        const points = fill.points;
        ctx.beginPath();
        ctx.moveTo(points[0]!, points[1]!);
        for (let v = 2; v < points.length; v += 2) ctx.lineTo(points[v]!, points[v + 1]!);
        ctx.closePath();
        if (burnt) {
            ctx.fillStyle = SOOT_FILL;
            ctx.fill();
        }
        if (wear !== null) {
            ctx.fillStyle = wear;
            ctx.fill();
        }
    }
}

const SOOT_FILL = `${SOOT}${Math.round(SOOT_ALPHA * 255)
    .toString(16)
    .padStart(2, "0")}`;

/**
 * A turret's dome worn as its module is, and sooted if it is destroyed: in
 * its own turned frame, at the pivot, so the wear turns with it.
 */
function wearDome(ctx: CanvasRenderingContext2D, ship: ShipView, module: number, bearing: number, radius: number): void {
    const design = ship.currentStructure;
    const integrity = ship.integrity?.[module] ?? 1;
    const level = wearLevel(integrity);
    if (level === 0) return;
    if (wearTile(level) === null) return;
    const burnt = integrity <= 0;
    const built = originOf(design, module).design.radius;
    const lie = turretWearLie(design, module, wearSeed(ship));
    ctx.rotate(bearing);
    keep(ctx, `dome wear ${radius} ${built} ${level} ${burnt} ${lie}`, () => {
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, TAU);
        if (burnt) {
            ctx.fillStyle = SOOT_FILL;
            ctx.fill();
        }
        const pattern = wearFill(ctx, level);
        if (pattern === null) return;
        pattern.setTransform(turretWearTransform(built, lie));
        ctx.fillStyle = pattern;
        ctx.fill();
    });
}

/** Wear `level`'s tile repeated, in its own pixels, or null with nothing to draw one on. */
function wearFill(ctx: CanvasRenderingContext2D, level: number): CanvasPattern | null {
    return tilePattern(
        ctx,
        () => wearTile(level),
        () => forgetWearTile(level),
    );
}

/** Wear `level` laid on module `i` (`render/wear.ts`), or null for none. */
function wearPattern(ctx: CanvasRenderingContext2D, design: ShipDesign, i: number, level: number, seed: number): CanvasPattern | null {
    const pattern = level > 0 ? wearFill(ctx, level) : null;
    if (pattern === null) return null;
    const t = wearTransform(design, i, seed);
    pattern.setTransform({ a: t.a, b: t.b, c: t.c, d: t.d, e: t.e, f: t.f });
    return pattern;
}

/**
 * Module `m`'s bevels, lit at `angle` in the world, in its own frame: those
 * HullLayer does not draw, as a fighter's (render/hullLayer.ts), and a
 * pillbox's round its cap, which is drawn again over its barrels.
 */
function bevel(
    ctx: CanvasRenderingContext2D,
    design: ShipDesign,
    m: number,
    angle: number,
    metresToPx: number,
    light: Light,
    /** Only round a pillbox's cap. */
    capOnly = false,
): void {
    const origin = originOf(design, m);
    const width = BEVEL_OF_RADIUS * origin.design.radius;
    if (width * metresToPx < MIN_BEVEL_PX) return;
    const edges = bevelsOf(origin.design, origin.module);
    const { across } = lightSlope(light);
    const towardX = cos(light.from - angle) * across;
    const towardY = sin(light.from - angle) * across;
    const alpha = ctx.globalAlpha;
    const spec = origin.design.modules[origin.module]!.spec;
    for (let k = 0; k < edges.length; k += BEVEL_STRIDE) {
        if (capOnly && capEdge(spec, edges[k]!, edges[k + 1]!, edges[k + 2]!, edges[k + 3]!) !== "curve") continue;
        const lit = edges[k + 4]! * towardX + edges[k + 5]! * towardY;
        if (Math.abs(lit) < MIN_BEVEL_LIT) continue;
        bevelQuad(edges, k, width, quad);
        ctx.globalAlpha = alpha * Math.abs(lit) * (lit > 0 ? BEVEL_LIGHT : BEVEL_DARK);
        ctx.fillStyle = lit > 0 ? "#fff" : "#000";
        ctx.beginPath();
        ctx.moveTo(quad[0]!, quad[1]!);
        for (let v = 2; v < 8; v += 2) ctx.lineTo(quad[v]!, quad[v + 1]!);
        ctx.closePath();
        ctx.fill();
    }
    ctx.globalAlpha = alpha;
}
const quad: number[] = [0, 0, 0, 0, 0, 0, 0, 0];

/** Where a turret is lit by the dynamic lights: halfway up a capital ship's hull, as its flames are thick; a fighter's nearest its height. */
function turretLevel(ship: ShipView): Level {
    return ship.currentStructure.fighter ? "thick" : "middle";
}

/** A turret's dome shaded as rounded, at `x`, `y` in the world. */
function shadeDome(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, light: Light): void {
    const { across, up } = lightSlope(light);
    const image = domeShade(across, up);
    if (image === null) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(light.from);
    ctx.drawImage(image, -radius, -radius, 2 * radius, 2 * radius);
    ctx.restore();
}

/**
 * A warhead's fragment lines (`warheadLines`), in its frame, over its gauge:
 * bronze rods with round ends, shaded as such in `light`.
 */
function drawWarheadLines(ctx: CanvasRenderingContext2D, spec: ModuleSpec, angle: number, light: Light | undefined, thick: boolean): void {
    const { widths, ends } = warheadLines(spec);
    const slope = light === undefined ? null : lightSlope(light);
    const level: Level = thick ? "thick" : "deck";
    ctx.globalAlpha = 1;
    // Each whole before the next, so one crossing another lies over it.
    for (let k = 0; k < ends.length; k += 4) {
        const x0 = ends[k]!;
        const y0 = ends[k + 1]!;
        const dx = ends[k + 2]! - x0;
        const dy = ends[k + 3]! - y0;
        const span = length(dx, dy);
        const along = math.atan2(dy, dx);
        const width = widths[k / 4]!;
        const r = width / 2;
        ctx.save();
        ctx.translate(x0, y0);
        ctx.rotate(along);
        ctx.fillStyle = BARREL;
        ctx.beginPath();
        ctx.roundRect(-r, -r, span + width, width, r);
        ctx.fill();
        if (light !== undefined && slope !== null) {
            inLight(ctx, light);
            const turn = light.from - angle - along;
            const body = cylinderShade(slope.across * sin(turn), slope.up);
            if (body !== null && span > 0) ctx.drawImage(body, 0, -r, span, width);
            // Each end a half sphere, beyond the body: cut to shape already, as Pixi does not clip pictures.
            for (const [x, from, to] of [
                [0, -1, 0],
                [span, 0, 1],
            ] as const) {
                const end = sphereShade(turn, slope.across, slope.up, from, to);
                if (end !== null) ctx.drawImage(end, x + from * r, -r, r, width);
            }
            const m = ctx.getTransform();
            if (span > 0) rounded?.tube(m, 0, 0, span, r, 1, BARREL_RGB, 1, level);
            rounded?.sphere(m, 0, 0, r, -r, 0, BARREL_RGB, 1, level);
            rounded?.sphere(m, span, 0, r, span, span + r, BARREL_RGB, 1, level);
            ctx.restore();
        }
        ctx.restore();
    }
}

/** A turret's barrels shaded as tubes `width` wide, in the world, out of `block`. */
/** A pillbox's cap in the world: a half ellipse `along` out of `(x, y)` along `(ax, ay)` and `across` either side. */
interface CapShape {
    x: number;
    y: number;
    ax: number;
    ay: number;
    along: number;
    across: number;
}

/** How far along the line from `(x, y)` by `(dx, dy)`, as a share of it, it leaves `cap`; 0 where it never was inside. */
function outOfCap(cap: CapShape, x: number, y: number, dx: number, dy: number): number {
    // In the cap's own frame, scaled along its axis into a circle, where a line stays a line.
    const scale = cap.across / cap.along;
    const ox = x - cap.x;
    const oy = y - cap.y;
    const px = (ox * cap.ax + oy * cap.ay) * scale;
    const py = -ox * cap.ay + oy * cap.ax;
    const vx = (dx * cap.ax + dy * cap.ay) * scale;
    const vy = -dx * cap.ay + dy * cap.ax;
    const a = vx * vx + vy * vy;
    const b = px * vx + py * vy;
    const d = b * b - a * (px * px + py * py - cap.across * cap.across);
    if (!(d > 0) || !(a > 0)) return 0;
    const out = (-b + sqrt(d)) / a;
    return out > 0 ? min(out, 1) : 0;
}

function shadeBarrels(
    ctx: CanvasRenderingContext2D,
    ship: ShipView,
    t: number,
    width: number,
    light: Light,
    block: Box | null,
    cap: CapShape | null = null,
): void {
    const { across, up } = lightSlope(light);
    barrelLines(ship, t, (x0, y0, x1, y1) => {
        const dx = x1 - x0;
        const dy = y1 - y0;
        const span = length(dx, dy);
        if (!(span > 0)) return;
        const angle = math.atan2(dy, dx);
        const image = cylinderShade(across * sin(light.from - angle), up);
        if (image === null) return;
        // Only where it is out of its block and its cap: a picture is not clipped where Pixi draws it.
        const [into, outOf] = block === null ? [1, 1] : throughBox(block, x0, y0, dx, dy);
        const under = cap === null ? 0 : outOfCap(cap, x0, y0, dx, dy);
        const lo = under;
        const from = into;
        const to = outOf > lo ? outOf : lo;
        ctx.save();
        ctx.translate(x0, y0);
        ctx.rotate(angle);
        if (from > lo) ctx.drawImage(image, span * lo, -width / 2, span * (from - lo), width);
        if (to < 1) ctx.drawImage(image, span * to, -width / 2, span * (1 - to), width);
        // Drawn over everything, so taking all the light, at a turret's height, as it
        // adds to what is drawn over it rather than being hidden.
        const m = ctx.getTransform();
        const level = turretLevel(ship);
        const lit = (a: number, b: number): void => {
            if (b > a) rounded?.tube(m, span * a, 0, span * (b - a), width / 2, 1, BARREL_RGB, 0, level);
        };
        if (from > lo) lit(lo, from);
        if (to < 1) lit(to, 1);
        ctx.restore();
    });
}

/** A hull mount's block in the world: its centre, which way it runs, and its extent along and across that. */
export interface Box {
    readonly x: number;
    readonly y: number;
    readonly ax: number;
    readonly ay: number;
    readonly back: number;
    readonly front: number;
    readonly half: number;
}

/** The block of a hull mount `length` by `width` placed at `x`, `y`, `angle` on `ship`, `block` long from its back. */
function blockBox(ship: ShipView, x: number, y: number, angle: number, length: number, width: number, block: number): Box {
    const c = cos(ship.angle);
    const s = sin(ship.angle);
    const a = ship.angle + angle;
    return {
        x: ship.x + x * c - y * s,
        y: ship.y + x * s + y * c,
        ax: cos(a),
        ay: sin(a),
        back: -length / 2,
        front: -length / 2 + block,
        half: width / 2,
    };
}

/**
 * Where the line from `x`, `y` to `x + dx`, `y + dy` runs through `box`, as
 * shares of it from and to; 1 and 1 where it misses.
 */
export function throughBox(box: Box, x: number, y: number, dx: number, dy: number): [number, number] {
    const rx = x - box.x;
    const ry = y - box.y;
    let from = -Infinity;
    let to = Infinity;
    for (const [p, d, lo, hi] of [
        [rx * box.ax + ry * box.ay, dx * box.ax + dy * box.ay, box.back, box.front],
        [-rx * box.ay + ry * box.ax, -dx * box.ay + dy * box.ax, -box.half, box.half],
    ] as const) {
        if (d === 0) {
            if (p < lo || p > hi) return [1, 1];
            continue;
        }
        const t0 = (lo - p) / d;
        const t1 = (hi - p) / d;
        from = max(from, min(t0, t1));
        to = min(to, max(t0, t1));
    }
    from = max(0, from);
    to = min(1, to);
    return from < to ? [from, to] : [1, 1];
}

/**
 * The opacity of one of `split` flames laid over each other that together
 * look like one flame of `alpha`, so a thick engine's two flames are the
 * single one where neither is blocked, and dimmer where one is.
 */
function layerAlpha(alpha: number, split: number): number {
    return split > 1 ? 1 - sqrt(1 - alpha) : alpha;
}

/**
 * Where flames are burning something: a soft glow on the hull, as wide as
 * the flame is there and spread along the surface rather than round, and as
 * bright as the power landing on it per square metre — a little brighter
 * than the flame itself, for the hull it is boiling off.
 *
 * Lights, so drawn with the scene's glows, over every hull and lighting it
 * rather than covering it.
 */
function drawBurns(ctx: CanvasRenderingContext2D, snapshot: Snapshot, camera: Camera): void {
    for (let i = 0; i < snapshot.shipCount; i++) {
        if (tooSmall(plumeReach(snapshot.ships[i]!) / 2, camera.scale)) continue;
        eachNozzle(ctx, snapshot.ships[i]!, (engine, force, reach, across, landed, split) => {
            // What of this nozzle's power is landing, and roughly where: the core's
            // landing if it has one, otherwise wherever its edges met something.
            const perRay = (PLUME_POWER_PER_NEWTON * force) / (engine.geometry.nozzles * PLUME_RAYS * split);
            let power = 0;
            let at = 0;
            let off = 0;
            let count = 0;
            for (let k = 0; k < PLUME_RAYS; k++) {
                const share = landed[k]!;
                if (!(share > 0)) continue;
                power += perRay * share;
                // A side ray reaches a third as far, so its landing is a third as deep.
                const rayReach = k === 1 ? reach : reach / 3;
                at += (1 - share) * rayReach;
                off += (k - 1) / 3;
                count++;
            }
            if (count === 0) return;
            at /= count;
            off /= count;
            const root = -engine.length / 2;
            const exit = engine.geometry.exitWidth;
            // As wide as the flame is where it lands, and never a speck.
            const along = max(exit * (1 - at / reach), exit * 0.5) * 1.8;
            const deep = along * 0.55;
            const alpha = min(1, plumeAlpha(power / (PI * along * deep)) * 1.3);

            // A line along the surface, so its glow is spread along it rather than round.
            const m = ctx.getTransform();
            const x = root - at;
            const y = across + off * exit;
            const spread = along - deep;
            lights.line(m, x, y - spread, x, y + spread, deep, BURN, alpha * 0.7);
            lights.line(m, x, y - spread * 0.5, x, y + spread * 0.5, deep * 0.5, BURN_CORE, alpha * 0.6);
        });
    }
}

/** An engine as the flame passes need it: its bell geometry and its length. */
interface Engine {
    geometry: ReturnType<typeof engineGeometry>;
    length: number;
    /** The hull's colour, which a magnetic nozzle's ring is drawn in. */
    hull: string;
    /** The engine's bearing in the world, for its ring's shading. */
    angle: number;
}

/**
 * Every burning nozzle on a ship, in its own module's frame with the exhaust
 * running along -x: what the flame and burn passes both draw from, so they
 * cannot disagree about where a flame is. A thick engine's nozzle is visited
 * once a layer, each with its share `split` of the flame, the `side` of it in that layer: above its axis or below.
 */
function eachNozzle(
    ctx: CanvasRenderingContext2D,
    ship: ShipView,
    visit: (
        engine: Engine,
        force: number,
        reach: number,
        across: number,
        landed: readonly number[],
        split: number,
        module: number,
        side: -1 | 0 | 1,
    ) => void,
    /** Only the nozzles whose plume, with its glow, reaches the box being drawn. */
    onlyShown = false,
): void {
    const design = ship.currentStructure;
    // Engines are counted as they are met, because a design lists its
    // engines in the order its modules appear.
    let engine = 0;
    const landed = [0, 0, 0];
    const sc = cos(ship.angle);
    const ss = sin(ship.angle);

    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);
    for (let i = 0; i < design.modules.length; i++) {
        const m = design.modules[i]!;
        const spec = m.spec;
        if (spec.kind !== "engine") continue;
        const t = engine++;
        const force = (ship.throttles[t] ?? 0) * (design.engines[t]?.maxThrust ?? 0);
        if (!(force > 0)) continue;
        const geometry = engineGeometry(spec);
        const reach = nozzleReach(geometry, force);
        const hull = moduleColours(design, i, paintedSide(ship, i)).hull;
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.rotate(m.angle);
        const layers = ship.plumeLayers?.[t] ?? plumeLayers(design, t, OWN_LAYERS);
        const split = layerCount(layers);
        for (let layer = HULL_LAYER; layer <= WEAPONS_LAYER; layer <<= 1) {
            if ((layers & layer) === 0) continue;
            for (let n = 0; n < geometry.nozzles; n++) {
                if (onlyShown && !plumeNear(ship, sc, ss, m, spec.length, nozzleOffset(geometry, n), reach, geometry.exitWidth)) continue;
                for (let k = 0; k < PLUME_RAYS; k++) {
                    landed[k] = ship.landed[landedIndex(design, t, n * PLUME_RAYS + k, layer)] ?? 0;
                }
                visit(
                    { geometry, length: spec.length, hull, angle: ship.angle + m.angle },
                    force,
                    reach,
                    nozzleOffset(geometry, n),
                    landed,
                    split,
                    i,
                    split === 1 ? 0 : layer === WEAPONS_LAYER ? 1 : -1,
                );
            }
        }
        ctx.restore();
    }
    ctx.restore();
}

/**
 * A ship's icon: an arrowhead in its team's colour, pointing the way it is.
 *
 * Drawn at a fixed size on screen rather than in metres, which is the whole
 * point of it — the hull shrinks with the zoom and this does not, so a
 * skirmish seen from far enough out to fit is still a picture of ships facing
 * each other rather than a field of specks. `render/icons.ts` decides when it
 * shows and how solid it is.
 *
 * **The team's colour is for a ship still in the fight.** Grey is for one
 * whose core is out, or one that has lost every gun and engine it had, or
 * the stores to use them. Not for one built with neither: a hull with a sound
 * core and nothing else is still a ship, and drawing it grey said the
 * opposite about an entire generation of engineless craft.
 *
 * Wreckage gets no icon (`isWreckage`): a severed piece, or a hulk under
 * `HULK_ICON_MASS`, so a field of dead fighters and torpedoes does not read
 * as a swarm. A bigger hulk keeps its icon in grey, being a solid thing in
 * the way that would otherwise vanish at this zoom. A ship riding another's
 * body, as a fighter on its pad, has none: the hull's own stands for it.
 *
 * Its shape is the design's (`iconShape`): an arrowhead for a fighter, a square
 * for a ship that pushes much alike every way, or a pointed hull, a little larger,
 * for any other ship.
 *
 * It points the way the ship does (`ShipView.heading`), which is not always
 * its body's angle: a fighter launched from a pad keeps the carrier's frame.
 */
function drawIcon(ctx: CanvasRenderingContext2D, ship: ShipView, metresToPx: number): void {
    if (isWreckage(ship) || ship.riding === true) return;
    const faint = iconAlpha(ship.currentStructure.radius * 2 * metresToPx);
    if (faint <= 0) return;
    const alpha = iconsSolid ? faint / ICON_MAX_ALPHA : faint;
    const palette = ship.currentStructure.fighter ? fighterColours : shipColours;
    const colours = markerOf(palette(ship.hasControl && !ship.isMissionKilled ? ship.team : -1));
    const shape = iconShape(ship.currentStructure);
    const size = ((shape === "long" ? LONG_ICON_SCALE : 1) * ICON_PX) / metresToPx;

    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.heading ?? ship.angle);
    ctx.scale(size, size);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    if (shape === "square") {
        ctx.rect(-SQUARE_ICON_HALF, -SQUARE_ICON_HALF, 2 * SQUARE_ICON_HALF, 2 * SQUARE_ICON_HALF);
    } else {
        const outline = shape === "long" ? LONG_ICON_OUTLINE : ICON_OUTLINE;
        ctx.moveTo(outline[0]![0], outline[0]![1]);
        for (let i = 1; i < outline.length; i++) ctx.lineTo(outline[i]![0], outline[i]![1]);
    }
    ctx.closePath();
    ctx.fillStyle = colours.hull;
    ctx.fill();
    // An outline in the lighter of the same two colours, so the arrowhead holds
    // its shape against the hull it is sitting on as well as against the field.
    ctx.strokeStyle = colours.trim;
    ctx.lineWidth = 1 / (size * metresToPx);
    ctx.stroke();
    ctx.restore();
}

/**
 * A core's status light, in its aft corner on the side the generator disc
 * takes, just forward of the disc: the same green as a gun's ready light, so
 * that lit means doing its job here as there.
 */
function drawCoreLight(ctx: CanvasRenderingContext2D, design: ShipDesign, i: number, spec: ModuleSpec, working: boolean, spread = 1): void {
    ctx.save();
    ctx.globalAlpha = 1;
    const sideways = spec.width > spec.length;
    if (sideways) ctx.rotate(PI / 2);
    const along = sideways ? spec.width : spec.length;
    const across = sideways ? spec.length : spec.width;
    const small = min(along, across);
    const bar = small * CORE_GAUGE;
    const inset = small * CORE_GAUGE_INSET;
    const room = coreRoom(design.modules[i]!.stats);
    const most = max(room.fuel, room.metal, room.charge, room.generator);
    const reach = along / 2 - 1.5 * inset;
    const disc = most > 0 ? min(reach * sqrt(room.generator / most), bar * CORE_DISC_GAUGES) : 0;
    const r = (bar * CORE_LIGHT_GAUGES) / 2;
    const middle = across / 2 - inset - max(disc, 2 * r) / 2;
    ctx.fillStyle = working ? LOAD_READY : FUEL_TRACK;
    ctx.beginPath();
    ctx.arc(-along / 2 + inset + (disc > 0 ? disc + inset : 0) + r, middle, r * spread, 0, TAU);
    ctx.fill();
    ctx.restore();
}

/** How brightly each of a core's own gauges is drawn, 0 for not at all to 1. */
type GaugesBright = Readonly<Record<"fuel" | "metal" | "battery" | "generator", number>>;
const ALL_BRIGHT: GaugesBright = { fuel: 1, metal: 1, battery: 1, generator: 1 };

/** A core's own stores, each a bar filled by its share, and its generator, a disc. */
function drawCoreGauges(
    ctx: CanvasRenderingContext2D,
    spec: ModuleSpec,
    stats: ModuleStats,
    fuelShare: number,
    metalShare: number,
    chargeShare: number,
    bright: GaugesBright = ALL_BRIGHT,
): void {
    const sideways = spec.width > spec.length;
    ctx.save();
    if (sideways) ctx.rotate(PI / 2);
    const along = sideways ? spec.width : spec.length;
    const across = sideways ? spec.length : spec.width;
    const small = min(along, across);
    const bar = small * CORE_GAUGE;
    const inset = small * CORE_GAUGE_INSET;
    const reach = along / 2 - 1.5 * inset;
    const room = coreRoom(stats);
    const most = max(room.fuel, room.metal, room.charge, room.generator);
    const size = (volume: number): number => (most > 0 ? reach * sqrt(volume / most) : 0);
    const gauge = (share: number, x: number, length: number, y: number, fill: string, bright: number): void => {
        if (!(length > 0 && bright > 0)) return;
        ctx.save();
        ctx.globalAlpha = bright;
        ctx.beginPath();
        ctx.roundRect(x, y, length, bar, bar / 2);
        ctx.fillStyle = FUEL_TRACK;
        ctx.fill();
        ctx.clip();
        ctx.fillStyle = fill;
        ctx.fillRect(x, y, length * share, bar);
        ctx.restore();
    };
    const top = -across / 2 + inset;
    const bottom = across / 2 - inset - bar;
    const fore = along / 2 - inset;
    const aft = -along / 2 + inset;
    const fuel = size(room.fuel);
    const metal = size(room.metal);
    gauge(fuelShare, fore - fuel, fuel, top, FUEL, bright.fuel);
    gauge(metalShare, fore - metal, metal, bottom, METAL, bright.metal);
    gauge(chargeShare, aft, size(room.charge), top, CHARGE, bright.battery);
    const disc = min(size(room.generator), bar * CORE_DISC_GAUGES);
    if (disc > 0 && bright.generator > 0) {
        ctx.globalAlpha = bright.generator;
        ctx.fillStyle = CHARGE;
        ctx.beginPath();
        ctx.arc(aft + disc / 2, across / 2 - inset - disc / 2, disc / 2, 0, TAU);
        ctx.fill();
    }
    ctx.restore();
}

/** How brightly each of a core's lights shows over the black: `control`, its status light, is there but unlit at 0, and left out where undefined. */
export type CoreLightsBright = GaugesBright & { readonly control: number | undefined };

/** How much wider than the status light its dark cover is. */
const UNLIT_SPREAD = 1.15;

/** Only the lights of `ship`'s core `i`, for a view with nothing else to be seen. `ctx` is in the ship's own frame. */
export function drawCoreLights(ctx: CanvasRenderingContext2D, ship: ShipView, i: number, bright: CoreLightsBright): void {
    const design = ship.currentStructure;
    const { spec, stats, x, y, angle } = design.modules[i]!;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    // Unlit, it covers the lit one of a solid model beneath, seen a little to one side.
    if (bright.control !== undefined) drawCoreLight(ctx, design, i, spec, bright.control > 0, bright.control > 0 ? 1 : UNLIT_SPREAD);
    drawCoreGauges(ctx, spec, stats, ship.fuel?.[i] ?? 0, ship.metal?.[i] ?? 0, ship.charge?.[i] ?? 0, bright);
    ctx.restore();
}

/** How strongly the web is drawn, faint enough for the companion to stand out on it. */
const WEB_ALPHA = 0.35;

/**
 * The web that marks the player's core out from every other: a spoke from
 * its berth to each corner and the middle of each side, and two threads round them.
 */
function drawWeb(ctx: CanvasRenderingContext2D, spec: ModuleSpec, pad: number, colour: string): void {
    const l = spec.length / 2;
    const w = spec.width / 2;
    const small = min(l, w);
    ctx.save();
    ctx.globalAlpha = WEB_ALPHA;
    ctx.strokeStyle = colour;
    ctx.lineWidth = small * 0.035;
    ctx.beginPath();
    const spokes = [l, w, 0, w, -l, w, -l, 0, -l, -w, 0, -w, l, -w, l, 0];
    for (let k = 0; k < spokes.length; k += 2) {
        const x = spokes[k]!;
        const y = spokes[k + 1]!;
        const from = pad / sqrt(x * x + y * y);
        ctx.moveTo(x * from, y * from);
        ctx.lineTo(x * 0.94, y * 0.94);
    }
    for (const share of [0.7, 0.88]) {
        for (let k = 0; k <= spokes.length; k += 2) {
            // Sagging in at the corners, as a web does.
            const pull = k % 4 === 0 ? share * 0.88 : share;
            const x = spokes[k % spokes.length]! * pull;
            const y = spokes[(k + 1) % spokes.length]! * pull;
            if (k === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
    }
    ctx.stroke();
    ctx.restore();
}

/** A pad's lights, across, as a share of its narrower side. */
const PAD_LIGHT = 0.07;
/** How bright a lit pad light is at the least, before how hard its field is working adds the rest. */
const PAD_LIGHT_LEAST = 0.4;

/**
 * A pad's four lights, one inside each corner of its landing square: dark,
 * or green while its field is holding a fighter, brighter the harder it is
 * working (`field`, 0 to 1), the green a gun's ready light and a core's are.
 */
function drawPadLights(ctx: CanvasRenderingContext2D, spec: ModuleSpec, field: number): void {
    const mark = padMark(spec);
    const r = (min(spec.length, spec.width) * PAD_LIGHT) / 2;
    const left = mark.x + mark.line / 2 + r * 1.5;
    const right = mark.x + mark.width - mark.line / 2 - r * 1.5;
    const top = mark.y + mark.line / 2 + r * 1.5;
    const bottom = mark.y + mark.height - mark.line / 2 - r * 1.5;
    ctx.save();
    for (let k = 0; k < 4; k++) {
        const x = k % 2 === 0 ? left : right;
        const y = k < 2 ? top : bottom;
        ctx.globalAlpha = 1;
        ctx.fillStyle = FUEL_TRACK;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
        if (!(field > 0)) continue;
        const bright = PAD_LIGHT_LEAST + (1 - PAD_LIGHT_LEAST) * min(1, field);
        ctx.fillStyle = LOAD_READY;
        ctx.globalAlpha = bright;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
    }
    ctx.restore();
}

/** Whether module `m` of `design` stands up through both layers, above where fighters fly: a turret's dome aside. */
function raised(design: ShipDesign, m: number): boolean {
    const module = design.modules[m]!;
    return module.weaponsLayer && !isDomed(module.spec.kind) && !isFighterModule(design, m);
}

const HANGARS = new WeakMap<ShipDesign, boolean>();

/** Whether `design` has a hangar. */
function hasHangar(design: ShipDesign): boolean {
    let known = HANGARS.get(design);
    if (known === undefined) HANGARS.set(design, (known = design.modules.some((module) => module.spec.kind === "fighterBay")));
    return known;
}

/** Whether another ship of `snapshot`, of any kind, reaches over hull `ship`. */
function anyNear(snapshot: Snapshot, ship: ShipView): boolean {
    for (let i = 0; i < snapshot.shipCount; i++) {
        const other = snapshot.ships[i]!;
        if (other === ship || other.riding === true) continue;
        const reach = other.currentStructure.radius + ship.currentStructure.radius;
        const dx = other.x - ship.x;
        const dy = other.y - ship.y;
        if (dx * dx + dy * dy < reach * reach) return true;
    }
    return false;
}

/**
 * Fade what is drawn next by `ship`'s ghost (`ShipView.ghost`), on a context
 * that fades whatever it draws (render/pixiCanvas.ts); what to hand
 * `unghosted` after, or NaN if nothing was faded.
 */
function ghosted(ctx: CanvasRenderingContext2D, ship: ShipView): number {
    const fading = ctx as Partial<{ opacity: number }>;
    if (ship.ghost === undefined || fading.opacity === undefined) return NaN;
    const was = fading.opacity;
    fading.opacity = was * ship.ghost;
    return was;
}

/** Undo `ghosted`, back to the opacity it returned. */
function unghosted(ctx: CanvasRenderingContext2D, was: number): void {
    if (!Number.isNaN(was)) (ctx as Partial<{ opacity: number }>).opacity = was;
}

/** Whether a flying fighter of `snapshot` reaches over hull `ship`. */
function fighterNear(snapshot: Snapshot, ship: ShipView): boolean {
    for (let i = 0; i < snapshot.shipCount; i++) {
        const other = snapshot.ships[i]!;
        if (!other.currentStructure.fighter || other.riding === true) continue;
        const reach = other.currentStructure.radius + ship.currentStructure.radius;
        const dx = other.x - ship.x;
        const dy = other.y - ship.y;
        if (dx * dx + dy * dy < reach * reach) return true;
    }
    return false;
}

/** A craft being built in a hangar, as its berth light shows it: blue, filling as it goes. */
const LOAD_BUILDING = "#4aa8ff";
/** How bright a berth light's unfilled part is, of its colour. */
const BERTH_UNFILLED = 0.3;
/** How bright a berth light is while its hangar cannot pay for the work on its craft. */
const BERTH_STALLED = 0.45;
/** What a berth light shows, from a view's `bayCraft`: green ready, amber being serviced, blue being built. */
const BERTH_COLOURS = [LOAD_READY, LOAD_RELOADING, LOAD_BUILDING];
/** A hangar's craft by what they are doing, ready first: the order its berth lights are lit in. */
const BERTH_ORDER = [BAY_CRAFT_READY, BAY_CRAFT_SERVICING, BAY_CRAFT_BUILDING];
const BERTHS: number[] = [];

/**
 * A hangar's berth lights: a row across its back wall, one for every craft
 * of its own it holds, and for any more in it than that. Each craft in it
 * lights one, ready ones first: green ready, amber being serviced (mended,
 * refuelled or rearmed) and blue being built, those two filling as the work
 * goes, and faint while the hangar cannot pay for it. The rest are dark.
 * Nothing for a hangar that names no craft and holds none.
 */
function drawBayLights(ctx: CanvasRenderingContext2D, ship: ShipView, i: number, spec: ModuleSpec): void {
    // Its craft as states, or, on a view that says only how many it has stowed, all of them ready.
    BERTHS.length = 0;
    const craft = ship.bayCraft;
    if (craft === undefined) {
        for (let k = 0; k < (ship.bayStowed?.[i] ?? 0); k++) BERTHS.push(BAY_CRAFT_READY, 1, 0);
    } else {
        for (const state of BERTH_ORDER) {
            for (let k = 0; k + 3 < craft.length; k += 4) {
                if (craft[k] === i && craft[k + 1] === state) BERTHS.push(state, craft[k + 2]!, craft[k + 3]!);
            }
        }
    }
    const n = max(ship.bayHolds?.[i] ?? 0, BERTHS.length / 3);
    if (n <= 0) return;
    const side = min(spec.length, spec.width);
    const across = spec.width * 0.8;
    const r = min(side * PAD_LIGHT * 0.5, across / n / 2.5);
    const x = -spec.length / 2 + side * 0.1 + r * 2;
    ctx.save();
    for (let k = 0; k < n; k++) {
        const y = -across / 2 + (across * (k + 0.5)) / n;
        ctx.globalAlpha = 1;
        ctx.fillStyle = FUEL_TRACK;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
        if (3 * k >= BERTHS.length) continue;
        const state = BERTHS[3 * k]!;
        const progress = BERTHS[3 * k + 1]!;
        const bright = BERTHS[3 * k + 2] === 1 ? BERTH_STALLED : 1;
        ctx.fillStyle = BERTH_COLOURS[state]!;
        if (progress < 1) {
            ctx.globalAlpha = bright * BERTH_UNFILLED;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, TAU);
            ctx.fill();
        }
        if (!(progress > 0)) continue;
        // Filling as a clock's hand goes round, from the way out of the door.
        ctx.globalAlpha = bright;
        ctx.beginPath();
        if (progress >= 1) ctx.arc(x, y, r, 0, TAU);
        else {
            ctx.moveTo(x, y);
            ctx.arc(x, y, r, 0, -TAU * progress, true);
            ctx.closePath();
        }
        ctx.fill();
    }
    ctx.restore();
}

const RUNWAY = { length: 0, long: 0 };

/**
 * Hangar `i`'s catapult runway on `ship`, and how long its craft lies along
 * it, metres (`ShipView.bayRunway`), or null for a hangar that names no craft.
 * Shared, so read it before asking again.
 */
function runwayOf(ship: ShipView, i: number): { length: number; long: number } | null {
    if (ship.bayRunway !== undefined) {
        RUNWAY.length = ship.bayRunway[i] ?? 0;
        RUNWAY.long = ship.bayCraftLong?.[i] ?? 0;
    } else {
        const order = ship.currentStructure.bays?.find((bay) => bay.bay === i);
        RUNWAY.length = order?.layout.runway ?? 0;
        RUNWAY.long = order?.layout.long ?? 0;
    }
    return RUNWAY.length > 0 ? RUNWAY : null;
}

const TRACK = { from: 0, to: 0 };

/**
 * Where hangar `i`'s launch track runs on `ship`, along its facing from the
 * module's middle, metres: from the middle of the slot a craft waits in to be
 * launched, clear of the berth lights behind it, to the door. A hangar that
 * names no craft has no slot to go by, so its track starts half the module's
 * width in from its back. Shared, so read it before asking again.
 */
function trackOf(ship: ShipView, i: number, spec: ModuleSpec): { from: number; to: number } {
    const half = bayInside(spec).depth / 2;
    const middle = (bayWall(spec) - bayDoor(spec)) / 2;
    const runway = runwayOf(ship, i);
    TRACK.to = middle + half;
    TRACK.from =
        runway === null
            ? min(TRACK.to, middle - half + spec.width / 2)
            : middle + max(-half + runway.long / 2, half - runway.length + runway.long / 2);
    return TRACK;
}

/** A hangar's launch track, across, as a share of its smaller side: as wide as a hull gun's. */
const BAY_TRACK = 0.05;
/** The catapult's pulse and the field's pull: blue-white, as charge is. */
const BAY_PULSE = "#9fe8ff";
const BAY_PULSE_CORE = "#f2fcff";
/** A hangar's pulse, soft at its ends and edges: how many steps it is drawn in along its length, and its layers out from the track, each as wide in the track's widths and as bright. */
const BAY_PULSE_STEPS = 12;
const BAY_PULSE_LAYERS = [
    { width: 4, alpha: 0.12 },
    { width: 2.2, alpha: 0.3 },
    { width: 1, alpha: 0.85 },
];
/** How much brighter a pulse is towards the end it moves to than the end it leaves. */
const BAY_PULSE_LEAD = 0.6;

/**
 * A hangar's launch track, on every hangar, down the middle of its
 * catapult's runway (`trackOf`), as a hull gun's load is shown: amber filling
 * as the wait for its next launch runs, green once a craft is ready and
 * waiting, grey with none ready. Over it, a pulse as long as each
 * craft the hangar is pushing out or pulling in and lying where it does,
 * brightest at the end it is moving towards, so one thrown out runs off the
 * track at the door as the craft appears from under the roof.
 */
function drawBayTrack(ctx: CanvasRenderingContext2D, ship: ShipView, i: number, spec: ModuleSpec): void {
    const { from, to } = trackOf(ship, i, spec);
    const thick = min(spec.length, spec.width) * BAY_TRACK;
    const load = ship.bayLoad?.[i] ?? 0;
    ctx.save();
    ctx.fillStyle = LOAD_TRACK;
    ctx.fillRect(from, -thick / 2, to - from, thick);
    if (load > 0) {
        ctx.fillStyle = load >= 1 ? LOAD_READY : LOAD_RELOADING;
        ctx.fillRect(from, -thick / 2, (to - from) * load, thick);
    }
    const pulses = ship.bayPulse ?? [];
    for (let k = 0; k + 4 < pulses.length; k += 5) {
        if (pulses[k] !== i) continue;
        const back = pulses[k + 1]!;
        const front = pulses[k + 2]!;
        const way = pulses[k + 3]!;
        const strength = max(0, min(1, pulses[k + 4]!));
        if (!(front > back) || !(strength > 0) || !(min(to, front) > max(from, back))) continue;
        // Over the whole craft, whatever of it is on the track: rising from nothing at either end, and brighter
        // towards the end it moves to.
        const step = (front - back) / BAY_PULSE_STEPS;
        for (let n = 0; n < BAY_PULSE_STEPS; n++) {
            const at = back + n * step;
            const x0 = max(from, at);
            const x1 = min(to, at + step);
            if (!(x1 > x0)) continue;
            const u = (n + 0.5) / BAY_PULSE_STEPS;
            const towards = way >= 0 ? u : 1 - u;
            const shape = sin(PI * u) * (1 - BAY_PULSE_LEAD + BAY_PULSE_LEAD * towards);
            for (const layer of BAY_PULSE_LAYERS) {
                ctx.globalAlpha = strength * shape * layer.alpha;
                ctx.fillStyle = layer.width > 1 ? BAY_PULSE : BAY_PULSE_CORE;
                ctx.fillRect(x0, (-thick * layer.width) / 2, x1 - x0, thick * layer.width);
            }
        }
    }
    ctx.restore();
}

/** A hangar's field in front of its door: how bright its glow is at the door at full strength, and how many steps it fades out over. */
const BAY_FIELD_ALPHA = 0.3;
const BAY_FIELD_SLICES = 8;

/**
 * Each hangar's field where it reaches out in front of its open door while it
 * is pulling a ship in (`ShipView.bayPulse`): a glow across the doorway,
 * brightest at the door and fading to nothing at its reach (`BAY_FIELD_REACH`
 * of its runway), as bright as it is working. Under the ships it moves.
 */
function drawBayFields(ctx: CanvasRenderingContext2D, ship: ShipView): void {
    const pulses = ship.bayPulse;
    if (pulses === undefined || pulses.length === 0) return;
    const design = ship.currentStructure;
    for (let k = 0; k + 4 < pulses.length; k += 5) {
        const i = pulses[k]!;
        // Once a hangar, however many it is pulling in: the hardest of them.
        let first = true;
        for (let j = 0; j < k && first; j += 5) first = pulses[j] !== i;
        if (!first) continue;
        let strength = 0;
        for (let j = k; j + 4 < pulses.length; j += 5) {
            if (pulses[j] === i && pulses[j + 3]! < 0) strength = max(strength, min(1, pulses[j + 4]!));
        }
        const module = design.modules[i];
        if (module === undefined || !(strength > 0)) continue;
        const spec = module.spec;
        const door = (bayWall(spec) - bayDoor(spec)) / 2 + bayInside(spec).depth / 2;
        // Its runway's, or for a hangar that names no craft, its track's as drawn.
        const runway = runwayOf(ship, i);
        const track = trackOf(ship, i, spec);
        const reach = BAY_FIELD_REACH * (runway === null ? track.to - track.from : runway.length);
        const front = spec.length / 2;
        const end = door + reach;
        if (!(end > front)) continue;
        const across = spec.width / 2 - bayWall(spec);
        ctx.save();
        ctx.translate(ship.x, ship.y);
        ctx.rotate(ship.angle);
        ctx.translate(module.x, module.y);
        ctx.rotate(module.angle);
        ctx.fillStyle = BAY_PULSE;
        const slice = (end - front) / BAY_FIELD_SLICES;
        for (let n = 0; n < BAY_FIELD_SLICES; n++) {
            const x = front + n * slice;
            ctx.globalAlpha = BAY_FIELD_ALPHA * strength * max(0, 1 - (x + slice / 2 - door) / reach);
            ctx.fillRect(x, -across, slice, 2 * across);
        }
        ctx.restore();
    }
}

/**
 * The glow round a held ship's cores: how far it reaches out from each, in the
 * core's larger side or `HELD_GLOW_LEAST` of the ship's radius if that is more,
 * in how many layers, and how bright at full strength.
 */
const HELD_GLOW_REACH = 0.6;
const HELD_GLOW_LEAST = 0.5;
const HELD_GLOW_LAYERS = 4;
const HELD_GLOW_ALPHA = 0.45;

/**
 * A glow round each core with landing gear of a ship a pad's or a hangar's
 * field is holding (`ShipView.heldField`), as bright as the field is
 * working: what the field takes hold of. Over the ship, faint enough to
 * show it through.
 */
function drawHeldGlow(ctx: CanvasRenderingContext2D, ship: ShipView): void {
    const held = ship.heldField ?? 0;
    if (!(held > 0)) return;
    const design = ship.currentStructure;
    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);
    ctx.fillStyle = BAY_PULSE;
    for (const core of design.cores) {
        const module = design.modules[core]!;
        if (module.spec.landingGear === false) continue;
        const l = module.spec.length / 2;
        const w = module.spec.width / 2;
        // A core can be small in its craft: never less than a share of the craft's own size.
        const grow = max(max(l, w) * 2, design.radius * HELD_GLOW_LEAST) * HELD_GLOW_REACH;
        ctx.save();
        ctx.translate(module.x, module.y);
        ctx.rotate(module.angle);
        // Layered out from the core, fainter as they reach: each adds to those inside it.
        ctx.globalAlpha = (HELD_GLOW_ALPHA * min(1, held)) / HELD_GLOW_LAYERS;
        for (let n = 1; n <= HELD_GLOW_LAYERS; n++) {
            const g = (grow * n) / HELD_GLOW_LAYERS;
            ctx.beginPath();
            ctx.roundRect(-l - g, -w - g, 2 * (l + g), 2 * (w + g), g);
            ctx.fill();
        }
        ctx.restore();
    }
    ctx.restore();
}

/** A hangar's work light, shining out of its door: its colour, how far it reaches in the hangar's smaller sides, and how bright, wide open. */
const BAY_LIGHT = "#dcecff";
const BAY_LIGHT_REACH = 1.5;
const BAY_LIGHT_BRIGHTNESS = 0.8;

/**
 * A hangar's work light, a cone shining out of its door as wide as the
 * doorway, lit as the door opens: it lights a craft in the doorway or just
 * in front, coming or going, without a glow of its own, and not the hull
 * (`onlyCraft`), whose roof a light reaching a craft's height would light
 * too. In the hangar's module frame.
 */
function bayLight(ctx: CanvasRenderingContext2D, ship: ShipView, i: number, spec: ModuleSpec, open: number): void {
    if (!(open > 0)) return;
    const door = (bayWall(spec) - bayDoor(spec)) / 2 + bayInside(spec).depth / 2;
    const reach = min(spec.length, spec.width) * BAY_LIGHT_REACH;
    const across = spec.width / 2 - bayWall(spec);
    const from = door;
    lights.line(
        ctx.getTransform(),
        from,
        0,
        from + reach,
        0,
        across,
        BAY_LIGHT,
        BAY_LIGHT_BRIGHTNESS * open,
        true,
        true,
        false,
        fighterHeight(false, 0),
    );
    lights.onlyCraft();
    // A 3D model's hollow lit from within, as high as the hangar's middle: its floor and walls, and what lies on its
    // floor. Its roof's top faces away and stays dark.
    if (fx === null) return;
    const inside = bayInside(spec);
    const middle = (bayWall(spec) - bayDoor(spec)) / 2;
    lights.standAt = fx.moduleLift(ship, i);
    lights.line(
        ctx.getTransform(),
        middle - inside.depth / 2,
        0,
        middle + inside.depth / 2,
        0,
        max(inside.across, min(spec.length, spec.width)),
        BAY_LIGHT,
        BAY_LIGHT_BRIGHTNESS * open,
        false,
        true,
    );
    lights.onlyCraft();
    lights.standAt = NaN;
}

/** How bright a hangar's lit doorway is, wide open. */
const BAY_GLOW = 0.85;

/**
 * The light inside a hangar, seen as its door opens: the doorway the shut
 * door fills, bright in the work light's colour (`BAY_LIGHT`). Only the
 * doorway: the rest is roof, which the light inside does not reach. Only on
 * the first pass (`doorway`): the roof drawn again over what lies in the
 * hangar leaves the doorway bare, so drawing it again would double it. In
 * the hangar's module frame.
 */
function drawBayGlow(ctx: CanvasRenderingContext2D, spec: ModuleSpec, open: number, doorway: boolean): void {
    if (!(open > 0) || !doorway) return;
    const door = bayDoor(spec);
    const across = spec.width / 2 - bayWall(spec);
    ctx.save();
    ctx.fillStyle = BAY_LIGHT;
    ctx.globalAlpha = BAY_GLOW * open;
    ctx.fillRect(spec.length / 2 - door, -across, door, 2 * across);
    ctx.restore();
}

const DOOR_LEAVES = new Float64Array(17);

/** Fighter bay `spec`'s door, `open` of the way open, in `colour`: a panel across its front shut, else its four leaves folding out. */
function drawBayDoor(ctx: CanvasRenderingContext2D, spec: ModuleSpec, open: number, colour: string): void {
    const door = bayDoor(spec);
    const leaves = bayDoorLeaves(spec, open, DOOR_LEAVES);
    const half = leaves[16]! / 2;
    ctx.save();
    ctx.fillStyle = colour;
    for (let leaf = 0; leaf < 4; leaf++) {
        const dx = leaves[leaf * 4 + 2]!;
        const dy = leaves[leaf * 4 + 3]!;
        ctx.save();
        ctx.translate(leaves[leaf * 4]!, leaves[leaf * 4 + 1]!);
        ctx.transform(dx, dy, -dy, dx, 0, 0);
        ctx.fillRect(-half, -door / 2, 2 * half, door);
        ctx.restore();
    }
    ctx.restore();
}

/** Smallest a core is drawn, across, before its ship's name is written on it, pixels. */
const NAME_MIN_CORE_PX = 18;
/** The smallest a name is worth writing, pixels. */
const NAME_MIN_PX = 7;

/**
 * The name painted on each of a ship's cores — the side and which of its ships
 * built it, as "Red 5", or "Red 5.2" for the second core of a ship with more —
 * in that side's trim, once the core is big enough on screen to carry it.
 * Paint, so it turns with the ship, grows with the zoom, and stays however
 * battered the core or whoever now flies it.
 */
function drawName(ctx: CanvasRenderingContext2D, ship: ShipView, metresToPx: number): void {
    if (ship.serial <= 0) return;
    const cores = ship.currentStructure.cores;
    for (let k = 0; k < cores.length; k++) {
        const core = cores[k]!;
        // The companion's berth is where it would go.
        if (isCompanionCore(ship.currentStructure.modules[core]!.spec)) continue;
        // Absent for a view built by hand, which is named after itself.
        const painted = ship.coreNames === undefined ? (ship.name ?? `${ship.serial}`) : ship.coreNames[k];
        // Null for another ship's on the same hull, which writes its own.
        const side = ship.sides?.[core] ?? ship.team;
        if (painted === null || painted === undefined || side < 0) continue;
        fx?.on(fx.moduleTop(ship, core) + ON_TOP);
        drawLabel(ctx, ship, core, `${teamName(side)} ${painted}`, side, metresToPx);
        fx?.flat();
    }
}

/** `text` written along module `core` of a ship in `side`'s trim, as on its hull, if the core is big enough on screen. */
function drawLabel(ctx: CanvasRenderingContext2D, ship: ShipView, core: number, text: string, side: number, metresToPx: number): void {
    const module = ship.currentStructure.modules[core]!;
    const across = Math.min(module.spec.length, module.spec.width) * metresToPx;
    if (across < NAME_MIN_CORE_PX) return;
    const c = Math.cos(ship.angle);
    const s = Math.sin(ship.angle);
    const view = ctx.getTransform();
    const wx = ship.x + module.x * c - module.y * s;
    const wy = ship.y + module.x * s + module.y * c;
    const atX = view.a * wx + view.c * wy + view.e;
    const atY = view.b * wx + view.d * wy + view.f;
    const along = Math.max(module.spec.length, module.spec.width) * metresToPx;
    // Along the long side, and that direction as the screen has it, so a
    // camera that flips an axis turns the name rather than mirroring it.
    const own = ship.angle + module.angle + (module.spec.width > module.spec.length ? Math.PI / 2 : 0);
    const dx = Math.cos(own);
    const dy = Math.sin(own);
    const turn = Math.atan2(view.b * dx + view.d * dy, view.a * dx + view.c * dy);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, atX, atY);
    ctx.rotate(turn);
    let size = across * 0.4;
    ctx.font = `${size}px ui-monospace, monospace`;
    // No wider than the core is long, so it reads as written on the core.
    const width = ctx.measureText(text).width;
    if (width > along * 0.9) size *= (along * 0.9) / width;
    if (size >= NAME_MIN_PX) {
        ctx.font = `${size}px ui-monospace, monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = markerOf(shipColours(side)).trim;
        ctx.fillText(text, 0, 0);
    }
    ctx.restore();
}

/** Draw one snapshot. The canvas is cleared first; nothing persists between frames. */
export function draw(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    camera: Camera,
    widthPx: number,
    heightPx: number,
    flashes?: Flashes,
    arcs: Arcs = "none",
    /** Rounds and beams in the colours of the side that fired them, rather than as light. */
    teamShots = false,
    /**
     * The body of a ship picked out by the viewer, or -1: marked, its target
     * shown, and drawn with every arc whatever `arcs` says, while no other ship
     * is drawn with any.
     */
    selected = -1,
    /** Ships picked out together, none of them `selected`: each ringed, with its target and orders. */
    alsoSelected: readonly number[] = [],
    marked: Marked | null = null,
    /**
     * Whether Pixi underneath (render/pixiView.ts) has drawn the field, grid and
     * wells and filled the capital ships' modules, which are then left clear.
     */
    underneath = false,
    /** The light rounded parts are shaded by; flat without one. */
    light?: Light,
    /** Which parts of what a selected ship asks for are drawn as arrows of their own (`MOTION_KEY`). */
    parts: MotionParts = ALL_PARTS,
    /** Where a selected ship's path is drawn (`drawPaths`), its speed is written where the path leaves its ring, in place of the velocity arrow. */
    paths: Paths = "off",
    /** Ships' icons drawn solid, where there are no hulls of other sides or rounds for them to hide. */
    solidIcons = false,
): void {
    motionParts = parts;
    motionPaths = alsoSelected.length === 0 ? paths : "off";
    iconsSolid = solidIcons;
    drawnAt = snapshot.time;
    // Lit by the lights of this view's last frame: this one's are not all known
    // until it is drawn, and a frame on there is no telling them apart.
    const last = lastSeen.get(ctx);
    if (last === undefined) field.clear();
    else field.set(last.lights, last.camera, last.widthPx, last.heightPx);
    poseClawsIn(snapshot);
    seenLights.clear();
    seenRounded.clear();
    rounded = seenRounded;
    // A context that draws ships as solid models leaves their hulls to them.
    solid = (ctx as Partial<{ solidShips: boolean }>).solidShips === true;
    fx = (ctx as Partial<{ solid3d: Solid3D | null }>).solid3d ?? null;
    drawScene(
        ctx,
        snapshot,
        camera,
        0,
        0,
        widthPx,
        heightPx,
        flashes,
        arcs,
        teamShots,
        selected,
        alsoSelected,
        marked,
        underneath,
        light,
        seenLights,
    );
    rounded = null;
    solid = false;
    iconsSolid = false;
    fx = null;
    field.clear();
    const kept = last ?? { lights: new Lights(), camera: { x: 0, y: 0, scale: 1 }, widthPx, heightPx };
    kept.lights.clear();
    kept.lights.add(seenLights);
    kept.camera = { x: camera.x, y: camera.y, scale: camera.scale };
    kept.widthPx = widthPx;
    kept.heightPx = heightPx;
    lastSeen.set(ctx, kept);
}

/** Each view's lights in its last frame, and the camera it saw them through. */
const lastSeen = new WeakMap<object, { lights: Lights; camera: Seen; widthPx: number; heightPx: number }>();
/** What lights what is lit a piece at a time, while a view is drawn. */
const field = new LightField();
/** Scratch for the light at a point. */
const glow = { r: 0, g: 0, b: 0 };

/**
 * `tint`, as `0xrrggbb`, with what the light at `(x, y)` sheds on a surface of
 * colour `albedo` added: as the light buffer lights the hull.
 */
function lightUp(tint: number, albedo: readonly number[], x: number, y: number): number {
    if (field.count === 0 || !field.at(x, y, glow)) return tint;
    const add = (channel: number, shift: number, light: number): number =>
        Math.min(255, ((tint >> shift) & 0xff) + Math.round(albedo[channel]! * light * LIGHT_GAIN)) << shift;
    return add(0, 16, glow.r) | add(1, 8, glow.g) | add(2, 0, glow.b);
}

/**
 * Save the context and draw from here, until its `restore`, multiplied by
 * `light`'s colour, as the hull layer tints what it fills: where the context
 * can (`PixiCanvas.tinted`), and otherwise as it was.
 */
function inLight(ctx: CanvasRenderingContext2D, light: Light): void {
    ctx.save();
    (ctx as Partial<Pick<PixiCanvas, "tinted">>).tinted?.(Number.parseInt(light.colour.slice(1, 7), 16));
}

/**
 * How high above the deck a ship is, metres, as its shadow falls: a flying
 * fighter at its height, one parked on a pad lower, and anything else on the deck.
 */
function heightOf(ship: ShipView): number {
    if (!ship.currentStructure.fighter) return 0;
    return fighterHeight(ship.riding, ship.lowered);
}

/**
 * A fighter's modules filled once more, added over themselves in their own
 * colour times the light on each: the dynamic lights, as the hull layer's
 * filter gives the capital ships'. A burnt-out module is soot, and stays dark.
 */
function lightFighter(ctx: CanvasRenderingContext2D, ship: ShipView, fighters: boolean): void {
    if (field.count === 0) return;
    const design = ship.currentStructure;
    const c = Math.cos(ship.angle);
    const s = Math.sin(ship.angle);
    for (let i = 0; i < design.modules.length; i++) {
        if (ship.drawn?.[i] === false || isFighterModule(design, i) !== fighters) continue;
        const integrity = ship.integrity?.[i] ?? 1;
        if (integrity <= 0) continue;
        const m = design.modules[i]!;
        if (!field.at(ship.x + m.x * c - m.y * s, ship.y + m.x * s + m.y * c, glow, heightOf(ship))) continue;
        const colours = moduleColours(design, i, paintedSide(ship, i));
        moduleFills(m.spec, fillColour(m.spec, colours), colours, integrity, fills, drawnMounts(design, i).polygons);
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.rotate(m.angle);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = fillAlpha(ship, i);
        for (const fill of fills) {
            const [r, g, b] = rgba(fill.colour);
            const lit = (colour: number, light: number): string =>
                Math.min(255, Math.round(colour * light * LIGHT_GAIN))
                    .toString(16)
                    .padStart(2, "0");
            ctx.fillStyle = `#${lit(r, glow.r)}${lit(g, glow.g)}${lit(b, glow.b)}`;
            const points = fill.points;
            ctx.beginPath();
            ctx.moveTo(points[0]!, points[1]!);
            for (let v = 2; v < points.length; v += 2) ctx.lineTo(points[v]!, points[v + 1]!);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();
    }
}

/**
 * Every light the last view `draw` drew gave off, in its canvas pixels: what
 * lights the hulls near them (`render/lightBuffer.ts`). Not a close-up's.
 */
export const seenLights = new Lights();
/** The rounded parts the last view `draw` drew, for the dynamic lights to light by which way they face (`render/litRounded.ts`). Not a close-up's. */
export const seenRounded = new RoundedParts();
/** Whether the main view's ships are drawn as solid models by the context, so only what is over them is drawn here. */
let solid = false;
/** Where the main view is drawn in 3D, how to stand flames, rounds and flashes up at their heights. */
let fx: Solid3D | null = null;
/** How far above a module's top what is drawn on it lies in 3D, metres, so the top does not hide it. */
const ON_TOP = 0.05;
/** How far above a warhead's top its gauge lies in 3D, metres: under the thinnest of its rods' tops. */
const GAUGE_UNDER_RODS = 0.002;
/** Where rounded parts are recorded while the main view is drawn, and nowhere otherwise. */
let rounded: RoundedParts | null = null;
/** A barrel's colour, as its channels. */
const BARREL_RGB = rgba(BARREL);

/** Modules of one ship to outline: the mounts a doctrine is being told to. */
export interface Marked {
    readonly body: number;
    readonly modules: readonly number[];
}

const MARK_COLOUR = "#e9c05f";

function drawMarked(ctx: CanvasRenderingContext2D, snapshot: Snapshot, marked: Marked, metresToPx: number): void {
    const ship = shipByBody(snapshot, marked.body);
    if (ship === null) return;
    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);
    ctx.strokeStyle = MARK_COLOUR;
    ctx.lineWidth = 2 / metresToPx;
    for (const i of marked.modules) {
        const m = ship.currentStructure.modules[i];
        if (m === undefined) continue;
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.rotate(m.angle);
        ctx.strokeRect(-m.spec.length / 2, -m.spec.width / 2, m.spec.length, m.spec.width);
        ctx.restore();
    }
    ctx.restore();
}

/**
 * The world point under a canvas pixel of the main view, through the close-up
 * drawn over it if there is one: where a click inside a close-up lands in the
 * battle it shows.
 */
export function viewPoint(
    insets: readonly Inset[],
    camera: Camera,
    widthPx: number,
    heightPx: number,
    x: number,
    y: number,
): { x: number; y: number } {
    const px = widthPx / 2 + (x - camera.x) * camera.scale;
    const py = heightPx / 2 - (y - camera.y) * camera.scale;
    const body = insetAt(insets, px, py);
    const inset = body < 0 ? undefined : [...insets].reverse().find((i) => i.body === body);
    if (inset === undefined) return { x, y };
    const half = inset.size / 2;
    return {
        x: inset.camera.x + (px - inset.x - half) / inset.camera.scale,
        y: inset.camera.y - (py - inset.y - half) / inset.camera.scale,
    };
}

/** Pixels round a ship within which it is still drawn when its hull is just out of view: its icon and name. */
const CULL_PAD_PX = 48;

/** The world box the scene being drawn shows, padded, for skipping rounds and beams nowhere near it. */
const shownBox = { x: 0, y: 0, halfW: Infinity, halfH: Infinity };

/** `draw`, into the `widthPx` by `heightPx` box whose top left is at `left`, `top`. */
/** What gives off light in the scene being drawn, its glows drawn at the scene's end. */
const lights = new Lights();
/** The FTL probe's own glow, drawn before it. */
const probeGlow = new Lights();

function drawScene(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    camera: Camera,
    left: number,
    top: number,
    widthPx: number,
    heightPx: number,
    flashes: Flashes | undefined,
    arcs: Arcs,
    teamShots: boolean,
    selected: number,
    alsoSelected: readonly number[] = [],
    marked: Marked | null = null,
    underneath = false,
    light?: Light,
    /** Where to keep what gave off light, as well as drawing its glow. */
    seen?: Lights,
): void {
    inScene = true;
    lights.clear();
    poses.record(snapshot, camera.frame);
    ctx.setTransform(1, 0, 0, 1, left, top);
    const bubble = bubbleOf(snapshot);
    if (!underneath) {
        ctx.fillStyle = bubble !== null ? BEYOND : BACKGROUND;
        ctx.fillRect(0, 0, widthPx, heightPx);
    } else {
        ctx.clearRect(0, 0, widthPx, heightPx);
    }

    // World to screen: metres up, y flipped so +y is up as the maths intends.
    ctx.translate(widthPx / 2, heightPx / 2);
    ctx.scale(camera.scale, -camera.scale);
    const turn = camera.turn ?? 0;
    if (turn !== 0) ctx.rotate(turn);
    ctx.translate(-camera.x, -camera.y);
    // Turned, the world the view takes in is the box round its corners.
    const reachW = turn === 0 ? widthPx : Math.hypot(widthPx, heightPx);
    const reachH = turn === 0 ? heightPx : reachW;

    if (!underneath && bubble !== null) {
        ctx.fillStyle = BACKGROUND;
        ctx.beginPath();
        ctx.arc(bubble.x, bubble.y, bubble.radius, 0, 2 * PI);
        ctx.fill();
    }
    if (!underneath && !cleanPicture.on && markers.grid) {
        if (bubble !== null) drawBubbleGrid(ctx, bubble, camera, Math.hypot(reachW, reachH));
        else drawGrid(ctx, camera, reachW, reachH);
        drawWells(ctx, snapshot, camera);
    }

    if (bubble !== null) drawPushes(ctx, bubble.x, bubble.y, bubble.radius, true);
    else if (snapshot.probe?.coming === false) drawPushes(ctx, snapshot.probe.x, snapshot.probe.y, snapshot.probe.radius, false);

    // A ship nowhere near the view is not drawn: a close-up draws the whole
    // battle again for one ship. One with its arcs showing is, since they reach.
    const halfW = (reachW / 2 + CULL_PAD_PX) / camera.scale;
    const halfH = (reachH / 2 + CULL_PAD_PX) / camera.scale;
    shownBox.x = camera.x;
    shownBox.y = camera.y;
    shownBox.halfW = halfW;
    shownBox.halfH = halfH;
    const inView = (ship: ShipView): boolean =>
        arcsFor(ship.body, selected, arcs) !== "none" ||
        (Math.abs(ship.x - camera.x) - ship.currentStructure.radius <= halfW &&
            Math.abs(ship.y - camera.y) - ship.currentStructure.radius <= halfH);
    // Nor is one too small to see, but for its icon.
    const shown = (ship: ShipView): boolean =>
        ship.probe !== true &&
        inView(ship) &&
        (!tooSmall(ship.currentStructure.radius, camera.scale) || arcsFor(ship.body, selected, arcs) !== "none");

    // Every capital hull, then the robots crawling over them, then every
    // fighter, aboard a carrier or not: robots work on the deck, and a fighter
    // sits above it, so neither a capital spawned later nor a robot under a
    // landed fighter may be painted over what is on top.
    // A ship out of view, or too small, may still burn a plume that can be seen.
    const plumeShown = (ship: ShipView): boolean => {
        const plume = plumeReach(ship);
        if (tooSmall(plume / 2, camera.scale)) return false;
        const reach = ship.currentStructure.radius + plume;
        return Math.abs(ship.x - camera.x) - reach <= halfW && Math.abs(ship.y - camera.y) - reach <= halfH;
    };
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        const faded = ghosted(ctx, ship);
        if (shown(ship))
            drawShip(
                ctx,
                ship,
                camera.scale,
                ship.ghost === undefined ? arcsFor(ship.body, selected, arcs) : "none",
                false,
                underneath,
                light,
            );
        else if (!ship.currentStructure.fighter && plumeShown(ship)) drawPlumes(ctx, ship, light);
        unghosted(ctx, faded);
    }
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        if (!robotsShown(ship, camera.x, camera.y, halfW, halfH)) continue;
        drawRobots(ctx, ship, camera.scale, light);
        if (camera.scale >= COMPANION_MIN_PX) drawCompanions(ctx, snapshot, ship, camera.scale, light);
    }
    // A hangar's field, over its own deck and under the ships it moves.
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        if (shown(ship)) drawBayFields(ctx, ship);
    }
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        const faded = ghosted(ctx, ship);
        if (shown(ship))
            drawShip(ctx, ship, camera.scale, ship.ghost === undefined ? arcsFor(ship.body, selected, arcs) : "none", true, false, light);
        else if (ship.currentStructure.fighter && plumeShown(ship)) drawPlumes(ctx, ship, light);
        unghosted(ctx, faded);
    }
    // What a field holds, glowing round its cores over the rest of it.
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        if (shown(ship)) drawHeldGlow(ctx, ship);
    }
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        if (ship.probe !== true || !inView(ship)) continue;
        const reach = PROBE_LIGHT_REACH * probeScale(camera.scale);
        const { x, y } = ship;
        // Seen under it, so its bars are not washed out, and lighting what is round it with the rest at the end.
        probeGlow.clear();
        probeGlow.point(ctx.getTransform(), x, y, reach, PROBE_WHITE, PROBE_GLOW);
        ctx.save();
        drawGlows(ctx, probeGlow, fx, camera.scale);
        ctx.restore();
        lights.line(ctx.getTransform(), x, y, x, y, reach, PROBE_WHITE, PROBE_LIGHT, false, true, false, THICK_SHADOW_M);
        if (!solid) drawProbe(ctx, x, y, snapshot.time, camera.scale, light);
    }
    // What stands up through both layers is higher than the fighters, so a fighter is drawn under it: one in a
    // fighter bay shows only what stands out of the door. Drawn again over them, on a hull a fighter is near.
    // A solid model hides it already.
    if (!solid) {
        for (let i = 0; i < snapshot.shipCount; i++) {
            const ship = snapshot.ships[i]!;
            if (!shown(ship) || ship.currentStructure.fighter || !fighterNear(snapshot, ship)) continue;
            const design = ship.currentStructure;
            drawHull(ctx, ship, camera.scale, "none", false, true, false, light, (m) => raised(design, m));
        }
        // A hangar's roof over whatever lies in it, a ship it built as well as a fighter, however late that was
        // drawn: drawn last of all, on a hull anything is near. Nothing else of another hull can lie over a hangar.
        for (let i = 0; i < snapshot.shipCount; i++) {
            const ship = snapshot.ships[i]!;
            if (!shown(ship) || ship.currentStructure.fighter || !hasHangar(ship.currentStructure) || !anyNear(snapshot, ship)) continue;
            const design = ship.currentStructure;
            drawHull(ctx, ship, camera.scale, "none", false, true, false, light, (m) => design.modules[m]!.spec.kind === "fighterBay");
        }
    }

    drawDebris(ctx, snapshot, camera, light);
    drawClouds(ctx, snapshot, camera, light);
    fx?.volumesHere();

    if (snapshot.probe !== null) drawProbeCircle(ctx, snapshot.probe, camera.scale);

    // Icons in a pass of their own, after every hull: an icon stands for the
    // ship as a whole, so it belongs over its neighbours rather than under
    // whichever of them happens to be drawn next.
    if (!cleanPicture.on) {
        for (let i = 0; i < snapshot.shipCount; i++) {
            if (!inView(snapshot.ships[i]!)) continue;
            // The FTL probe is never too small to see.
            if (markers.icons && snapshot.ships[i]!.probe !== true) drawIcon(ctx, snapshot.ships[i]!, camera.scale);
            if (markers.names) drawName(ctx, snapshot.ships[i]!, camera.scale);
        }
        for (const body of alsoSelected) if (body !== selected) drawRing(ctx, snapshot, body, camera.scale);
        if (selected >= 0) drawSelected(ctx, snapshot, selected, camera.scale);
        if (marked !== null) drawMarked(ctx, snapshot, marked, camera.scale);
        drawOrders(ctx, snapshot, selected, alsoSelected, camera.scale);
    }
    drawBurns(ctx, snapshot, camera);
    drawProjectiles(ctx, snapshot, camera, teamShots);
    // Beams' glows under their cores, so their own light does not wash out
    // their colour; their emitters' glows and the flashes where they land over
    // them, so those lighten them rather than being cut by them.
    beamLights(ctx, snapshot, camera, teamShots);
    drawCompanionsWork(ctx, snapshot, camera);
    drawRobotsWork(ctx, snapshot, camera);
    drawTubesWork(ctx, snapshot, camera);
    drawGlows(ctx, lights, fx, camera.scale);
    inScene = false;
    drawJetRings(ctx);
    seen?.add(lights);
    lights.clear();
    drawBeams(ctx, snapshot, camera, teamShots);
    if (flashes !== undefined) drawFlashes(ctx, snapshot, flashes, camera, light);
    if (snapshot.probe !== null) lightComing(ctx.getTransform(), snapshot.probe, lights, THICK_SHADOW_M);
    if (snapshot.jump !== null) {
        drawJump(ctx, snapshot.jump, lights, THICK_SHADOW_M);
        // They are lit over everything, so what the flash hides would show through it.
        const m = ctx.getTransform();
        const { x, y, radius } = snapshot.jump;
        rounded?.cover(m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f, radius * camera.scale, jumpFlash(snapshot.jump));
    }
    drawGlows(ctx, lights, fx, camera.scale);
    seen?.add(lights);
    lights.clear();
    // Over hulls drawn apart, `coverBeyond` does it, once all that goes over the battle is drawn.
    if (bubble !== null && !underneath) drawBeyond(ctx, bubble, camera, Math.hypot(widthPx, heightPx) / 2 / camera.scale);
    shownBox.halfW = Infinity;
    shownBox.halfH = Infinity;
}

/** White over all that is past the edge of `bubble`, as far as a view reaching `reach` metres from its middle shows: no plume, beam or glow goes out there. */
function drawBeyond(ctx: CanvasRenderingContext2D, bubble: JumpView, camera: Camera, reach: number): void {
    const { x, y, radius } = bubble;
    const outer = Math.hypot(camera.x - x, camera.y - y) + reach;
    if (outer <= radius) return;
    ctx.fillStyle = BEYOND;
    ctx.beginPath();
    // One outline, out and back round the hole in it, as WebGL's canvases fill no other kind.
    ctx.arc(x, y, 1.1 * outer, 0, 2 * PI);
    ctx.lineTo(x + radius, y);
    ctx.arc(x, y, radius, 2 * PI, 0, true);
    ctx.closePath();
    ctx.fill();
}

/** White beyond a bubble's edge (`drawBeyond`) over a view already drawn, its overlays too. The 3D view does its own, seen from where its eye is. */
export function coverBeyond(ctx: CanvasRenderingContext2D, snapshot: Snapshot, camera: Camera, widthPx: number, heightPx: number): void {
    const bubble = bubbleOf(snapshot);
    if (bubble === null || (ctx as Partial<{ solidShips: boolean }>).solidShips === true) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, widthPx / 2, heightPx / 2);
    ctx.scale(camera.scale, -camera.scale);
    ctx.rotate(camera.turn ?? 0);
    ctx.translate(-camera.x, -camera.y);
    drawBeyond(ctx, bubble, camera, Math.hypot(widthPx, heightPx) / 2 / camera.scale);
    ctx.restore();
}

/** Whether a segment's box reaches the box being drawn. */
function nearShown(x0: number, y0: number, x1: number, y1: number): boolean {
    return (
        Math.max(x0, x1) >= shownBox.x - shownBox.halfW &&
        Math.min(x0, x1) <= shownBox.x + shownBox.halfW &&
        Math.max(y0, y1) >= shownBox.y - shownBox.halfH &&
        Math.min(y0, y1) <= shownBox.y + shownBox.halfH
    );
}

/** CSS pixels a metre in a close-up, where its size is not held to a bound: a Gunship's is about 150 px. */
const CLOSE_UP_ZOOM = 1.35;
/** A close-up's smallest and largest side, CSS pixels. */
const CLOSE_UP_MIN_PX = 64;
const CLOSE_UP_MAX_PX = 240;
/** Gap kept from the view's edge and between close-ups, CSS pixels. */
const CLOSE_UP_MARGIN_PX = 10;
/** The most of the view's shorter side a close-up takes at full size; a smaller view shrinks them all to keep to it. */
const CLOSE_UP_SHARE = 0.35;
/** A ship drawn smaller across than this, CSS pixels, gets a close-up. */
const CLOSE_UP_SMALLEST_PX = 16;
/** How many times bigger a close-up must show a ship on screen than the view does, to be worth showing. */
const CLOSE_UP_GAIN = 1.5;
/** The sizes a close-up may be set to, as a share of the sizes above: a page's menu chooses. */
export const CLOSE_UP_SCALES = [0.5, 0.75, 1, 1.25, 1.5] as const;
/** A side of the FTL probe's close-up, CSS pixels. */
const CLOSE_UP_PROBE_PX = 120;
/** The pointer on a close-up's frame towards a ship off screen, CSS pixels. */
const CLOSE_UP_POINTER_PX = 9;

/**
 * Where the selected ship and what it is fighting get close-ups: each where
 * the view shows it off screen or too small to read. With `also` picked out
 * too, none of them gets one, and what they are fighting only if it is the
 * same for all of them. The FTL probe, or where it will come, always gets one
 * while it is off screen. One off screen goes where the line drawn between
 * the two leaves the view, if that is in it. `ratio` is canvas pixels per CSS pixel, and `scale`
 * one of `CLOSE_UP_SCALES`. They keep to `clear`, the part of the view nothing
 * covers. `place` says where a world point is on the canvas, where that is not
 * simply where `camera` puts it.
 */
export function closeUps(
    snapshot: Snapshot,
    camera: Camera,
    widthPx: number,
    heightPx: number,
    selected: number,
    ratio = 1,
    clear: InsetArea | null = null,
    also: readonly number[] = [],
    scale = 1,
    place?: (x: number, y: number) => { readonly x: number; readonly y: number },
): Inset[] {
    const picked = [selected, ...also.filter((body) => body !== selected)]
        .map((body) => shipByBody(snapshot, body))
        .filter((s): s is ShipView => s !== null);
    if (picked.length === 0 && snapshot.probe === null) return [];
    const targets = new Set(picked.map((s) => s.fighting ?? -1));
    const shared = targets.size === 1 ? shipByBody(snapshot, picked[0]!.fighting ?? -1) : null;
    const onView = place ?? ((x: number, y: number): ViewPoint => onScreen(camera, widthPx, heightPx, x, y));
    // The way `drawTarget` draws, from whichever end `s` is at.
    const lineFrom = (s: ShipView): ViewPoint[] => {
        const from = picked.includes(s) ? s : picked[0]!;
        const target = targetOf(snapshot, from);
        if (target === null || (from !== s && target !== s)) return [];
        const line = [from, ...wayPoints(from, target)].map((p) => onView(p.x, p.y));
        return from === s ? line : line.reverse();
    };
    const ships: InsetShip[] = (picked.length === 1 ? [picked[0]!, shared] : [shared])
        .filter((s): s is ShipView => s !== null && s.probe !== true)
        .map((s) => ({
            body: s.body,
            x: s.x,
            y: s.y,
            vx: s.vx,
            vy: s.vy,
            radius: s.currentStructure.radius,
            at: onView(s.x, s.y),
            line: lineFrom(s),
        }));
    const area = clear ?? { left: 0, top: 0, right: widthPx, bottom: heightPx };
    // Scaled together, so two close-ups stay to scale with each other: kept to the view, then sized as chosen.
    const fit = scale * Math.min(1, (CLOSE_UP_SHARE * Math.min(area.right - area.left, heightPx)) / (CLOSE_UP_MAX_PX * ratio));
    const settings = {
        zoom: CLOSE_UP_ZOOM * ratio * fit,
        least: CLOSE_UP_MIN_PX * ratio * fit,
        most: CLOSE_UP_MAX_PX * ratio * fit,
        margin: CLOSE_UP_MARGIN_PX * ratio,
        smallest: CLOSE_UP_SMALLEST_PX * ratio,
        gain: CLOSE_UP_GAIN,
    };
    const placed: Inset[] = [];
    if (snapshot.probe !== null) {
        const { body, x, y, vx, vy, coming, radius } = snapshot.probe;
        // Until it comes there is only its circle to see.
        const shown = { body, x, y, vx, vy, radius: coming ? radius : PROBE_RADIUS, ...(place && { at: place(x, y) }) };
        const size = CLOSE_UP_PROBE_PX * ratio * fit;
        const inset = insetFor(shown, camera, widthPx, heightPx, { ...settings, least: size, most: size, smallest: 0 }, area);
        if (inset !== null) placed.push({ ...inset, probe: true });
    }
    return insetsFor(ships, camera, widthPx, heightPx, settings, area, placed);
}

/**
 * The ship whose tile or close-up is under a world point the main view was
 * tapped at, `PROBE_COMING`, or -1 for none: picking it from there frames it, wherever it is. They are
 * drawn over the view, so a tap on one is a tap on it.
 */
export function overlayAt(
    strips: Strips | null,
    insets: readonly Inset[],
    camera: Camera,
    widthPx: number,
    heightPx: number,
    x: number,
    y: number,
): number {
    const px = widthPx / 2 + (x - camera.x) * camera.scale;
    const py = heightPx / 2 - (y - camera.y) * camera.scale;
    const inset = insetAt(insets, px, py);
    if (inset !== -1) return inset;
    return strips === null ? -1 : stripTileAt(strips, px, py);
}

/** The tile under a world point the main view was tapped at, unless a close-up is over it; null for none. */
export function overlayTileAt(
    strips: Strips | null,
    insets: readonly Inset[],
    camera: Camera,
    widthPx: number,
    heightPx: number,
    x: number,
    y: number,
): StripTile | null {
    const px = widthPx / 2 + (x - camera.x) * camera.scale;
    const py = heightPx / 2 - (y - camera.y) * camera.scale;
    if (strips === null || insetAt(insets, px, py) !== -1) return null;
    return stripTileUnder(strips, px, py);
}

/**
 * Draw the close-ups `closeUps` asks for over a view already drawn: each the
 * battle again through a camera of its own, framed in its ship's colours,
 * with a pointer towards its ship when that is off screen.
 */
export function drawCloseUps(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    insets: readonly Inset[],
    selected: number,
    ratio = 1,
    flashes?: Flashes,
    arcs: Arcs = "none",
    teamShots = false,
    marked: Marked | null = null,
    also: readonly number[] = [],
): void {
    // On the screen, over the battle, however the context lays the battle out.
    const onScreen = (ctx as Partial<{ screenSpace(on: boolean): void }>).screenSpace?.bind(ctx);
    onScreen?.(true);
    for (const inset of insets) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.beginPath();
        ctx.rect(inset.x, inset.y, inset.size, inset.size);
        ctx.clip();
        drawScene(ctx, snapshot, inset.camera, inset.x, inset.y, inset.size, inset.size, flashes, arcs, teamShots, selected, also, marked);
        ctx.restore();

        const ship = inset.probe === true ? null : shipByBody(snapshot, inset.body)!;
        const colour =
            ship === null ? PROBE_WHITE : markerOf(ship.hasControl && !ship.isMissionKilled ? shipColours(ship.team) : NEUTRAL).trim;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.strokeStyle = colour;
        ctx.lineWidth = (inset.body === selected ? 2 : 1.5) * ratio;
        if (inset.body !== selected && ship !== null) ctx.setLineDash([5 * ratio, 4 * ratio]);
        ctx.strokeRect(inset.x, inset.y, inset.size, inset.size);
        ctx.setLineDash([]);
        if (inset.toward !== null) {
            // From the frame's centre along the bearing, out to the frame, a wedge beyond it.
            const half = inset.size / 2;
            const cx = inset.x + half;
            const cy = inset.y + half;
            const dx = Math.cos(inset.toward);
            const dy = Math.sin(inset.toward);
            const reach = half / Math.max(Math.abs(dx), Math.abs(dy));
            const tip = CLOSE_UP_POINTER_PX * ratio;
            const bx = cx + dx * reach;
            const by = cy + dy * reach;
            ctx.fillStyle = colour;
            ctx.beginPath();
            ctx.moveTo(bx + dx * tip, by + dy * tip);
            ctx.lineTo(bx - dy * tip * 0.6, by + dx * tip * 0.6);
            ctx.lineTo(bx + dy * tip * 0.6, by - dx * tip * 0.6);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();
    }
    onScreen?.(false);
}

/** Size of the range to a picked ship's target, CSS pixels, and its clearances. */
const RANGE_LABEL_PX = 12;
/** Size of the FTL probe's countdown, CSS pixels. */
const PROBE_LABEL_PX = 14;
const RANGE_PAD_PX = 3;
const RANGE_GAP_PX = 6;

/**
 * How far the picked ship is from what it is fighting, upright, by the
 * picked ship: on the line to its target just past its ring, so it stays in
 * frame while the ship is and the eye finds it where it left it; or, when the
 * ship is shown in a window, just outside the window on the side facing the
 * target.
 */
export function drawTargetRange(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    camera: Camera,
    widthPx: number,
    heightPx: number,
    selected: number,
    insets: readonly Inset[],
    ratio: number,
): void {
    const ship = shipByBody(snapshot, selected);
    const target = shipByBody(snapshot, ship?.fighting ?? -1);
    if (ship === null || target === null) return;
    const text = describeRange(Math.hypot(target.x - ship.x, target.y - ship.y));
    const colour = markerOf(ship.hasControl && !ship.isMissionKilled ? shipColours(ship.team) : NEUTRAL).trim;
    const size = RANGE_LABEL_PX * ratio;
    const pad = RANGE_PAD_PX * ratio;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `${size}px ui-monospace, monospace`;
    const w = ctx.measureText(text).width + 2 * pad;
    const h = size + 2 * pad;
    const screen = (x: number, y: number): LabelAt => ({
        x: widthPx / 2 + (x - camera.x) * camera.scale,
        y: heightPx / 2 - (y - camera.y) * camera.scale,
    });
    const from = screen(ship.x, ship.y);
    const to = screen(target.x, target.y);
    const box = insets.find((inset) => inset.body === selected);
    let at: LabelAt;
    if (box !== undefined) {
        const cx = box.x + box.size / 2;
        const cy = box.y + box.size / 2;
        const others = insets.filter((inset) => inset !== box);
        at = labelBeside(box, Math.atan2(to.y - cy, to.x - cx), w, h, RANGE_GAP_PX * ratio, widthPx, heightPx, others);
    } else {
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        if (!(length > 0)) {
            ctx.restore();
            return;
        }
        const ring = (ship.currentStructure.radius + SELECTED_GAP_PX / camera.scale) * camera.scale;
        at = labelAlong(from.x, from.y, (to.x - from.x) / length, (to.y - from.y) / length, ring, length, w, h, RANGE_GAP_PX * ratio);
    }
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(at.x - w / 2, at.y - h / 2, w, h);
    ctx.fillStyle = colour;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, at.x, at.y);
    ctx.restore();
}

/**
 * The time until the FTL probe comes or leaves, upright beside where it is
 * on the canvas, `at`, or beside its close-up where it has one, within `area`.
 */
export function drawProbeCountdown(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    at: { readonly x: number; readonly y: number },
    metresToPx: number,
    widthPx: number,
    heightPx: number,
    insets: readonly Inset[],
    ratio: number,
    area: InsetArea,
): void {
    if (snapshot.probe === null) return;
    const box = insets.find((inset) => inset.probe === true);
    if (box === undefined && (at.x < 0 || at.x > widthPx || at.y < 0 || at.y > heightPx)) return;
    const text = probeCountdown(snapshot.probe);
    const size = PROBE_LABEL_PX * ratio;
    const pad = RANGE_PAD_PX * ratio;
    const gap = RANGE_GAP_PX * ratio;
    // On the screen, over the battle, however the context lays the battle out.
    const onScreen = (ctx as Partial<{ screenSpace(on: boolean): void }>).screenSpace?.bind(ctx);
    onScreen?.(true);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `${size}px ui-monospace, monospace`;
    const w = ctx.measureText(text).width + 4 * pad;
    const h = size + 2 * pad;
    const reach = PROBE_RADIUS * probeScale(metresToPx) * metresToPx;
    // Beside it on the right, or the left where that would run off the view.
    const right = at.x + reach + gap + w <= area.right;
    const others = insets.filter((inset) => inset !== box);
    const label: LabelAt =
        box !== undefined
            ? labelBeside(box, PI / 2, w, h, gap, widthPx, heightPx, others, area)
            : {
                  x: Math.max(area.left + w / 2, right ? at.x + reach + gap + w / 2 : at.x - reach - gap - w / 2),
                  y: Math.min(Math.max(at.y, area.top + h / 2), area.bottom - h / 2),
              };
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(label.x - w / 2, label.y - h / 2, w, h);
    ctx.fillStyle = PROBE_WHITE;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, label.x, label.y);
    ctx.restore();
    onScreen?.(false);
}

/** A tile's side as a share of the view's width, and its bounds in CSS pixels. */
const STRIP_SHARE = 0.09;
const STRIP_MAX_PX = 88;
const STRIP_MIN_PX = 34;
const STRIP_MARGIN_PX = 6;
const STRIP_GAP_PX = 4;

/** Mass of what is left of a ship, each module discounted by its wear: kg, roughly. */
function intactMass(ship: ShipView): number {
    const design = ship.currentStructure;
    const n = design.modules.length;
    if (n === 0) return design.mass;
    let integrity = 0;
    for (let m = 0; m < n; m++) integrity += ship.integrity[m] ?? 1;
    return (design.mass * integrity) / n;
}

/** Whether a ship's structure takes in another hull: a wreck in its claw, say. A rock it is moored to is not. */
function isJoined(ship: ShipView): boolean {
    return (ship.currentStructure.seams?.length ?? 0) > 0;
}

/** A ship without what it is joined to: as built, while it is joined to anything. */
function onItsOwn(ship: ShipView): ShipView {
    return isJoined(ship) && ship.blueprint !== undefined ? loneView(ship.blueprint, ship.team, 0) : ship;
}

/** The ships adrift that a robot could take something off, but for one held in a claw, and none of the pieces ships have shed. */
function wrecksIn(snapshot: Snapshot, column: 0 | 1): StripShip[] {
    const ships = snapshot.ships.slice(0, snapshot.shipCount);
    const flown = new Set(ships.filter((ship) => ship.hasControl).map((ship) => ship.body));
    const designs: string[] = [];
    return ships.flatMap((ship) => {
        const { modules, mass, radius } = ship.currentStructure;
        if (ship.team < 0 || ship.hasControl || ship.isDerelict || modules.length < 2 || flown.has(ship.body)) return [];
        const { name } = ship.blueprint ?? ship.currentStructure;
        if (!designs.includes(name)) designs.push(name);
        const { body, team, x, y, vx, vy } = ship;
        return {
            ...{ body, team, x, y, vx, vy, radius, mass },
            heading: ship.angle,
            design: designs.indexOf(name),
            intact: intactMass(ship),
            id: `${team}:${ship.name ?? ship.serial}`,
            wreckIn: column,
        };
    });
}

/**
 * Each side's ships as live tiles down the view's edges: every ship anyone
 * controls, a side's ships of one design sharing a tile when there are too
 * many, as they come and go in numbers. `ratio` is canvas pixels per CSS pixel.
 * `salvager`, a side, has the wrecks with something left to take apart listed
 * too, across from its own ships. `most` is how many tiles a side has before
 * its ships share them.
 */
export function fleetStrips(
    snapshot: Snapshot,
    widthPx: number,
    heightPx: number,
    ratio = 1,
    losses?: StripLosses,
    salvager: number | null = null,
    zoom?: StripZoom,
    now = 0,
    most?: number,
): Strips {
    const ships: StripShip[] = [];
    const wrecks = salvager === null ? [] : wrecksIn(snapshot, salvager % 2 === 0 ? 1 : 0);
    const designs = new Map<string, number>();
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        if (ship.team < 0 || !ship.hasControl || (losses !== undefined && ship.isMissionKilled)) continue;
        // Grouped by the name of what each is built to, so a ship knocked about
        // stays with its kind, and fighters from each of a carrier's pads, each
        // pad's copy of the design its own, all go together.
        const name = (ship.blueprint ?? ship.currentStructure).name;
        let design = designs.get(name);
        if (design === undefined) designs.set(name, (design = designs.size));
        ships.push({
            body: ship.body,
            team: ship.team,
            x: ship.x,
            y: ship.y,
            vx: ship.vx,
            vy: ship.vy,
            radius: ship.currentStructure.radius,
            builtRadius: (ship.blueprint ?? ship.currentStructure).radius,
            ...(isJoined(ship) ? { joinedRadius: ship.currentStructure.radius } : {}),
            heading: ship.heading ?? ship.angle,
            design,
            intact: intactMass(ship),
            id: `${ship.team}:${ship.name ?? ship.serial}`,
            built: ship.blueprint ?? ship.currentStructure,
            mass: (ship.blueprint ?? ship.currentStructure).mass,
        });
    }
    // One that is there to be salvaged is no longer shown as lost.
    const wrecked = new Set(wrecks.map(({ id }) => id));
    const listed =
        losses === undefined ? ships : losses.with(ships, snapshot.time).filter((s) => s.out === undefined || !wrecked.has(s.id));
    const settings = {
        largest: Math.min(STRIP_MAX_PX * ratio, widthPx * STRIP_SHARE),
        smallest: STRIP_MIN_PX * ratio,
        margin: STRIP_MARGIN_PX * ratio,
        gap: STRIP_GAP_PX * ratio,
        ...(most === undefined ? {} : { most }),
    };
    return stripsFor([...listed, ...wrecks], widthPx, heightPx, settings, zoom, now);
}

/** How much of the view's width the strips take from each edge, the wider of the two, canvas pixels. */
export function stripsWidth(strips: Strips | null): number {
    return strips === null ? 0 : Math.max(strips.left.width, strips.right.width);
}

/** The part of the view neither strip covers, nor `covered` in from each edge, canvas pixels. */
export function openArea(strips: Strips | null, covered: InsetArea, widthPx: number, heightPx: number): InsetArea {
    return {
        left: Math.max(strips?.left.width ?? 0, covered.left),
        top: covered.top,
        right: widthPx - Math.max(strips?.right.width ?? 0, covered.right),
        bottom: heightPx - covered.bottom,
    };
}

/** Frames between redrawing a fleet strip tile that is not the selected ship's, staggered across the tiles. */
const STRIP_REFRESH_FRAMES = 4;

/**
 * The fleet strips on a canvas of their own over the view, which is not
 * cleared between frames, so each tile is redrawn only every
 * `STRIP_REFRESH_FRAMES` frames, a few each frame, and left as it is in
 * between: a tile draws the battle again through a camera of its own, and a
 * side of fighters round a capital hull draws that hull again for each of
 * them. The selected ship's tile is drawn every frame, and one picked or let go
 * at once. When the tiles move, or the canvas changes size, it all starts again.
 */
export class StripCache {
    private frame = 0;
    /** Each tile's frame and whether it was picked, when last drawn, by its place in the layout. */
    private drawn: { frame: number; picked: boolean }[] = [];
    /** Where every tile and "more" box was, and what each showed, as last laid out. */
    private layout = "";
    private width = 0;
    private height = 0;

    /** Start a frame of `strips`, or of none: if they are not where they were, the canvas is cleared. */
    begin(ctx: CanvasRenderingContext2D, strips: Strips | null): void {
        this.frame++;
        const layout = strips === null ? "" : layoutOf(strips);
        const { width, height } = ctx.canvas;
        if (layout === this.layout && width === this.width && height === this.height) return;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.restore();
        this.drawn.length = 0;
        this.layout = layout;
        this.width = width;
        this.height = height;
    }

    /** Whether the `index`th tile is due a redraw this frame. */
    due(index: number, picked: boolean): boolean {
        const last = this.drawn[index];
        const due = last === undefined || picked || last.picked !== picked || (this.frame + index) % STRIP_REFRESH_FRAMES === 0;
        if (due) this.drawn[index] = { frame: this.frame, picked };
        return due;
    }
}

function layoutOf(strips: Strips): string {
    const column = (c: StripColumn): string =>
        c.tiles.map((t) => `${t.x},${t.y},${t.size},${t.body},${t.team},${t.count},${t.isWreck}`).join(";") +
        (c.more === null ? "" : `+${c.more.x},${c.more.y},${c.hidden}`);
    return `${column(strips.left)}|${column(strips.right)}`;
}

/** What each tile's ships have been bringing in lately, keyed by the lowest body a tile stands for. */
const tileIncome = new Income();

/** What the ships of a tile have brought in all battle, kg of metal, or null if none of them has gathered any. */
function gatheredBy(snapshot: Snapshot, bodies: readonly number[]): number | null {
    let total: number | null = null;
    for (const body of bodies) {
        const metal = shipByBody(snapshot, body)?.gatheredMetal;
        if (metal !== undefined) total = (total ?? 0) + metal;
    }
    return total;
}

/** A tile's frame the moment its ship is hit. */
const STRIP_HIT_COLOUR = "#ffffff";
/** How long a hit tile's frame stays lit, s of battle. */
const STRIP_HIT_SECONDS = 0.4;
/** A loss smaller than this share of what is left is not a hit worth flashing for. */
const STRIP_HIT_SHARE = 0.002;
/** How far inside a tile's frame its hit outline is drawn, CSS pixels. */
const STRIP_HIT_INSET_PX = 3;
/** How tall a tile's damage bar is, CSS pixels. */
const STRIP_BAR_PX = 3;

/** What is left of a tile's ships, kg, and what they were built with. */
function leftOf(snapshot: Snapshot, bodies: readonly number[]): { intact: number; full: number } {
    let intact = 0;
    let full = 0;
    for (const body of bodies) {
        const ship = shipByBody(snapshot, body);
        if (ship === null) continue;
        intact += intactMass(ship);
        full += (ship.blueprint ?? ship.currentStructure).mass;
    }
    return { intact, full: full > 0 ? full : 1 };
}

/** Each tile's mass left when last drawn and until when its frame is lit, by its ship, and the battle time last drawn. */
const tileHits = new Map<string | number, { intact: number; until: number }>();
let tileHitsAt = -Infinity;

/** Whether a tile's ships have just been hit: less of them than when it was last drawn, or lit from a hit since. */
function tileHit(key: string | number, time: number, intact: number): boolean {
    // Wound back, or another battle begun: nothing drawn before says anything now.
    if (time < tileHitsAt) tileHits.clear();
    tileHitsAt = time;
    const was = tileHits.get(key);
    if (was === undefined) {
        tileHits.set(key, { intact, until: -Infinity });
        return false;
    }
    if (intact < was.intact * (1 - STRIP_HIT_SHARE)) was.until = time + STRIP_HIT_SECONDS;
    was.intact = intact;
    return time < was.until;
}

/** What a tile is framed in: its side's colour, or grey for a wreck. */
const tileColour = (tile: StripTile): string => markerOf(tile.isWreck === true ? NEUTRAL : shipColours(tile.team)).trim;

/** How much of a tile's ships is left, as a bar along its foot in its side's colour. */
function drawDamageBar(ctx: CanvasRenderingContext2D, tile: StripTile, share: number, ratio: number): void {
    const h = STRIP_BAR_PX * ratio;
    const y = tile.y + tile.size - h;
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(tile.x, y, tile.size, h);
    ctx.fillStyle = tileColour(tile);
    ctx.fillRect(tile.x, y, tile.size * Math.max(0, Math.min(1, share)), h);
}

/** How much a lost ship's picture shows through the dark over it. */
const LOST_PICTURE_ALPHA = 0.35;
/** A ship alone, as it was built, to draw a lost one's tile from. */
const lostAlone = new Snapshot();

/** A ship of `design` as built and in no battle, to draw a picture of. */
function loneView(design: ShipDesign, team: number, angle: number): ShipView {
    return {
        currentStructure: design,
        body: -1,
        team,
        serial: 0,
        x: 0,
        y: 0,
        angle,
        vx: 0,
        vy: 0,
        turretBearings: [],
        turretReady: [],
        throttles: design.engines.map(() => 0),
        landed: [],
        integrity: design.modules.map(() => 1),
    } as unknown as ShipView;
}

/** A ship out of the fight: what it was built as, faded, with when it went. */
function drawLostTile(ctx: CanvasRenderingContext2D, tile: StripTile, out: number, ratio: number): void {
    ctx.fillStyle = "#000000";
    ctx.fillRect(tile.x, tile.y, tile.size, tile.size);
    if (tile.built !== undefined) {
        const design = tile.built;
        const view = loneView(design, tile.team, tile.heading ?? 0);
        lostAlone.ships[0] = view;
        lostAlone.shipCount = 1;
        const camera: Camera = {
            ...tile.camera,
            x: 0,
            y: 0,
            vx: 0,
            vy: 0,
        };
        ctx.save();
        ctx.beginPath();
        ctx.rect(tile.x, tile.y, tile.size, tile.size);
        ctx.clip();
        drawScene(ctx, lostAlone, camera, tile.x, tile.y, tile.size, tile.size, undefined, "none", false, -1);
        ctx.restore();
        // Faded under a dark wash, whatever alpha the scene left set.
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1 - LOST_PICTURE_ALPHA;
        ctx.fillStyle = "#000000";
        ctx.fillRect(tile.x, tile.y, tile.size, tile.size);
        ctx.restore();
    }
    ctx.strokeStyle = markerOf(shipColours(tile.team)).trim;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = ratio;
    ctx.strokeRect(tile.x, tile.y, tile.size, tile.size);
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.font = `${11 * ratio}px ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("out", tile.x + tile.size / 2, tile.y + tile.size / 2 - 7 * ratio);
    ctx.fillText(
        `${Math.floor(out / 60)}:${String(Math.floor(out % 60)).padStart(2, "0")}`,
        tile.x + tile.size / 2,
        tile.y + tile.size / 2 + 7 * ratio,
    );
}

/**
 * The ship every other is compared with in the strips: `you`, the ship a
 * player is, while it is there; else the one selected; else the largest of `side`.
 */
export function comparedWith(snapshot: Snapshot, you: number | null, selected: number, side: number): ShipView | null {
    let picked: ShipView | null = null;
    let largest: ShipView | null = null;
    let most = 0;
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        if (you !== null && ship.ship === you) return ship;
        // A wreck in its claw is on the same body.
        if (ship.body === selected && (picked === null || (ship.hasControl && !picked.hasControl))) picked = ship;
        if (ship.team !== side || !ship.hasControl) continue;
        const { radius } = (isJoined(ship) ? ship.blueprint : undefined) ?? ship.currentStructure;
        if (radius > most) [largest, most] = [ship, radius];
    }
    return picked ?? largest;
}

/** The most times larger than the tile's ship the one compared with may be and still be a shape in the corner, not an outline round it. */
const COMPARED_SOLID_TIMES = 2;
const COMPARED_MARGIN_PX = 5;
/** The furthest in from the corner its middle goes, as a share of the tile: a big one runs off the edge rather than over the tile's ship. */
const COMPARED_INSET_SHARE = 0.24;
/** The least it is drawn across, CSS pixels, so it can be seen at all. */
const COMPARED_LEAST_PX = 5;
const COMPARED_OUTLINE_ALPHA = 0.6;
/** How solid the bow of one too large for the tile is, inside its outline. */
const COMPARED_BOW_FILL = 0.3;
/** Where that bow comes to, as a share of the tile from the side it comes in at: just short of the tile's ship. */
const COMPARED_BOW_AT = 0.3;

/**
 * The ship compared with, at the scale its tile's ship is drawn at and facing
 * the same way: a shape in the top corner; or where it is much the larger, an
 * outline round the tile's ship; or where that would not fit the tile, its bow,
 * coming in behind the tile's ship, so that some edge of it always shows.
 */
function drawCompared(ctx: CanvasRenderingContext2D, tile: StripTile, ship: ShipView, shown: number, ratio: number): void {
    const { radius } = ship.currentStructure;
    const across = Math.max(COMPARED_LEAST_PX * ratio, 2 * radius * tile.camera.scale);
    const inCorner = radius <= shown * COMPARED_SOLID_TIMES;
    // Its barrels may run off the edge.
    const isBow = !inCorner && 2 * hullReach(ship.currentStructure).reach * tile.camera.scale > tile.size;
    const colour = markerOf(shipColours(ship.team)).trim;
    const picture = silhouetteOf(ship, across, colour, inCorner ? 0 : ratio, isBow ? Math.round(tile.size) : null);
    if (picture === null) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(tile.x, tile.y, tile.size, tile.size);
    ctx.clip();
    const facesRight = tile.x < ctx.canvas.width / 2;
    const inset = Math.min(COMPARED_MARGIN_PX * ratio + across / 2, tile.size * COMPARED_INSET_SHARE);
    if (inCorner) ctx.translate(tile.x + (facesRight ? inset : tile.size - inset), tile.y + inset);
    else ctx.translate(tile.x + tile.size / 2, tile.y + tile.size / 2);
    if (!facesRight) ctx.rotate(PI);
    ctx.globalAlpha = inCorner ? 1 : COMPARED_OUTLINE_ALPHA;
    ctx.drawImage(picture, -picture.width / 2, -picture.height / 2);
    ctx.restore();
}

/** Times a hull is laid over itself to fill in what of it is see-through. */
const SILHOUETTE_COATS = 5;

/** A ship's silhouettes, by what they show. */
const silhouettes = new WeakMap<ShipDesign, Map<string, HTMLCanvasElement | OffscreenCanvas | null>>();

/**
 * A ship facing right in `colour`, `across` pixels, its barrels at rest: filled
 * in, or outlined, `outline` pixels thick. Where `bowIn` is given, only its bow, as
 * comes into a tile of that many pixels, lightly filled too.
 */
function silhouetteOf(
    ship: ShipView,
    across: number,
    colour: string,
    outline: number,
    bowIn: number | null,
): HTMLCanvasElement | OffscreenCanvas | null {
    const size = Math.round(across);
    const design = ship.currentStructure;
    let kept = silhouettes.get(design);
    if (kept === undefined) silhouettes.set(design, (kept = new Map()));
    // Only its shape shows, which damage leaves alone until a module goes.
    const gone = design.modules.flatMap((_, i) => (ship.drawn?.[i] === false ? [i] : [])).join(",");
    const key = `${size} ${outline} ${bowIn} ${colour} ${gone}`;
    let made = kept.get(key);
    if (made !== undefined) return made;
    if (kept.size >= PICTURES_KEPT) kept.clear();
    made = makeSilhouette(ship, size, colour, outline, bowIn);
    kept.set(key, made);
    return made;
}

function makeSilhouette(
    ship: ShipView,
    size: number,
    colour: string,
    outline: number,
    bowIn: number | null,
): HTMLCanvasElement | OffscreenCanvas | null {
    const scale = size / (2 * ship.currentStructure.radius);
    const side = bowIn ?? size + 2 * PICTURE_MARGIN_PX;
    const { bowX, bowY } = hullReach(ship.currentStructure);
    const [x, y] = bowIn === null ? [side / 2, side / 2] : [side * COMPARED_BOW_AT - bowX * scale, side / 2 + bowY * scale];
    const hull = hullPicture(ship, false, false, scale, side, x, y);
    // A fighter's hull is in a pass of its own.
    const fighters = hullPicture(ship, true, false, scale, side, x, y);
    const edge = blankPicture(side);
    if (hull === null || fighters === null || edge === null) return null;
    const ctx = hull.getContext("2d") as CanvasRenderingContext2D;
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colour;
    drawBarrels(ctx, ship.currentStructure, scale, (module) => ship.drawn?.[module] !== false);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(fighters, 0, 0);
    for (let k = 0; k < SILHOUETTE_COATS; k++) ctx.drawImage(hull, 0, 0);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, side, side);
    if (outline === 0) return hull;
    const line = edge.getContext("2d") as CanvasRenderingContext2D;
    for (let k = 0; k < 8; k++) line.drawImage(hull, outline * Math.cos((k * PI) / 4), outline * Math.sin((k * PI) / 4));
    line.globalCompositeOperation = "destination-out";
    line.drawImage(hull, 0, 0);
    if (bowIn !== null) {
        line.globalCompositeOperation = "source-over";
        line.globalAlpha = COMPARED_BOW_FILL;
        line.drawImage(hull, 0, 0);
    }
    return edge;
}

/** A design's silhouette in `colour`, bow to the right and `across` units of the canvas wide, about its centre of mass at (`x`, `y`). */
export function drawSilhouette(
    ctx: CanvasRenderingContext2D,
    design: ShipDesign,
    x: number,
    y: number,
    across: number,
    colour: string,
): void {
    // As sharp as the canvas is.
    const ratio = Math.hypot(ctx.getTransform().a, ctx.getTransform().b);
    const picture = silhouetteOf(loneView(design, 0, 0), across * ratio, colour, 0, null);
    if (picture === null) return;
    const side = picture.width / ratio;
    ctx.drawImage(picture, x - side / 2, y - side / 2, side, side);
}

/** Draw the strips: each tile its ship live, framed in its side's colours, the picked one brightest, and what it is mining as income. */
export function drawFleetStrips(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    strips: Strips,
    selected: number,
    also: readonly number[],
    ratio = 1,
    flashes?: Flashes,
    teamShots = false,
    cache?: StripCache,
    compared: ShipView | null = null,
): void {
    const reference = compared === null ? null : onItsOwn(compared);
    // At the same scale, the two tiles show how they compare already.
    const sameSpan = [...strips.left.tiles, ...strips.right.tiles].find(
        (tile) => compared !== null && tile.bodies.includes(compared.body),
    )?.span;
    cache?.begin(ctx, strips);
    let index = 0;
    const drawColumn = (column: StripColumn): void => {
        for (const tile of column.tiles) {
            const picked = tile.bodies.some((body) => body === selected || also.includes(body));
            const fresh = cache === undefined || cache.due(index, picked);
            index++;
            if (!fresh) continue;
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            // Its frame is stroked on its edge, half outside it, so that half is cleared too, or it would build up.
            const edge = 2 * ratio;
            ctx.clearRect(tile.x - edge, tile.y - edge, tile.size + 2 * edge, tile.size + 2 * edge);
            if (tile.out !== undefined) {
                drawLostTile(ctx, tile, tile.out, ratio);
                ctx.restore();
                continue;
            }
            ctx.beginPath();
            ctx.rect(tile.x, tile.y, tile.size, tile.size);
            ctx.clip();
            // No arcs, and as though nothing were selected: a tile is too small for what is drawn over the view.
            drawScene(ctx, snapshot, tile.camera, tile.x, tile.y, tile.size, tile.size, flashes, "none", teamShots, -1);
            ctx.restore();
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            const inTile = shipByBody(snapshot, tile.body);
            if (reference !== null && inTile !== null && tile.span !== sameSpan)
                drawCompared(ctx, tile, reference, inTile.currentStructure.radius, ratio);
            const left = leftOf(snapshot, tile.bodies);
            // Being taken apart is no hit.
            const hit = tile.isWreck !== true && tileHit(tile.id ?? Math.min(...tile.bodies), snapshot.time, left.intact);
            drawDamageBar(ctx, tile, left.intact / left.full, ratio);
            if (hit) {
                // Inside the frame, which says whether it is picked.
                const inset = STRIP_HIT_INSET_PX * ratio;
                ctx.strokeStyle = STRIP_HIT_COLOUR;
                ctx.globalAlpha = 0.9;
                ctx.lineWidth = ratio;
                ctx.strokeRect(tile.x + inset, tile.y + inset, tile.size - 2 * inset, tile.size - 2 * inset);
            }
            ctx.strokeStyle = tileColour(tile);
            ctx.globalAlpha = picked ? 1 : 0.55;
            ctx.lineWidth = (picked ? 2 : 1) * ratio;
            ctx.strokeRect(tile.x, tile.y, tile.size, tile.size);
            if (tile.count > 1) {
                ctx.globalAlpha = 1;
                ctx.fillStyle = ctx.strokeStyle;
                ctx.font = `${11 * ratio}px ui-monospace, monospace`;
                ctx.textAlign = "right";
                ctx.textBaseline = "bottom";
                ctx.fillText(`×${tile.count}`, tile.x + tile.size - 3 * ratio, tile.y + tile.size - 2 * ratio);
            }
            const gathered = gatheredBy(snapshot, tile.bodies);
            if (gathered !== null) {
                const rate = tileIncome.note(Math.min(...tile.bodies), snapshot.time, gathered);
                if (rate > 0) {
                    ctx.globalAlpha = 1;
                    ctx.fillStyle = ctx.strokeStyle;
                    ctx.font = `${10 * ratio}px ui-monospace, monospace`;
                    ctx.textAlign = "left";
                    ctx.textBaseline = "bottom";
                    const text = incomeText(rate);
                    // On a backing, as it often sits over bright rock.
                    const colour = ctx.fillStyle;
                    ctx.fillStyle = BACKGROUND;
                    ctx.globalAlpha = 0.75;
                    ctx.fillRect(tile.x + ratio, tile.y + tile.size - 13 * ratio, ctx.measureText(text).width + 4 * ratio, 12 * ratio);
                    ctx.globalAlpha = 1;
                    ctx.fillStyle = colour;
                    ctx.fillText(text, tile.x + 3 * ratio, tile.y + tile.size - 2 * ratio);
                }
            }
            ctx.restore();
        }
        if (column.more !== null) {
            const box = column.more;
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = BACKGROUND;
            ctx.fillRect(box.x, box.y, box.size, box.size * 0.5);
            ctx.fillStyle = markerOf(shipColours(column.tiles[0]?.team ?? 0)).trim;
            ctx.font = `${11 * ratio}px ui-monospace, monospace`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(`+${column.hidden}`, box.x + box.size / 2, box.y + box.size * 0.25);
            ctx.restore();
        }
    };
    drawColumn(strips.left);
    drawColumn(strips.right);
}

/** A selected ship shows all its arcs and the rest none; with none selected, every ship shows `arcs`. */
function arcsFor(body: number, selected: number, arcs: Arcs): Arcs {
    if (selected < 0) return arcs;
    return body === selected ? "trigger" : "none";
}

/** Pixels between the selected ship's hull circle and the ring drawn round it. */
const SELECTED_GAP_PX = 6;

/**
 * The ship the viewer has picked out: a ring round it in its side's trim, a
 * broken line from it to whatever it is fighting, with a smaller ring there,
 * a broken ring round whatever it is escorting, a red one round whatever
 * it is keeping clear of, and how it is moving and being flown (`drawMotion`).
 */
function drawSelected(ctx: CanvasRenderingContext2D, snapshot: Snapshot, body: number, metresToPx: number): void {
    const ship = shipByBody(snapshot, body);
    if (ship === null) return;
    const colour = markerOf(ship.hasControl && !ship.isMissionKilled ? shipColours(ship.team) : NEUTRAL).trim;
    const gap = SELECTED_GAP_PX / metresToPx;
    ctx.save();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.5 / metresToPx;
    ctx.beginPath();
    ctx.arc(ship.x, ship.y, ship.currentStructure.radius + gap, 0, Math.PI * 2);
    ctx.stroke();
    drawTarget(ctx, snapshot, ship, gap, metresToPx, true);
    // What it is escorting, ringed in a broken line: a ship it stays with, not one it shoots.
    const consort = shipByBody(snapshot, ship.covering ?? -1);
    if (consort !== null && ship.coverBand !== undefined) {
        // And the band it stays inside, round it.
        ctx.save();
        drawBand(ctx, consort.x, consort.y, ship.coverInner ?? 0, ship.coverBand, bandFadeOf(ship), metresToPx, ESCORT_BAND);
        ctx.restore();
    }
    if (consort !== null) {
        ctx.globalAlpha = 0.6;
        ctx.setLineDash([3 / metresToPx, 4 / metresToPx]);
        ctx.beginPath();
        ctx.arc(consort.x, consort.y, consort.currentStructure.radius + gap, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    const hazard = shipByBody(snapshot, ship.avoiding ?? -1);
    if (hazard !== null && ship.avoidRoom !== undefined) drawAvoiding(ctx, ship, hazard, ship.avoidRoom, metresToPx);
    drawMotion(ctx, snapshot, ship, targetOf(snapshot, ship), colour, gap, metresToPx, snapshot.time);
    ctx.restore();
}

/** Screen pixels a selected ship's velocity arrow runs per m/s, and its acceleration arrows per m/s², before `MOTION_MAX_PX`. */
const VELOCITY_PX = 1.5;
const ACCELERATION_PX = 25;
/** The longest a motion arrow is drawn, pixels: past it, the arrows of a triangle shrink together. */
const MOTION_MAX_PX = 160;
/** An arrow shorter than this is left out, pixels. */
const MOTION_MIN_PX = 2;
/** The length of a motion arrow's head, pixels. */
const ARROW_HEAD_PX = 6;
/** How far a heading marker stands out from the ring, and half its width at the ring, pixels. */
const HEADING_MARK_PX = 9;
const HEADING_MARK_HALF_PX = 5;
/** The parts of what a selected ship's pilot asks for, as drawn: its own aims, keeping clear, holding against gravity, evading, and the whole. */
const PILOT_ACCELERATION = "#b8c4d6";
const CLEAR_ACCELERATION = "#ffb347";
const HOLD_ACCELERATION = "#a78bfa";
const NET_ACCELERATION = "#ffffff";

/** What each arrow drawn round a selected ship means, in its colour, for a key beside the view. */
export const MOTION_KEY: readonly { readonly part?: keyof MotionParts; readonly label: string; readonly colour: string }[] = [
    { label: "Everything else", colour: PILOT_ACCELERATION },
    { part: "clear", label: "Keeping clear", colour: CLEAR_ACCELERATION },
    { part: "hold", label: "Holding against gravity", colour: HOLD_ACCELERATION },
    { part: "evade", label: "Evading", colour: "#ff3b30" },
    { label: "Total", colour: NET_ACCELERATION },
];

/** Which parts of what a selected ship asks for are drawn apart from the rest; one left out is drawn with the rest. */
export interface MotionParts {
    clear: boolean;
    hold: boolean;
    evade: boolean;
}

export const ALL_PARTS: MotionParts = { clear: true, hold: true, evade: true };
export const NO_PARTS: MotionParts = { clear: false, hold: false, evade: false };

/** Whether the battle is drawn alone, as for a clip: no icons, names, rings, orders or grid over it. */
export const cleanPicture = { on: false };

/** Which of the player's markers a picture draws, where `cleanPicture` does not leave them all out: the Icon page's. */
export const markers = { grid: true, icons: true, names: true };

/** The parts the frame being drawn shows apart (`draw`). */
let motionParts: MotionParts = ALL_PARTS;
let motionPaths: Paths = "off";
/** `draw`'s `solidIcons`, for `drawIcon`. */
let iconsSolid = false;
const motionPath = new Float64Array(PATH_POINTS);

/** The parts of the acceleration a ship asks for, as they are chained: scratch. */
const PARTS = [
    { x: 0, y: 0, colour: PILOT_ACCELERATION },
    { x: 0, y: 0, colour: CLEAR_ACCELERATION },
    { x: 0, y: 0, colour: HOLD_ACCELERATION },
    { x: 0, y: 0, colour: "#ff3b30" },
];

/** The whole of what was asked for, and the pixels an m/s² of it is drawn at, from `chainParts`: scratch. */
const CHAIN = { nx: 0, ny: 0, net: 0, pxPer: 0 };

/**
 * Fill `PARTS` with what `ship`'s pilot asks for, any part not shown apart folded into the first, and `CHAIN`
 * with the whole and the scale it is drawn at. False where nothing it asks for would be seen.
 */
function chainParts(ship: ShipView, parts: MotionParts): boolean {
    if (ship.pilotAx === undefined || ship.pilotAy === undefined) return false;
    PARTS[0]!.x = ship.pilotAx;
    PARTS[0]!.y = ship.pilotAy;
    PARTS[1]!.x = ship.clearAx ?? 0;
    PARTS[1]!.y = ship.clearAy ?? 0;
    PARTS[2]!.x = ship.holdAx ?? 0;
    PARTS[2]!.y = ship.holdAy ?? 0;
    PARTS[3]!.x = ship.evadeAx ?? 0;
    PARTS[3]!.y = ship.evadeAy ?? 0;
    const apart = [true, parts.clear, parts.hold, parts.evade];
    for (let k = 1; k < PARTS.length; k++) {
        if (apart[k]) continue;
        PARTS[0]!.x += PARTS[k]!.x;
        PARTS[0]!.y += PARTS[k]!.y;
        PARTS[k]!.x = 0;
        PARTS[k]!.y = 0;
    }
    let nx = 0;
    let ny = 0;
    let largest = 0;
    for (const part of PARTS) {
        nx += part.x;
        ny += part.y;
        largest = Math.max(largest, Math.sqrt(part.x * part.x + part.y * part.y));
    }
    const net = Math.sqrt(nx * nx + ny * ny);
    largest = Math.max(largest, net);
    CHAIN.nx = nx;
    CHAIN.ny = ny;
    CHAIN.net = net;
    CHAIN.pxPer = largest > 0 ? Math.min(ACCELERATION_PX, MOTION_MAX_PX / largest) : ACCELERATION_PX;
    return largest * CHAIN.pxPer >= MOTION_MIN_PX;
}

/** Whether an acceleration is drawn long enough to see, at the scale `chainParts` last set. */
function visible(x: number, y: number): boolean {
    return Math.sqrt(x * x + y * y) * CHAIN.pxPer >= MOTION_MIN_PX;
}

/** A row of the key to a selected ship's arrows: what an arrow is, its colour, and how big it is, m/s². */
export interface MotionRow {
    readonly label: string;
    readonly colour: string;
    readonly size: number;
}

/**
 * The key to `ship`'s arrows as drawn: each part shown apart that is long enough to see, then the whole.
 * Empty where none of it is drawn.
 */
export function motionRows(ship: ShipView, parts: MotionParts): MotionRow[] {
    if (!chainParts(ship, parts)) return [];
    const rows: MotionRow[] = [];
    PARTS.forEach((part, k) => {
        if (!visible(part.x, part.y)) return;
        const key = MOTION_KEY[k]!;
        rows.push({ label: key.label, colour: key.colour, size: Math.sqrt(part.x * part.x + part.y * part.y) });
    });
    const total = MOTION_KEY[MOTION_KEY.length - 1]!;
    rows.push({ label: total.label, colour: total.colour, size: CHAIN.net });
    return rows;
}

/** A selected ship's velocity against `target`, as an arrow out from its ring, labelled with its speed. */
function drawVelocity(
    ctx: CanvasRenderingContext2D,
    ship: ShipView,
    target: ShipView | null,
    ring: number,
    colour: string,
    metresToPx: number,
): void {
    const vx = ship.vx - (target?.vx ?? 0);
    const vy = ship.vy - (target?.vy ?? 0);
    const speed = Math.sqrt(vx * vx + vy * vy);
    if (speed * VELOCITY_PX < MOTION_MIN_PX) return;
    const length = Math.min(speed * VELOCITY_PX, MOTION_MAX_PX) / metresToPx;
    const ux = vx / speed;
    const uy = vy / speed;
    ctx.strokeStyle = colour;
    arrow(ctx, ship.x + ux * ring, ship.y + uy * ring, ship.x + ux * (ring + length), ship.y + uy * (ring + length), metresToPx);
    arrowLabel(ctx, `${speed.toFixed(0)} m/s`, ship.x + ux * (ring + length), ship.y + uy * (ring + length), ux, uy, colour);
}

/**
 * A selected ship's speed against its path's frame (`frameOf`), written where
 * its coasting path leaves its ring, or where the path ends inside it. False
 * where it has no path, being carried or landed.
 */
function pathSpeed(ctx: CanvasRenderingContext2D, snapshot: Snapshot, ship: ShipView, ring: number, colour: string): boolean {
    const frame = frameOf(snapshot, ship, motionPaths);
    const path = motionPath;
    const steps = coastPath(snapshot, ship, frame, path);
    if (steps === 0) return false;
    const vx = ship.vx - (frame.ship?.vx ?? frame.well?.vx ?? 0);
    const vy = ship.vy - (frame.ship?.vy ?? frame.well?.vy ?? 0);
    const speed = Math.sqrt(vx * vx + vy * vy);
    const ox = path[0]!;
    const oy = path[1]!;
    // The first step out past the ring, and where along it the ring is crossed.
    let k = 1;
    while (k < steps && (path[2 * k]! - ox) ** 2 + (path[2 * k + 1]! - oy) ** 2 < ring * ring) k++;
    const ax = path[2 * k - 2]! - ox;
    const ay = path[2 * k - 1]! - oy;
    const bx = path[2 * k]! - ox;
    const by = path[2 * k + 1]! - oy;
    const along = crossing(ax, ay, bx, by, ring);
    const x = ax + (bx - ax) * along;
    const y = ay + (by - ay) * along;
    const out = Math.sqrt(x * x + y * y);
    if (!(out > 0)) return true;
    arrowLabel(ctx, `${speed.toFixed(0)} m/s`, ship.x + x, ship.y + y, x / out, y / out, colour);
    return true;
}

/** How far from a to b, 0 to 1, a segment first reaches `r` from the origin going out; 1 where it does not. */
function crossing(ax: number, ay: number, bx: number, by: number, r: number): number {
    const dx = bx - ax;
    const dy = by - ay;
    const a = dx * dx + dy * dy;
    const b = 2 * (ax * dx + ay * dy);
    const c = ax * ax + ay * ay - r * r;
    const disc = b * b - 4 * a * c;
    if (!(a > 0) || disc < 0) return 1;
    const t = (-b + Math.sqrt(disc)) / (2 * a);
    return t >= 0 && t <= 1 ? t : 1;
}

/**
 * How a selected ship is moving and what its pilot is asking of it, all from
 * the ring round it outwards: its velocity against what it is fighting; the
 * acceleration it asks for in all, and, chained tip to tail off that, its
 * parts (`MOTION_KEY`), the speed and the whole acceleration labelled with
 * their sizes; and the heading it points and the heading it wants, a filled
 * and an outlined arrowhead on the ring.
 */
function drawMotion(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    ship: ShipView,
    target: ShipView | null,
    colour: string,
    gap: number,
    metresToPx: number,
    time: number,
): void {
    const ring = ship.currentStructure.radius + gap;
    ctx.save();
    ctx.lineWidth = 1.5 / metresToPx;
    // Its speed where its path leaves the ring, against what the path is drawn against;
    // or its velocity as an arrow, against what it is doing something to.
    if (motionPaths === "off" || !pathSpeed(ctx, snapshot, ship, ring, colour)) drawVelocity(ctx, ship, target, ring, colour, metresToPx);
    // What it asks for, as the sum of its parts, each from the tip of the one before.
    if (chainParts(ship, motionParts)) {
        const { nx, ny, net, pxPer } = CHAIN;
        // Anchored where the whole of it points out from the ring, sliding there
        // rather than jumping when evasion switches sides (`slideAnchor`).
        const angle = slideAnchor(ship.body, nx * nx + ny * ny > 0 ? Math.atan2(ny, nx) : null, time);
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        // One scale for all of them, so the chain closes on the whole.
        const scale = pxPer / metresToPx;
        const baseX = ship.x + ux * ring;
        const baseY = ship.y + uy * ring;
        let x = baseX;
        let y = baseY;
        for (const part of PARTS) {
            const toX = x + part.x * scale;
            const toY = y + part.y * scale;
            // Too short to see is left out, though the chain still goes on from where it ends.
            if (visible(part.x, part.y)) {
                ctx.strokeStyle = part.colour;
                arrow(ctx, x, y, toX, toY, metresToPx);
            }
            x = toX;
            y = toY;
        }
        const tipX = baseX + nx * scale;
        const tipY = baseY + ny * scale;
        ctx.strokeStyle = NET_ACCELERATION;
        arrow(ctx, baseX, baseY, tipX, tipY, metresToPx);
        if (net > 0) arrowLabel(ctx, `${net.toFixed(1)} m/s²`, tipX, tipY, nx / net, ny / net, NET_ACCELERATION);
    }
    // Where it points, filled, and where its pilot wants it to, outlined.
    ctx.fillStyle = colour;
    ctx.strokeStyle = colour;
    headingMark(ctx, ship, ship.heading ?? ship.angle, ring, metresToPx);
    ctx.fill();
    if (ship.helm !== undefined) {
        headingMark(ctx, ship, ship.helm, ring, metresToPx);
        ctx.stroke();
    }
    ctx.restore();
}

/** How quickly the motion arrows' anchor slides round the ring to where it belongs, s of battle. */
const ANCHOR_EASE_SECONDS = 0.5;

/** Where the picked ship's motion arrows were last anchored round its ring, and when. */
let anchor: { body: number; angle: number; time: number } | null = null;

/**
 * The angle round its ring to anchor ship `body`'s motion arrows at: easing,
 * the short way round, towards `wanted`, where the net arrow points straight
 * out, over sim time, so it holds still while paused and keeps pace at any
 * speed. Straight there for a newly picked ship or after a wind back; held
 * where it was while nothing is asked for.
 */
export function slideAnchor(body: number, wanted: number | null, time: number): number {
    if (anchor === null || anchor.body !== body || time < anchor.time) {
        anchor = { body, angle: wanted ?? 0, time };
        return anchor.angle;
    }
    if (wanted !== null) {
        let delta = wanted - anchor.angle;
        delta -= 2 * Math.PI * Math.round(delta / (2 * Math.PI));
        anchor.angle += delta * (1 - Math.exp(-(time - anchor.time) / ANCHOR_EASE_SECONDS));
    }
    anchor.time = time;
    return anchor.angle;
}

/** Pixels between an arrow's tip and its label, its label's size, and the padding round it. */
const ARROW_LABEL_GAP_PX = 4;
const ARROW_LABEL_PX = 11;
const ARROW_LABEL_PAD_PX = 2;

/**
 * Text just past an arrow's tip at a world point, out along the arrow's way
 * (`ux`, `uy`, world frame), upright and a fixed size on screen, on the
 * background so it reads over whatever is behind it.
 */
export function arrowLabel(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    ux: number,
    uy: number,
    colour: string,
): void {
    const view = ctx.getTransform();
    // The arrow's way on screen, where y may run the other way to the world's.
    let sx = view.a * ux + view.c * uy;
    let sy = view.b * ux + view.d * uy;
    const along = Math.sqrt(sx * sx + sy * sy);
    if (!(along > 0)) return;
    sx /= along;
    sy /= along;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, view.a * x + view.c * y + view.e, view.b * x + view.d * y + view.f);
    ctx.globalAlpha = 1;
    ctx.font = `${ARROW_LABEL_PX}px ui-monospace, monospace`;
    const w = ctx.measureText(text).width + 2 * ARROW_LABEL_PAD_PX;
    const h = ARROW_LABEL_PX + 2 * ARROW_LABEL_PAD_PX;
    // Clear of the tip whichever way the arrow points: the box's own reach that way, and a gap.
    const out = ARROW_LABEL_GAP_PX + (Math.abs(sx) * w) / 2 + (Math.abs(sy) * h) / 2;
    const cx = sx * out;
    const cy = sy * out;
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
    ctx.fillStyle = colour;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, cx, cy);
    ctx.restore();
}

/** An arrow from one point to another: a line and an open head, in the stroke style set. */
function arrow(ctx: CanvasRenderingContext2D, fromX: number, fromY: number, toX: number, toY: number, metresToPx: number): void {
    const dx = toX - fromX;
    const dy = toY - fromY;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length * metresToPx < MOTION_MIN_PX) return;
    const ux = dx / length;
    const uy = dy / length;
    const head = Math.min(ARROW_HEAD_PX / metresToPx, length / 2);
    ctx.beginPath();
    ctx.moveTo(fromX, fromY);
    ctx.lineTo(toX, toY);
    ctx.moveTo(toX - ux * head - uy * head * 0.6, toY - uy * head + ux * head * 0.6);
    ctx.lineTo(toX, toY);
    ctx.lineTo(toX - ux * head + uy * head * 0.6, toY - uy * head - ux * head * 0.6);
    ctx.stroke();
}

/** A triangle standing out from the ring at `angle`, its back along the ring: a path, for the caller to fill or stroke. */
function headingMark(ctx: CanvasRenderingContext2D, ship: ShipView, angle: number, ring: number, metresToPx: number): void {
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const half = HEADING_MARK_HALF_PX / metresToPx;
    const out = HEADING_MARK_PX / metresToPx;
    const backX = ship.x + ux * ring;
    const backY = ship.y + uy * ring;
    ctx.beginPath();
    ctx.moveTo(backX - uy * half, backY + ux * half);
    ctx.lineTo(backX + ux * out, backY + uy * out);
    ctx.lineTo(backX + uy * half, backY - ux * half);
    ctx.closePath();
}

/** Pixels across the marks for where a selected ship goes first and where it means to end up. */
const VIA_MARK_PX = 2.5;
const CORNER_MARK_PX = 3;
const DEST_MARK_PX = 4;

/** What the line from a picked ship goes to: what it is doing something to, or else fighting. */
function targetOf(snapshot: Snapshot, ship: ShipView): ShipView | null {
    return shipByBody(snapshot, ship.doingTo ?? ship.fighting ?? -1);
}

/** Each point a ship's way goes through after the ship: its corner, its first point, and its end, or else the middle of `target`. */
function wayPoints(ship: ShipView, target: ShipView): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = [];
    if (ship.routeX !== undefined && ship.routeY !== undefined) points.push({ x: ship.routeX, y: ship.routeY });
    if (ship.viaX !== undefined && ship.viaY !== undefined) points.push({ x: ship.viaX, y: ship.viaY });
    if (ship.destX !== undefined && ship.destY !== undefined) points.push({ x: ship.destX, y: ship.destY });
    else points.push({ x: target.x, y: target.y });
    return points;
}

/**
 * A broken line from a ship to where it is flying: by the corner it plans
 * round what is in its way, through the point it makes for first, and on to
 * the point it means to end up at, if it has them, or else to the edge of
 * what it is after. The corner is ringed, the first point dotted, the end ringed larger.
 */
function drawWay(
    ctx: CanvasRenderingContext2D,
    ship: ShipView,
    target: ShipView,
    gap: number,
    metresToPx: number,
    dash: readonly number[],
): void {
    const corner = ship.routeX !== undefined && ship.routeY !== undefined;
    const via = ship.viaX !== undefined && ship.viaY !== undefined;
    const dest = ship.destX !== undefined && ship.destY !== undefined;
    const points = wayPoints(ship, target);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    if (!dest) {
        // Short of what it is after, by its radius and the gap.
        xs.pop();
        ys.pop();
        const fromX = xs.length > 0 ? xs[xs.length - 1]! : ship.x;
        const fromY = ys.length > 0 ? ys[ys.length - 1]! : ship.y;
        const dx = target.x - fromX;
        const dy = target.y - fromY;
        const length = Math.sqrt(dx * dx + dy * dy);
        const short = target.currentStructure.radius + gap;
        if (length > short) {
            xs.push(target.x - (dx / length) * short);
            ys.push(target.y - (dy / length) * short);
        }
    }
    if (xs.length === 0) return;
    // Starting outside the ring round the ship.
    const dx = xs[0]! - ship.x;
    const dy = ys[0]! - ship.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    const from = ship.currentStructure.radius + gap;
    ctx.setLineDash(dash.map((px) => px / metresToPx));
    ctx.beginPath();
    if (length > from) ctx.moveTo(ship.x + (dx / length) * from, ship.y + (dy / length) * from);
    else ctx.moveTo(xs[0]!, ys[0]!);
    for (let k = 0; k < xs.length; k++) ctx.lineTo(xs[k]!, ys[k]!);
    ctx.stroke();
    ctx.setLineDash([]);
    if (corner) {
        ctx.beginPath();
        ctx.arc(ship.routeX!, ship.routeY!, CORNER_MARK_PX / metresToPx, 0, Math.PI * 2);
        ctx.stroke();
        // What that corner goes round, as the route saw it.
        if (ship.routeAroundR !== undefined) {
            ctx.setLineDash([2 / metresToPx, 4 / metresToPx]);
            ctx.beginPath();
            ctx.arc(ship.routeAroundX!, ship.routeAroundY!, ship.routeAroundR, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
        }
    }
    if (via) {
        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath();
        ctx.arc(ship.viaX!, ship.viaY!, VIA_MARK_PX / metresToPx, 0, Math.PI * 2);
        ctx.fill();
    }
    if (dest) {
        ctx.beginPath();
        ctx.arc(ship.destX!, ship.destY!, DEST_MARK_PX / metresToPx, 0, Math.PI * 2);
        ctx.stroke();
    }
}

const DANGER = "#ff3b30";

/**
 * What a ship is keeping clear of: red round the part of it the ship can hit,
 * out to where the ship wants it, fading from where they would touch to nothing
 * at that edge, as `avoid` weighs a near miss.
 */
function drawAvoiding(ctx: CanvasRenderingContext2D, ship: ShipView, hazard: ShipView, room: number, metresToPx: number): void {
    const touching = Math.min(room, ship.avoidTouch ?? ship.currentStructure.radius + hazard.currentStructure.radius);
    ctx.save();
    ctx.translate(ship.avoidX ?? hazard.x, ship.avoidY ?? hazard.y);
    keep(ctx, `avoid ${touching} ${room}`, () => avoidRings(ctx, touching, room, metresToPx));
    ctx.restore();
}

/** Stepped, not a gradient: the battle view's context draws no gradients. */
function avoidRings(ctx: CanvasRenderingContext2D, touching: number, room: number, metresToPx: number): void {
    const strongest = 0.3;
    ctx.fillStyle = DANGER;
    ctx.globalAlpha = strongest;
    ctx.beginPath();
    ctx.arc(0, 0, touching, 0, TAU);
    ctx.fill();
    const step = (room - touching) / FADE_STEPS;
    for (let k = 0; k < FADE_STEPS && step > 0; k++) {
        ctx.globalAlpha = strongest * (1 - (k + 0.5) / FADE_STEPS);
        ctx.beginPath();
        ctx.arc(0, 0, touching + (k + 1) * step, 0, TAU);
        ctx.arc(0, 0, touching + k * step, TAU, 0, true);
        ctx.fill("evenodd");
    }
    ctx.strokeStyle = DANGER;
    ctx.lineWidth = 1 / metresToPx;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.arc(0, 0, room, 0, TAU);
    ctx.stroke();
}

/** How soft the edges of a ship's bands are, from what it has been told over its doctrine where it says. */
function bandFadeOf(ship: ShipView): number {
    return (ship.doctrine ?? ship.currentStructure.doctrine).approach.bandFade;
}

/** A picked-out ship's ring, without the lines to what it is fighting. */
/** A ship picked out with the leading one: ringed, with the way to what it is doing. */
function drawRing(ctx: CanvasRenderingContext2D, snapshot: Snapshot, body: number, metresToPx: number): void {
    const ship = shipByBody(snapshot, body);
    if (ship === null) return;
    const gap = SELECTED_GAP_PX / metresToPx;
    ctx.save();
    ctx.strokeStyle = markerOf(ship.hasControl && !ship.isMissionKilled ? shipColours(ship.team) : NEUTRAL).trim;
    ctx.lineWidth = 1.5 / metresToPx;
    ctx.beginPath();
    ctx.arc(ship.x, ship.y, ship.currentStructure.radius + gap, 0, TAU);
    ctx.stroke();
    drawTarget(ctx, snapshot, ship, gap, metresToPx);
    ctx.restore();
}

/**
 * The way to what a ship is doing, and a ring round it, in the colour an order
 * to do it is drawn in, told or not; with `band`, the band it is holding there.
 */
function drawTarget(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    ship: ShipView,
    gap: number,
    metresToPx: number,
    band = false,
): void {
    const target = targetOf(snapshot, ship);
    if (target === null) return;
    ctx.save();
    if (ship.doing !== undefined) ctx.strokeStyle = ORDER_COLOURS[ship.doing];
    if (!ship.hasControl) ctx.globalAlpha *= HELD_ALPHA;
    drawWay(ctx, ship, target, gap, metresToPx, ship.hasControl ? WAY_DASH : HELD_DASH);
    // The band it is holding, round what it is holding it against, as the editor draws a ship's own.
    if (band && ship.fightingMax !== undefined && target.body === ship.fighting) {
        ctx.save();
        drawBand(ctx, target.x, target.y, ship.fightingMin ?? 0, ship.fightingMax, bandFadeOf(ship), metresToPx, ATTACK_BAND);
        ctx.restore();
    }
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.arc(target.x, target.y, target.currentStructure.radius + gap, 0, TAU);
    ctx.stroke();
    ctx.restore();
}

/** Each order's colour, by what it says to do. */
const ORDER_COLOURS = {
    attack: "#ff7a6b",
    defend: "#6fb6ff",
    waypoint: "#8f8f8f",
    ram: "#ffb347",
    dock: "#7ee07a",
    scavenge: "#d7a6ff",
    deliver: "#5fd6c8",
    flee: "#f2e35b",
    hide: "#b8c4cf",
    recover: "#7ee07a",
    approachProbe: "#e8eef6",
    fleeProbe: "#f2e35b",
} as const;

/**
 * The orders of every picked-out ship: a line from it through each target in
 * turn, in the colour of the order, and the order's place in the queue by
 * each target.
 */
function drawOrders(
    ctx: CanvasRenderingContext2D,
    snapshot: Snapshot,
    selected: number,
    also: readonly number[],
    metresToPx: number,
): void {
    const bodies = also.includes(selected) || selected < 0 ? also : [selected, ...also];
    ctx.save();
    ctx.lineWidth = 1.5 / metresToPx;
    for (const body of bodies) {
        const ship = shipByBody(snapshot, body);
        if (ship?.orders === undefined) continue;
        let fromX = ship.x;
        let fromY = ship.y;
        // Places in the queue by target, so two orders against one ship read "1, 2" rather than one over the other.
        const places = new Map<number, { x: number; y: number; text: string; colour: string }>();
        ship.orders.forEach((order, n) => {
            const target = shipByBody(snapshot, order.target);
            // A probe yet to come has no body: the middle of its circle stands for it.
            const coming = order.kind === "approachProbe" || order.kind === "fleeProbe" ? snapshot.probe : null;
            const at = target ?? coming;
            if (at === null) return;
            ctx.strokeStyle = ORDER_COLOURS[order.kind];
            ctx.globalAlpha = n === 0 ? 0.9 : 0.5;
            if (!ship.hasControl) {
                ctx.globalAlpha *= HELD_ALPHA;
                ctx.setLineDash(HELD_DASH.map((px) => px / metresToPx));
            }
            ctx.beginPath();
            ctx.moveTo(fromX, fromY);
            ctx.lineTo(at.x, at.y);
            ctx.stroke();
            ctx.setLineDash([]);
            const below = target?.currentStructure.radius ?? 0;
            const place = places.get(at.body);
            if (place === undefined) places.set(at.body, { x: at.x, y: at.y + below, text: `${n + 1}`, colour: ORDER_COLOURS[order.kind] });
            else place.text += `, ${n + 1}`;
            fromX = at.x;
            fromY = at.y;
        });
        for (const place of places.values()) {
            drawScreenText(ctx, place.text, place.x, place.y, place.colour);
        }
    }
    ctx.restore();
}

/** The broken line to what a ship is after, in screen pixels. */
const WAY_DASH = [6, 6];
/** The fainter, finer line of an order held by a ship whose cores are out, as nothing is carrying it out. */
const HELD_DASH = [2, 6];
const HELD_ALPHA = 0.5;

/** Text at a world point, upright and at a fixed size on screen, just above it. */
function drawScreenText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, colour: string): void {
    const view = ctx.getTransform();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, view.a * x + view.c * y + view.e, view.b * x + view.d * y + view.f);
    ctx.globalAlpha = 1;
    ctx.fillStyle = colour;
    ctx.font = "12px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(text, 0, -4);
    ctx.restore();
}

/** Rings each edge's fade is shaded in. */
const FADE_STEPS = 8;

/**
 * A band of ranges about a point, filled faintly and edged: where a ship's
 * doctrine closes to. Each edge fades out across `fade` of its distance
 * either side of it, as the pull back into the band fades in (`edgeFade`).
 */
function drawBand(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    min: number,
    max: number,
    fade: number,
    metresToPx: number,
    colours: BandColours,
): void {
    // Rings the same from frame to frame while it holds the same band: kept (`keep`), and only moved.
    ctx.save();
    ctx.translate(x, y);
    keep(ctx, `band ${colours.fill} ${min} ${max} ${fade}`, () => bandRings(ctx, min, max, fade, metresToPx, colours));
    ctx.restore();
}

function bandRings(ctx: CanvasRenderingContext2D, min: number, max: number, fade: number, metresToPx: number, colours: BandColours): void {
    const x = 0;
    const y = 0;
    ctx.fillStyle = colours.fill;
    const ring = (from: number, to: number, alpha: number): void => {
        if (!(to > from) || !(alpha > 0)) return;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(x, y, to, 0, TAU);
        if (from > 0) ctx.arc(x, y, from, TAU, 0, true);
        ctx.fill("evenodd");
    };
    const near = min > 0 ? min * (1 + fade) : 0;
    const far = max * (1 - fade);
    const shaded = (r: number): number => (1 - edgeFade(r - max, max, fade)) * (min > 0 ? 1 - edgeFade(min - r, min, fade) : 1);
    const alpha = ctx.globalAlpha;
    if (fade > 0 && near < far) {
        ring(near, far, alpha);
        const fades: [number, number][] = [[far, max * (1 + fade)]];
        if (min > 0) fades.push([min * (1 - fade), near]);
        for (const [from, to] of fades) {
            const step = (to - from) / FADE_STEPS;
            for (let k = 0; k < FADE_STEPS; k++) ring(from + k * step, from + (k + 1) * step, alpha * shaded(from + (k + 0.5) * step));
        }
    } else {
        ring(min, max, alpha);
    }
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = colours.edge;
    ctx.lineWidth = 1 / metresToPx;
    ctx.beginPath();
    ctx.arc(x, y, max, 0, TAU);
    ctx.stroke();
    if (min > 0) {
        ctx.beginPath();
        ctx.arc(x, y, min, 0, TAU);
        ctx.stroke();
    }
}

/** The ship a flash is riding, or null when nothing in the picture is it. */
function shipByBody(snapshot: Snapshot, body: number): ShipView | null {
    if (body < 0) return null;
    for (let i = 0; i < snapshot.shipCount; i++) {
        const ship = snapshot.ships[i]!;
        if (ship.body === body) return ship;
    }
    return null;
}

/**
 * Impacts, as a hot core inside a warmer flare.
 *
 * Drawn last and additively, so a flash reads as light rather than as paint: a
 * hit on a hull brightens the hull rather than covering it, and two hits in
 * the same place are brighter than one.
 */
function drawFlashes(ctx: CanvasRenderingContext2D, snapshot: Snapshot, flashes: Flashes, camera: Camera, light?: Light): void {
    // Exposed for the last step, as a camera would photograph it: drawn at
    // moments through the step, each at the size and brightness it had then and
    // where it was then relative to the camera, weighted by how open the shutter
    // was, and summed.
    const dt = snapshot.dt;
    const cvx = camera.vx ?? 0;
    const cvy = camera.vy ?? 0;
    const floor = MIN_FLASH_PX / camera.scale;
    const base = ctx.getTransform();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < flashes.count; i++) {
        lights.standAt = NaN;
        const kind = flashes.kind[i]!;
        const glow = kind === IMPACT_BEAM ? BEAM_FLASH_GLOW : kind === IMPACT_BURST ? BURST_FLASH_GLOW : FLASH_GLOW;
        // A burst or a muzzle is a blast of gas rather than a spot of hot metal, so
        // its core is soft: as bright in the middle, fading out to its edge.
        const coreColour = kind === IMPACT_BEAM ? BEAM_FLASH_CORE : kind === IMPACT_BURST ? BURST_FLASH_CORE : FLASH_CORE;
        const core = sprite(kind === IMPACT_BURST || kind === IMPACT_MUZZLE ? "halo" : "hot", coreColour);
        const boost = kind === IMPACT_BURST ? BURST_BRIGHTNESS : 1;
        if (core === null) continue;
        const age = flashes.age[i]!;
        const lifetime = flashes.lifetime[i]!;
        // Ending now, as a round's does, and from its birth if that was later:
        // before it there is nothing to see, as a fragment has no streak from
        // before it was thrown. So a burst is streaked along its way from where
        // it went off, rather than piled up there.
        const opened = max(0, age - dt);
        const closed = min(lifetime, age);
        const exposure = closed - opened;
        // A picture with no step, as the editor's, is an instant rather than an exposure.
        if (dt > 0 ? !(exposure > 0) : !(age < lifetime)) continue;
        // On the hull it went off against, wherever that hull has got to since,
        // and moving with it. A ship that has gone leaves its flashes where they
        // happened, and a burst drifts on at its shell's velocity.
        const anchor = shipByBody(snapshot, flashes.body[i]!);
        // What gives it off: a flying fighter's at its height, a gun's at a turret's, a hit on a hull's on its deck.
        const height = anchor !== null && (kind !== IMPACT_MUZZLE || anchor.currentStructure.fighter) ? heightOf(anchor) : THICK_SHADOW_M;
        const at = anchor === null ? { x: flashes.x[i]!, y: flashes.y[i]! } : flashPosition(flashes.localX[i]!, flashes.localY[i]!, anchor);
        const rvx = (anchor === null ? flashes.vx[i]! : anchor.vx) - cvx;
        const rvy = (anchor === null ? flashes.vy[i]! : anchor.vy) - cvy;
        // The way it points, turned with the hull it rides.
        let dirX = flashes.dirX[i]!;
        let dirY = flashes.dirY[i]!;
        if (anchor !== null) {
            const c = cos(anchor.angle);
            const sn = sin(anchor.angle);
            const lx = dirX;
            dirX = lx * c - dirY * sn;
            dirY = lx * sn + dirY * c;
        }
        const pointing = kind === IMPACT_MUZZLE && (dirX !== 0 || dirY !== 0);
        // A hit on a surface is a cone, opening the way what it throws off goes.
        let cone = false;
        if (kind === IMPACT_ROUND || kind === IMPACT_EXIT) {
            const angle = anchor?.angle ?? 0;
            const c = cos(angle);
            const sn = sin(angle);
            const nx = flashes.normalX[i]! * c - flashes.normalY[i]! * sn;
            const ny = flashes.normalX[i]! * sn + flashes.normalY[i]! * c;
            cone = sprayOf(kind, dirX, dirY, nx, ny, sprayed);
        }

        const radius = flashes.radius[i]!;
        const growth = flashes.growth[i]!;
        // A blast's glow is its edge, which goes out with its fastest fragments,
        // and its core sits inside it; a hit's glow is a flare around its core.
        const blast = growth > 0;
        const coreShare = blast ? BLAST_CORE_SHARE : 1;
        const glowShare = blast ? 1 : FLASH_GLOW_SHARE;
        const start = blast ? radius * FLASH_GLOW_SHARE : radius;
        const rStart = max(flashExtent(start, growth, opened, lifetime) * coreShare, floor);
        const trueEnd = flashExtent(start, growth, closed, lifetime) * coreShare;
        const rEnd = max(trueEnd, floor);
        // Smaller than a pixel, it is drawn one across and dimmed to give off no more light than it would.
        const seen = subPixelFade(trueEnd, floor);
        const travelPx = length(rvx, rvy) * exposure * camera.scale;
        const widestPx = 2 * max(rStart, rEnd) * camera.scale;
        const n = flashSamples(travelPx, (rEnd - rStart) * camera.scale, widestPx * 0.5);

        // Shared between the moments, but only between those that overlap: a
        // flash streaked out along its path stays as bright at any one point as
        // it would standing still. Each is weighted by how open the shutter was
        // then, and a flash there for only part of the step is dimmer for it.
        let total = 0;
        for (let k = 0; k < n; k++) total += n === 1 ? 1 : shutterWeight((k + 0.5) / n);
        const share = dt > 0 ? exposure / dt : 1;
        const overlapping = travelPx > widestPx ? widestPx / travelPx : 1;
        // A muzzle flash's light: one small point at the muzzle, far brighter than
        // its wedge's glow, so it reaches back along the barrel to the gun's own
        // block, furthest as the flash leaves and less as it fades. Unseen: the
        // wedge is how it looks, and lights nothing itself.
        const lift = flashLift(snapshot, flashes, i);
        if (fx !== null) lights.standAt = lift;
        if (pointing) {
            const tip = max(muzzleWedge(radius, age, lifetime).backWidth * MUZZLE_GLOW_SHARE, floor);
            const shine = flashFade(age, lifetime) * WEDGE_GLOW * MUZZLE_TIP_BRIGHTNESS;
            lights.line(base, at.x, at.y, at.x, at.y, tip, glow, shine, false, true, false, height);
        }
        for (let k = 0; k < n; k++) {
            const u = n === 1 ? 0.5 : (k + 0.5) / n;
            const t = max(0, opened + u * exposure);
            const open = n === 1 || !(dt > 0) ? 1 : shutterWeightSince((t - (age - dt)) / dt, 1 - age / dt);
            const weight = (open * share) / (total * overlapping);
            const fade = flashFade(t, lifetime) * seen;
            if (fade <= 0 || weight <= 0) continue;
            const ahead = t - age;
            const x = at.x + rvx * ahead;
            const y = at.y + rvy * ahead;
            if (pointing) {
                ctx.setTransform(base);
                fx?.along(x, y, x + dirX, y + dirY, lift);
                drawWedge(
                    ctx,
                    base,
                    glow,
                    coreColour,
                    x,
                    y,
                    dirX,
                    dirY,
                    flashes.radius[i]!,
                    t,
                    lifetime,
                    fade * weight,
                    floor,
                    false,
                    height,
                );
                fx?.flat();
                continue;
            }
            if (cone) {
                // A hot spot where it struck, and the cone opening from it.
                const spot = max(flashExtent(start, growth, t, lifetime) * HIT_SPOT_SHARE, floor);
                ctx.setTransform(base);
                fx?.along(x, y, x + sprayed.x, y + sprayed.y, lift);
                ctx.globalAlpha = min(1, 0.9 * fade * weight);
                ctx.drawImage(core, x - spot, y - spot, 2 * spot, 2 * spot);
                drawWedge(
                    ctx,
                    base,
                    glow,
                    coreColour,
                    x,
                    y,
                    sprayed.x,
                    sprayed.y,
                    radius * HIT_CONE_SHARE,
                    t,
                    lifetime,
                    fade * weight,
                    floor,
                    true,
                    height,
                );
                fx?.flat();
                continue;
            }
            // Floored on screen, so a hit is visible from far enough out to see the
            // battle it is part of.
            const extent = flashExtent(start, growth, t, lifetime);
            const r = max(extent * coreShare, floor);
            const g = max(extent * glowShare, floor);
            ctx.setTransform(base);
            lights.point(base, x, y, g, glow, 0.5 * boost * fade * weight, height);
            ctx.globalAlpha = min(1, 0.9 * boost * fade * weight);
            fx?.along(x, y, x, y, lift);
            ctx.drawImage(core, x - r, y - r, 2 * r, 2 * r);
            fx?.flat();
        }
    }
    lights.standAt = NaN;
    ctx.restore();
    drawThrown(ctx, snapshot, flashes, camera, light);
}

/**
 * How high flash `i` is in 3D: a muzzle's at its nearest gun's barrels, a hit
 * at the middle of the module it landed nearest, and one on nothing between
 * the layers.
 */
function flashLift(snapshot: Snapshot, flashes: Flashes, i: number): number {
    if (fx === null) return 0;
    const anchor = shipByBody(snapshot, flashes.body[i]!);
    if (anchor === null) return 0;
    const at = flashPosition(flashes.localX[i]!, flashes.localY[i]!, anchor);
    if (flashes.kind[i] === IMPACT_MUZZLE) return muzzleLift(fx, anchor, at.x, at.y);
    const design = anchor.currentStructure;
    const c = cos(anchor.angle);
    const s = sin(anchor.angle);
    const lx = (at.x - anchor.x) * c + (at.y - anchor.y) * s;
    const ly = -(at.x - anchor.x) * s + (at.y - anchor.y) * c;
    let best = -1;
    let nearest = Infinity;
    for (let m = 0; m < design.modules.length; m++) {
        if (anchor.drawn?.[m] === false) continue;
        const module = design.modules[m]!;
        const d = (module.x - lx) ** 2 + (module.y - ly) ** 2;
        if (d < nearest) {
            nearest = d;
            best = m;
        }
    }
    return best < 0 ? fx.shipLift(anchor) : fx.moduleLift(anchor, best);
}

/** How high the barrels of `ship`'s turret nearest world point `(x, y)` are: where its muzzle flash is. */
function muzzleLift(fx: Solid3D, ship: ShipView, x: number, y: number): number {
    const design = ship.currentStructure;
    const c = cos(ship.angle);
    const s = sin(ship.angle);
    let best = -1;
    let nearest = Infinity;
    for (let t = 0; t < design.turrets.length; t++) {
        const mount = design.turrets[t]!.mount;
        const d = (ship.x + mount.x * c - mount.y * s - x) ** 2 + (ship.y + mount.x * s + mount.y * c - y) ** 2;
        if (d < nearest) {
            nearest = d;
            best = t;
        }
    }
    return best < 0 ? fx.shipLift(ship) : fx.barrelLift(ship, best);
}

/**
 * What hits and collisions throw off, as it is now: sparks in one additive
 * batch, each a streak along its way, and bits of metal in another, laid over
 * what is under them and catching the light as they tumble.
 */
function drawThrown(ctx: CanvasRenderingContext2D, snapshot: Snapshot, flashes: Flashes, camera: Camera, light: Light | undefined): void {
    const image = sprite("glowStreak", "#ffffff");
    const shard = sprite("shard", "#ffffff");
    const batches = (ctx as Partial<{ particles: PixiCanvas["particles"] }>).particles;
    if (image === null || shard === null || batches === undefined) return;
    const dt = snapshot.dt;
    const cvx = camera.vx ?? 0;
    const cvy = camera.vy ?? 0;
    const pixel = 1 / camera.scale;
    let batch: ReturnType<PixiCanvas["particles"]> | null = null;
    for (let i = 0; i < flashes.count; i++) {
        const kind = flashes.kind[i]!;
        const seed = seedOf(flashes.seedX[i]!, flashes.seedY[i]!, flashes.energy[i]!, kind, flashes.born[i]!);
        const n = sparkCount(kind, flashes.energy[i]!, seed);
        if (n === 0) continue;
        const lift = flashLift(snapshot, flashes, i);
        for (let j = 0; j < n; j++) {
            if (!spark(flashes, i, j, seed, flashes.age[i]!, thrown)) continue;
            // As a step's exposure sees it, as a tracer is: drawn out along its way past the camera.
            const rvx = thrown.vx - cvx;
            const rvy = thrown.vy - cvy;
            const speed = length(rvx, rvy);
            // Only since it was thrown, and nothing the moment it is.
            const flown = min(dt, flashes.age[i]!);
            if (dt > 0 && !(flown > 0)) continue;
            const streak = max(thrown.width, speed * flown);
            // Under a pixel it is not drawn.
            if (max(streak, thrown.width) < pixel) continue;
            batch ??= batches.call(ctx, image, true);
            const dirX = speed > 0 ? rvx / speed : 1;
            const dirY = speed > 0 ? rvy / speed : 0;
            fx?.along(thrown.x - dirX, thrown.y - dirY, thrown.x + dirX, thrown.y + dirY, lift);
            batch.add(thrown.x, thrown.y, dirX, dirY, streak, max(thrown.width, pixel), sparkColour(thrown.t), sparkFade(thrown.t));
        }
    }
    fx?.flat();
    batch?.end();

    let metal: ReturnType<PixiCanvas["particles"]> | null = null;
    const lit = rgba(light?.colour ?? "#ffffff");
    for (let i = 0; i < flashes.count; i++) {
        const n = bitCount(flashes.kind[i]!, flashes.energy[i]!);
        if (n === 0) continue;
        const lift = flashLift(snapshot, flashes, i);
        const seed = seedOf(flashes.seedX[i]!, flashes.seedY[i]!, flashes.energy[i]!, flashes.kind[i]!, flashes.born[i]!);
        for (let j = 0; j < n; j++) {
            if (!bit(flashes, i, j, seed, flashes.age[i]!, broken)) continue;
            if (broken.length < pixel) continue;
            metal ??= batches.call(ctx, shard, false);
            // Dull metal, flashing the light's colour as a face turns to it.
            const shine = broken.glint ** 6;
            const tint = lightUp(mixRgb(BIT_COLOUR, lit, shine), BIT_COLOUR, broken.x, broken.y);
            const fade = min(1, (1 - broken.t) / 0.3);
            fx?.along(broken.x, broken.y, broken.x + cos(broken.angle), broken.y + sin(broken.angle), lift);
            metal.add(broken.x, broken.y, cos(broken.angle), sin(broken.angle), broken.length, max(broken.width, pixel), tint, fade);
        }
    }
    fx?.flat();
    metal?.end();
}

/**
 * Lingering debris (`sim/debris.ts`): jagged shards of dull metal, some still
 * in their side's paint, tumbling and glinting in the battle's light as they
 * turn, lit by what is near them, fading at the end of their lives. One batch
 * a shape, laid over what is under it. A bit born in a blast glows white-hot
 * and cools through orange, its glow reaching a few times its length, so a
 * module blown apart flashes rather than turning into pieces between frames.
 */
function drawDebris(ctx: CanvasRenderingContext2D, snapshot: Snapshot, camera: Camera, light: Light | undefined): void {
    if (snapshot.debrisCount === 0) return;
    const batches = (ctx as Partial<{ particles: PixiCanvas["particles"] }>).particles;
    if (batches === undefined) return;
    const pixel = 1 / camera.scale;
    const lit = rgba(light?.colour ?? "#ffffff");
    debrisBatches.fill(null);
    let glows: ReturnType<PixiCanvas["particles"]> | null = null;
    for (let i = 0; i < snapshot.debrisCount; i++) {
        const length = snapshot.debrisSize[i]!;
        const heat = snapshot.debrisHeat[i]!;
        if (length * (heat > 0 ? HOT_REACH : 1) < pixel) continue;
        const x = snapshot.debrisX[i]!;
        const y = snapshot.debrisY[i]!;
        if (!nearShown(x, y, x, y)) continue;
        const seed = snapshot.debrisSeed[i]!;
        const fade = snapshot.debrisFade[i]!;
        if (heat > 0) {
            const halo = sprite("halo", "#ffffff");
            if (halo !== null) {
                glows ??= batches.call(ctx, halo, true);
                const reach = max(length * HOT_REACH, pixel);
                fx?.along(x, y, x, y, 0);
                glows.add(x, y, 1, 0, reach, reach, mixRgb(HOT_COOL, HOT_FRESH, heat), heat * heat);
            }
        }
        if (length < pixel) continue;
        const angle = snapshot.debrisAngle[i]!;
        // Its shape, its width, whether its paint is still on, and which way a face catches the light, from its seed.
        const shape = (seed >>> 16) % SHARDS.length;
        let batch = debrisBatches[shape]!;
        if (batch === null) {
            const image = sprite(SHARDS[shape]!, "#ffffff");
            if (image === null) continue;
            batch = debrisBatches[shape] = batches.call(ctx, image, false);
        }
        const across = 0.3 + 0.4 * ((seed & 0xff) / 255);
        const side = snapshot.debrisPaint[i]!;
        const painted = side !== UNPAINTED && (seed >>> 24) / 256 < PAINTED_SHARE;
        const base = painted ? paintOf(side) : BIT_COLOUR;
        const shine = Math.abs(cos(angle * 1.7 + (seed >>> 8))) ** 6;
        let tint = lightUp(mixRgb(base, lit, shine * (painted ? PAINT_SHINE : 1)), base, x, y);
        if (heat > 0) tint = mixRgb(unpack(tint), HOT_FRESH, heat);
        fx?.along(x, y, x + cos(angle), y + sin(angle), 0);
        batch.add(x, y, cos(angle), sin(angle), length, max(length * across, pixel), tint, fade);
    }
    fx?.flat();
    for (const batch of debrisBatches) batch?.end();
    glows?.end();
}

/**
 * Fuel let out where a module holding it broke up (`render/vapour.ts`): a puff
 * of white vapour out every way at once, as a leak's but all in one go,
 * thinning to nothing. One batch, laid over the debris.
 */
function drawClouds(ctx: CanvasRenderingContext2D, snapshot: Snapshot, camera: Camera, light: Light | undefined): void {
    if (snapshot.cloudCount === 0) return;
    const batches = (ctx as Partial<{ particles: PixiCanvas["particles"] }>).particles;
    const image = sprite("halo", "#ffffff");
    if (batches === undefined || image === null) return;
    const [r, g, b] = rgba(light === undefined ? LEAK : litColour(LEAK, light.colour));
    const tint = (r << 16) | (g << 8) | b;
    let batch: ReturnType<PixiCanvas["particles"]> | null = null;
    for (let i = 0; i < snapshot.cloudCount; i++) {
        cloud.x = snapshot.cloudX[i]!;
        cloud.y = snapshot.cloudY[i]!;
        cloud.age = snapshot.cloudAge[i]!;
        cloud.fuel = snapshot.cloudFuel[i]!;
        cloud.fill = snapshot.cloudFill[i]!;
        cloud.size = snapshot.cloudSize[i]!;
        cloud.seed = snapshot.cloudSeed[i]!;
        eachCloudPuff(cloud, puff, (p) => {
            if (tooSmall(Math.max(p.radius, p.length / 2), camera.scale)) return;
            if (!nearShown(p.x - p.radius, p.y - p.radius, p.x + p.radius, p.y + p.radius)) return;
            const lit = lightUp(tint, LEAK_RGB, p.x, p.y);
            if (fx !== null) return fx.puff(p.x, p.y, p.dirX, p.dirY, p.length, p.radius, 0, lit, p.alpha);
            batch ??= batches.call(ctx, image, false);
            batch.add(p.x, p.y, p.dirX, p.dirY, p.length, 2 * p.radius, lit, p.alpha);
        });
    }
    (batch as ReturnType<PixiCanvas["particles"]> | null)?.end();
}

/** Scratch for drawing a cloud, so drawing one allocates nothing. */
const cloud: Cloud = { x: 0, y: 0, age: 0, fuel: 0, fill: 0, size: 0, seed: 0 };

/** One batch a shape of bit, open while debris is drawn. */
const debrisBatches: (ReturnType<PixiCanvas["particles"]> | null)[] = SHARDS.map(() => null);

/** The share of a painted module's bits that keep their paint, the rest torn or burnt back to the metal. */
const PAINTED_SHARE = 0.4;
/** How much less a painted face glints than bare metal. */
const PAINT_SHINE = 0.5;
/** How far a hot bit's glow reaches, in its lengths: enough between them to cover the module they came from. */
const HOT_REACH = 3;
/** A hot bit's colour as it is born, and as it is about to go out. */
const HOT_FRESH: readonly [number, number, number] = [255, 236, 200];
const HOT_COOL: readonly [number, number, number] = [255, 110, 30];

/** A side's paint as it looks on a bit: its hull colour, a little weathered. Kept by colour, which a livery can change. */
const paints = new Map<string, readonly number[]>();
function paintOf(side: number): readonly number[] {
    const hull = shipColours(side).hull;
    let paint = paints.get(hull);
    if (paint === undefined) {
        const [r, g, b] = rgba(hull);
        paint = [r * PAINT_WEAR, g * PAINT_WEAR, b * PAINT_WEAR];
        paints.set(hull, paint);
    }
    return paint;
}
/** How much darker paint on a bit is than on the hull: scorched, and turned from the light. */
const PAINT_WEAR = 0.75;

/** `0xrrggbb` as its channels. */
function unpack(colour: number): readonly number[] {
    unpacked[0] = (colour >> 16) & 0xff;
    unpacked[1] = (colour >> 8) & 0xff;
    unpacked[2] = colour & 0xff;
    return unpacked;
}
const unpacked = [0, 0, 0];

/** Bits of metal before they catch the light: a dark steel grey. */
const BIT_COLOUR: readonly [number, number, number] = [92, 100, 112];

/** `a` towards `b` by `u`, as `0xrrggbb`. */
function mixRgb(a: readonly number[], b: readonly number[], u: number): number {
    const mix = (k: number): number => Math.round(a[k]! + (b[k]! - a[k]!) * u);
    return (mix(0) << 16) | (mix(1) << 8) | mix(2);
}

/** Scratch for one spark or bit at a time, so throwing them allocates nothing. */
const thrown: Spark = { x: 0, y: 0, vx: 0, vy: 0, width: 0, t: 0 };
const broken: Bit = { x: 0, y: 0, angle: 0, length: 0, width: 0, glint: 0, t: 0 };

/**
 * A muzzle flash: a wedge from its narrow back to its wide front, out along
 * the barrel's line, brightest at the muzzle end, in one sprite; its glow is a
 * light along it.
 */
function drawWedge(
    ctx: CanvasRenderingContext2D,
    base: Transform,
    glow: string,
    core: string,
    x: number,
    y: number,
    dirX: number,
    dirY: number,
    radius: number,
    age: number,
    lifetime: number,
    brightness: number,
    floor: number,
    /** Whether it stays where it started, as a hit's on the face it struck, rather than moving out ahead as a muzzle's does. */
    anchored = false,
    /** How high above the deck what gives it off is, metres. */
    height = 0,
): void {
    const step = Math.round(sqrt(min(1, max(0, age / lifetime))) * WEDGE_STEPS);
    const image = wedgeSprite(core, step);
    if (image === null) return;
    const box = wedgeBox(radius, step);
    const wedge = muzzleWedge(radius, age, lifetime);
    const back = anchored ? wedge.back : 0;
    ctx.transform(dirX, dirY, -dirY, dirX, x - dirX * back, y - dirY * back);
    const half = max(box.half, floor);
    for (let left = brightness * WEDGE_HEADROOM; left > 0; left--) {
        ctx.globalAlpha = min(1, left);
        ctx.drawImage(image, box.from, -half, box.to - box.from, 2 * half);
    }
    const reach = max(((wedge.backWidth + wedge.frontWidth) / 2) * MUZZLE_GLOW_SHARE, floor);
    lights.line(
        base,
        x + dirX * (wedge.back - back),
        y + dirY * (wedge.back - back),
        x + dirX * (wedge.front - back),
        y + dirY * (wedge.front - back),
        reach,
        glow,
        brightness * WEDGE_GLOW,
        false,
        false,
        // A muzzle's light comes from its tip; a hit's from its wedge.
        !anchored,
        height,
    );
}

/**
 * Draw a sprite over the stretch a round crossed in the step ending now: from
 * `(x0, y0)` to `(x1, y1)`, `width` across, and half a width further at either
 * end for the round's own size.
 */
function drawStreak(
    ctx: CanvasRenderingContext2D,
    base: DOMMatrix,
    image: CanvasImageSource,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    width: number,
    fallbackX: number,
    fallbackY: number,
): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const travel = length(dx, dy);
    // Still relative to the camera: the round's own heading, so it is not a
    // disc turned whichever way.
    const fallback = length(fallbackX, fallbackY);
    const ux = travel > 0 ? dx / travel : fallback > 0 ? fallbackX / fallback : 1;
    const uy = travel > 0 ? dy / travel : fallback > 0 ? fallbackY / fallback : 0;
    const along = travel + width;
    // The streak's own frame, composed onto the world's by hand: one call
    // rather than a reset and a multiply for every round.
    const a = ux * along;
    const b = uy * along;
    const c = -uy * width;
    const d = ux * width;
    const e = x0 - ux * width * 0.5;
    const f = y0 - uy * width * 0.5;
    ctx.setTransform(
        base.a * a + base.c * b,
        base.b * a + base.d * b,
        base.a * c + base.c * d,
        base.b * c + base.d * d,
        base.a * e + base.c * f + base.e,
        base.b * e + base.d * f + base.f,
    );
    ctx.drawImage(image, 0, -0.5, 1, 1);
}

/**
 * The ways in to each of a ship's pads, on the pad: a small arrow pointing in
 * from the middle of each side, or each corner, a fighter can come in over,
 * along the way it comes. Amber for a pad's one longest run, when no way is
 * clear all the way out.
 */
function drawApproaches(ctx: CanvasRenderingContext2D, ship: ShipView, metresToPx: number): void {
    const design = ship.currentStructure;
    for (let m = 0; m < design.modules.length; m++) {
        const module = design.modules[m]!;
        if (module.spec.kind !== "pad" || ship.drawn?.[m] === false) continue;
        const turn = approachTurn(design, m);
        const halfLength = module.spec.length / 2;
        const halfWidth = module.spec.width / 2;
        const size = 0.6 * min(halfLength, halfWidth);
        ctx.save();
        ctx.translate(module.x, module.y);
        ctx.rotate(module.angle);
        ctx.lineWidth = 2 / metresToPx;
        for (const approach of approachesOf(design, m)) {
            // In the pad's frame: the way out, and the side or corner it leaves by.
            const way = approach.angle + turn - module.angle;
            const ux = cos(way);
            const uy = sin(way);
            const x = Math.abs(ux) < 0.1 ? 0 : Math.sign(ux) * halfLength;
            const y = Math.abs(uy) < 0.1 ? 0 : Math.sign(uy) * halfWidth;
            const tipX = x - ux * size;
            const tipY = y - uy * size;
            ctx.strokeStyle = approach.through ? APPROACH_EDGE : APPROACH_BLOCKED;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(tipX, tipY);
            ctx.moveTo(tipX + (ux - uy) * size * 0.4, tipY + (uy + ux) * size * 0.4);
            ctx.lineTo(tipX, tipY);
            ctx.lineTo(tipX + (ux + uy) * size * 0.4, tipY + (uy - ux) * size * 0.4);
            ctx.stroke();
        }
        ctx.restore();
    }
}

/** Module `m`'s colours: a fighter's, aboard a carrier or not, a shade darker than its side's ships. */
function moduleColours(design: ShipDesign, m: number, team: number): ReturnType<typeof shipColours> {
    return isFighterModule(design, m) ? fighterColours(team) : shipColours(team);
}

/** A round's colours: as light, or in its side's trim with a glow of its hull colour. */
function tracerColour(team: number, teamShots: boolean, glow: boolean, inside: boolean): string | null {
    if (!teamShots || team < 0) {
        return glow ? (inside ? TRACER_GLOW_INSIDE : TRACER_GLOW) : inside ? TRACER_INSIDE : TRACER;
    }
    const { hull, trim } = markerOf(shipColours(team));
    if (glow) return inside ? TRACER_GLOW_INSIDE : `${hull}88`;
    return inside ? `${trim}40` : trim;
}

let roundOrder = new Uint32Array(0);
let roundWeight = new Float64Array(0);

/** The rounds' indices, lightest first, so the heaviest are drawn over the rest: weighed by calibre³ × speed², as their kinetic energy goes. */
function roundsByWeight(snapshot: Snapshot): Uint32Array {
    // With the spent rounds held after those in flight: their last streak is part of this exposure.
    const n = snapshot.projectileCount + snapshot.spentProjectileCount;
    if (roundOrder.length < n) {
        roundOrder = new Uint32Array(n * 2);
        roundWeight = new Float64Array(n * 2);
    }
    for (let i = 0; i < n; i++) {
        const w = snapshot.projectileWidth[i]!;
        const vx = snapshot.projectileVx[i]!;
        const vy = snapshot.projectileVy[i]!;
        roundOrder[i] = i;
        roundWeight[i] = w * w * w * (vx * vx + vy * vy);
    }
    const weight = roundWeight;
    return roundOrder.subarray(0, n).sort((a, b) => weight[a]! - weight[b]!);
}

function drawProjectiles(ctx: CanvasRenderingContext2D, snapshot: Snapshot, camera: Camera, teamShots: boolean) {
    // Tracers, in two passes so that every glow sits under every streak. Each
    // is exposed for the last step, as a camera would photograph it: drawn over
    // the line it crossed relative to the camera, fading in and out towards
    // either end as the shutter opens and closes. A round is as bright as the
    // light it gives off makes it (`roundBrightness`): hotter, slower or wider
    // than a pixel is brighter, and only an overexposed one glows. The heaviest
    // go on top, so a main gun's shells are not buried under a flurry of light
    // rounds.
    const order = roundsByWeight(snapshot);
    const dt = snapshot.dt;
    const cvx = camera.vx ?? 0;
    const cvy = camera.vy ?? 0;
    const base = ctx.getTransform();
    ctx.save();
    for (let pass = 0; pass < 2; pass++) {
        const glowPass = pass === 0;
        for (const i of order) {
            const inside = snapshot.projectileInside[i] === 1;
            // Wreckage is cold metal: no glow, and its own dull colour whoever threw it.
            const wreckage = snapshot.projectileWreckage[i] === 1;
            if (wreckage && glowPass) continue;
            const colour = wreckage ? WRECKAGE : tracerColour(snapshot.projectileTeam[i]!, teamShots, glowPass, inside);
            if (colour === null) continue;
            const image = sprite(glowPass ? "glowStreak" : "streak", colour);
            if (image === null) continue;
            const calibre = snapshot.projectileWidth[i]!;
            const x = snapshot.projectileX[i]!;
            const y = snapshot.projectileY[i]!;
            const vx = snapshot.projectileVx[i]!;
            const vy = snapshot.projectileVy[i]!;
            // Its streak is the last step's travel relative to the camera, so no further than that from it.
            if (!nearShown(x - 2 * (vx - cvx) * dt, y - 2 * (vy - cvy) * dt, x + 2 * (vx - cvx) * dt, y + 2 * (vy - cvy) * dt)) continue;
            const sx = snapshot.projectileStartX[i];
            const sy = snapshot.projectileStartY[i];
            // Not yet flown since it was made, as a fragment in the step its shell burst: nothing to draw.
            if (x === sx && y === sy) continue;
            const open = exposureEnds(x, y, vx, vy, cvx, cvy, dt);
            // The editor's demonstration fills only the rounds' own figures.
            const ends = sx === undefined || sy === undefined ? open : clipToStart(open, sx, sy, vx, vy, dt);
            const travel = length(ends.x1 - ends.x0, ends.y1 - ends.y0);
            const fade = snapshot.projectileFade[i] ?? 1;
            let width: number;
            if (wreckage) {
                width = legibleWidth(calibre, MIN_TRACER_PX, camera.scale);
                ctx.globalAlpha = tracerAlpha(SHELL_CALIBRES * calibre, travel) * fade;
            } else {
                const temperature = roundTemperature(
                    snapshot.projectileLaunch[i] ?? 0,
                    snapshot.projectileRail[i] === 1,
                    snapshot.projectileBurst[i] ?? 0,
                );
                const brightness = roundBrightness(temperature, SHELL_CALIBRES * calibre, travel, calibre * camera.scale);
                if (glowPass) {
                    const opacity = glowOpacity(brightness);
                    if (opacity < MIN_ROUND_BRIGHTNESS) continue;
                    width = legibleWidth(GLOW_CALIBRES * calibre, MIN_GLOW_PX, camera.scale) * glowShare(brightness);
                    ctx.globalAlpha = opacity * fade;
                } else {
                    if (brightness < MIN_ROUND_BRIGHTNESS) continue;
                    width = legibleWidth(calibre, MIN_ROUND_PX, camera.scale);
                    ctx.globalAlpha = min(1, brightness) * fade;
                }
            }
            if (fx !== null) {
                // In the world's frame: the last streak left the context in its own.
                ctx.setTransform(base);
                fx.soften(SHOT_HIDDEN_M);
                if (HEIGHTS.on) {
                    // Where it was as it passed each end of its streak.
                    const z = snapshot.projectileZ[i]!;
                    const climb = snapshot.projectileVz[i]! / max(vx * vx + vy * vy, 1);
                    const at = (px: number, py: number): number => z + climb * ((px - x) * vx + (py - y) * vy);
                    fx.along(ends.x0, ends.y0, ends.x1, ends.y1, at(ends.x0, ends.y0), at(ends.x1, ends.y1));
                } else fx.along(ends.x0, ends.y0, ends.x1, ends.y1, fx.layerHeight(snapshot.projectileLayers[i] ?? 0));
            }
            drawStreak(ctx, base, image, ends.x0, ends.y0, ends.x1, ends.y1, width, vx, vy);
            fx?.soften(0);
            fx?.flat();
        }
    }
    ctx.restore();
}

/**
 * Each beam's glow, as a light: sized from its width and floored on screen as
 * its line is, so a beam is true to size close up and legible from far out.
 */
function beamLights(ctx: CanvasRenderingContext2D, snapshot: Snapshot, camera: Camera, teamShots: boolean): void {
    const team = (i: number): number => (teamShots ? snapshot.beamTeam[i]! : -1);
    const base = ctx.getTransform();
    const layers = fx === null ? null : beamLayers(snapshot);
    for (let i = 0; i < snapshot.beamCount; i++) {
        lights.standAt = fx === null ? NaN : beamHeights(snapshot, i, layers)[0];
        if (!nearShown(snapshot.beamStartX[i]!, snapshot.beamStartY[i]!, snapshot.beamEndX[i]!, snapshot.beamEndY[i]!)) continue;
        const halo = BEAM_GLOW_WIDTHS * snapshot.beamWidth[i]!;
        lights.line(
            base,
            snapshot.beamStartX[i]!,
            snapshot.beamStartY[i]!,
            snapshot.beamEndX[i]!,
            snapshot.beamEndY[i]!,
            legibleWidth(halo, MIN_BEAM_GLOW_PX, camera.scale) * BEAM_GLOW_REACH,
            snapshot.beamPlasma[i] === 1 ? PULSE_GLOW : team(i) < 0 ? BEAM_GLOW : markerOf(shipColours(team(i))).hull,
            beamAlpha(snapshot.beamPower[i]!) * BEAM_GLOW_ALPHA * BEAM_GLOW_BOOST * flooredFade(halo, MIN_BEAM_GLOW_PX, camera.scale),
            false,
            false,
            false,
            // From a turret, at its height.
            THICK_SHADOW_M,
        );
    }
    lights.standAt = NaN;
}

/** How far behind what hides it a round or a beam fades out in 3D, metres: enough that one grazing a hull does not flicker. */
const SHOT_HIDDEN_M = 0.2;

/** How high beam `i` starts and ends, as drawn in 3D. */
function beamHeights(snapshot: Snapshot, i: number, layers: Uint8Array | null): readonly [number, number] {
    if (fx === null || layers === null) return [0, 0];
    if (HEIGHTS.on) return [snapshot.beamStartZ[i]!, snapshot.beamEndZ[i]!];
    const height = fx.layerHeight(layers[i]!);
    return [height, height];
}

/**
 * Each beam's layers as drawn in 3D: a thick mount's pair, one a layer from
 * the same point (sim/shipFire.ts), as the both of them it was fired in.
 */
function beamLayers(snapshot: Snapshot): Uint8Array {
    const out = (drawnLayers = drawnLayers.length >= snapshot.beamCount ? drawnLayers : new Uint8Array(snapshot.beamCount * 2));
    const hull = startsOf;
    hull.clear();
    for (let i = 0; i < snapshot.beamCount; i++) {
        out[i] = snapshot.beamLayers[i]!;
        if (out[i] === HULL_LAYER) hull.set(`${snapshot.beamStartX[i]},${snapshot.beamStartY[i]}`, i);
    }
    for (let i = 0; i < snapshot.beamCount; i++) {
        if (out[i] !== WEAPONS_LAYER) continue;
        const pair = hull.get(`${snapshot.beamStartX[i]},${snapshot.beamStartY[i]}`);
        if (pair === undefined) continue;
        out[i] = out[pair] = HULL_LAYER | WEAPONS_LAYER;
    }
    return out;
}
let drawnLayers = new Uint8Array(0);
const startsOf = new Map<string, number>();

/**
 * Beams' cores, each lit across as a rod is, and a small glow where it leaves
 * its emitter. Drawn after their glows, so that light does not wash out their
 * colour.
 */
function drawBeams(ctx: CanvasRenderingContext2D, snapshot: Snapshot, camera: Camera, teamShots: boolean) {
    ctx.lineCap = "butt";
    const team = (i: number): number => (teamShots ? snapshot.beamTeam[i]! : -1);
    const base = ctx.getTransform();
    const layers = fx === null ? null : beamLayers(snapshot);
    // A pass per beam, because each carries its own width and its own opacity.
    // Cheap at the beam counts a battle reaches; if that ever stops being true,
    // bucket by width rather than reaching for a single average.
    for (let i = 0; i < snapshot.beamCount; i++) {
        if (!nearShown(snapshot.beamStartX[i]!, snapshot.beamStartY[i]!, snapshot.beamEndX[i]!, snapshot.beamEndY[i]!)) continue;
        const colour = team(i) < 0 ? BEAM : markerOf(shipColours(team(i))).trim;
        const calibre = snapshot.beamWidth[i]!;
        const alpha = beamAlpha(snapshot.beamPower[i]!);
        ctx.globalAlpha = alpha * flooredFade(calibre, MIN_TRACER_PX, camera.scale);
        // The beam *is* its calibre wide. Twice the calibre is the barrel's outer
        // diameter — right for the tube, wrong for what comes out of it.
        const width = legibleWidth(calibre, MIN_TRACER_PX, camera.scale);
        const x0 = snapshot.beamStartX[i]!;
        const y0 = snapshot.beamStartY[i]!;
        const dx = snapshot.beamEndX[i]! - x0;
        const dy = snapshot.beamEndY[i]! - y0;
        const span = length(dx, dy);
        const flame = snapshot.beamPlasma[i] === 1 && span > 0 ? flameSprite(PULSE, PULSE_CORE) : null;
        const rod = flame === null && width * camera.scale >= MIN_ROD_PX && span > 0 ? sprite("rod", colour) : null;
        const [from, to] = beamHeights(snapshot, i, layers);
        fx?.soften(SHOT_HIDDEN_M);
        fx?.along(x0, y0, x0 + dx, y0 + dy, from, to);
        if (flame !== null) {
            // Hot gas rather than light: brightest at the prongs, gone at its reach,
            // and cut off where it lands, as a flame is, rather than drawn whole into
            // the shorter length.
            const reach = snapshot.beamReach[i]! > span ? snapshot.beamReach[i]! : span;
            const shown = span / reach;
            ctx.save();
            ctx.transform(dx / span, dy / span, -dy / span, dx / span, x0, y0);
            ctx.scale(-1, 1);
            ctx.drawImage(flame, flame.width * (1 - shown), 0, flame.width * shown, flame.height, -span, -width / 2, span, width);
            ctx.restore();
        } else if (rod !== null) {
            ctx.save();
            ctx.transform(dx / span, dy / span, -dy / span, dx / span, x0, y0);
            ctx.drawImage(rod, 0, -width / 2, span, width);
            ctx.restore();
        } else {
            // Too thin to be seen as round: a line.
            ctx.strokeStyle = colour;
            ctx.lineWidth = width;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x0 + dx, y0 + dy);
            ctx.stroke();
        }
        fx?.soften(0);
        fx?.flat();
        // A pulse of hot gas lights what is round it as a flame does, not as an emitter.
        if (flame !== null) continue;
        const halo = BEAM_GLOW_WIDTHS * calibre;
        if (fx !== null) lights.standAt = from;
        lights.point(
            base,
            x0,
            y0,
            legibleWidth(halo, MIN_BEAM_GLOW_PX, camera.scale) * BEAM_EMITTER_REACH,
            team(i) < 0 ? BEAM_FLASH_GLOW : markerOf(shipColours(team(i))).hull,
            alpha * BEAM_EMITTER_BRIGHTNESS * flooredFade(halo, MIN_BEAM_GLOW_PX, camera.scale),
            THICK_SHADOW_M,
        );
    }
    lights.standAt = NaN;

    // Beams are drawn last, and nothing restores the context between frames:
    // leaving the final beam's opacity set would tint the next frame's grid and
    // wells before anything else had a chance to set it.
    ctx.globalAlpha = 1;
}

/**
 * Gravity wells, as rings at the radii where their pull reaches round values.
 *
 * A well has no body to draw — it is a point mass — so what is drawn is its
 * *effect*: the distance at which it pulls at 1 m/s², and at a tenth of that.
 * Without this, ships and rounds curve for no visible reason, which reads as a
 * bug in the physics rather than the physics working.
 */
function drawWells(ctx: CanvasRenderingContext2D, snapshot: Snapshot, camera: Camera): void {
    ctx.strokeStyle = WELL;
    ctx.lineWidth = 1 / camera.scale;
    for (let i = 0; i < snapshot.wells.length; i++) {
        const well = snapshot.wells[i]!;
        for (const pull of WELL_PULLS) {
            // r where gm/r² is `pull`.
            const r = sqrt(well.gm / pull);
            ctx.beginPath();
            ctx.arc(well.x, well.y, r, 0, TAU);
            ctx.stroke();
        }
        // A cross at the centre, sized in pixels so it stays visible at any zoom.
        const arm = WELL_ARM_PX / camera.scale;
        ctx.beginPath();
        ctx.moveTo(well.x - arm, well.y);
        ctx.lineTo(well.x + arm, well.y);
        ctx.moveTo(well.x, well.y - arm);
        ctx.lineTo(well.x, well.y + arm);
        ctx.stroke();
    }
}

const bubbleGrid = new Segments();

/** The grid in the circle of the FTL probe the battle left with. */
function drawBubbleGrid(ctx: CanvasRenderingContext2D, bubble: JumpView, camera: Camera, acrossPx: number): void {
    bubbleGrid.clear();
    bubbleSegments(bubbleGrid, bubble, camera, acrossPx);
    const { data, count } = bubbleGrid;
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1 / camera.scale;
    ctx.beginPath();
    for (let k = 0; k < count * 4; k += 4) {
        ctx.moveTo(camera.x + data[k]!, camera.y + data[k + 1]!);
        ctx.lineTo(camera.x + data[k + 2]!, camera.y + data[k + 3]!);
    }
    ctx.stroke();
}

/**
 * A grid at a round spacing, chosen so the lines stay a comfortable distance
 * apart on screen however far the camera has zoomed out. Without it there is
 * nothing to judge scale or motion against — two ships closing on a black
 * field look like two ships sitting still.
 */
function drawGrid(ctx: CanvasRenderingContext2D, camera: Camera, widthPx: number, heightPx: number): void {
    const step = gridStep(camera.scale);

    const halfW = widthPx / 2 / camera.scale;
    const halfH = heightPx / 2 / camera.scale;
    const x0 = Math.floor((camera.x - halfW) / step) * step;
    const x1 = camera.x + halfW;
    const y0 = Math.floor((camera.y - halfH) / step) * step;
    const y1 = camera.y + halfH;

    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1 / camera.scale;
    ctx.beginPath();
    for (let x = x0; x <= x1; x += step) {
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
    }
    for (let y = y0; y <= y1; y += step) {
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
    }
    ctx.stroke();
}
