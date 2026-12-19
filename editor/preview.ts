import {
    aboardPose,
    addFlame,
    addTurret,
    addWarhead,
    AttackArcs,
    attackCoverage,
    bears,
    bestAttackBearings,
    designArcs,
    engineGeometry,
    holdBand,
    HULL_LAYER,
    landedIndex,
    landedLength,
    masked,
    OWN_LAYERS,
    ownLanding,
    plumeLayers,
    plumeRays,
    WEAPONS_LAYER,
    BAY_CRAFT_READY,
    math,
    Snapshot,
    weaponPlumeReach,
    type ShipDesign,
    type ShipView,
} from "../sim/index.js";
import { craftPose, hangarFigures, hangarGhost } from "./hangarShow.js";

/**
 * A blueprint as a `Snapshot` the battle renderer can draw.
 *
 * The editor draws through `render/canvas2d.ts` rather than through a renderer
 * of its own, and this is the whole of the adapter. A second renderer would
 * drift from the first exactly as a second copy of the duel would have drifted
 * from the golden one, and the drift would be invisible: the editor would go
 * on showing a ship that the battle no longer drew the same way, which
 * destroys the one thing the tool is for.
 */

/**
 * The team a design is drawn as: none of them.
 *
 * A layout on a drawing board is not on a side, and giving it one implies a
 * fight it is not in. `shipColours` falls through to its neutral palette for
 * any team it does not know.
 */
export const NO_TEAM = -1;

/** How faint a hangar's craft is drawn in front of its door (`ShipView.ghost`). */
export const GHOST = 0.4;

/**
 * Take a picture of a design at rest, with the *blueprint's* origin at the
 * world origin.
 *
 * Placing it that way — rather than putting the centre of mass at the origin,
 * as a body in flight has it — is what stops the ship sliding under the
 * cursor as it is edited. Every module carries a mass, so moving any of them
 * moves the centre of mass, and a view centred on it would shift the whole
 * layout in response to an edit to one corner of it. It also means screen
 * coordinates map to blueprint coordinates with no offset, which is the frame
 * the player is typing numbers in.
 *
 * Fills a caller-owned snapshot, like `capture` does, so redrawing on every
 * pointer move does not allocate. Its hangars' doors are shut and their berth
 * lights lit for what each sets out with; with `hangarCraft`, the craft each
 * holds is ghosted in front of its door, since its roof hides it inside.
 */
export function previewSnapshot(design: ShipDesign, out: Snapshot = new Snapshot(), hangarCraft = false): Snapshot {
    const view = out.ships[0] ?? {
        currentStructure: design,
        body: -1,
        team: NO_TEAM,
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
    };
    out.ships[0] = view;
    out.shipCount = 1;

    view.currentStructure = design;
    view.team = NO_TEAM;
    // The design expressed its modules about the centre of mass, so putting the
    // body there puts every module back at the coordinates it was written at.
    view.x = design.centreOfMassX;
    view.y = design.centreOfMassY;
    view.angle = 0;
    view.vx = 0;
    view.vy = 0;

    // Engines are cold — a design is not running — except one firing into its
    // own hull, which is lit so the picture says what it costs.
    view.throttles.length = design.engines.length;
    for (let t = 0; t < design.engines.length; t++) view.throttles[t] = 0;
    lightSelfBurning(view);
    landOnSelf(view);
    // Its attack bearings are the attack rosette's to show, not lines across the ship.
    restingTriggers(view, design, false);

    // A design has taken nothing: the editor draws the ship as it would be built,
    // not as one that has been somewhere.
    view.integrity.length = design.modules.length;
    for (let m = 0; m < design.modules.length; m++) view.integrity[m] = 1;

    out.tick = 0;
    out.time = 0;
    out.wells = [];
    out.projectileCount = 0;

    out.minX = design.centreOfMassX - design.radius;
    out.minY = design.centreOfMassY - design.radius;
    out.maxX = design.centreOfMassX + design.radius;
    out.maxY = design.centreOfMassY + design.radius;

    // The fighters it sets out with, lying on their pads.
    for (const aboard of design.aboard ?? []) {
        const pose = aboardPose(design, aboard);
        const fighter = aboard.design;
        const rider = out.ships[out.shipCount] ?? restingView(fighter);
        out.ships[out.shipCount++] = rider;
        rider.currentStructure = fighter;
        rider.team = NO_TEAM;
        rider.x = design.centreOfMassX + pose.x;
        rider.y = design.centreOfMassY + pose.y;
        rider.angle = pose.angle;
        rider.throttles.length = fighter.engines.length;
        rider.throttles.fill(0);
        rider.landed.length = 0;
        rider.integrity.length = fighter.modules.length;
        rider.integrity.fill(1);
        rider.turretDisabled.length = fighter.turrets.length;
        rider.turretDisabled.fill(false);
        restingTriggers(rider, fighter, false);
        delete rider.ghost;
    }

    hangars(view, design);
    if (hangarCraft) {
        (design.bays ?? []).forEach((order, k) => {
            const craft = order.design;
            const at = hangarGhost(design, k);
            const ghost = out.ships[at] ?? restingView(craft);
            out.ships[at] = ghost;
            out.shipCount = at + 1;
            ghost.currentStructure = craft;
            ghost.team = NO_TEAM;
            const pose = craftPose(design, order, hangarFigures(design, order).rest);
            ghost.x = design.centreOfMassX + pose.x;
            ghost.y = design.centreOfMassY + pose.y;
            ghost.angle = pose.angle;
            ghost.throttles.length = craft.engines.length;
            ghost.throttles.fill(0);
            ghost.landed.length = 0;
            ghost.integrity.length = craft.modules.length;
            ghost.integrity.fill(1);
            ghost.turretDisabled.length = craft.turrets.length;
            ghost.turretDisabled.fill(false);
            restingTriggers(ghost, craft, false);
            // Faint, as it is not part of the ship, and held by nothing.
            ghost.ghost = GHOST;
            ghost.heldField = 0;
            out.minX = Math.min(out.minX, ghost.x - craft.radius);
            out.minY = Math.min(out.minY, ghost.y - craft.radius);
            out.maxX = Math.max(out.maxX, ghost.x + craft.radius);
            out.maxY = Math.max(out.maxY, ghost.y + craft.radius);
        });
    }

    return out;
}

/** A design's hangars, doors shut and each with a berth light for every slot, lit for each craft it sets out with. */
function hangars(view: ShipView, design: ShipDesign): void {
    if (!design.modules.some((module) => module.spec.kind === "fighterBay")) {
        delete view.bayStowed;
        delete view.bayHolds;
        delete view.bayDoor;
        delete view.bayCraft;
        delete view.bayLoad;
        delete view.bayPulse;
        return;
    }
    const n = design.modules.length;
    const stowed = (view.bayStowed ??= []);
    const holds = (view.bayHolds ??= []);
    const door = (view.bayDoor ??= []);
    const load = (view.bayLoad ??= []);
    const craft = (view.bayCraft ??= []);
    (view.bayPulse ??= []).length = 0;
    stowed.length = holds.length = door.length = load.length = n;
    stowed.fill(0);
    holds.fill(0);
    door.fill(0);
    load.fill(0);
    craft.length = 0;
    for (const order of design.bays ?? []) {
        holds[order.bay] = order.holds;
        stowed[order.bay] = order.docked;
        // What it sets out with is ready to go, and its catapult with it.
        for (let k = 0; k < order.docked; k++) craft.push(order.bay, BAY_CRAFT_READY, 1, 0);
        if (order.docked > 0) load[order.bay] = 1;
    }
}

function restingView(design: ShipDesign): ShipView {
    return {
        currentStructure: design,
        body: -1,
        team: NO_TEAM,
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
    };
}

/** Light, at full throttle, every engine whose flame meets its own hull. */
export function lightSelfBurning(view: ShipView): void {
    const engines = view.currentStructure.engines;
    for (let t = 0; t < engines.length; t++) if ((engines[t]!.escaping ?? 1) < 1) view.throttles[t] = 1;
}

/**
 * Where each lit engine's flame meets its own hull, at the throttle it is shown
 * at, into the view's `landed`: what the battle renderer clips a flame at and
 * draws the burn glow from. Call again whenever the throttles shown change.
 */
export function landOnSelf(view: ShipView): void {
    const design = view.currentStructure;
    view.landed.length = landedLength(design);
    view.landed.fill(0);
    for (let t = 0; t < design.engines.length; t++) {
        const force = (view.throttles[t] ?? 0) * design.engines[t]!.maxThrust;
        if (!(force > 0)) continue;
        const engine = design.modules[design.engines[t]!.module ?? -1];
        if (engine === undefined) continue;
        const layers = plumeLayers(design, t, OWN_LAYERS);
        const rays = plumeRays(engineGeometry(engine.spec));
        for (let layer = HULL_LAYER; layer <= WEAPONS_LAYER; layer <<= 1) {
            if ((layers & layer) === 0) continue;
            for (let ray = 0; ray < rays; ray++) view.landed[landedIndex(design, t, ray, layer)] = ownLanding(design, t, ray, force);
        }
    }
}

/**
 * A design at rest's turrets and firing wedges, at its view's angle.
 *
 * Where each gun would fire, against the enemy its doctrine wants: one
 * standing still relative to it, of the size it prefers, at the furthest it is
 * worth shooting at that. The gun is taken to be aimed straight at it from its
 * rest bearing, so the wedge shows what it would be on target for. An engine
 * used as a weapon shows where it would burn at full throttle, as firing on
 * that enemy standing in it.
 */
export function restingTriggers(view: ShipView, design: ShipDesign, attackLines = true): void {
    const band = doctrineBand(design);
    view.holdMin = band.min;
    view.holdMax = band.max;
    if (attackLines) view.attackBearings = attackBearings(design).map((r) => r.bearing);
    else delete view.attackBearings;

    view.turretBearings.length = design.turrets.length;
    view.turretReady.length = design.turrets.length;
    const aim = (view.turretAim ??= []);
    const trigger = (view.turretTrigger ??= []);
    const triggerReach = (view.turretTriggerReach ??= []);
    const fouled = (view.turretFouled ??= []);
    aim.length = trigger.length = triggerReach.length = fouled.length = design.turrets.length;
    for (let t = 0; t < design.turrets.length; t++) {
        const turret = design.turrets[t]!;
        const rest = (turret.mount.restBearing ?? 0) + view.angle;
        view.turretBearings[t] = rest;
        aim[t] = rest;
        trigger[t] = triggerHalfAngle(design, t);
        triggerReach[t] = turret.reach;
        const mask = turret.mount.mask;
        fouled[t] = mask !== undefined && mask.length > 0 && masked(mask, 0);
        view.turretReady[t] = !fouled[t];
    }

    const engineReach = (view.engineTriggerReach ??= []);
    const engineFiring = (view.engineFiring ??= []);
    engineReach.length = engineFiring.length = design.engines.length;
    for (let t = 0; t < design.engines.length; t++) {
        const engine = design.engines[t]!;
        const module = design.modules[engine.module ?? -1];
        engineReach[t] =
            engine.weapon === true && module !== undefined ? weaponPlumeReach(engineGeometry(module.spec), engine.maxThrust) : 0;
        engineFiring[t] = true;
    }

    // At rest against it, so the cones are the warhead's own.
    const cones = (view.warheadCones ??= []);
    cones.length = 4 * design.warheads.length;
    for (let w = 0; w < design.warheads.length; w++) {
        const head = design.warheads[w]!;
        cones[4 * w] = view.angle + design.modules[head.module]!.angle;
        cones[4 * w + 1] = head.spread >= math.PI ? Infinity : head.spread / 2;
        cones[4 * w + 2] = head.reach;
        cones[4 * w + 3] = 0;
    }
}

/**
 * The band a design's doctrine closes to, centre to centre, against the enemy
 * its own doctrine prefers: of the size it wants, the same way a gun's wedge
 * is drawn against what that gun wants.
 */
export function doctrineBand(design: ShipDesign): { min: number; max: number } {
    const enemy = design.radius * math.sqrt(orOne(design.doctrine.targeting.preferredMass));
    return holdBand(design.doctrine.approach, design.reach, enemy);
}

/** The sectors that bring the most of a design's main guns to bear, with how many of how many. */
export function attackBearings(design: ShipDesign): { from: number; width: number; bearing: number; guns: number; total: number }[] {
    const arcs = designArcs(design, new AttackArcs());
    return bestAttackBearings(arcs, design.thrustBearing).map((r) => ({ ...r, total: arcs.total }));
}

/** What the attack rosette shows: where the most main guns bear, where any do, how many there are, and how many secondaries. */
export function attackRosette(design: ShipDesign): {
    sectors: { from: number; width: number; guns: number }[];
    coverage: { from: number; width: number; guns: number }[];
    total: number;
    secondaries: number;
} {
    const arcs = designArcs(design, new AttackArcs());
    return {
        sectors: bestAttackBearings(arcs, design.thrustBearing),
        coverage: attackCoverage(arcs),
        total: arcs.total,
        secondaries: design.turrets.filter((turret) => !turret.main).length + design.warheads.filter((head) => !head.main).length,
    };
}

/** Which of a design's guns, and main weapon engines, can fire on `bearing` (body frame), by the battle's own arcs and masks. */
export function gunsBearing(
    design: ShipDesign,
    bearing: number,
    slack = AIM_SLACK,
): { turrets: boolean[]; engines: boolean[]; warheads: boolean[] } {
    const arcs = new AttackArcs();
    const turrets = design.turrets.map((turret) => {
        arcs.clear();
        addTurret(arcs, turret.mount);
        return bears(arcs, bearing, slack);
    });
    const engines = design.engines.map(() => false);
    for (const t of design.mainWeaponEngines) {
        arcs.clear();
        addFlame(arcs, design, t);
        engines[t] = bears(arcs, bearing, slack);
    }
    const warheads = design.warheads.map((head) => {
        arcs.clear();
        addWarhead(arcs, design, head);
        return bears(arcs, bearing, slack);
    });
    return { turrets, engines, warheads };
}

/**
 * How near a bearing pointed at on the attack rosette a gun counts as on it,
 * radians: a pointer gives one exact bearing, and a gun that does not train
 * one more, which would otherwise never meet.
 */
export const AIM_SLACK = math.PI / 180;

/**
 * How far either side of its aim the `t`-th turret fires: the angular size,
 * at the furthest it is worth shooting, of the enemy its doctrine prefers.
 */
export function triggerHalfAngle(design: ShipDesign, t: number): number {
    const turret = design.turrets[t]!;
    const enemy = design.radius * math.sqrt(orOne(turret.targeting.preferredMass));
    return turret.reach > 0 ? math.atan2(enemy, turret.reach) : 0;
}

/** A preferred mass, or one where it says none. */
function orOne(preferredMass: number): number {
    return preferredMass > 0 ? preferredMass : 1;
}
