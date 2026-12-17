import {
    blueprintProblem,
    addBills,
    billOf,
    budgetMass,
    NO_BILL,
    type Bill,
    compileDraft,
    expandBlueprint,
    exactTurn,
    expandFleet,
    fleetWarnings,
    fleetProblem,
    centreOf,
    hullsOverlap,
    isGroupUse,
    math,
    placeModules,
    stepsOf,
    type Blueprint,
    type Fleet,
    type ModuleSpec,
    type PlacedShip,
    type ShipDesign,
} from "../sim/index.js";
import { cloneFleet, entryAt, isWithin, samePath, type EntryPath } from "./fleetEdit.js";
import { differs } from "./library.js";
import { History } from "./history.js";
import { moduleAt } from "./edit.js";
import { fleetBlueprint, hangarClashes, withFleetFighters } from "../sim/fleetHangar.js";

export { centreOf };

/**
 * The fleet being worked on, what it works out to, and the way back — the
 * fleet editor's `EditorDocument`, and like it free of any canvas or panel.
 */

const { cos, max, sin, sqrt } = math;

export interface DesignLine {
    name: string;
    count: number;
    /** Of one ship, kg. */
    mass: number;
}

/** One of the designs a fleet carries, flown or not. */
export interface RosterLine {
    name: string;
    /** Ships of it at the start: placed, or docked aboard one that is. */
    start: number;
    /** How many of it the placed ships' pads, bays and slipways build: their keep, less what is docked or stowed there at the start. */
    builds: number;
}

export interface FleetView {
    /** Every ship the fleet puts on the field, groups flattened. */
    ships: readonly PlacedShip[];
    /** Compiled, per ship; null where its design will not compile. */
    designs: readonly (ShipDesign | null)[];
    /** Each ship's modules in the fleet's frame, for hit tests and overlap. */
    hulls: readonly (readonly ModuleSpec[])[];
    /** Everything wrong, listed rather than enforced. */
    problems: readonly string[];
    /** The problems that stop it flying: all of them but a design differing from the library's. */
    faults: readonly string[];
    /** Keys its file carried that nothing reads, kept and saved back (`fleetWarnings`). */
    warnings: readonly string[];
    /** Ships some problem names. */
    faulty: readonly number[];
    /** Designs whose embedded copy differs from the library's of the same name. */
    stale: readonly string[];
    mass: number;
    /** What the fleet costs: the budget evolution holds it to. */
    bill: Bill;
    lines: readonly DesignLine[];
    /** Every design the fleet carries, by name, including those nothing flies. */
    roster: readonly RosterLine[];
}

/** The library's copy of a design a fleet carries, given as it flies there, or null. What an out-of-sync warning compares with. */
export type LibraryLookup = (design: Blueprint) => Blueprint | null;

function derive(fleet: Fleet, lookup: LibraryLookup): FleetView {
    const problems: string[] = [];
    const faulty = new Set<number>();

    const expansionProblem = fleetProblem(fleet);
    if (expansionProblem !== null) {
        return {
            ships: [],
            designs: [],
            hulls: [],
            problems: [expansionProblem],
            faults: [expansionProblem],
            warnings: fleetWarnings(fleet),
            faulty: [],
            stale: [],
            mass: 0,
            bill: NO_BILL,
            lines: [],
            roster: roster(fleet, [], []),
        };
    }
    const ships = expandFleet(fleet);

    const compiled = new Map<string, { design: ShipDesign | null; modules: ModuleSpec[] }>();
    const stale: string[] = [];
    for (const [name, carried] of Object.entries(fleet.designs)) {
        // As it flies in this fleet, its pads' fighters the fleet's own.
        const blueprint = withFleetFighters(carried, fleet.designs);
        const problem = blueprintProblem(blueprint);
        if (problem !== null) problems.push(`${name} would not fly: ${problem}`);
        let design: ShipDesign | null = null;
        let modules: ModuleSpec[] = [];
        try {
            modules = expandBlueprint(blueprint);
            design = compileDraft(blueprint);
        } catch {
            // Named by `blueprintProblem` above.
        }
        compiled.set(name, { design, modules });
        const library = lookup(blueprint);
        if (library !== null && differs(blueprint, withFleetFighters(library, fleet.designs))) stale.push(name);
    }

    const designs = ships.map((ship) => compiled.get(ship.design)?.design ?? null);
    const hulls = ships.map((ship) => placeModules(compiled.get(ship.design)?.modules ?? [], ship));
    ships.forEach((ship, i) => {
        if (designs[i] === null) faulty.add(i);
        else if (blueprintProblem(fleetBlueprint(fleet, ship.design)) !== null) faulty.add(i);
    });

    for (let i = 0; i < ships.length; i++) {
        for (let k = i + 1; k < ships.length; k++) {
            const di = designs[i];
            const dk = designs[k];
            if (di == null || dk == null || !hullsOverlap(ships[i]!, di, hulls[i]!, ships[k]!, dk, hulls[k]!)) continue;
            problems.push(`${ships[i]!.path} and ${ships[k]!.path} overlap at the start`);
            faulty.add(i);
            faulty.add(k);
        }
    }
    // Nothing to fight with is as serious a problem as any.
    if (ships.length === 0) problems.push("The fleet has no ships");
    problems.push(...hangarClashes(fleet));
    const faults = [...problems];
    for (const name of stale) problems.push(`${name} differs from the library's ${name}`);

    const lines: DesignLine[] = [];
    let mass = 0;
    let bill = NO_BILL;
    ships.forEach((ship, i) => {
        const design = designs[i];
        const each = design === null || design === undefined ? 0 : budgetMass(design);
        mass += each;
        if (design !== null && design !== undefined) bill = addBills(bill, billOf(design));
        const line = lines.find((l) => l.name === ship.design);
        if (line === undefined) lines.push({ name: ship.design, count: 1, mass: each });
        else line.count++;
    });

    return {
        ships,
        designs,
        hulls,
        problems,
        faults,
        warnings: fleetWarnings(fleet),
        faulty: [...faulty].sort((a, b) => a - b),
        stale,
        mass,
        bill,
        lines,
        roster: roster(fleet, ships, designs),
    };
}

function roster(fleet: Fleet, ships: readonly PlacedShip[], designs: readonly (ShipDesign | null | undefined)[]): RosterLine[] {
    const lines = new Map<string, RosterLine>();
    for (const name of Object.keys(fleet.designs).sort((a, b) => a.localeCompare(b))) {
        lines.set(name, { name, start: 0, builds: 0 });
    }
    ships.forEach((ship, i) => {
        const line = lines.get(ship.design);
        if (line !== undefined) line.start++;
        const design = designs[i];
        if (design === null || design === undefined) return;
        for (const docked of design.aboard ?? []) {
            const fighter = lines.get(docked.design.name);
            if (fighter !== undefined) fighter.start++;
        }
        for (const order of [...(design.builds ?? []), ...(design.yards ?? [])]) {
            const built = lines.get(order.design.name);
            const docked = "pad" in order && design.aboard?.some((a) => a.pad === order.pad) ? 1 : 0;
            if (built !== undefined) built.builds += max(0, order.keep - docked);
        }
        for (const bay of design.bays ?? []) {
            const fighter = lines.get(bay.design.name);
            if (fighter === undefined) continue;
            fighter.start += bay.docked;
            fighter.builds += max(0, bay.keep - bay.docked);
        }
    });
    return [...lines.values()];
}

/** The pose of one drawn copy of an entry, and the frame it is written in. */
export interface EntryFrame {
    x: number;
    y: number;
    angle: number;
    rotation: number;
    mirrored: boolean;
}

function indicesOf(ship: PlacedShip, depth = ship.trail.length): number[] {
    return ship.trail.slice(0, depth).map((step) => step.index);
}

export class FleetDocument {
    private readonly history: History<Fleet>;
    private derived: FleetView;
    /** Picked entries, first picked first. */
    private selected: EntryPath[] = [];
    /** The drawn ship that was clicked, which decides which copy an edit is framed by. */
    private grabbed = -1;

    constructor(
        fleet: Fleet,
        private readonly lookup: LibraryLookup,
    ) {
        this.history = new History(cloneFleet(fleet));
        this.derived = derive(this.history.current, lookup);
    }

    get fleet(): Fleet {
        return this.history.current;
    }

    get view(): FleetView {
        return this.derived;
    }

    get canUndo(): boolean {
        return this.history.canUndo;
    }

    get canRedo(): boolean {
        return this.history.canRedo;
    }

    get selection(): readonly EntryPath[] {
        return this.selected;
    }

    apply(next: Fleet): void {
        this.history.apply(next);
        this.set();
    }

    amend(next: Fleet): void {
        this.history.amend(next);
        this.set();
    }

    replace(fleet: Fleet): void {
        this.history.replace(cloneFleet(fleet));
        this.selected = [];
        this.set();
    }

    undo(): boolean {
        if (!this.history.undo()) return false;
        this.set();
        return true;
    }

    redo(): boolean {
        if (!this.history.redo()) return false;
        this.set();
        return true;
    }

    /** Recompute, e.g. after the library changed under an out-of-sync check. */
    refresh(): void {
        this.set();
    }

    /** Select these entries; `grabbed` is the drawn ship that was clicked, if any. */
    select(paths: readonly EntryPath[], grabbed = -1): void {
        this.selected = paths.map((path) => [...path]);
        this.grabbed = grabbed;
    }

    toggle(path: EntryPath, grabbed = -1): void {
        const at = this.selected.findIndex((each) => samePath(each, path));
        if (at >= 0) this.selected.splice(at, 1);
        else {
            this.selected.push([...path]);
            this.grabbed = grabbed;
        }
    }

    /**
     * What clicking a drawn ship selects: the outermost group it is in, or one
     * level further in once the selection is already inside that level — the
     * ship editor's rule, so a second click steps into a group.
     */
    resolveClick(ship: number): EntryPath | null {
        const placed = this.derived.ships[ship];
        if (placed === undefined) return null;
        const chain: EntryPath[] = [];
        for (let depth = 1; depth <= placed.trail.length; depth++) chain.push(indicesOf(placed, depth));
        let depth = 0;
        chain.forEach((level, i) => {
            if (this.selected.some((path) => isWithin(path, level))) depth = i + 1;
        });
        return chain[Math.min(depth, chain.length - 1)] ?? null;
    }

    /** Whether the selection already accounts for this drawn ship. */
    covers(ship: number): boolean {
        const placed = this.derived.ships[ship];
        if (placed === undefined) return false;
        const indices = indicesOf(placed);
        return this.selected.some((path) => isWithin(indices, path));
    }

    /**
     * The drawn ship a point would pick, or -1: a hull under it, else the
     * nearest ship within `slop` metres, so a fighter too small to see can still
     * be clicked.
     */
    shipAt(x: number, y: number, slop = 0): number {
        const { ships, hulls, designs } = this.derived;
        for (let i = ships.length - 1; i >= 0; i--) {
            if (moduleAt(hulls[i]!, x, y) >= 0) return i;
        }
        let best = -1;
        let bestDistance = slop;
        ships.forEach((ship, i) => {
            const design = designs[i];
            if (design == null) return;
            const centre = centreOf(ship, design);
            const distance = sqrt((centre.x - x) ** 2 + (centre.y - y) ** 2);
            if (distance <= bestDistance) {
                best = i;
                bestDistance = distance;
            }
        });
        return best;
    }

    /** Every drawn ship an entry accounts for, in every copy of it. */
    shipsOf(path: EntryPath): number[] {
        const out: number[] = [];
        this.derived.ships.forEach((ship, i) => {
            if (isWithin(indicesOf(ship), path)) out.push(i);
        });
        return out;
    }

    /** The drawn ship that frames an edit to this entry: the one clicked if it is under it, else its first. */
    private framingShip(path: EntryPath): PlacedShip | null {
        const grabbed = this.derived.ships[this.grabbed];
        if (grabbed !== undefined && isWithin(indicesOf(grabbed), path)) return grabbed;
        const first = this.shipsOf(path)[0];
        return first === undefined ? null : this.derived.ships[first]!;
    }

    /** Where an entry stands, the middle of its row if it has one, and the frame it is written in. */
    frameOf(path: EntryPath): EntryFrame | null {
        const ship = this.framingShip(path);
        const step = ship?.trail[path.length - 1];
        if (step === undefined) return null;
        const frame = { x: step.x, y: step.y, angle: step.angle, rotation: step.rotation, mirrored: step.mirrored };
        // A row's frame is its middle, where the entry stands, whichever copy was picked.
        const entry = entryAt(this.history.current, path);
        const copies = entry?.repeat ?? 1;
        if (entry === null || copies <= 1 || entry.step === undefined) return frame;
        const flipped = isGroupUse(entry) ? step.mirrored !== (entry.mirror ?? false) : step.mirrored;
        // The copy stands at its offset from the middle, so the middle is that offset undone.
        const off = stepsOf(entry.step, step.copy - (copies - 1) / 2, flipped);
        const angle = step.angle - off.angle;
        const [c, s] = exactTurn(angle);
        return { ...frame, x: step.x - (off.x * c - off.y * s), y: step.y - (off.x * s + off.y * c), angle };
    }

    /**
     * The drawn ships of an entry split by copy — one list per copy of it, and
     * of every group it is in — each with the heading its box is drawn square
     * to, and whether it is the copy an edit is framed by.
     */
    copiesOf(path: EntryPath): { ships: number[]; angle: number; primary: boolean }[] {
        const framing = this.copyShips(path);
        const byCopy = new Map<string, { ships: number[]; angle: number; primary: boolean }>();
        for (const i of this.shipsOf(path)) {
            const trail = this.derived.ships[i]!.trail.slice(0, path.length);
            const key = trail.map((step) => `${step.index}.${step.copy}`).join("/");
            const found = byCopy.get(key);
            if (found !== undefined) found.ships.push(i);
            else byCopy.set(key, { ships: [i], angle: trail[trail.length - 1]!.angle, primary: framing.includes(i) });
        }
        return [...byCopy.values()];
    }

    /** The drawn ships of the framing copy alone. */
    copyShips(path: EntryPath): number[] {
        const ship = this.framingShip(path);
        if (ship === null) return [];
        const copy = ship.trail.slice(0, path.length);
        const out: number[] = [];
        this.derived.ships.forEach((other, i) => {
            if (copy.every((step, d) => other.trail[d]?.index === step.index && other.trail[d]?.copy === step.copy)) out.push(i);
        });
        return out;
    }

    /** How far the framing copy's ships reach from its origin, metres. */
    reachOf(path: EntryPath): number {
        const frame = this.frameOf(path);
        if (frame === null) return 0;
        let reach = 0;
        for (const i of this.copyShips(path)) {
            const design = this.derived.designs[i];
            if (design == null) continue;
            const centre = centreOf(this.derived.ships[i]!, design);
            reach = Math.max(reach, sqrt((centre.x - frame.x) ** 2 + (centre.y - frame.y) ** 2) + design.radius);
        }
        return reach;
    }

    private set(): void {
        this.derived = derive(this.history.current, this.lookup);
        // An entry that no longer exists is gone, not merely stale.
        this.selected = this.selected.filter((path) => entryAt(this.history.current, path) !== null);
    }
}

/** A displacement on the field, as the frame an entry is written in sees it. */
export function toFrame(frame: EntryFrame, dx: number, dy: number): { dx: number; dy: number } {
    const c = cos(frame.rotation);
    const s = sin(frame.rotation);
    const x = dx * c + dy * s;
    const y = -dx * s + dy * c;
    return { dx: x, dy: frame.mirrored ? -y : y };
}

/** A heading on the field, as the frame an entry is written in sees it. */
export function toFrameAngle(frame: EntryFrame, angle: number): number {
    const local = angle - frame.rotation;
    return frame.mirrored ? -local : local;
}
