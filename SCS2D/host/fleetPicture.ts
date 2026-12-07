import {
    capture,
    compileBlueprint,
    expandFleet,
    shipFleet,
    Snapshot,
    type Blueprint,
    type Fleet,
    type Livery,
    type ShipDesign,
} from "../sim/index.js";
import { sidesOf, withSides } from "../render/teams.js";
import { draw } from "../render/canvas2d.js";
import type { Camera } from "../render/camera.js";
import { BUILDER_LIGHT } from "../render/light.js";
import { onRendererChange, viewOf, type LayerView } from "../render/layerView.js";
import { NO_TEAM } from "../editor/preview.js";
import { fleetSnapshot } from "../editor/fleetPreview.js";
import type { FleetView } from "../editor/fleetDocument.js";
import { fleetBlueprint } from "../sim/fleetHangar.js";
import type { Battle } from "../scenarios/types.js";

/**
 * A fleet drawn small, two ways, as the Evolution route and the skirmish's
 * timeline both show one: each kind of ship once, with how many there are,
 * and the whole fleet as it is arranged.
 */

/** One kind of ship in a fleet, and how many of that kind it has. */
export interface ShipKind {
    readonly name: string;
    readonly design: ShipDesign;
    readonly count: number;
    /** Its fleet's, which it is drawn in; grey where none. */
    readonly livery?: Livery;
}

/** A fleet laid out to draw, what it weighs, and what kinds of ship it is made of. */
export interface Picture {
    readonly view: Pick<FleetView, "ships" | "designs">;
    readonly mass: number;
    /** Largest first: a fleet is read by its heaviest ship before its escorts. */
    readonly kinds: readonly ShipKind[];
    readonly livery?: Livery;
}

export function pictureOf(entrant: Fleet | Blueprint): Picture {
    const fleet = "designs" in entrant ? entrant : shipFleet(entrant);
    const compiled = new Map<string, ShipDesign>();
    const ships = expandFleet(fleet);
    const designs = ships.map((ship) => {
        let design = compiled.get(ship.design);
        if (design === undefined) {
            design = compileBlueprint(fleetBlueprint(fleet, ship.design));
            compiled.set(ship.design, design);
        }
        return design;
    });
    // One entry per kind of ship, heaviest first: what a fleet is made of, which
    // is the thing a picture of the whole fleet cannot show at the size a row gives it.
    const counted = new Map<string, { design: ShipDesign; count: number }>();
    ships.forEach((ship, i) => {
        const held = counted.get(ship.design);
        if (held === undefined) counted.set(ship.design, { design: designs[i]!, count: 1 });
        else held.count += 1;
    });
    const kinds: ShipKind[] = [...counted]
        .map(([name, { design, count }]) => ({ name, design, count, ...(fleet.livery === undefined ? {} : { livery: fleet.livery }) }))
        .sort((a, b) => b.design.mass - a.design.mass || a.name.localeCompare(b.name));
    const mass = designs.reduce((sum, d) => sum + d.mass, 0);
    return { view: { ships, designs }, mass, kinds, ...(fleet.livery === undefined ? {} : { livery: fleet.livery }) };
}

/**
 * One kind of ship alone at the origin, to draw or to measure; `turned`
 * half round, as the second side of a battle sets out.
 */
export function kindSnapshot(kind: ShipKind, into: Snapshot, turned = false): Snapshot {
    return fleetSnapshot(
        {
            ships: [{ design: kind.name, x: 0, y: 0, angle: turned ? Math.PI : 0, path: kind.name, entry: 0, trail: [] }],
            designs: [kind.design],
        },
        into,
        teamOf(kind.livery),
    );
}

/** In its fleet's livery as the first side, or grey on nobody's. */
function teamOf(livery: Livery | undefined): number {
    return livery === undefined ? NO_TEAM : 0;
}

/** The whole fleet as it stands, to draw or to measure; `turned` half round, as for `kindSnapshot`. */
export function formationSnapshot(picture: Picture, into: Snapshot, turned = false): Snapshot {
    const team = teamOf(picture.livery);
    if (!turned) return fleetSnapshot(picture.view, into, team);
    const ships = picture.view.ships.map((ship) => ({ ...ship, x: -ship.x, y: -ship.y, angle: ship.angle + Math.PI }));
    return fleetSnapshot({ ...picture.view, ships }, into, team);
}

/**
 * Draw a snapshot centred on a canvas at a scale, pixels a metre: what `make`
 * fills a snapshot with, so it can be made again once Pixi has started.
 */
export function drawCentred(canvas: HTMLCanvasElement, make: (into: Snapshot) => Snapshot, scale: number, livery?: Livery): void {
    withSides(sidesOf([livery]), () => drawNow(canvas, make, scale, [livery]));
}

/** A battle as it is set out, before a step is run: every hull and rock in it, fitted to the canvas. */
export function drawArena(canvas: HTMLCanvasElement, battle: Battle): void {
    const make = (into: Snapshot): Snapshot => {
        const shot = capture(into, battle.world, battle.ships, battle.projectiles, battle.beams, battle.wells);
        // Framed on everything, rock and all, not only the ships still fighting.
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (let i = 0; i < shot.shipCount; i++) {
            const view = shot.ships[i]!;
            const r = view.currentStructure.radius;
            minX = Math.min(minX, view.x - r);
            minY = Math.min(minY, view.y - r);
            maxX = Math.max(maxX, view.x + r);
            maxY = Math.max(maxY, view.y + r);
        }
        if (minX <= maxX) Object.assign(shot, { minX, minY, maxX, maxY });
        return shot;
    };
    const shot = make(new Snapshot());
    const margin = 1.1;
    const scale = Math.min(canvas.width / ((shot.maxX - shot.minX) * margin || 1), canvas.height / ((shot.maxY - shot.minY) * margin || 1));
    const liveries = battle.liveries ?? [];
    withSides(sidesOf(liveries), () => drawNow(canvas, make, scale, liveries));
}

/**
 * Draw a snapshot as `drawCentred` does, but only if the renderer has started:
 * whether it drew. If not, the canvas is left blank and nothing waits on it;
 * `picturesStarted` says when to try again.
 */
export function drawCentredNow(canvas: HTMLCanvasElement, make: (into: Snapshot) => Snapshot, scale: number, livery?: Livery): boolean {
    const view = sharedView();
    if (view?.ready !== true) return false;
    return withSides(sidesOf([livery]), () => drawnWith(view, canvas, make(scratch), scale));
}

/** Once the pictures' renderer has started, or failed to. */
export function picturesStarted(): Promise<boolean> {
    return sharedView()?.started ?? Promise.resolve(false);
}

function drawNow(
    canvas: HTMLCanvasElement,
    make: (into: Snapshot) => Snapshot,
    scale: number,
    liveries: readonly (Livery | undefined)[],
): void {
    const shot = make(scratch);
    const view = sharedView();
    if (view?.ready === true && drawnWith(view, canvas, shot, scale)) {
        waiting.delete(canvas);
        return;
    }
    if (view === null) return;
    waiting.set(canvas, { make, scale, liveries });
    drainOnceStarted(view);
}

/** The view `waiting` is drawn with once it starts. */
let draining: LayerView | null = null;

function drainOnceStarted(view: LayerView): void {
    if (draining === view) return;
    draining = view;
    void view.started.then((started) => {
        // Replaced by a view with another renderer, which draws them instead.
        if (draining !== view) return;
        draining = null;
        const all = [...waiting];
        waiting.clear();
        if (!started) return;
        for (const [each, drawing] of all) {
            if (each.isConnected) withSides(sidesOf(drawing.liveries), () => drawnWith(view, each, drawing.make(scratch), drawing.scale));
        }
    });
}

const scratch = new Snapshot();

/**
 * One renderer for every picture, drawn on a canvas of its own and copied out,
 * since a page may hold only about sixteen WebGL contexts.
 */
let shared: LayerView | null = null;
/** Pictures asked for while it starts, to draw once it has. */
const waiting = new Map<
    HTMLCanvasElement,
    { make: (into: Snapshot) => Snapshot; scale: number; liveries: readonly (Livery | undefined)[] }
>();

function sharedView(): LayerView | null {
    if (shared === null) {
        shared = viewOf(document.createElement("canvas"), undefined, true);
        // Made again with the new renderer the next time a picture is drawn.
        const stop = onRendererChange(() => {
            stop();
            shared?.dispose();
            shared = null;
            // Pictures still waiting on the old one are drawn with the new.
            const next = waiting.size > 0 ? sharedView() : null;
            if (next !== null) drainOnceStarted(next);
            else draining = null;
        });
    }
    return shared.failed ? null : shared;
}

function eyeOn(shot: Snapshot, scale: number): Camera {
    return { x: (shot.minX + shot.maxX) / 2, y: (shot.minY + shot.maxY) / 2, scale };
}

function drawnWith(view: LayerView, canvas: HTMLCanvasElement, shot: Snapshot, scale: number): boolean {
    const ctx = canvas.getContext("2d");
    if (ctx === null) return true;
    const { width, height } = canvas;
    const eye = eyeOn(shot, scale);
    const pixi = view.begin(shot, eye, width, height, BUILDER_LIGHT);
    if (pixi === null) return false;
    draw(
        pixi as unknown as CanvasRenderingContext2D,
        shot,
        eye,
        width,
        height,
        undefined,
        "none",
        false,
        -1,
        [],
        null,
        true,
        BUILDER_LIGHT,
    );
    view.end();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    // Copied straight after rendering, while the drawing buffer still holds the frame.
    ctx.drawImage(view.canvas, 0, 0);
    return true;
}
