import {
    blueprintFaults,
    blueprintWarnings,
    settleIds,
    topId,
    refitPlan,
    type RefitPlan,
    compileDraft,
    expandWithOrigins,
    isInstance,
    placementAt,
    samePlacement,
    type Blueprint,
    type BlueprintFault,
    type ModuleOrigin,
    type ModulePath,
    type ModuleSpec,
    type Placement,
    type ShipDesign,
} from "../sim/index.js";
import { sayFault } from "./problems.js";
import { cloneBlueprint, instanceChain, keepsCompanionCore, moduleAt } from "./edit.js";
import { History } from "./history.js";
import { isMirrorGroupInstance } from "./mirrorMode.js";

/**
 * The layout being worked on, everything derived from it, and the way back to
 * how it was.
 *
 * Deliberately knows nothing about a canvas or a panel. What it holds is the
 * answer to "what is true of the ship right now", which is a question a test
 * can ask as easily as a page can — and the interesting failures of an editor
 * are all in this half: a selection surviving an edit that removed what it
 * pointed at, an undo that half-restores, a derived figure that goes stale.
 */

/**
 * A box to draw around one drawn copy of an assembly.
 *
 * Copies are told apart because they are edited apart: dragging the selection
 * moves the copy that was clicked and leaves the others, exactly as a shared
 * module's copies behave.
 */
export interface AssemblyOutline {
    /** The drawn modules this copy of the assembly puts on the ship. */
    modules: number[];
    /** The copy that was clicked, rather than one of the others it is placed as. */
    primary: boolean;
    /** Drawn because something inside it is selected, rather than being selected itself. */
    context: boolean;
}

/** The innermost assembly a placement is written in, by name. */
function enclosingAssembly(path: ModulePath): string | null {
    for (let i = path.length - 1; i >= 0; i--) {
        const step = path[i]!;
        if (step.into === "assembly" && step.assembly !== undefined) return step.assembly;
    }
    return null;
}

export { HISTORY_LIMIT } from "./history.js";

/** How many picked modules `lastPicked` looks back through. */
const PICKS_KEPT = 64;

/** Everything read off the current layout, recomputed whenever it changes. */
export interface Derived {
    /** The layout resolved to the modules a ship would be built from. */
    modules: readonly ModuleSpec[];
    /** Where each of those was written. Same order. */
    origins: readonly ModuleOrigin[];
    /**
     * The compiled design, or null when the layout is too broken to measure at
     * all — which is a much smaller set of layouts than the invalid ones. A ship
     * with modules overlapping still compiles, and has to: dragging one module
     * through another is how you get it past.
     */
    design: ShipDesign | null;
    /** Why there is no design, when there is none and that is wrong; null for an empty layout too. */
    underivable: string | null;
    /** Everything wrong with the layout, shown rather than enforced, in the editor's words (`sayFault`). */
    problems: readonly string[];
    /** The drawn modules each of `problems` is about, by the same index: none for the layout as a whole. */
    problemModules: readonly (readonly number[])[];
    /**
     * Keys its file carried that nothing reads (`blueprintWarnings`): kept as
     * written and saved back, so a typo is shown rather than refused or lost.
     */
    warnings: readonly string[];
    /**
     * The drawn modules some problem names, in the order they are drawn.
     *
     * The problems list says what is wrong and this says *where*: a sentence
     * about "modules 3 and 7" is a puzzle on a ship of forty, and the canvas can
     * answer it at a glance.
     */
    faulty: readonly number[];
}

/** The drawn modules named by any fault, deduplicated and in drawing order. */
function faultyModules(faults: readonly BlueprintFault[], count: number): number[] {
    const flagged = new Set<number>();
    for (const fault of faults) for (const index of fault.modules) flagged.add(index);
    const out: number[] = [];
    for (let i = 0; i < count; i++) if (flagged.has(i)) out.push(i);
    return out;
}

function derive(blueprint: Blueprint): Derived {
    const faults = blueprintFaults(blueprint);
    const warnings = blueprintWarnings(blueprint);
    let modules: readonly ModuleSpec[] = [];
    let origins: readonly ModuleOrigin[] = [];
    let expanded = true;
    try {
        const expansion = expandWithOrigins(blueprint);
        modules = expansion.modules;
        origins = expansion.origins;
    } catch {
        // Already reported: an expansion that throws is the first thing
        // `blueprintFaults` complains about.
        expanded = false;
    }
    const said = faults.map((fault) => sayFault(fault, blueprint.name, modules));
    const problems = said.map((problem) => problem.text);
    const problemModules = said.map((problem) => problem.modules);
    if (!expanded) {
        return { modules, origins, design: null, underivable: problems[0] ?? null, problems, problemModules, warnings, faulty: [] };
    }
    const faulty = faultyModules(faults, modules.length);
    // Nothing to measure, which is not a fault: its problems say what it needs first.
    if (modules.length === 0) return { modules, origins, design: null, underivable: null, problems, problemModules, warnings, faulty };
    try {
        return {
            modules,
            origins,
            design: compileDraft(blueprint),
            underivable: null,
            problems,
            problemModules,
            warnings,
            faulty,
        };
    } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        return { modules, origins, design: null, underivable: why, problems, problemModules, warnings, faulty };
    }
}

/** Why the player's core can't be edited. */
export const COMPANION_CORE_KEPT = "Your own core is one of a kind: it can't be changed, moved, copied or deleted";

export class EditorDocument {
    private readonly history: History<Blueprint>;
    private derived: Derived;

    /**
     * The placements being edited, in the order they were picked. A *placement*
     * and not a drawn module: selecting one of eight copies of an engine
     * selects the engine, because that is the thing an edit would change.
     *
     * An ordered list rather than a set, and the order is load-bearing: the
     * first one picked is the module an assembly is built around, so which module
     * was clicked first has to survive all the way to `createAssembly`.
     *
     * The properties panel edits one placement at a time, so everything that
     * reads a single selection reads the first of these. Picking several is for
     * the operations that act on a *set* — assembling, today.
     */
    private selected: ModulePath[] = [];

    /**
     * Which drawn copy was picked, when the selection is shared.
     *
     * It decides the frame an edit is expressed in, and so it is not a detail of
     * the highlight: a mirrored wing dragged towards the bow moves *aft* in the
     * frame its modules are written in, and dragging the starboard copy while
     * the port one's frame was used would send it the wrong way.
     */
    private grabbed = 0;

    private refused: string | null = null;

    /** Whether a module added goes into the mirror group (`addMirrored`), unless an assembly is selected. */
    private mirroring = false;

    /** Modules picked, the latest last, for `lastPicked`. */
    private picked: ModulePath[] = [];

    // Every version kept has an id on each placement (`settleIds`), so what is
    // saved can be matched module by module to what it was edited from.
    /**
     * The design as it was opened: what a ship already built to it would be
     * refitted from (`refitPlan`), if the design were saved as it now stands,
     * and what an earlier refit has left on it.
     */
    private refitFrom: Blueprint;
    /** The keys (`moduleKeys`) of the parts it was opened with left on, in that order. */
    readonly leftOnKeys: readonly string[];
    private refitFor: Blueprint | null = null;
    private refitShown: RefitPlan | null = null;

    /** `leftOn` is what a ship part way through a refit to `blueprint` has yet to take down. */
    constructor(blueprint: Blueprint, leftOn: readonly ModuleSpec[] = []) {
        this.history = new History(settleIds(cloneBlueprint(blueprint)));
        this.derived = derive(this.history.current);
        const opened = this.history.current;
        this.refitFrom = settleIds({ ...opened, modules: [...opened.modules, ...leftOn] }, topId(opened));
        this.leftOnKeys = this.refitFrom.modules.slice(opened.modules.length).map((part) => String(part.id));
    }

    /** The part a refit would take down at a point, as an index into `refit.takenDown`; -1 for none. */
    takenDownAt(x: number, y: number): number {
        return moduleAt(this.refit?.takenDown ?? [], x, y);
    }

    /** Keep a part a refit would take down after all, and select it. */
    keep(index: number): void {
        const m = this.refit?.takenDownFrom[index];
        if (m === undefined) return;
        const { modules, origins } = expandWithOrigins(this.refitFrom);
        const [step, ...inside] = origins[m]!.path;
        // One written in the layout itself goes back as written, under the id it had; one out of an assembly on its own.
        const part = inside.length === 0 ? this.refitFrom.modules[step!.index]! : modules[m]!;
        this.apply({ ...this.current, modules: [...this.current.modules, part] });
        this.select([{ index: this.current.modules.length - 1, copy: 0 }]);
    }

    /**
     * What refitting a ship built to the design as it was opened to the design
     * as it stands would do, or null when that would do nothing, or when it was
     * opened blank, with no ship to refit.
     */
    get refit(): RefitPlan | null {
        if (this.refitFor !== this.current) {
            this.refitFor = this.current;
            const blank = this.refitFrom.modules.length === 0;
            const plan = blank ? null : refitPlan(this.refitFrom, this.current);
            this.refitShown = plan === null || (plan.built.length === 0 && plan.takenDown.length === 0) ? null : plan;
        }
        return this.refitShown;
    }

    get blueprint(): Blueprint {
        return this.history.current;
    }

    private get current(): Blueprint {
        return this.history.current;
    }

    get view(): Derived {
        return this.derived;
    }

    get canUndo(): boolean {
        return this.history.canUndo;
    }

    get canRedo(): boolean {
        return this.history.canRedo;
    }

    /** Why the last edit was not made, or null when it was. */
    get refusal(): string | null {
        return this.refused;
    }

    private refuses(edited: Blueprint): boolean {
        if (keepsCompanionCore(this.current, edited)) return false;
        this.refused = COMPANION_CORE_KEPT;
        return true;
    }

    /** Make a change, keeping the layout as it was on the undo stack. */
    apply(edited: Blueprint): void {
        if (this.refuses(edited)) return;
        const next = settleIds(edited, Math.max(topId(this.current), topId(this.refitFrom)));
        this.history.apply(next);
        this.set(next);
    }

    /**
     * Make a change that continues the last one, without a second undo step.
     *
     * A drag is one action to the player and several hundred blueprints to the
     * editor. Without this, undo walks back through the pointer's path a pixel
     * at a time — technically a faithful history, and useless.
     */
    amend(edited: Blueprint): void {
        if (this.refuses(edited)) return;
        const next = settleIds(edited, Math.max(topId(this.current), topId(this.refitFrom)));
        this.history.amend(next);
        this.set(next);
    }

    /** Load a different ship. The history does not follow: it belonged to the old one. */
    replace(blueprint: Blueprint): void {
        this.selected = [];
        this.picked = [];
        this.history.replace(settleIds(cloneBlueprint(blueprint)));
        this.refitFrom = this.history.current;
        this.refitFor = null;
        this.set(this.history.current);
    }

    /** Take back the last change, leaving nothing to redo: a module carried in and then carried away again. */
    withdraw(): boolean {
        if (!this.history.withdraw()) return false;
        this.set(this.history.current);
        return true;
    }

    undo(): boolean {
        if (!this.history.undo()) return false;
        this.set(this.history.current);
        return true;
    }

    redo(): boolean {
        if (!this.history.redo()) return false;
        this.set(this.history.current);
        return true;
    }

    /** The placement an edit would change: the first one picked, or null. */
    get selection(): ModulePath | null {
        return this.selected[0] ?? null;
    }

    /** Everything picked, in the order it was picked. */
    get selections(): readonly ModulePath[] {
        return this.selected;
    }

    /** Select the placement that drew module `index`, or clear the selection. */
    selectModule(index: number): void {
        const path = this.derived.origins[index]?.path;
        this.selected = path === undefined ? [] : [path];
        this.grabbed = path === undefined ? 0 : index;
        this.pick(path ?? null);
    }

    /** Select the placements that drew these modules, each once, the first of them grabbed. */
    selectModules(indices: readonly number[]): void {
        this.selectModule(indices[0] ?? -1);
        for (const index of indices.slice(1)) {
            const path = this.derived.origins[index]?.path;
            if (path !== undefined && !this.selected.some((each) => samePlacement(each, path))) this.toggleModule(index);
        }
    }

    /**
     * Add the placement that drew module `index` to the selection, or take it
     * out again if it is already there.
     *
     * By placement and not by drawn module, so that picking a second copy of a
     * part already selected removes it rather than adding a duplicate — the two
     * copies are one placement, and an edit could not tell them apart anyway.
     */
    toggleModule(index: number): void {
        const path = this.derived.origins[index]?.path;
        if (path === undefined) return;
        const at = this.selected.findIndex((each) => samePlacement(each, path));
        if (at >= 0) {
            this.selected.splice(at, 1);
            if (this.grabbed === index) this.grabbed = 0;
            return;
        }
        this.selected.push(path);
        this.grabbed = index;
        this.pick(path);
    }

    /**
     * Select a placement that a particular drawn module led to.
     *
     * The index is kept as the grabbed copy even when the path names something
     * above the module — an assembly dragged by one of its parts has to be written
     * in that part's frame, and the highlight has to brighten the copy under the
     * pointer rather than whichever one the layout drew first.
     */
    selectAt(index: number, path: ModulePath | null): void {
        this.selected = path === null ? [] : [path];
        this.grabbed = path === null ? 0 : index;
        this.pick(path);
    }

    /** Add a placement to the selection, or take it out if it is already there. */
    togglePath(path: ModulePath | null): void {
        if (path === null) return;
        const at = this.selected.findIndex((each) => samePlacement(each, path));
        if (at >= 0) this.selected.splice(at, 1);
        else {
            this.selected.push(path);
            this.pick(path);
        }
    }

    get mirrorMode(): boolean {
        return this.mirroring;
    }

    setMirrorMode(on: boolean): void {
        this.mirroring = on;
    }

    /** The selected assembly, when exactly one thing is selected and it is an assembly. */
    selectedAssemblyPath(): ModulePath | null {
        if (this.selected.length !== 1) return null;
        const path = this.selected[0]!;
        return this.isAssembly(path) ? path : null;
    }

    /**
     * What adding to an assembly would do with the selection: the last assembly
     * picked takes in everything else picked, modules and assemblies alike.
     */
    additionTarget(): { assembly: ModulePath; members: ModulePath[] } | null {
        if (this.selected.length < 2) return null;
        let last = -1;
        for (let i = 0; i < this.selected.length; i++) if (this.isAssembly(this.selected[i]!)) last = i;
        if (last < 0) return null;
        return {
            assembly: this.selected[last]!,
            members: this.selected.filter((_, i) => i !== last),
        };
    }

    select(path: ModulePath | null): void {
        this.selected = path === null ? [] : [path];
        this.grabbed = 0;
        this.pick(path);
    }

    private pick(path: ModulePath | null): void {
        if (path === null || this.isAssembly(path)) return;
        this.picked = this.picked.filter((each) => !samePlacement(each, path));
        this.picked.push(path);
        if (this.picked.length > PICKS_KEPT) this.picked.shift();
    }

    /**
     * The module of `kind` picked most recently that is still on the ship, as
     * drawn, or null: what a module of that kind is added the size of.
     */
    lastPicked(kind: ModuleSpec["kind"]): ModuleSpec | null {
        for (let i = this.picked.length - 1; i >= 0; i--) {
            const drawn = this.drawnFor(this.picked[i]!)[0];
            const module = drawn === undefined ? undefined : this.derived.modules[drawn];
            if (module?.kind === kind) return module;
        }
        return null;
    }

    /**
     * The selected placement as it is *written*, or null.
     *
     * Not the drawn module, which is a different thing wearing the same values:
     * an expanded module carries the coordinates and facing it ended up at after
     * its assembly was turned and reflected, while the placement carries the
     * ones somebody typed. The panel edits what was typed.
     */
    get selectedPlacement(): Placement | null {
        const path = this.selection;
        if (path === null) return null;
        return placementAt(this.current, path);
    }

    /**
     * Which drawn modules the selection accounts for.
     *
     * More than one means the selection is shared, and the count is the honest
     * way to say so: rather than reasoning about whether a path passes through
     * an assembly or a repeat, ask how many modules the layout actually drew
     * from it.
     */
    selectedModules(): number[] {
        const path = this.selection;
        if (path === null) return [];
        const out: number[] = [];
        for (let i = 0; i < this.derived.origins.length; i++) {
            if (samePlacement(this.derived.origins[i]!.path, path)) out.push(i);
        }
        // The copy that was picked comes first, so a caller asking for "the"
        // selected module gets the one under the pointer rather than whichever
        // copy the layout happened to draw first.
        const picked = out.indexOf(this.grabbed);
        if (picked > 0) {
            out.splice(picked, 1);
            out.unshift(this.grabbed);
        }
        return out;
    }

    /** The origin of the picked copy, which carries the frame an edit is written in. */
    selectedOrigin(): ModuleOrigin | null {
        const drawn = this.selectedModules();
        if (drawn.length === 0) return null;
        return this.derived.origins[drawn[0]!] ?? null;
    }

    /**
     * One origin per picked placement, in the order they were picked — which is
     * what an operation over the whole selection needs, and what carries the
     * "first one picked" that decides an assembly's origin.
     */
    selectedOrigins(): ModuleOrigin[] {
        const out: ModuleOrigin[] = [];
        for (const path of this.selected) {
            const found = this.derived.origins.find((origin) => samePlacement(origin.path, path));
            if (found !== undefined) out.push(found);
        }
        return out;
    }

    /**
     * Whether a placement accounts for a drawn module: either it wrote it, or it
     * is an instance somewhere above it.
     *
     * The second half is what makes an assembly selectable at all. An instance draws
     * nothing itself — its assembly's modules do — so a test that only asked
     * "did this placement write that module" would call every assembly selection
     * dead, and the panel editing one would close on its own first edit.
     */
    private accountsFor(path: ModulePath, drawn: ModulePath): boolean {
        return samePlacement(drawn, path) || this.under(drawn, path);
    }

    /** Whether one placement is written inside another — at any depth. */
    private under(inner: ModulePath, outer: ModulePath): boolean {
        for (let k = 1; k < inner.length; k++) {
            const step = inner[k - 1]!;
            // Named rather than descended through, so the hop is dropped.
            const ancestor = [...inner.slice(0, k - 1), { index: step.index, copy: step.copy }];
            if (samePlacement(ancestor, outer)) return true;
        }
        return false;
    }

    /**
     * What clicking a drawn module should select: the assembly it is in, or the
     * module itself once you are already in that assembly.
     *
     * An assembled module is part of a thing before it is a module, and the thing
     * is what you usually want — dragging a wing should move the wing. So a
     * click lands on the outermost assembly and a second one goes in, a level at a
     * time, which is how a person expects to get at a wing before getting at a
     * bracket on it.
     *
     * "Already in that assembly" counts a sibling too, not only the assembly itself:
     * once you are working inside a wing, clicking its other parts should reach
     * them rather than throwing you back out to the wing each time.
     */
    resolveClick(index: number): ModulePath | null {
        const origin = this.derived.origins[index];
        if (origin === undefined) return null;
        // The mirror group is never picked as an assembly: its parts are picked as parts.
        const chain: ModulePath[] = [
            ...instanceChain(origin.path).filter((each) => !isMirrorGroupInstance(this.current, each)),
            origin.path,
        ];

        let depth = 0;
        for (let i = 0; i < chain.length; i++) {
            const level = chain[i]!;
            const inside = this.selected.some((path) => samePlacement(path, level) || this.under(path, level));
            if (inside) depth = i + 1;
        }
        return chain[depth < chain.length ? depth : chain.length - 1] ?? null;
    }

    /** Whether the selection already accounts for this drawn module. */
    covers(index: number): boolean {
        const path = this.derived.origins[index]?.path;
        if (path === undefined) return false;
        return this.selected.some((each) => this.accountsFor(each, path));
    }

    /** Whether a selected placement is an assembly rather than a module. */
    private isAssembly(path: ModulePath): boolean {
        const placement = placementAt(this.current, path);
        return placement !== null && isInstance(placement);
    }

    /**
     * The drawn modules of each selected assembly, one list per assembly.
     *
     * Kept apart from the loose modules because the two are shown differently:
     * an assembly is one thing and is outlined once, where several modules picked
     * separately are several things and are outlined separately. Reading that
     * off the shape of the selection rather than off a flag means the picture
     * cannot disagree with what an edit would do.
     */
    selectedAssemblies(): AssemblyOutline[] {
        const out: AssemblyOutline[] = [];
        const drawn: string[] = [];
        for (const path of this.selected) {
            if (!this.isAssembly(path)) continue;
            const placement = placementAt(this.current, path);
            if (placement === null || !isInstance(placement)) continue;
            if (drawn.includes(placement.use)) continue;
            drawn.push(placement.use);
            out.push(...this.outlinesOf(placement.use, false));
        }
        // A module picked inside an assembly keeps its assembly's box, faintly: the thing
        // being edited is one part *of* something, and which something is what
        // decides where a drag of the assembly's own panel would take it.
        for (const path of this.selected) {
            if (this.isAssembly(path)) continue;
            const use = enclosingAssembly(path);
            if (use === null || drawn.includes(use) || this.current.assemblies?.[use]?.mirrorMode === true) continue;
            drawn.push(use);
            out.push(...this.outlinesOf(use, true));
        }
        return out;
    }

    /**
     * One outline per drawn copy of an assembly.
     *
     * Per copy rather than one box over every module the selection accounts for,
     * because an assembly placed twice is two things in two places and a single box
     * round both would enclose most of the ship. The copy under the pointer is
     * the selection; the rest are drawn as copies, the same distinction the
     * module highlight makes between the one grabbed and the others it moves
     * with.
     */
    private outlinesOf(use: string, context: boolean): AssemblyOutline[] {
        const byCopy = new Map<string, AssemblyOutline>();
        for (let i = 0; i < this.derived.origins.length; i++) {
            const path = this.derived.origins[i]!.path;
            for (let k = 0; k < path.length - 1; k++) {
                const step = path[k]!;
                if (step.into !== "assembly" || step.assembly !== use) continue;
                const key = path
                    .slice(0, k + 1)
                    .map((each) => `${each.index}.${each.copy}.${each.into ?? ""}`)
                    .join("/");
                const found = byCopy.get(key);
                if (found === undefined) byCopy.set(key, { modules: [i], primary: false, context });
                else found.modules.push(i);
                break;
            }
        }
        const outlines = [...byCopy.values()];
        if (!context) {
            const grabbed = outlines.find((outline) => outline.modules.includes(this.grabbed));
            (grabbed ?? outlines[0])!.primary = true;
        }
        return outlines;
    }

    /** The drawn modules of the selected placements that are not assemblies. */
    selectedLoose(): number[] {
        const out: number[] = [];
        for (const path of this.selected) {
            if (this.isAssembly(path)) continue;
            for (const index of this.drawnFor(path)) if (!out.includes(index)) out.push(index);
        }
        const picked = out.indexOf(this.grabbed);
        if (picked > 0) {
            out.splice(picked, 1);
            out.unshift(this.grabbed);
        }
        return out;
    }

    /** Every drawn module a placement accounts for. */
    private drawnFor(path: ModulePath): number[] {
        const out: number[] = [];
        for (let i = 0; i < this.derived.origins.length; i++) {
            if (this.accountsFor(path, this.derived.origins[i]!.path)) out.push(i);
        }
        return out;
    }

    /**
     * Every drawn module the selection accounts for, for the highlight.
     *
     * Distinct from `selectedModules`, which answers only for the placement the
     * panel is editing: a shared part selected once is drawn eight times and all
     * eight are highlighted, so is everything else picked alongside it, and so is
     * every module of a selected assembly.
     */
    highlightedModules(): number[] {
        const out: number[] = [];
        for (let i = 0; i < this.derived.origins.length; i++) {
            const path = this.derived.origins[i]!.path;
            if (this.selected.some((each) => this.accountsFor(each, path))) out.push(i);
        }
        // The copy that was picked comes first, as it does in `selectedModules`,
        // because the overlay draws the first one brightest and that should be the
        // one under the pointer.
        const picked = out.indexOf(this.grabbed);
        if (picked > 0) {
            out.splice(picked, 1);
            out.unshift(this.grabbed);
        }
        return out;
    }

    /** How many drawn modules a placement accounts for, assemblies included. */
    accountedFor(path: ModulePath): number {
        return this.drawnFor(path).length;
    }

    private set(blueprint: Blueprint): void {
        this.refused = null;
        this.derived = derive(blueprint);
        // A selection that no longer draws anything is gone, not merely stale.
        // Keeping it would leave the properties panel editing a placement the
        // player cannot see. Checked per placement, since an edit can remove one
        // of several picked and leave the rest standing — and through
        // `accountsFor`, so that editing an assembly's own pose does not dismiss the
        // panel that just made the edit.
        this.selected = this.selected.filter((path) => this.drawnFor(path).length > 0);
    }
}
