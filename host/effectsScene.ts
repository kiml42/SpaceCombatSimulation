import {
    CLAW_TUBE_CUT_TIME,
    CLAW_TUBE_REACH_TIME,
    compileBlueprint,
    copyDebris,
    engineGeometry,
    IMPACT_BEAM,
    IMPACT_BURST,
    IMPACT_COLLISION,
    IMPACT_EXIT,
    IMPACT_MUZZLE,
    IMPACT_ROUND,
    landedIndex,
    SEAL_REACH,
    SEAL_SPEED,
    landedLength,
    casingMass,
    nozzleReach,
    OWN_LAYERS,
    parseBlueprint,
    plumeLayers,
    Rng,
    Snapshot,
    HULL_LAYER,
    TubeFlow,
    WEAPONS_LAYER,
    type ShipDesign,
    type ShipView,
} from "../sim/index.js";
import { FILL_EVERY, FILL_KEPT, leakRate, PATCH_SPEED } from "../sim/fuel.js";
import { DECK_HEIGHT, DEFAULT_BURST_SPEED, DEFAULT_FRAGMENTS, EXPLOSIVE_YIELD } from "../sim/modules.js";
import { CORVETTE, DINKY, TORCH, KKV, Y_WING } from "../scenarios/blueprints.js";
import { makeBattle } from "../scenarios/battle.js";
import { CLOUD_LIFE, Debris } from "../sim/debris.js";
import { barrelLines } from "../render/barrels.js";
import { burstLifetime, Flashes, flashRadius } from "../render/flashes.js";
import { holeClosedAt, holeWidth, vapourLength, type Hole } from "../render/vapour.js";

/**
 * Small scenes of the battle's effects, for looking at them on their own: each
 * fills a snapshot and its flashes for a moment `t` into a loop, so the same
 * moment is the same picture, and can be scrubbed to and stepped through.
 *
 * Drawn by the battle's own renderer, so it shows the effects as they are
 * now, not a copy of them. Nothing is simulated: hulls stand still, rounds
 * fly straight, and each flash goes off at a set moment of the loop.
 */

export interface EffectsScene {
    readonly name: string;
    /** What it shows, and what to look for. */
    readonly about: string;
    /** Seconds before it starts again. */
    readonly loop: number;
    /** Fill `snapshot` and `flashes` for `t` seconds into the loop. */
    build(t: number, snapshot: Snapshot, flashes: Flashes): void;
}

/** A step of the battle, which a flash or a streak is exposed for, and what `,` and `.` step by. */
export const STEP = 1 / 60;

const designs = new Map<string, ShipDesign>();
/** A design compiled once and kept. */
function kept(name: string, make: () => ShipDesign): ShipDesign {
    let design = designs.get(name);
    if (design === undefined) {
        design = make();
        designs.set(name, design);
    }
    return design;
}
const corvetteDesign = (): ShipDesign => kept("corvette", () => compileBlueprint(CORVETTE));
const torchDesign = (): ShipDesign => kept("torch", () => compileBlueprint(TORCH));
const torpedoDesign = (): ShipDesign => kept("torpedo", () => compileBlueprint(KKV));
const yWingDesign = (): ShipDesign => kept("y-wing", () => compileBlueprint(Y_WING));
const dinkyDesign = (): ShipDesign => kept("dinky", () => compileBlueprint(DINKY));

/** How long the Fighter over hull scene's deck is, metres, and how wide its thin hull and the thick block along its side. */
const OVERFLOWN_LENGTH = 120;
const OVERFLOWN_THIN = 40;
const OVERFLOWN_THICK = 20;
/** How far the fighter flies from the thick block's edge, over the thin hull, metres: its upper plume a couple of metres from it. */
const OVERFLOWN_OFF = 7.5;
/** How far behind the Y-Wing its wingman flies, between its plumes, metres. */
const OVERFLOWN_WINGMAN = 28;

/** A wide thin deck with a thick block standing along one side of it, and a core under it to make it a ship. */
const overflownDesign = (): ShipDesign =>
    built("overflown deck", [
        { id: 1, kind: "structure", x: 0, y: 0, length: OVERFLOWN_LENGTH, width: OVERFLOWN_THIN },
        {
            id: 2,
            kind: "structure",
            x: 0,
            y: (OVERFLOWN_THIN + OVERFLOWN_THICK) / 2,
            length: OVERFLOWN_LENGTH,
            width: OVERFLOWN_THICK,
            thick: true,
        },
        { id: 3, kind: "core", x: -OVERFLOWN_LENGTH / 2 - 1.5, y: 0, length: 3, width: 3 },
    ]);

/** A blueprint of these modules, compiled and kept under `name`. */
function built(name: string, modules: Record<string, unknown>[]): ShipDesign {
    return kept(name, () => compileBlueprint(parseBlueprint({ formatVersion: 2, name, modules })));
}

/**
 * A slab of hull plate with a core under it to make it a ship: thin, in the
 * hull layer alone, or thick, standing up through the weapons layer too,
 * where a fighter flies.
 */
const slabDesign = (length: number, thick = false): ShipDesign => {
    // Thick plate stands no deeper than it is across, so past a deck only if it is wider than one.
    const across = thick ? DECK_HEIGHT + 1 : DECK_HEIGHT;
    return built(`slab ${length}${thick ? " thick" : ""}`, [
        { id: 1, kind: "structure", x: 0, y: 0, length, width: across, thick },
        { id: 2, kind: "core", x: 0, y: -across / 2 - 1, length: 2, width: 2 },
    ]);
};

/** How long the Debris scene's slab is, metres. */
const DEBRIS_SLAB = 60;
/** Where the Debris scene's piece breaks up, above the slab's face, and how fast it is falling towards it. */
const DEBRIS_ABOVE = 20;
const DEBRIS_FALL = 25;
/** Half the side of the square piece that breaks up, metres, and the fuel it had in it, kg. */
const DEBRIS_HALF = 1;
const DEBRIS_FUEL = 400;

let debrisWorld: ReturnType<typeof makeBattle> | null = null;
const debrisScene = new Debris();

/**
 * The Debris scene's bits at `t`: a piece broken up `DEBRIS_ABOVE` over a slab
 * of hull at the loop's start, flown on from there in a battle holding only the
 * slab, so they bounce off it as they would in a fight. Replayed from the start
 * each time, as everything here is a function of `t`.
 */
function debrisAt(t: number, snapshot: Snapshot): void {
    const slab = slabDesign(DEBRIS_SLAB);
    if (debrisWorld === null) {
        debrisWorld = makeBattle({ seed: 1, pilots: false }, (ships, world) => {
            ships.spawn(world, { design: slab, x: slab.centreOfMassX, y: slab.centreOfMassY, angle: 0, team: 0 });
        });
        debrisWorld.grid.rebuild(debrisWorld.world.bodies);
    }
    const { world, grid, ships } = debrisWorld;
    debrisScene.clear();
    debrisScene.watched = true;
    const y = faceOf(slab) + DEBRIS_ABOVE;
    const h = DEBRIS_HALF;
    // Blown off a ship of the first side, so it flashes as it breaks up and some bits keep its paint.
    debrisScene.emit([h, y - h, h, y + h, -h, y + h, -h, y - h], 4, 0, -DEBRIS_FALL, 1.5, 0, y, 0, true);
    // A tank, half full: its fuel let out as it breaks up.
    debrisScene.vent(0, y, 0, -DEBRIS_FALL, DEBRIS_FUEL, 0.5, 2 * h);
    for (let at = 0; at + STEP <= t; at += STEP) debrisScene.step(STEP, world.bodies, grid, ships.hulls, []);
    copyDebris(debrisScene, snapshot);
}

/** Where a slab's face is, above its blueprint's origin. */
const faceOf = (slab: ShipDesign): number => slab.modules[0]!.spec.width / 2;

/** A long tank, and a core at one end to make it a ship. */
const tankDesign = (length: number, sealing = 0): ShipDesign =>
    built(`tank ${length} ${sealing}`, [
        { id: 1, kind: "core", x: 0, y: 0, length: 2, width: 3 },
        { id: 2, kind: "tank", x: 1 + length / 2, y: 0, length, width: 3, sealing },
    ]);

/** A tank with a thick block standing on it, 1 m along from the middle of its side. */
const shadowedTankDesign = (): ShipDesign =>
    built("shadowed tank", [
        { id: 1, kind: "core", x: 0, y: 0, length: 2, width: 3 },
        { id: 2, kind: "tank", x: 7, y: 0, length: 12, width: 3 },
        // Thick plate stands no deeper than it is across, so past a deck only if it is wider than one.
        { id: 3, kind: "structure", x: 10, y: 3.5, length: 4, width: 4, thick: true },
    ]);

/** How wide each beam's emitter is, and how long: lenses of 10 cm to 80 cm. */
const BEAM_MOUNTS = [
    [1, 1],
    [2.5, 2.5],
    [5, 4.75],
    [8, 10.8],
];

/** A hull beam on a core, and where its beam leaves its lens, ahead of its centre of mass. */
function beamGun(width: number, length: number): { design: ShipDesign; lens: number; width: number; power: number } {
    const core = Math.max(1, width);
    const design = built(`beam ${width}`, [
        { id: 1, kind: "core", x: 0, y: 0, length: core, width: core },
        { id: 2, kind: "hullBeam", x: core / 2 + length / 2, y: 0, angle: 0, length, width, barrels: 1 },
    ]);
    let lens = 0;
    barrelLines({ currentStructure: design, x: 0, y: 0, angle: 0, turretBearings: [0] } as unknown as ShipView, 0, (_x0, _y0, x1) => {
        lens = x1;
    });
    const stats = design.turrets[0]!.gun;
    return { design, lens, width: stats.calibre, power: stats.beamPower };
}

/** How fast the guns' fragments leave their shells, at most, m/s: the Corvette gun's, slow enough that each burst keeps to its own row. */
const GUN_BURST_SPEED = 200;

/** Steps a shell flies before it bursts: far enough that its burst is well clear of its muzzle flash. */
export const GUN_FUSE_STEPS = 20;

/** How wide each gun's mount is, the smallest first: calibres of 2 cm to 40 cm. */
const GUN_MOUNTS = [0.2, 0.5, 1, 2, 4];

/** A gun on a core, firing shells, and what one of its rounds does. */
interface Gun {
    readonly design: ShipDesign;
    /** Its muzzle, ahead of its centre of mass. */
    readonly muzzle: number;
    readonly calibre: number;
    readonly speed: number;
    /** Its round's energy at the muzzle, and its shell's burst's. */
    readonly energy: number;
    readonly burst: number;
    readonly fragments: number;
    /** How fast its fragments leave the shell, at most. */
    readonly spread: number;
    readonly fragmentWidth: number;
}

const guns = new Map<number, Gun>();
function gun(width: number): Gun {
    let made = guns.get(width);
    if (made !== undefined) return made;
    const core = Math.max(1, width);
    const design = built(`gun ${width}`, [
        { id: 1, kind: "core", x: 0, y: 0, length: core, width: core },
        {
            id: 2,
            kind: "hullGun",
            x: core / 2 + width * 0.4,
            y: 0,
            angle: 0,
            length: width * 0.8,
            width,
            barrels: 1,
            barrelCalibres: 40,
            fuse: 0.05,
            burstSpeed: GUN_BURST_SPEED,
        },
    ]);
    const turret = design.turrets[0]!;
    const spec = design.modules[turret.module]!.spec;
    const stats = turret.gun;
    let muzzle = 0;
    barrelLines({ currentStructure: design, x: 0, y: 0, angle: 0, turretBearings: [0] } as unknown as ShipView, 0, (_x0, _y0, x1) => {
        muzzle = x1;
    });
    const casing = casingMass(spec, stats.roundMass);
    const fragments = spec.fragments ?? DEFAULT_FRAGMENTS;
    made = {
        design,
        muzzle,
        calibre: stats.calibre,
        speed: stats.muzzleSpeed,
        energy: stats.muzzleEnergy,
        burst: (stats.roundMass - casing) * EXPLOSIVE_YIELD,
        fragments,
        spread: spec.burstSpeed ?? DEFAULT_BURST_SPEED,
        // Their areas summing to the casing's share of the bore, as the sim's do.
        fragmentWidth: stats.calibre * Math.sqrt(casing / stats.roundMass / fragments),
    };
    guns.set(width, made);
    return made;
}

/** Start a picture: nothing in it, framed on the box given. */
function begin(snapshot: Snapshot, flashes: Flashes, t: number, minX: number, minY: number, maxX: number, maxY: number): void {
    snapshot.tick = Math.round(t / STEP);
    snapshot.time = t;
    snapshot.dt = STEP;
    snapshot.wells = [];
    snapshot.shipCount = 0;
    snapshot.projectileCount = 0;
    snapshot.beamCount = 0;
    snapshot.impactCount = 0;
    snapshot.debrisCount = 0;
    snapshot.cloudCount = 0;
    snapshot.minX = minX;
    snapshot.minY = minY;
    snapshot.maxX = maxX;
    snapshot.maxY = maxY;
    flashes.clear();
}

/** A hull standing still at `(x, y)`, turned `angle`, engines cold and undamaged. */
function place(snapshot: Snapshot, design: ShipDesign, x: number, y: number, angle: number): ShipView {
    const k = snapshot.shipCount++;
    const view: ShipView = (snapshot.ships[k] ??= {
        currentStructure: design,
        body: -1,
        team: 0,
        serial: 0,
        x: 0,
        y: 0,
        angle: 0,
        vx: 0,
        vy: 0,
        turretBearings: [],
        turretReady: [],
        throttles: [],
        landed: [],
        integrity: [],
        hasControl: true,
        isDerelict: false,
        isMissionKilled: false,
        turretDisabled: [],
    });
    view.currentStructure = design;
    // No body, as a preview has none, but each its own: the renderer keeps a hull's drawings by its body.
    view.body = -1 - k;
    view.team = 0;
    view.serial = k;
    view.x = x;
    view.y = y;
    view.angle = angle;
    view.vx = 0;
    view.vy = 0;
    view.throttles.length = design.engines.length;
    view.throttles.fill(0);
    view.landed.length = landedLength(design);
    view.landed.fill(0);
    view.integrity.length = design.modules.length;
    view.integrity.fill(1);
    view.turretBearings.length = design.turrets.length;
    view.turretBearings.fill(0);
    view.turretReady.length = design.turrets.length;
    view.turretReady.fill(true);
    view.turretDisabled.length = design.turrets.length;
    view.turretDisabled.fill(false);
    view.leakX = [];
    view.leakY = [];
    view.leakDirX = [];
    view.leakDirY = [];
    view.leakWidth = [];
    view.leakRate = [];
    view.leakAge = [];
    view.leakOpened = [];
    view.leakClosing = [];
    view.leakFloor = [];
    view.leakPatched = [];
    view.leakFill = [];
    view.leakModule = [];
    view.leakClosed = [];
    view.leakLastOut = [];
    delete view.leakFills;
    delete view.fuel;
    delete view.clawTube;
    delete view.clawFlow;
    return view;
}

/** A hull lying square with its blueprint's origin at the world's, so its modules are where its blueprint has them. */
function atOrigin(snapshot: Snapshot, design: ShipDesign): ShipView {
    return place(snapshot, design, design.centreOfMassX, design.centreOfMassY, 0);
}

/**
 * A flash of `kind` gone off at `at` seconds into the loop, if it is still
 * showing at `t`. One aimed `dirX, dirY` points that way, as a muzzle flash does.
 */
function flash(
    flashes: Flashes,
    t: number,
    at: number,
    x: number,
    y: number,
    energy: number,
    kind: number,
    growth = 0,
    dirX = 0,
    dirY = 0,
    vx = 0,
    normalX = 0,
    normalY = 0,
    speed = 0,
): void {
    if (t < at) return;
    const before = flashes.count;
    flashes.add(x + vx * (t - at), y, energy, kind, -1, 0, 0, vx, 0, growth, dirX, dirY, normalX, normalY, speed);
    if (flashes.count === before) return;
    flashes.age[before] = t - at;
    flashes.born[before] = at;
    // Kept for as long as what it throws off is flying, and a step on, as a battle keeps it.
    if (flashes.age[before]! - STEP >= flashes.kept[before]!) flashes.count = before;
}

/** How long the Claw tube scene's claws drink for once through, seconds, and how wide a claw and its hull are, metres. */
const TUBE_DRINKS = 4;
const TUBE_WIDE = 4;
/** When in the loop the claws take hold. */
const TUBE_GRIPS = 0.5;

/** A claw ship drawn holding a hull lying ahead of it, its tube as it is `t` seconds into the loop, carrying `flow` once it is through. */
function tubedClaw(snapshot: Snapshot, y: number, t: number, flow: TubeFlow): void {
    const grabber = built("claw tube", [
        { id: 1, kind: "core", x: 0, y: 0, length: 4, width: TUBE_WIDE },
        { id: 2, kind: "claw", x: 3, y: 0, angle: 0, length: 2, width: TUBE_WIDE, reach: TUBE_WIDE },
    ]);
    const held = built("claw tube held", [{ id: 1, kind: "core", x: 0, y: 0, length: 6, width: 8 }]);
    const ship = place(snapshot, grabber, grabber.centreOfMassX, y, 0);
    const since = t - TUBE_GRIPS;
    const through = CLAW_TUBE_REACH_TIME + CLAW_TUBE_CUT_TIME;
    const left = since - through - TUBE_DRINKS;
    // Out, held out while it drinks, and back in.
    const out = Math.max(0, left > 0 ? CLAW_TUBE_REACH_TIME - left : Math.min(through, since));
    const stage = out <= CLAW_TUBE_REACH_TIME ? out / CLAW_TUBE_REACH_TIME : 1 + (out - CLAW_TUBE_REACH_TIME) / CLAW_TUBE_CUT_TIME;
    ship.clawTube = [0, stage];
    ship.clawFlow = [TubeFlow.None, stage >= 2 ? flow : TubeFlow.None];
    // Half the arms' reach in, where a claw closes.
    place(snapshot, held, 4 + TUBE_WIDE / 2 + 3, y, 0).team = 1;
}

/** How long a leak's plume is drawn per √(kg/s), and how far it spreads by its end: `render/canvas2d.ts`'s, for laying the holes out. */
const LEAK_PLUME_LENGTH = 1.5;
const LEAK_PLUME_SPREAD = 0.3;

/** How thick the Leaks scene's tank's lining is, metres: enough to close all but its widest hole. */
const SEALING = 0.02;
/** Seconds after its holes open that the Leaks scene's tank is mended. */
const MENDED_AFTER = 4;
/** When the Leaks scene's rounds land. */
const HOLED_AT = 0.3;

/** Where the five guns' holes go along a tank's top, so their plumes stay apart, and how long a tank they need. */
function holeRow(): { xs: number[]; length: number; top: number; tallest: number } {
    const holes = GUN_MOUNTS.map(gun).map((g) => {
        const rate = leakRate((Math.PI * g.calibre * g.calibre) / 4, 1);
        const length = Math.max(g.calibre * 4, LEAK_PLUME_LENGTH * Math.sqrt(rate));
        return { length, spread: g.calibre / 2 + length * LEAK_PLUME_SPREAD + 2 };
    });
    let along = 4;
    const xs = holes.map((h, k) => {
        along += k === 0 ? h.spread : holes[k - 1]!.spread + h.spread;
        return along;
    });
    return { xs, length: Math.ceil(along + holes[4]!.spread + 4), top: 1.5, tallest: holes[4]!.length };
}

/**
 * The five guns' rounds coming in from the top left onto a full tank lying
 * `y` up, together, and each hole leaking from then on: as wide as its round,
 * or as `width` says it is `open` seconds later, and leaking nothing once that
 * is nought.
 */
function punch(
    t: number,
    snapshot: Snapshot,
    flashes: Flashes,
    design: ShipDesign,
    y: number,
    row: ReturnType<typeof holeRow>,
    sealing: number,
    mendedAfter: number,
): void {
    const ship = place(snapshot, design, design.centreOfMassX, design.centreOfMassY + y, 0);
    const top = design.modules[1]!.y + design.modules[1]!.spec.width / 2;
    const down = Math.SQRT1_2;
    GUN_MOUNTS.map(gun).forEach((g, k) => {
        const x = row.xs[k]!;
        const vx = g.speed * down;
        const vy = -g.speed * down;
        if (t < HOLED_AT) {
            const ahead = HOLED_AT - t;
            round(snapshot, x - vx * ahead, y + top - vy * ahead, vx, vy, x - vx * HOLED_AT, y + top - vy * HOLED_AT, g.calibre);
            return;
        }
        flash(flashes, t, HOLED_AT, x, y + top, g.energy, IMPACT_ROUND, 0, down, -down, 0, 0, 1);
        // Narrowing as its lining closes it, and closing all the way once patched, as the sim has it.
        const history: Hole = {
            opened: g.calibre,
            closing: SEAL_SPEED * sealing,
            floor: Math.max(0, g.calibre - SEAL_REACH * sealing),
            patched: mendedAfter,
        };
        const age = t - HOLED_AT;
        const open = holeWidth(history, age);
        ship.leakX!.push(x - design.centreOfMassX);
        ship.leakY!.push(top - design.centreOfMassY);
        ship.leakDirX!.push(0);
        ship.leakDirY!.push(1);
        ship.leakWidth!.push(open);
        ship.leakRate!.push(leakRate((Math.PI * open * open) / 4, 1));
        ship.leakAge!.push(age);
        ship.leakOpened!.push(history.opened);
        ship.leakClosing!.push(history.closing);
        ship.leakFloor!.push(history.floor);
        ship.leakPatched!.push(history.patched);
        ship.leakFill!.push(1);
        ship.leakModule!.push(1);
        const closed = holeClosedAt(history);
        ship.leakClosed!.push(closed >= 0 && age >= closed ? closed : -1);
    });
}

/** The two clouds of "Tank burst": a full 12 m tank's fuel, and a small piece's, half full. */
const BURSTS = [
    { x: -90, fuel: 44000, fill: 1, size: 12 },
    { x: 90, fuel: 400, fill: 0.5, size: 4 },
];

/** Seconds a tank holed in "Leaking dry" takes to run dry. */
const DRY_AFTER = 5;

/** How full that tank is `age` seconds after it is holed: through a hole that stays open, it empties as `(1 - age / DRY_AFTER)²`. */
function drained(age: number): number {
    const left = Math.max(0, 1 - age / DRY_AFTER);
    return left * left;
}

/** That tank's `Leak.fills`, `age` seconds after it is holed, as the sim would have noted them. */
function drainedFills(age: number): number[] {
    const fills = new Array<number>(FILL_KEPT).fill(1);
    const latest = Math.floor(age / FILL_EVERY);
    for (let n = Math.max(0, latest - FILL_KEPT + 1); n <= latest; n++) fills[n % FILL_KEPT] = drained(Math.min((n + 1) * FILL_EVERY, age));
    return fills;
}

/** Seconds a turn takes that tank once its jet has spun it up and it has run dry. */
const DRY_TURN = 6;

/**
 * How far that tank has turned `age` seconds after it is holed, from still.
 * Its jet's push goes as how full it is, so it spins up as `∫ drained`, to a
 * turn every `DRY_TURN` once dry, and turns on at that.
 */
function spunBy(age: number): number {
    const spin = (2 * Math.PI) / DRY_TURN;
    const T = DRY_AFTER;
    const a = Math.min(age, T);
    // ω = spin · (1 - (1 - a/T)³), and its integral.
    const turned = spin * (a - (T / 4) * (1 - (1 - a / T) ** 4));
    return turned + spin * Math.max(0, age - T);
}

/** How far apart the two tanks of "Leaking dry" are, centre to centre, metres. */
const DRY_APART = 60;

/**
 * A tank leaking from one hole, near the far end of its side, `t` seconds after
 * it opened, as full as `fill` and spun up by its jet; nothing left once
 * `fill` is nought, and nothing more out once its hole has shut.
 */
function leakingTank(
    snapshot: Snapshot,
    design: ShipDesign,
    x: number,
    t: number,
    hole: Hole,
    fill: number,
    fills: number[] | undefined,
    lastOut: number,
): void {
    const tank = design.modules[1]!;
    // Pushed back against its jet, out of the side near the far end: turned the other way.
    const ship = place(snapshot, design, x, 0, -spunBy(t));
    ship.fuel = design.modules.map((_, m) => (m === 1 ? fill : 1));
    const width = holeWidth(hole, t);
    ship.leakX!.push(tank.x + tank.spec.length / 2 - 1);
    ship.leakY!.push(tank.y + tank.spec.width / 2);
    ship.leakDirX!.push(0);
    ship.leakDirY!.push(1);
    ship.leakWidth!.push(width);
    ship.leakRate!.push(leakRate((Math.PI * width * width) / 4, fill));
    ship.leakAge!.push(t);
    ship.leakOpened!.push(hole.opened);
    ship.leakClosing!.push(hole.closing);
    ship.leakFloor!.push(hole.floor);
    ship.leakPatched!.push(hole.patched);
    ship.leakFill!.push(fill);
    if (fills !== undefined) ship.leakFills = fills;
    ship.leakModule!.push(1);
    const closed = holeClosedAt(hole);
    ship.leakClosed!.push(closed >= 0 && t >= closed ? closed : -1);
    ship.leakLastOut!.push(lastOut);
}

/** How fast each torpedo meets the slab, m/s. */
const COLLISION_SPEEDS = [10, 30, 100, 300, 1000];

/** How far a design reaches ahead of its centre of mass, where its modules lie square. */
function aheadOf(design: ShipDesign): number {
    let ahead = 0;
    for (const m of design.modules) {
        const across = Math.abs(Math.sin(m.angle)) > 0.5;
        ahead = Math.max(ahead, m.x + (across ? m.spec.width : m.spec.length) / 2);
    }
    return ahead;
}

/** A round in flight, `width` across, at `(x, y)` going `(vx, vy)`, fired or burst from `(fromX, fromY)`. */
function round(snapshot: Snapshot, x: number, y: number, vx: number, vy: number, fromX: number, fromY: number, width: number): void {
    const i = snapshot.projectileCount++;
    snapshot.projectileX[i] = x;
    snapshot.projectileY[i] = y;
    snapshot.projectileStartX[i] = fromX;
    snapshot.projectileStartY[i] = fromY;
    snapshot.projectileVx[i] = vx;
    snapshot.projectileVy[i] = vy;
    snapshot.projectileWidth[i] = width;
    snapshot.projectileInside[i] = 0;
    snapshot.projectileTeam[i] = 0;
    snapshot.projectileWreckage[i] = 0;
    snapshot.projectileFade[i] = 1;
}

/** A beam's flashes where it lands: one a step for as long as it is burning. */
function beamFlashes(flashes: Flashes, t: number, x: number, y: number, power: number): void {
    for (let at = Math.floor(t / STEP) * STEP; at > t - 0.2; at -= STEP) flash(flashes, t, at, x, y, power * STEP, IMPACT_BEAM);
}

/** Room for `n` beams and `n` rounds, kept once made. */
function room(snapshot: Snapshot, n: number): void {
    if (snapshot.beamStartX.length < n) {
        snapshot.beamStartX = new Float64Array(n);
        snapshot.beamStartY = new Float64Array(n);
        snapshot.beamEndX = new Float64Array(n);
        snapshot.beamEndY = new Float64Array(n);
        snapshot.beamWidth = new Float64Array(n);
        snapshot.beamPower = new Float64Array(n);
        snapshot.beamTeam = new Int16Array(n);
    }
    if (snapshot.projectileX.length < n) {
        snapshot.projectileX = new Float64Array(n);
        snapshot.projectileY = new Float64Array(n);
        snapshot.projectileStartX = new Float64Array(n);
        snapshot.projectileStartY = new Float64Array(n);
        snapshot.projectileVx = new Float64Array(n);
        snapshot.projectileVy = new Float64Array(n);
        snapshot.projectileWidth = new Float64Array(n);
        snapshot.projectileInside = new Uint8Array(n);
        snapshot.projectileTeam = new Int16Array(n);
        snapshot.projectileWreckage = new Uint8Array(n);
        snapshot.projectileFade = new Float64Array(n);
    }
}

/**
 * Where along a row to put flashes of these energies, centred on 0, so that
 * none overlaps the next: each `reach` of its radius plus `extra` metres out.
 */
function spaced(energies: readonly number[], reach: number, extra: number): number[] {
    const half = energies.map((energy) => flashRadius(energy) * reach + extra);
    const xs: number[] = [];
    let x = 0;
    half.forEach((h, k) => {
        x += k === 0 ? 0 : half[k - 1]! + h;
        xs.push(x);
    });
    const middle = (xs[0]! - half[0]! + xs[xs.length - 1]! + half[half.length - 1]!) / 2;
    return xs.map((each) => each - middle);
}

/** Half the span of a row `spaced` lays out. */
function spanOf(energies: readonly number[], reach: number, extra: number): number {
    return energies.reduce((sum, energy) => sum + flashRadius(energy) * reach + extra, 0);
}

export const EFFECTS_SCENES: readonly EffectsScene[] = [
    {
        name: "Hits",
        about: "Rounds from the five guns of the Guns scene, 2 cm to 40 cm, coming in from the top left onto a slab of hull and out of its underside: the flashes where each goes in and comes out, and the sparks thrown back off the face and on out of the far side.",
        loop: 1,
        build(t, snapshot, flashes) {
            const each = GUN_MOUNTS.map(gun);
            const energies = each.map((g) => g.energy);
            const half = spanOf(energies, 2.2, 2);
            const slab = slabDesign(Math.ceil(2 * half + 20));
            const top = faceOf(slab);
            begin(snapshot, flashes, t, -half - 15, -10, half + 15, 45);
            // The slab's face at y = top.
            atOrigin(snapshot, slab);
            room(snapshot, each.length);
            const hit = 0.3;
            const down = Math.SQRT1_2;
            spaced(energies, 2.2, 2).forEach((x, k) => {
                const g = each[k]!;
                const vx = g.speed * down;
                const vy = -g.speed * down;
                // In from the top left until it lands, so which way it was going shows.
                if (t < hit) round(snapshot, x - vx * (hit - t), top - vy * (hit - t), vx, vy, x - vx * hit, top - vy * hit, g.calibre);
                // In at the top, and out of the underside a moment on, the way it was going.
                flash(flashes, t, hit, x, top, g.energy, IMPACT_ROUND, 0, down, -down, 0, 0, 1);
                const through = (2 * top) / (g.speed * down);
                flash(flashes, t, hit + through, x + 2 * top, -top, g.energy / 2, IMPACT_EXIT, 0, down, -down, 0, 0, -1);
            });
        },
    },
    {
        name: "Collisions",
        about: "Torpedoes flying nose first onto a thick slab of hull, standing up into the layer they fly in, at 10, 30, 100, 300 and 1000 m/s: each stopping where it meets the slab, its whole energy flashing there and breaking off bits of metal that fly out along the slab's face at up to six-tenths of how fast it hit.",
        loop: 1,
        build(t, snapshot, flashes) {
            const torpedo = torpedoDesign();
            const energies = COLLISION_SPEEDS.map((speed) => 0.5 * torpedo.mass * speed * speed);
            const half = spanOf(energies, 2.2, 2);
            const slab = slabDesign(Math.ceil(2 * half + 20), true);
            const top = faceOf(slab);
            begin(snapshot, flashes, t, -half - 10, -10, half + 10, 40);
            atOrigin(snapshot, slab);
            const hit = 0.4;
            const nose = aheadOf(torpedo);
            spaced(energies, 2.2, 2).forEach((x, k) => {
                const speed = COLLISION_SPEEDS[k]!;
                // Nose down, coming straight in, and stopped dead where it meets the slab.
                const ship = place(snapshot, torpedo, x, top + nose + speed * Math.max(0, hit - t), -Math.PI / 2);
                if (t < hit) {
                    ship.vy = -speed;
                    ship.throttles.fill(1);
                }
                flash(flashes, t, hit, x, top, energies[k]!, IMPACT_COLLISION, 0, 0, 0, 0, 0, 1, speed);
            });
        },
    },
    {
        name: "Guns",
        about: "Five guns, 2 cm to 40 cm, each firing a shell that bursts twenty steps later, about 230 m on, into fragments: the muzzle flash, the round in flight, the burst and its fragments.",
        loop: 1,
        build(t, snapshot, flashes) {
            const fire = 0.1;
            const burst = fire + GUN_FUSE_STEPS * STEP;
            const each = GUN_MOUNTS.map(gun);
            // Each row as tall as its burst's glow gets before it goes out, the smallest at the top.
            const reach = each.map((g) => Math.max(g.design.radius, flashRadius(g.burst) * 2.2 + g.spread * burstLifetime(g.burst)) + 4);
            const ys: number[] = [];
            let y = 0;
            reach.forEach((r, k) => {
                y -= k === 0 ? 0 : reach[k - 1]! + r;
                ys.push(y);
            });
            const far = Math.max(...each.map((g) => g.speed)) * (burst - fire);
            begin(snapshot, flashes, t, -2 * each[4]!.design.radius, y - reach[4]!, far + reach[4]!, reach[0]!);
            room(
                snapshot,
                each.reduce((sum, g) => sum + g.fragments + 1, 0),
            );
            each.forEach((g, k) => {
                const row = ys[k]!;
                const ship = place(snapshot, g.design, -g.muzzle, row, 0);
                ship.turretBearings[0] = 0;
                flash(flashes, t, fire, 0, row, g.energy, IMPACT_MUZZLE, 0, 1, 0);
                const at = g.speed * (burst - fire);
                if (t >= fire && t < burst) round(snapshot, g.speed * (t - fire), row, g.speed, 0, 0, row, g.calibre);
                flash(flashes, t, burst, at, row, g.burst, IMPACT_BURST, g.spread, 0, 0, g.speed);
                if (t < burst) return;
                // Spread over a disc in twins, as the sim bursts a shell, from a seed of the row's own.
                const rng = new Rng(k + 1);
                const since = t - burst;
                for (let f = 0; f + 1 < g.fragments; f += 2) {
                    const angle = rng.nextFloat() * 2 * Math.PI;
                    const speed = g.spread * Math.sqrt(rng.nextFloat());
                    for (const side of [1, -1]) {
                        const vx = g.speed + side * Math.cos(angle) * speed;
                        const vy = side * Math.sin(angle) * speed;
                        round(snapshot, at + vx * since, row + vy * since, vx, vy, at, row, g.fragmentWidth);
                    }
                }
            });
        },
    },
    {
        name: "Beams",
        about: "Four hull beams, their lenses 10 cm to 80 cm and 1.6 MW to 100 MW, burning into a slab of hull 60 m off: the glow at each lens, along each beam and where it lands.",
        loop: 1,
        build(t, snapshot, flashes) {
            const each = BEAM_MOUNTS.map(([width, length]) => beamGun(width!, length!));
            const range = 60;
            const reach = each.map((b) => b.design.radius + 3);
            const ys: number[] = [];
            let y = 0;
            reach.forEach((r, k) => {
                y -= k === 0 ? 0 : reach[k - 1]! + r;
                ys.push(y);
            });
            begin(snapshot, flashes, t, -2 * each[3]!.design.radius, y - reach[3]!, range + 10, reach[0]!);
            const slab = slabDesign(Math.ceil(reach[0]! - y + reach[3]!));
            // Upright, its face towards the beams and level with them, its core behind it.
            place(
                snapshot,
                slab,
                range + faceOf(slab) - slab.centreOfMassY,
                (reach[0]! + y - reach[3]!) / 2 + slab.centreOfMassX,
                Math.PI / 2,
            );
            room(snapshot, each.length);
            each.forEach((b, k) => {
                const row = ys[k]!;
                place(snapshot, b.design, -b.lens, row, 0);
                const i = snapshot.beamCount++;
                snapshot.beamStartX[i] = 0;
                snapshot.beamStartY[i] = row;
                snapshot.beamEndX[i] = range;
                snapshot.beamEndY[i] = row;
                snapshot.beamWidth[i] = b.width;
                snapshot.beamPower[i] = b.power;
                snapshot.beamTeam[i] = 0;
                beamFlashes(flashes, t, range, row, b.power);
            });
        },
    },
    {
        name: "Engines",
        about: "A corvette with every engine at full, its main engine pumped, and above it a torpedo, whose small engines are pressure-fed: each plume, and the glow round its nozzle.",
        loop: 1,
        build(t, snapshot, flashes) {
            begin(snapshot, flashes, t, -70, -40, 30, 50);
            place(snapshot, corvetteDesign(), 0, 0, 0).throttles.fill(1);
            place(snapshot, torpedoDesign(), 0, 35, 0).throttles.fill(1);
        },
    },
    {
        name: "Fighter over hull",
        about: `A Y-Wing, its main engines cold, opened up over two seconds, held at full and cut at once, flying the length of a capital ship's thin hull beside a thick block standing along its side, its upper plume a couple of metres from the block. A Dinky flies in formation behind it, between its plumes, its own engines cold. The plumes are a fighter's height above the deck, so they shine down on the hull under them, and only graze the Dinky level with them; the block's top, nearer their height, they strike a little more glancingly. Best seen under the eclipse light, lit by nothing else.`,
        loop: 8,
        build(t, snapshot, flashes) {
            const half = OVERFLOWN_LENGTH / 2;
            begin(snapshot, flashes, t, -half - 3, -OVERFLOWN_THIN / 2 - 3, half + 3, OVERFLOWN_THIN / 2 + OVERFLOWN_THICK + 3);
            // Laid out from its blueprint's origin, which is not its centre of mass.
            const deck = overflownDesign();
            place(snapshot, deck, deck.centreOfMassX, deck.centreOfMassY, 0);
            // From one end to the other, over the thin hull beside the block.
            const fighter = place(
                snapshot,
                yWingDesign(),
                -half + 20 + ((OVERFLOWN_LENGTH - 20) * t) / 8,
                OVERFLOWN_THIN / 2 - OVERFLOWN_OFF,
                0,
            );
            // And a Dinky in formation behind it, between its plumes, its own engines cold: level with them, so barely lit by them.
            place(snapshot, dinkyDesign(), fighter.x - OVERFLOWN_WINGMAN, fighter.y, 0);
            // Only those driving it along, so no plume reaches out over the block: cold, opened
            // up over two seconds, held, and cut at once, to show what they light and what not.
            const throttle = t < 1 ? 0 : t < 3 ? (t - 1) / 2 : t < 6 ? 1 : 0;
            const yWing = fighter.currentStructure;
            yWing.engines.forEach((engine, k) => {
                const angle = yWing.modules[engine.module!]!.angle;
                fighter.throttles[k] = Math.abs(Math.cos(angle) - 1) < 0.01 ? throttle : 0;
            });
        },
    },
    {
        name: "Burns",
        about: "A torch's main flame landing on a corvette's flank: the burn glow spread along the hull where it lands.",
        loop: 1,
        build(t, snapshot, flashes) {
            const design = torchDesign();
            const engine = 0;
            const module = design.modules[design.engines[engine]!.module!]!;
            const reach = nozzleReach(engineGeometry(module.spec), design.engines[engine]!.maxThrust);
            // Where the flame lands, ahead of its nozzle.
            const landsAt = 30;
            const tail = module.x - module.spec.length / 2;
            begin(snapshot, flashes, t, tail - landsAt - 25, -30, module.x + module.spec.length / 2 + 5, 30);
            const ship = place(snapshot, design, 0, 0, 0);
            ship.throttles[engine] = 1;
            const layers = plumeLayers(design, engine, OWN_LAYERS);
            for (let layer = HULL_LAYER; layer <= WEAPONS_LAYER; layer <<= 1) {
                if ((layers & layer) === 0) continue;
                // A side ray reaches a third as far as the core.
                for (let ray = 0; ray < 3; ray++) {
                    ship.landed[landedIndex(design, engine, ray, layer)] = 1 - landsAt / (ray === 1 ? reach : reach / 3);
                }
            }
            place(snapshot, corvetteDesign(), tail - landsAt - 3, 0, Math.PI / 2);
        },
    },
    {
        name: "Claw tube",
        about: `Two claws ${TUBE_WIDE} m wide holding hulls. The tube down the middle of each goes out to what it holds in ${CLAW_TUBE_REACH_TIME} s and cuts through in ${CLAW_TUBE_CUT_TIME} s more, throwing sparks; only then does fuel come, seen going down the tube into the claw. The upper one drinks from a tank; the lower melts the ice out of rock, its tip staying hot. After ${TUBE_DRINKS} s both have done, and the tubes go back in.`,
        loop: TUBE_GRIPS + 2 * CLAW_TUBE_REACH_TIME + CLAW_TUBE_CUT_TIME + TUBE_DRINKS + 0.5,
        build(t, snapshot, flashes) {
            begin(snapshot, flashes, t, -3, -11, 13, 11);
            tubedClaw(snapshot, 5, t, TubeFlow.Fuel);
            tubedClaw(snapshot, -5, t, TubeFlow.Ice);
        },
    },
    {
        name: "Leaks",
        about: `Rounds from the five guns of the Guns scene punching holes together in a full tank, each hole its round's calibre. Each leak grows out of its hole at the 49 m/s its fuel leaves, 4 kg/s to 1.5 t/s at first. The tank's 20 mm self-sealing lining closes each hole at ${SEAL_SPEED * SEALING * 1000} mm/s but no wider than ${SEAL_REACH * SEALING * 100} cm: the small ones shut, the 40 cm narrows to 20 cm and stays open. ${MENDED_AFTER} s on, a repair robot mends the tank, patching what is left closed at ${PATCH_SPEED * 1000} mm/s. Each hole is drawn as wide as it is open, in a patch of scratched plate that stays once the lining has sealed it and fades once it is patched.`,
        loop: 7,
        build(t, snapshot, flashes) {
            const row = holeRow();
            begin(snapshot, flashes, t, -10, -10, row.length + 10, row.top + row.tallest + 10);
            room(snapshot, GUN_MOUNTS.length);
            // The lining swells into the hole as far as it reaches, and a patch closes what it leaves.
            punch(t, snapshot, flashes, tankDesign(row.length, SEALING), 0, row, SEALING, MENDED_AFTER);
        },
    },
    {
        name: "Leaking while turning",
        about: "A tank holed 20 cm wide, leaking 390 kg/s and turning once every eight seconds. Each puff sets out from where the hole was when it left, so the vapour trails in a curl behind the turn; scrubbed to straight away, before any frames have been drawn, it turns stiffly with the tank until it has some history to go on.",
        loop: 8,
        build(t, snapshot, flashes) {
            const width = 0.2;
            const design = tankDesign(12);
            const tank = design.modules[1]!;
            const reach = vapourLength(width, leakRate((Math.PI * width * width) / 4, 1));
            begin(snapshot, flashes, t, -reach - 10, -reach - 10, reach + 10, reach + 10);
            const ship = place(snapshot, design, 0, 0, (2 * Math.PI * t) / 8);
            ship.leakX!.push(tank.x);
            ship.leakY!.push(tank.y + tank.spec.width / 2);
            ship.leakDirX!.push(0);
            ship.leakDirY!.push(1);
            ship.leakWidth!.push(width);
            ship.leakRate!.push(leakRate((Math.PI * width * width) / 4, 1));
            // Open long enough before the loop starts for its vapour to have reached its end.
            ship.leakAge!.push(t + 10);
            ship.leakOpened!.push(width);
            ship.leakClosing!.push(0);
            ship.leakFloor!.push(width);
            ship.leakPatched!.push(-1);
            ship.leakFill!.push(1);
        },
    },
    {
        name: "Leaking dry",
        about: `Two tanks, each holed 20 cm wide near one end of its side, leaking 390 kg/s at first. The left one has no lining: the hole stays open and the tank empties through it, slower and slower as it does, dry ${DRY_AFTER} s on, faster than a tank that big would, to be seen. Fuel leaves a fuller tank faster, so each puff goes as far as the tank was full when it left, and the vapour thins as the push behind it falls off. The right one's lining pinches the hole shut over the same ${DRY_AFTER} s, its tank barely drained: what leaves goes as fast to the end, but less of it, the jet narrowing and shortening and thinning out as it closes. Each tank's jet spins it up from still, less as its push falls off, to a turn every ${DRY_TURN} s, at which it turns on once the push stops: faster than a jet that size would spin a tank that heavy, again to be seen. Once nothing more leaves, what is out drifts off.`,
        loop: 10,
        build(t, snapshot, flashes) {
            const width = 0.2;
            const design = tankDesign(12);
            const reach = vapourLength(width, leakRate((Math.PI * width * width) / 4, 1));
            const apart = DRY_APART / 2;
            begin(snapshot, flashes, t, -apart - reach - 10, -reach - 10, apart + reach + 10, reach + 10);
            // Run dry, through a hole that stays as it opened.
            const dry = drained(t);
            leakingTank(
                snapshot,
                design,
                -apart,
                t,
                { opened: width, closing: 0, floor: width, patched: -1 },
                dry,
                drainedFills(t),
                Math.min(t, DRY_AFTER),
            );
            // Pinched shut by its lining, still all but full.
            const pinched: Hole = { opened: width, closing: width / DRY_AFTER, floor: 0, patched: -1 };
            // What it lets out, narrowing as the hole's area does, `∫(1 - t/T)²`, of what it holds.
            const out = (leakRate((Math.PI * width * width) / 4, 1) * DRY_AFTER) / 3;
            const full = 1 - (out / design.modules[1]!.stats.fuel) * (1 - (1 - Math.min(t, DRY_AFTER) / DRY_AFTER) ** 3);
            leakingTank(snapshot, design, apart, t, pinched, full, undefined, Math.min(t, DRY_AFTER));
        },
    },
    {
        name: "Leaking in shadow",
        about: "A tank holed 20 cm wide beside a thick block standing on it, turning once every sixteen seconds. Where the block's shadow falls across the vapour, the vapour there is seen in only the light's ambient share, as the hull in the shadow is; as the tank turns, the shadow sweeps across the stream and off it again.",
        loop: 16,
        build(t, snapshot, flashes) {
            const width = 0.2;
            const design = shadowedTankDesign();
            const tank = design.modules[1]!;
            const reach = vapourLength(width, leakRate((Math.PI * width * width) / 4, 1));
            begin(snapshot, flashes, t, -reach - 10, -reach - 10, reach + 10, reach + 10);
            const ship = place(snapshot, design, 0, 0, (2 * Math.PI * t) / 16);
            // Beside the block, a metre short of it.
            ship.leakX!.push(tank.x);
            ship.leakY!.push(tank.y + tank.spec.width / 2);
            ship.leakDirX!.push(0);
            ship.leakDirY!.push(1);
            ship.leakWidth!.push(width);
            ship.leakRate!.push(leakRate((Math.PI * width * width) / 4, 1));
            // Open long enough before the loop starts for its vapour to have reached its end.
            ship.leakAge!.push(t + 10);
            ship.leakOpened!.push(width);
            ship.leakClosing!.push(0);
            ship.leakFloor!.push(width);
            ship.leakPatched!.push(-1);
            ship.leakFill!.push(1);
            ship.leakModule!.push(1);
            ship.leakClosed!.push(-1);
        },
    },
    {
        name: "Tank burst",
        about: `The fuel in two tanks let out all at once as each breaks up: on the left a full tank 12 m long, ${BURSTS[0]!.fuel / 1000} t of it; on the right a piece 4 m across with ${BURSTS[1]!.fuel} kg in it, half full. Each boils off every way as fast as the pressure in its tank sends it, faster from the full one, and goes on spreading at that speed, nothing in space to slow it: thickest in the middle, thinning as the same fuel covers more, the small one soonest, and gone by ${CLOUD_LIFE} s.`,
        loop: CLOUD_LIFE + 0.5,
        build(t, snapshot, flashes) {
            begin(snapshot, flashes, t, -220, -150, 220, 150);
            for (const [k, burst] of BURSTS.entries()) {
                snapshot.cloudX[k] = burst.x;
                snapshot.cloudY[k] = 0;
                snapshot.cloudAge[k] = t;
                snapshot.cloudFuel[k] = burst.fuel;
                snapshot.cloudFill[k] = burst.fill;
                snapshot.cloudSize[k] = burst.size;
                snapshot.cloudSeed[k] = 7919 * (k + 1);
            }
            snapshot.cloudCount = BURSTS.length;
        },
    },
    {
        name: "Debris",
        about: `A piece of a fighter ${2 * DEBRIS_HALF} m across, under what is kept, blown apart ${DEBRIS_ABOVE} m over a slab of hull, flashing white-hot as it goes, some bits still in their paint, the ${DEBRIS_FUEL} kg of fuel in it boiling off every way in a puff of vapour, and falling onto it at ${DEBRIS_FALL} m/s: its bits tumble and glint, bounce off the slab and fly on, and fade out over their last seconds, half a minute to a minute on.`,
        loop: 8,
        build(t, snapshot, flashes) {
            begin(snapshot, flashes, t, -DEBRIS_SLAB / 2 - 5, -10, DEBRIS_SLAB / 2 + 5, DEBRIS_ABOVE + 15);
            atOrigin(snapshot, slabDesign(DEBRIS_SLAB));
            debrisAt(t, snapshot);
        },
    },
];
