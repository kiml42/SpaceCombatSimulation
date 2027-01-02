import { styled } from "@linaria/react";
import { Fragment, type ReactNode } from "react";
import { kindName } from "~/editor/doctrine";
import { COMPANION_CORE_KEPT } from "~/editor/document";
import {
    dockFighter,
    duplicatePlacement,
    instanceOf,
    mirrorPlacement,
    newestInstance,
    reshapePlacement,
    updatePlacement,
} from "~/editor/edit";
import type { DesignInFleet } from "~/editor/handoff";
import { byCategory, byName, unusedName, type Library } from "~/editor/library";
import { joinMirror, mirrorSide, pickableInstanceOf } from "~/editor/mirrorMode";
import { selectedPosition } from "~/editor/shipCanvas";
import { moduleReadout, roundsAboard, type Envelopes, type ModuleReadout, type ReadoutRow } from "~/editor/stats";
import {
    canShape,
    canThicken,
    countsOutlets,
    CORE_COMPUTING_SHARE,
    CORE_SHARE_DEFAULTS,
    CORE_SHARE_KEYS,
    type CoreShareKey,
    degreesToRadians,
    firesShells,
    isShaped,
    isThick,
    isMagnetic,
    isWeaponMount,
    isHullMount,
    math,
    MAX_BORE,
    MAX_CLAW_REACH,
    MODULE_KINDS,
    moduleProblem,
    padHolds,
    bayHolds,
    bayDocked,
    carriesFighters,
    placementAt,
    radiansToDegrees,
    readsBarrelCalibres,
    readsComputing,
    readsTurning,
    MAX_TURNING,
    TRAVERSE_GEAR_FRACTION,
    readsRobotsPerBerth,
    isCompanionCore,
    readsCraft,
    readsCraftAngle,
    readsDocked,
    AMMO_RESERVE,
    readsDrainPriority,
    readsPriority,
    readsTargetRate,
    hullRethinkSeconds,
    targetRateOf,
    MAX_TARGET_RATE,
    defaultPriority,
    readsFill,
    readsAmmoReserve,
    readsFuse,
    readsSealing,
    WARHEAD_DRAIN_PRIORITY,
    SPREAD_PER_FRAGMENT,
    DEFAULT_WARHEAD_FRAGMENTS,
    readsThick,
    readsMagnetic,
    readsReach,
    readsReady,
    refitModule,
    shapeModule,
    slipwayHolds,
    wedge,
    type Blueprint,
    type ModuleKind,
    type ShipModuleKind,
    type ModulePath,
    type ModuleSpec,
    type Placement,
    fighterBarred,
} from "~/sim/index";
import { Button } from "~/ui/buttons/Button";
import { LiveNumber, LiveText } from "~/ui/fields/LiveText";
import { SliderField } from "~/ui/fields/SliderField";
import { TakeOut } from "./AssemblyPanels";
import { DoctrineDetails, type DoctrineOpen } from "./DoctrineDetails";
import { Figures } from "./ShipReport";
import { Buttons, Field } from "./shipLayout";
import { asCraft, craftChoices, CRAFT_ANGLES, DEFAULTS, MODULE_GROUPS, moduleField, numbers, type ModuleNumberField } from "./shipFields";
import type { ShipEditing } from "./shipEditing";

const { abs, PI } = math;

const Linked = styled.p`
    margin: 0 0 0.5rem;
    color: var(--colour-warning);
`;

const Mirrored = styled.p`
    margin: 0 0 0.5rem;
    color: var(--colour-muted);
`;

const Shell = styled.fieldset`
    margin: 0 0 0.3rem;
    padding: 0.2rem 0.5rem 0.1rem;
    border: 1px solid var(--colour-border);
    border-radius: 4px;

    legend {
        color: var(--colour-muted);
    }
`;

/** What the setting above works out to, one figure a line, under the box so however long it cannot squeeze it. */
const Under = styled.div`
    margin: -0.15rem 0 0.45rem 6.9rem;
    font-size: var(--font-size-small);

    > div {
        display: flex;
        gap: 0.5rem;
        justify-content: space-between;
        color: var(--colour-muted);
    }

    > div.sub {
        padding-left: 0.8rem;
    }

    span:last-child {
        color: var(--colour-heading);
        white-space: nowrap;
    }
`;

function SettingFigures({ id, rows }: { readonly id: string; readonly rows: readonly ReadoutRow[] }) {
    return (
        <Under id={id}>
            {rows.map((row) => (
                <div key={row.name} className={row.sub === true ? "sub" : undefined} title={row.title}>
                    <span>{row.name.charAt(0).toLowerCase() + row.name.slice(1)}</span>
                    <span>{row.value}</span>
                </div>
            ))}
        </Under>
    );
}

const WarnLabel = styled.label`
    &[data-warn="true"] {
        color: var(--colour-warning) !important;
    }
`;

const Stats = styled.div`
    margin-top: 0.7rem;
    padding-top: 0.6rem;
    border-top: 1px solid var(--colour-border);
`;

const More = styled.details`
    margin-top: 0.4rem;

    > summary {
        color: var(--colour-muted);
        cursor: pointer;
    }
`;

/** One figure a row, its meaning on the whole row, name and value, where the name alone does not say. */
function FigureRows({ rows }: { readonly rows: readonly ReadoutRow[] }) {
    return (
        <Figures>
            <tbody>
                {rows.map((row) => (
                    <tr key={row.name} className={row.sub === true ? "sub" : undefined} title={row.title}>
                        <th>{row.name}</th>
                        <td>{row.value}</td>
                    </tr>
                ))}
            </tbody>
        </Figures>
    );
}

/**
 * How often a weapon fires: what the ship's generation keeps it to, and what it
 * could manage alone beneath that where the generation holds it back.
 */
function rateRows(gun: NonNullable<ModuleReadout["gun"]>, unit: string): ReadoutRow[] {
    const alone = gun.roundsPerMinute;
    const kept = gun.sustainedPerMinute ?? alone;
    if (!(kept < alone * 0.99)) return [{ name: "Rate", value: `${numbers(alone)} ${unit}` }];
    return [
        {
            name: "Rate",
            value: `${numbers(kept)} ${unit}`,
            title: "What the ship's generators can keep up, with every powered weapon firing as fast as it can. Batteries hold off the shortfall only until they run down",
        },
        { name: "Alone", value: `${numbers(alone)} ${unit}`, sub: true, title: "What the mount could manage if the ship had the power" },
    ];
}

/** A weapon's figures: what it throws, how often and how far it trains, the first few what a weapon is chosen by. */
function weaponRows(gun: ModuleReadout["gun"], rounds: number | null): ReadoutRow[] {
    if (gun === null) return [];
    const out: ReadoutRow[] =
        gun.plasmaReach > 0
            ? [
                  { name: "Pulse power", value: `${numbers(gun.beamPower / 1e6, 1)} MW` },
                  { name: "Reach", value: `${numbers(gun.plasmaReach, 0)} m` },
                  ...rateRows(gun, "/min"),
                  { name: "Energy a pulse", value: `${numbers(gun.shotEnergy / 1e6, 1)} MJ` },
                  { name: "Fuel a pulse", value: `${numbers(gun.shotFuel, 1)} kg` },
                  { name: "Kick", value: `${numbers(gun.jetThrust / 1e3, 0)} kN`, more: true },
              ]
            : [
                  {
                      name: "Calibre",
                      under: "bore",
                      value: `${numbers(gun.calibre * 1000, 0)} mm${gun.barrels > 1 ? ` ×${gun.barrels}` : ""}`,
                  },
                  ...rateRows(gun, "rpm"),
                  ...(gun.muzzleSpeed > 0
                      ? [{ name: "Muzzle speed", under: "barrelCalibres", value: `${numbers(gun.muzzleSpeed, 0)} m/s` }]
                      : []),
                  ...(gun.scatter > 0
                      ? [
                            {
                                name: "Scatter",
                                under: "barrelCalibres",
                                value: `±${numbers(gun.scatter * 1000, 1)} m at 1 km`,
                                title: "About two rounds in three land this close to where it points. A longer barrel shoots straighter. Damage, and the ship's own engines burning, widen it",
                            },
                        ]
                      : []),
                  ...(gun.roundMass > 0 ? [{ name: "Shell", under: "bore", value: `${numbers(gun.roundMass, 1)} kg` }] : []),
                  ...(gun.roundMass > 0 && rounds !== null
                      ? [
                            {
                                name: "Rounds",
                                value: numbers(rounds, 0),
                                title: "From the metal its piece of hull sets out with, shared with every gun there",
                            },
                        ]
                      : []),
                  gun.shotEnergy > 0
                      ? { name: "Energy a shot", value: `${numbers(gun.shotEnergy / 1e6, 1)} MJ`, more: true }
                      : { name: "Fuel a shot", value: `${numbers(gun.shotFuel, 1)} kg`, more: true },
              ];
    if (gun.ammoReserve > 0) {
        out.push({
            name: "Keeps",
            value: `${numbers(gun.reserveShots, 0)} ${gun.reserveShots === 1 ? "shot" : "shots"}, ${numbers(gun.ammoReserve, gun.ammoReserve < 10 ? 1 : 0)} kg`,
            under: "ammoReserve",
        });
    }
    out.push({
        name: "Arc",
        under: "traverse",
        value: `${numbers(gun.arcRight, 0)}°R / ${numbers(gun.arcLeft, 0)}°L`,
        title: "How far it can train to its right and to its left of where it faces, with what stands round it on the ship",
    });
    if (gun.triggerRange != null) {
        out.push({ name: "Fires within", value: `${numbers(gun.triggerRange, 0)} m`, title: "Of what its doctrine wants" });
    }
    out.push({ name: "Half turn", value: `${numbers(gun.halfTurn)} s`, more: true, under: "turning" });
    return out;
}

const Rebuilt = styled.p`
    margin: 0 0 0.5rem;
    color: var(--colour-warning);
`;

/** What the panel calls each field that is how a module is made, where not by its own name. */
const FIELD_NAMES: Partial<Record<keyof ModuleSpec, string>> = {
    x: "position",
    y: "position",
    angle: "facing",
    vertices: "shape",
    barrelCalibres: "barrel length",
    turning: "turning gear",
    magnetic: "magnetic nozzle",
    thick: "thickness",
    landingGear: "landing gear",
    targetRate: "time to acquire targets",
    fuelShare: "fuel share",
    holdShare: "hold share",
    generatorShare: "generator share",
    batteryShare: "battery share",
};

/** The fields a module is made differently in, each once as the panel names it: its kind alone where that is one. */
function changedFields(fields: readonly (keyof ModuleSpec)[]): string[] {
    if (fields.includes("kind")) return ["kind"];
    return [...new Set(fields.map((field) => FIELD_NAMES[field] ?? field))];
}

const inWords = (names: readonly string[]): string =>
    names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const THICK_TITLE =
    "As deep as it is across, rather than a deck. Stands up into the weapons layer: cover for turrets and in their arcs, and in their reach. A bigger barrel or nozzle, and heavier walls. Structure of any width may be marked, and stands as high as the deepest module it is welded to.";

export interface ModuleFolds {
    readonly settings: boolean;
    readonly figures: boolean;
}

export interface ModulePanelProps {
    readonly editing: ShipEditing;
    readonly spec: ModuleSpec;
    /** Whether the design is of a ship in a battle, which has to rebuild a module made differently. */
    readonly standing?: boolean;
    readonly library: Library<Blueprint>;
    readonly inFleet: DesignInFleet | null;
    readonly envelope: Envelopes | null;
    readonly doctrineOpen: DoctrineOpen;
    readonly onDoctrineOpen: (open: DoctrineOpen) => void;
    /** Which of its More sections are open, kept by the page so the next module picked opens as this one was left. */
    readonly folds: ModuleFolds;
    readonly onFolds: (folds: ModuleFolds) => void;
    readonly onDelete: () => void;
    /** The kinds it may be made into; every kind where null. */
    readonly allowed: readonly ShipModuleKind[] | null;
    /** Open what the selected pad or slipway builds, by its name, in the editor. */
    readonly onEditCraft: ((craft: string) => void) | undefined;
}

/** The selected module: its kind, place, size and every setting its kind reads, what it comes to, and its doctrine. */
/** What each of a core's stores is called on the panel, and what it is for, in `CORE_SHARE_KEYS` order. */
const CORE_SHARE_LABELS = ["fuel share", "hold share", "generator share", "battery share"] as const;
const CORE_SHARE_TITLES = [
    "How much of the core's room is fuel.",
    "How much of the core's room is a hold for metal.",
    "How much of the core's room is a generator, up to 2 m³; past that it is fuel.",
    "How much of the core's room is a battery.",
] as const;

export function ModulePanel({
    editing,
    spec,
    standing = false,
    library,
    inFleet,
    allowed,
    envelope,
    doctrineOpen,
    onDoctrineOpen,
    folds,
    onFolds,
    onDelete,
    onEditCraft,
}: ModulePanelProps) {
    const { doc } = editing;
    const path = doc.selection;
    const copies = doc.selectedModules().length;
    const fighter = doc.blueprint.fighter === true;
    const step = editing.snapMetres();

    const update = (change: (placement: Placement) => Placement, continues = false): void => {
        if (path === null) return;
        // A half-typed number can make a module that can't be built; it waits for the next key.
        let invalid = false;
        const valid = (placement: Placement): Placement => {
            const next = change(placement);
            invalid ||= "kind" in next && moduleProblem(next) !== null && !("kind" in placement && moduleProblem(placement) !== null);
            return next;
        };
        const blueprint = updatePlacement(doc.blueprint, path, valid);
        if (!invalid) editing.change(blueprint, continues);
    };
    const patch = (fields: Partial<ModuleSpec>): void => update((placement) => ({ ...placement, ...fields }) as Placement, true);
    /** A flag, absent rather than false when it is off, so a file only ever says the unusual thing. */
    const flag = (key: "weapon" | "thick" | "magnetic" | "ready" | "docked" | "buildAnchored", on: boolean): void =>
        update((placement) => {
            if (!("kind" in placement)) return placement;
            const next = { ...placement };
            if (on) next[key] = true;
            else delete next[key];
            return next;
        });
    /** A share, left unsaid when it is the default. */
    const share = (key: "fill" | "computing" | "turning", value: number, fallback: number, least = 0, most = 100): void =>
        update((placement) => {
            const { [key]: _, ...rest } = placement as ModuleSpec;
            const part = Math.min(Math.max(value, least), most) / 100;
            return (part !== fallback ? { ...rest, [key]: part } : rest) as Placement;
        }, true);

    const storeShare = (key: CoreShareKey, value: number | undefined): void =>
        update((placement) => {
            const { [key]: _, ...rest } = placement as ModuleSpec;
            return (value === undefined ? rest : { ...rest, [key]: value }) as Placement;
        }, true);

    // In a skirmish, only the kinds unlocked, and whatever this one is already.
    const kindOption = (kind: ModuleKind) =>
        allowed !== null && kind !== spec.kind && !allowed.includes(kind as ShipModuleKind) ? null : (
            <option key={kind} value={kind} disabled={fighter && fighterBarred(kind) !== null}>
                {kindName(kind)}
            </option>
        );

    const box = (
        key: ModuleNumberField,
        props: { step: number; min?: number; max?: number; title?: string; disabled?: boolean },
        apply: (value: number) => void,
    ) => (
        <LiveNumber
            id={`prop${key[0]!.toUpperCase()}${key.slice(1)}`}
            value={moduleField(spec, key)}
            {...props}
            onEdit={apply}
            onStart={editing.endGesture}
            onDone={editing.endGesture}
        />
    );

    // The position shown is the one that puts this copy here: for a shared part, its instance's.
    const handle = selectedPosition(doc);
    const positioned = handle === null ? null : placementAt(doc.blueprint, handle.origin.path);
    const position = (key: "x" | "y") => (
        <LiveNumber
            id={key === "x" ? "propX" : "propY"}
            aria-label={`position ${key}`}
            value={positioned === null ? 0 : positioned[key]}
            step={step}
            onStart={editing.endGesture}
            onDone={editing.endGesture}
            onEdit={(value) => {
                const at = selectedPosition(doc);
                if (at !== null)
                    editing.change(
                        updatePlacement(doc.blueprint, at.origin.path, (p) => ({ ...p, [key]: value })),
                        true,
                    );
            }}
        />
    );
    const size = (key: "length" | "width") => (
        <LiveNumber
            id={key === "length" ? "propLength" : "propWidth"}
            value={spec[key]}
            step={step}
            min={step}
            onStart={editing.endGesture}
            onDone={editing.endGesture}
            onEdit={(value) => patch({ [key]: value })}
        />
    );

    // One field, three words for it: a gun's outlets are barrels, a beam's emitters, an engine's nozzles.
    const nozzles = spec.kind === "engine";
    const barrels = countsOutlets(spec.kind);
    // Solid shot has no burst to time or to size.
    const shells = firesShells(spec);
    const thickable = canThicken(spec) && !fighter;
    const rebuilt = standing ? changedFields(doc.selectedModules().flatMap((m) => doc.refit?.rebuilt.get(m) ?? [])) : [];
    const origin = doc.selectedOrigin();
    const within = origin === null ? null : pickableInstanceOf(doc.blueprint, origin);
    // In mirror mode, a loose module on the ship's own list is mirrored by joining the mirror group.
    const side = origin === null ? null : mirrorSide(doc.blueprint, origin.path);
    const joins = doc.mirrorMode && origin !== null && origin.path.length === 1;
    const index = doc.selectedModules()[0] ?? -1;
    const design = doc.view.design;
    // What it builds, where the design it compiled to still lines up with the layout.
    const builds =
        design !== null && design.modules[index]?.spec.kind === spec.kind
            ? (design.builds?.find((b) => b.pad === index)?.design ?? design.bays?.find((b) => b.bay === index)?.design ?? null)
            : null;
    // The module as drawn, not its placement: the readout measures it in the layout, which holds the drawn one.
    const readout = moduleReadout(doc.view.modules[index] ?? spec, doc.view.modules, index, design?.radius ?? 0, builds);
    const rows = [
        ...readout.rows,
        ...weaponRows(readout.gun, design !== null && design.modules[index]?.spec.kind === spec.kind ? roundsAboard(design, index) : null),
    ];
    // Its interval between acquiring targets as usual, seconds: a core's by its ship, so unknown until that compiles.
    const acquires = readout.gun !== null ? readout.gun.rethink : design !== null ? hullRethinkSeconds(design.mass) : null;
    // A figure goes under the setting that tunes it most directly, where the panel offers that setting; the rest are the
    // module's own, below. Settings are laid out first, so by the time the figures are, it is known which were taken.
    const placed = new Set<string>();
    // Detail stays under More figures wherever it belongs, so a setting shows only what a player looks for there.
    const notes = (key: string) => {
        placed.add(key);
        const own = rows.filter((row) => row.under === key && row.more !== true);
        return own.length === 0 ? null : <SettingFigures id={`${key}Figures`} rows={own} />;
    };
    const general = (): ReadoutRow[] => rows.filter((row) => row.more === true || row.under === undefined || !placed.has(row.under));
    // The copy just made is selected, not the one it was made from, and as its assembly: it is the one about to be put
    // somewhere and turned, and a copy is moved and turned by its assembly.
    const placeCopy = (placed: { blueprint: Blueprint; path: ModulePath } | null): void => {
        if (placed === null) return;
        doc.apply(placed.blueprint);
        const within = instanceOf({ path: placed.path, rotation: 0, mirrored: false, instanceFrame: null });
        const instance = within === null ? null : newestInstance(placed.blueprint, within);
        // Drawn under the new instance: its first module, by which the copy is picked.
        const made =
            instance === null
                ? -1
                : doc.view.origins.findIndex((origin) => instance.every((step, k) => step.index === origin.path[k]?.index));
        if (instance !== null && made >= 0) doc.selectAt(made, instance);
        else {
            doc.select(placed.path);
            const drawn = doc.selectedModules();
            if (drawn.length > 0) doc.selectModule(drawn[drawn.length - 1]!);
        }
        editing.endGesture();
        editing.refresh();
    };

    /** What it comes to, less what its settings have shown, and its doctrine: called once those are laid out. */
    const figures = () => (
        <>
            <Stats id="moduleStats">
                <FigureRows rows={general().filter((row) => row.more !== true)} />
                <More id="moduleMore" open={folds.figures} onToggle={(event) => onFolds({ ...folds, figures: event.currentTarget.open })}>
                    <summary>More figures</summary>
                    <FigureRows rows={general().filter((row) => row.more === true)} />
                </More>
            </Stats>
            <DoctrineDetails editing={editing} spec={spec} envelope={envelope} open={doctrineOpen} onOpen={onDoctrineOpen} />
        </>
    );

    if (isCompanionCore(spec)) {
        return (
            <section id="properties">
                <h2>Selected module</h2>
                <Linked id="oneOfAKind">{COMPANION_CORE_KEPT}</Linked>
                {figures()}
            </section>
        );
    }

    return (
        <section id="properties">
            <h2>Selected module</h2>
            {rebuilt.length > 0 && (
                <Rebuilt id="rebuilt" role="status">
                    {`Your robots will have to rebuild this, because you changed its ${inWords(rebuilt)}.`}
                </Rebuilt>
            )}
            {side !== null && (
                <Mirrored id="mirrorSide">
                    {side === "left"
                        ? "Mirrored: on the left side, with its reflection on the right."
                        : "Mirrored: on the right side, the reflection of one on the left."}
                </Mirrored>
            )}
            {side === null && copies > 1 && (
                <Linked id="linked">{`Shared: drawn ${copies} times. Changes here change every copy; select the assembly to move or turn this copy.`}</Linked>
            )}
            <Field>
                <label htmlFor="propKind">kind</label>
                <select
                    id="propKind"
                    title="Swap this module for another kind in the same space. Becoming or ceasing to be an engine turns it round, so what faced outboard still does."
                    value={spec.kind}
                    onChange={(event) => {
                        const to = event.target.value as ModuleKind;
                        // Every copy of a shared part is swapped, as any other edit to it is.
                        update((placement) => ("kind" in placement ? refitModule(placement, to) : placement));
                    }}
                >
                    {/* The core alone, then the rest grouped as Add Module groups them. */}
                    {MODULE_KINDS.filter((kind) => !MODULE_GROUPS.some((group) => group.kinds.some((k) => k.kind === kind))).map(
                        kindOption,
                    )}
                    {MODULE_GROUPS.map((group) => {
                        const options = group.kinds.map((k) => kindOption(k.kind)).filter((option) => option !== null);
                        return options.length === 0 ? null : (
                            <optgroup key={group.title} label={group.title}>
                                {options}
                            </optgroup>
                        );
                    })}
                </select>
            </Field>
            <Field>
                <label htmlFor="propX">position</label>
                {position("x")}
                {position("y")}
            </Field>
            <Field>
                <label htmlFor="propAngle">facing °</label>
                {box("angle", { step: 15 }, (degrees) => patch({ angle: degreesToRadians(degrees) }))}
            </Field>
            <Field>
                <label htmlFor="propLength">length m</label>
                {size("length")}
            </Field>
            <Field>
                <label htmlFor="propWidth">width m</label>
                {size("width")}
            </Field>
            <Field>
                <label htmlFor="propReinforcement">reinforce</label>
                {box("reinforcement", { step: 0.5, min: 1 }, (reinforcement) => patch({ reinforcement }))}
            </Field>
            {notes("reinforcement")}
            {barrels && (
                <>
                    <Field id="barrelsRow">
                        <label htmlFor="propBarrels" id="barrelsLabel">
                            {nozzles ? "nozzles" : spec.kind === "beamTurret" ? "emitters" : "barrels"}
                        </label>
                        {box("barrels", { step: 1, min: 1 }, (value) => patch({ barrels: value }))}
                    </Field>
                    {notes("barrels")}
                </>
            )}
            {nozzles && (
                <>
                    <Field id="nozzleRow">
                        <label htmlFor="propNozzle" id="nozzleLabel">
                            nozzle
                        </label>
                        {box(
                            "nozzle",
                            {
                                step: 0.1,
                                min: 0,
                                title: "How long the bell is, in widths of its exit, reaching out beyond the block that length and width size. Longer wastes less thrust sideways, with little more to gain past a width or two, and is more engine to fit in and to be hit.",
                            },
                            (nozzle) => patch({ nozzle }),
                        )}
                    </Field>
                    {notes("nozzle")}
                </>
            )}
            {readsBarrelCalibres(spec.kind) && (
                <>
                    <Field id="boreRow">
                        <label htmlFor="propBore">bore ×</label>
                        {box(
                            "bore",
                            {
                                step: 0.1,
                                min: 0.1,
                                max: MAX_BORE,
                                title: `A multiple of the bore this mount's size gives it, up to ${MAX_BORE}. Wider is a heavier shell, barrel and load: more weight of metal a shot, fewer shots. Several barrels share it.`,
                            },
                            // The archetype's own bore is not a statement, so the file stops carrying one.
                            (bore) =>
                                update((placement) => {
                                    const next = { ...placement } as ModuleSpec;
                                    if (bore === 1) delete next.bore;
                                    else next.bore = bore;
                                    return next as Placement;
                                }, true),
                        )}
                    </Field>
                    {notes("bore")}
                </>
            )}
            {readsBarrelCalibres(spec.kind) && (
                <>
                    <Field id="barrelCalibresRow">
                        <label htmlFor="propBarrelCalibres">{spec.kind === "railGun" ? "barrel extension cal" : "barrel cal"}</label>
                        {box(
                            "barrelCalibres",
                            spec.kind === "railGun"
                                ? {
                                      step: 1,
                                      min: 0,
                                      max: 100,
                                      title: "How far the rails reach out beyond the block, in calibres of the bore; zero keeps them on it. The rails run along the block too, from two calibres in from its back, and the whole run is the barrel: longer is a faster round, with diminishing returns. What reaches beyond the block is braced along its sides and carries the rails, so it is heavier than a powder gun's barrel.",
                                  }
                                : {
                                      step: 1,
                                      min: 1,
                                      max: 100,
                                      title: "How long the barrels are, in calibres of the bore. Longer is a faster shell, with diminishing returns, and costs steel and traverse; on a hull gun it reaches out beyond the block that length and width size. Past 50 calibres a barrel needs bracing, which makes each calibre heavier, and nothing may be longer than 100.",
                                  },
                            (barrelCalibres) => patch({ barrelCalibres }),
                        )}
                    </Field>
                    {notes("barrelCalibres")}
                </>
            )}
            {readsReach(spec.kind) && (
                <>
                    <Field id="reachRow">
                        <label htmlFor="propReach">reach m</label>
                        {box(
                            "reach",
                            {
                                step: 0.1,
                                min: 0.1,
                                max: MAX_CLAW_REACH,
                                title: "How far the arms reach out beyond the block that length and width size. They sink into what they meet, and the claw closes once they are halfway in or have stopped. Longer arms stop a heavier or faster ship before its block hits, and weigh more. Shots pass between them.",
                            },
                            (reach) => patch({ reach }),
                        )}
                    </Field>
                    {notes("reach")}
                </>
            )}
            {isHullMount(spec.kind) && spec.kind !== "railGun" && spec.kind !== "plasmaLance" && (
                <>
                    <SliderField
                        id="propTraverse"
                        label="arc"
                        title={
                            spec.kind === "hullBeam"
                                ? "How far either way the beam is built to swing. At 0° it is fixed, its emitter straight on the block, and the ship aims it by turning; above that its lenses are on stalks, with training gear that weighs more the wider the arc. What the ship is in the way of still applies."
                                : "How far either way the gun is built to swing. At 0° it is fixed, with no training gear, and the ship aims it by turning; above that it is a pillbox, its barrel swinging out of a rounded cap that stands out further the wider the arc, with gear that weighs more the wider the arc; from 90° it is a turret on a platform ahead of its block, less armoured, which swings round until its barrels would meet the block. What the ship is in the way of still applies."
                        }
                        value={moduleField(spec, "traverse")}
                        min={0}
                        max={180}
                        step={5}
                        unit="°"
                        onChange={(degrees) =>
                            update((placement) => {
                                const { traverse: _, ...rest } = placement as ModuleSpec;
                                return (degrees > 0 ? { ...rest, traverse: degreesToRadians(degrees) } : rest) as Placement;
                            }, true)
                        }
                        onEnd={editing.endGesture}
                    />
                    {notes("traverse")}
                </>
            )}
            {isWeaponMount(spec.kind) && !isHullMount(spec.kind) && (
                <>
                    <Field id="traverseRow">
                        <label htmlFor="propTraverse">traverse °</label>
                        {box(
                            "traverse",
                            {
                                step: 5,
                                min: 0,
                                title: "How far the weapon may train either way from its resting bearing. A limit only: the mount's own arc and whatever the ship is in the way of still apply. A turret's ring goes all the way round whatever it is told, so limiting one weighs the same; a hull weapon's bed is built for the arc it sweeps, so a narrower one is lighter and a fixed one carries no training gear at all.",
                            },
                            (degrees) => patch({ traverse: degreesToRadians(degrees) }),
                        )}
                    </Field>
                    {notes("traverse")}
                </>
            )}
            {/* Only an engine has a plume to point. */}
            {spec.kind === "engine" && (
                <>
                    <Field id="weaponRow">
                        <label htmlFor="propWeapon">weapon</label>
                        <input
                            id="propWeapon"
                            type="checkbox"
                            title="Burn at an enemy that gets close behind this engine, whether or not thrust was wanted"
                            checked={spec.weapon === true}
                            onChange={(event) => flag("weapon", event.target.checked)}
                        />
                    </Field>
                    {notes("weapon")}
                </>
            )}
            {/* An engine is only a weapon once it is marked as one. */}
            {(isWeaponMount(spec.kind) || spec.kind === "warhead" || (spec.kind === "engine" && spec.weapon === true)) && (
                <Field id="mainRow">
                    <label htmlFor="propMain">main</label>
                    <input
                        id="propMain"
                        type="checkbox"
                        title="Part of the main battery: the ship flies to these weapons' reach and counts itself armed while one works. Untick point defence and other secondaries."
                        checked={spec.main !== false}
                        onChange={(event) => {
                            const on = event.target.checked;
                            update((placement) => {
                                if (!("kind" in placement)) return placement;
                                const next = { ...placement };
                                // Absent rather than true when it is on: main is the usual thing.
                                if (on) delete next.main;
                                else next.main = false;
                                return next;
                            });
                        }}
                    />
                </Field>
            )}
            {canShape(spec.kind) && (
                <Field id="shapeRow">
                    <label htmlFor="propShape">triangle</label>
                    <input
                        id="propShape"
                        type="checkbox"
                        title="Three corners instead of a box, each dragged on its own. A hull of rectangles can only step towards a prow; a wedge draws one. It costs the two things a box has that a triangle has not: a face to size it by, and a face for a bell or a barrel to come out of — so hull, tanks and holds only."
                        checked={isShaped(spec)}
                        onChange={(event) => {
                            // A triangle starts as the wedge filling its box; squared off, it is the box its corners fitted in.
                            const drawn = doc.view.modules[doc.selectedLoose()[0] ?? -1];
                            if (origin === null || drawn === undefined) return;
                            const shaped = event.target.checked ? shapeModule(drawn, wedge(drawn)) : shapeModule(drawn, null);
                            if (shaped === null) return editing.refresh();
                            editing.change(
                                reshapePlacement(doc.blueprint, origin, shaped.vertices ?? null, shaped.x - drawn.x, shaped.y - drawn.y),
                            );
                        }}
                    />
                </Field>
            )}
            {readsMagnetic(spec.kind) && (
                <>
                    <Field id="magneticRow">
                        <label htmlFor="propMagnetic">magnetic nozzle</label>
                        <input
                            id="propMagnetic"
                            type="checkbox"
                            title="A ring at the end of the bell that, powered, holds the jet straight: more thrust and a longer flame from the same fuel, for power drawn as it burns. It takes the end of the bell, so unpowered the engine aims its jet a little worse."
                            checked={isMagnetic(spec)}
                            onChange={(event) => flag("magnetic", event.target.checked)}
                        />
                    </Field>
                    {notes("magnetic")}
                </>
            )}
            {readsThick(spec.kind) && (
                <>
                    <Field id="thickRow">
                        <label htmlFor="propThick">thick</label>
                        <input
                            id="propThick"
                            type="checkbox"
                            disabled={!thickable}
                            title={
                                thickable
                                    ? THICK_TITLE
                                    : fighter && canThicken(spec)
                                      ? "A fighter cannot have anything thick."
                                      : spec.kind === "engine"
                                        ? "Too narrow to be thick: each nozzle is no more than a deck wide, so already as deep as it is wide."
                                        : "Too narrow to be thick: no more than a deck across, so already as deep as it is wide."
                            }
                            checked={isThick(spec)}
                            onChange={(event) => flag("thick", event.target.checked)}
                        />
                    </Field>
                    {notes("thick")}
                </>
            )}
            {readsFill(spec.kind) && (
                <>
                    <Field id="fillRow">
                        <label htmlFor="propFill">starts full %</label>
                        {box(
                            "fill",
                            {
                                step: 10,
                                min: 0,
                                max: 100,
                                title: "How full it starts, per cent. A ship sent out part full weighs less, so it costs less of a budget, and has to find the rest from a wreck or a carrier. 100 by default.",
                            },
                            // Full is what a tank is when nothing says otherwise, so it is left unsaid.
                            (percent) => share("fill", percent, 1),
                        )}
                    </Field>
                    {notes("fill")}
                </>
            )}
            {spec.kind === "warhead" && (
                <Shell id="warheadRow">
                    <legend>warhead</legend>
                    <Field>
                        <label htmlFor="propFragments">fragments</label>
                        {box(
                            "fragments",
                            {
                                step: 1,
                                min: 1,
                                max: 64,
                                title: "How many pieces its casing flies out as. One is a single slug, a shaped charge's, which goes through armour; many spray a wider area.",
                            },
                            (fragments) => patch({ fragments }),
                        )}
                    </Field>
                    <Field>
                        <label htmlFor="propSpread">spread °</label>
                        {box(
                            "spread",
                            {
                                step: 5,
                                min: 0,
                                max: 180,
                                disabled: (spec.fragments ?? DEFAULT_WARHEAD_FRAGMENTS) <= 1,
                                title: `How wide it throws them, degrees, centred on its facing. The same again behind it, and lighter, slower fragments between; 180 throws them all round. Never narrower than its fragments need, ${radiansToDegrees(SPREAD_PER_FRAGMENT).toFixed(2)}° for each past the first, and none for a single slug, which goes straight ahead.`,
                            },
                            (degrees) => patch({ spread: degreesToRadians(Math.min(Math.max(degrees, 0), 180)) }),
                        )}
                    </Field>
                </Shell>
            )}
            {readsCraft(spec.kind) && (
                <CraftRows
                    editing={editing}
                    spec={spec}
                    library={library}
                    inFleet={inFleet}
                    flag={flag}
                    update={update}
                    keepNotes={notes("keep")}
                    slotsNotes={notes("slots")}
                    catapultNotes={notes("catapult")}
                    onEdit={onEditCraft}
                />
            )}
            {/* What tunes it rather than what it is: folded away, open or shut as it was left for the last module. */}
            <More id="settingsMore" open={folds.settings} onToggle={(event) => onFolds({ ...folds, settings: event.currentTarget.open })}>
                <summary>More settings</summary>
                {readsTurning(spec.kind) && (
                    <>
                        <Field id="turningRow">
                            <label htmlFor="propTurning">turning gear %</label>
                            {box(
                                "turning",
                                {
                                    step: 5,
                                    min: 1,
                                    max: MAX_TURNING * 100,
                                    title: `How much of the turret is turning gear, the ring and drive that swing it, per cent of the rest of it. More swings it faster and weighs what it is, and takes room from the loading gear, so a gun reloads slower and a beam holds on for less. ${TRAVERSE_GEAR_FRACTION * 100} by default.`,
                                },
                                (percent) => share("turning", percent, TRAVERSE_GEAR_FRACTION, 1, MAX_TURNING * 100),
                            )}
                        </Field>
                        {notes("turning")}
                    </>
                )}
                {readsFuse(spec.kind) && (
                    <Shell id="shellRow">
                        <legend>shell</legend>
                        <Field>
                            <label htmlFor="propFragments">fragments</label>
                            {box(
                                "fragments",
                                {
                                    step: 1,
                                    min: 0,
                                    max: 64,
                                    title: "How many fragments the round bursts into. Fragments meet every module, deck included, which is how a turret reaches a hull. One or fewer fires solid shot: all metal, never bursting.",
                                },
                                (fragments) => patch({ fragments }),
                            )}
                        </Field>
                        <Field>
                            <label htmlFor="propBurstSpeed">burst m/s</label>
                            {box(
                                "burstSpeed",
                                {
                                    step: 10,
                                    min: 1,
                                    disabled: !shells,
                                    title: "How fast the fragments leave the burst. Faster spreads them wider, and needs more of the shell to be charge, so a lighter shell that leaves the barrel faster.",
                                },
                                (burstSpeed) => patch({ burstSpeed }),
                            )}
                        </Field>
                        <Field>
                            <label htmlFor="propFuse">fuse s</label>
                            {box(
                                "fuse",
                                {
                                    step: 0.05,
                                    min: 0,
                                    disabled: !shells,
                                    title: "How long before its round would reach what it is aimed at it bursts, seconds. Longer spreads the fragments wider and thinner. Zero bursts at the aim point, which still counts on a miss or on what is behind the target.",
                                },
                                (fuse) => patch({ fuse }),
                            )}
                        </Field>
                    </Shell>
                )}
                {readsAmmoReserve(spec.kind) && (
                    <Field id="ammoReserveRow">
                        <label htmlFor="propAmmoReserve">ammo reserve s</label>
                        {box(
                            "ammoReserve",
                            {
                                step: 5,
                                min: 0,
                                title: `How long a refit in battle leaves this gun the metal to go on firing for, seconds. Its ship keeps back what all its working guns want between them, and its robots build only with the rest; mending may still use it. Zero leaves it none, as for a gun it can do without. ${AMMO_RESERVE} by default.`,
                            },
                            (seconds) =>
                                update((placement) => {
                                    const { ammoReserve: _, ...rest } = placement as ModuleSpec;
                                    return (seconds === AMMO_RESERVE ? rest : { ...rest, ammoReserve: Math.max(seconds, 0) }) as Placement;
                                }, true),
                        )}
                    </Field>
                )}
                {readsAmmoReserve(spec.kind) && notes("ammoReserve")}
                {readsReady(spec.kind) && (
                    <Field id="readyRow">
                        <label htmlFor="propReady">keep charged</label>
                        <input
                            id="propReady"
                            type="checkbox"
                            title="Kept charged and ready to fire the moment it bears, leaking a tenth of a pulse's power and fuel a second while it waits. Unticked, it charges only once it is on target, and may lose the target before it is ready."
                            checked={spec.ready === true}
                            onChange={(event) => flag("ready", event.target.checked)}
                        />
                    </Field>
                )}
                {readsSealing(spec.kind) && (
                    <>
                        <Field id="sealingRow">
                            <label htmlFor="propSealing">sealing mm</label>
                            {box(
                                "sealing",
                                {
                                    step: 5,
                                    min: 0,
                                    title: "How thick a self-sealing lining is inside the walls, millimetres. Thicker closes a hole faster, and closes wider ones; a hole wider than it can reach shrinks but stays open. It weighs, and takes room from the fuel. Zero never seals.",
                                },
                                (millimetres) => patch({ sealing: millimetres / 1000 }),
                            )}
                        </Field>
                        {notes("sealing")}
                    </>
                )}
                {readsTargetRate(spec.kind) && (
                    <Field id="targetRateRow">
                        <label htmlFor="propTargetRate">acquires every</label>
                        <select
                            id="propTargetRate"
                            title={`How often this ${spec.kind === "core" ? "core picks what its ship fights; the quickest core still working counts" : "weapon picks what it shoots at"}. It cannot pick again sooner, even with its target lost or out of its arc. Each step quicker takes longer to build and mend.`}
                            value={targetRateOf(spec)}
                            onChange={(event) =>
                                update((placement) => {
                                    const { targetRate: _, ...rest } = placement as ModuleSpec;
                                    const rate = Number(event.target.value);
                                    return (rate === 1 ? rest : { ...rest, targetRate: rate }) as Placement;
                                })
                            }
                        >
                            {Array.from({ length: MAX_TARGET_RATE }, (_, k) => k + 1).map((rate) => (
                                <option key={rate} value={rate}>
                                    {acquires === null ? `usual ÷ ${rate}` : `${numbers(acquires / rate, acquires / rate < 0.1 ? 3 : 2)} s`}
                                </option>
                            ))}
                        </select>
                    </Field>
                )}
                {readsPriority(spec.kind) && (
                    <Field id="priorityRow">
                        <label htmlFor="propPriority">priority</label>
                        {box(
                            "priority",
                            {
                                step: 1,
                                title: `How soon this part gets its ship's fuel, metal and charge when there is not enough to go round, and how soon it is mended: a higher number is served in full before a lower one gets any, and parts of the same number split what is left by what each wants. ${defaultPriority(spec.kind)} by default for this kind.`,
                            },
                            (priority) =>
                                update((placement) => {
                                    const { priority: _, ...rest } = placement as ModuleSpec;
                                    const whole = Math.round(priority);
                                    return (whole === defaultPriority(spec.kind) ? rest : { ...rest, priority: whole }) as Placement;
                                }, true),
                        )}
                    </Field>
                )}
                {readsDrainPriority(spec.kind) && (
                    <Field id="drainPriorityRow">
                        <label htmlFor="propDrainPriority">drain priority</label>
                        {box(
                            "drainPriority",
                            {
                                step: 1,
                                title: `Which tanks an engine burns from first: the highest priority it is connected to, then the next once those are dry. Tanks of the same priority drain together, and refuelling fills the lowest first. Zero by default; a warhead's ${WARHEAD_DRAIN_PRIORITY}, so it is burnt last.`,
                            },
                            (drainPriority) => patch({ drainPriority }),
                        )}
                    </Field>
                )}
                {readsComputing(spec.kind) && (
                    <Field id="computingRow">
                        <label htmlFor="propComputing">computing %</label>
                        {box(
                            "computing",
                            {
                                step: 5,
                                min: 0,
                                max: 100,
                                title: "How much of the core computes rather than holding fuel, metal and charge, per cent. More reaches modules further away; the circle it reaches is drawn round it. A core of 0.5 m³ or less is all computing. 10 by default.",
                            },
                            (percent) => share("computing", percent, CORE_COMPUTING_SHARE),
                        )}
                    </Field>
                )}
                {readsComputing(spec.kind) && (
                    <>
                        <Field id="landingGearRow">
                            <label htmlFor="propLandingGear">landing gear</label>
                            <input
                                id="propLandingGear"
                                type="checkbox"
                                disabled={!fighter}
                                title={
                                    fighter
                                        ? "Whether this core can bring the fighter down onto a friend's pad to be refuelled, rearmed or mended. Without it on any core, the fighter never lands, though it is still built on a pad and launched from one, and the core is simpler to build."
                                        : "Only a fighter lands on a pad."
                                }
                                checked={!fighter || spec.landingGear !== false}
                                onChange={(event) =>
                                    update((placement) => {
                                        const { landingGear: _, ...rest } = placement as ModuleSpec;
                                        // Absent when it has it, so a file only ever says the unusual thing.
                                        return (event.target.checked ? rest : { ...rest, landingGear: false }) as Placement;
                                    })
                                }
                            />
                        </Field>
                        {notes("landingGear")}
                    </>
                )}
                {readsComputing(spec.kind) &&
                    CORE_SHARE_KEYS.map((key, k) => (
                        <Fragment key={key}>
                            <Field id={`${key}Row`}>
                                <label htmlFor={`prop${key[0]!.toUpperCase()}${key.slice(1)}`}>{CORE_SHARE_LABELS[k]}</label>
                                {box(
                                    key,
                                    {
                                        step: 0.05,
                                        min: 0,
                                        disabled: spec[key] === undefined,
                                        title: `${CORE_SHARE_TITLES[k]} A weight against the core's other stores, scaled to fill its room past its computing; 0 leaves it out, and the core is simpler for it. Untick auto to set it.`,
                                    },
                                    (value) => storeShare(key, Math.max(0, value)),
                                )}
                                <label>
                                    <input
                                        type="checkbox"
                                        title="Stepped in by default once the core has room for a useful amount, in order: fuel, then a hold, a generator and a battery."
                                        checked={spec[key] === undefined}
                                        onChange={(event) => storeShare(key, event.target.checked ? undefined : CORE_SHARE_DEFAULTS[k]!)}
                                    />
                                    auto
                                </label>
                            </Field>
                            {notes(key)}
                        </Fragment>
                    ))}
                {readsRobotsPerBerth(spec.kind) && (
                    <>
                        <Field id="robotsPerBerthRow">
                            <label htmlFor="propRobotsPerBerth">robots per berth</label>
                            {box(
                                "robotsPerBerth",
                                {
                                    step: 0.5,
                                    min: 1,
                                    title: "How many robots it keeps for each berth while its ship is moored to a rock. The extra work the rock and wait there for a berth to come home to, and are left on it when the ship casts off, for this ship or a friend to take aboard later. 1 by default.",
                                },
                                (value) =>
                                    update((placement) => {
                                        const { robotsPerBerth: _, ...rest } = placement as ModuleSpec;
                                        const per = Math.max(1, value);
                                        // One to a berth is what a bay keeps when nothing says otherwise, so it is left unsaid.
                                        return (per > 1 ? { ...rest, robotsPerBerth: per } : rest) as Placement;
                                    }, true),
                            )}
                        </Field>
                        {notes("robotsPerBerth")}
                    </>
                )}
                <Field>
                    <label htmlFor="propNotes">notes</label>
                    <LiveText
                        id="propNotes"
                        multiline
                        placeholder="why this module is here"
                        value={spec.notes ?? ""}
                        onStart={editing.endGesture}
                        onDone={editing.endGesture}
                        onType={(typed) => {
                            const text = typed.trim();
                            update((placement) => {
                                const next = { ...placement };
                                if (text === "") delete next.notes;
                                else next.notes = text;
                                return next;
                            }, true);
                        }}
                    />
                </Field>
            </More>
            {figures()}
            <Buttons>
                <Button
                    id="propDuplicate"
                    title="Make this a shared part and place a second copy"
                    onClick={() => {
                        if (origin === null) return;
                        placeCopy(duplicatePlacement(doc.blueprint, origin));
                    }}
                >
                    Duplicate
                </Button>
                <Button
                    id="propMirrorCopy"
                    title={
                        joins
                            ? "Put this module on the mirrored side, so a reflected copy follows it on the other side of the centre line"
                            : "Make this a shared part and place a reflected copy on the other side of the centre line"
                    }
                    onClick={() => {
                        if (origin === null) return;
                        if (!joins) return placeCopy(mirrorPlacement(doc.blueprint, origin));
                        const joined = joinMirror(doc.blueprint, origin.path);
                        if (joined === null) return;
                        doc.apply(joined.blueprint);
                        doc.select(joined.path);
                        editing.refresh();
                    }}
                >
                    Mirror
                </Button>
                <TakeOut id="propTakeOut" editing={editing} path={origin === null ? null : origin.path} what="module" />
                <Button
                    id="propSelectAssembly"
                    disabled={within === null}
                    title={
                        within === null
                            ? "This module is not in an assembly"
                            : "Edit where the assembly sits, how far it is turned, and whether it is mirrored"
                    }
                    onClick={() => {
                        if (within === null) return;
                        // The copy the module was picked in, not whichever the layout drew first.
                        doc.selectAt(doc.selectedModules()[0] ?? 0, within);
                        editing.refresh();
                    }}
                >
                    Select assembly
                </Button>
                <Button id="propDelete" onClick={onDelete}>
                    Delete
                </Button>
            </Buttons>
        </section>
    );
}

/** The craft list's entry that makes a new craft rather than naming one; no design is called this. */
const NEW_CRAFT = "\u0000new";

/** What a pad or slipway builds, whether it sets out with one, how many it keeps, and which way a slipway lays it. */
function CraftRows({
    editing,
    spec,
    library,
    inFleet,
    flag,
    update,
    keepNotes,
    slotsNotes,
    catapultNotes,
    onEdit,
}: {
    readonly editing: ShipEditing;
    readonly spec: ModuleSpec;
    readonly library: Library<Blueprint>;
    readonly inFleet: DesignInFleet | null;
    readonly flag: (key: "docked" | "buildAnchored", on: boolean) => void;
    readonly update: (change: (placement: Placement) => Placement, continues?: boolean) => void;
    /** The figures that go under how many it keeps. */
    readonly keepNotes: ReactNode;
    /** The figures that go under a fighter bay's slots and its catapult. */
    readonly slotsNotes: ReactNode;
    readonly catapultNotes: ReactNode;
    readonly onEdit: ((craft: string) => void) | undefined;
}) {
    const { doc } = editing;
    const choices = craftChoices(doc.blueprint, spec.kind, library, inFleet);
    const options = [...choices].map(([name, blueprint]) => {
        // The copy aboard is what flies, so it is what is measured for the pad it is on.
        const own = name === doc.blueprint.name;
        const flown = name === spec.craft && !own ? (doc.blueprint.hangar?.[name] ?? blueprint) : blueprint;
        const design = asCraft(flown, spec.kind);
        // A slipway is turned for a ship that fits only turned, when it is picked.
        const fits =
            design !== null &&
            (spec.kind === "pad"
                ? padHolds(design, spec)
                : spec.kind === "fighterBay"
                  ? bayHolds(design, spec) > 0
                  : [spec.craftAngle ?? 0, 0, PI / 2].some((turn) => slipwayHolds(design, { ...spec, craftAngle: turn })));
        return {
            name,
            category: blueprint.category,
            label: `${name}${own ? " (itself)" : ""}${fits ? "" : spec.kind === "slipway" ? " ✗ too wide" : " ✗ too big"}`,
            holds: design === null || spec.kind !== "fighterBay" ? 0 : bayHolds(design, spec),
        };
    });
    if (spec.craft !== undefined && !choices.has(spec.craft)) {
        options.push({ name: spec.craft, category: undefined, label: `${spec.craft} ✗ missing`, holds: 0 });
    }
    options.sort((a, b) => byName(a.name, b.name));
    const chosen = options.find((option) => option.name === spec.craft);
    const named = spec.craft !== undefined;
    const turn = spec.craftAngle ?? 0;
    const lies = CRAFT_ANGLES.find(({ degrees }) => abs(degreesToRadians(degrees) - turn) < 1e-9);
    const pad = carriesFighters(spec.kind);
    // A bare core, for the editor to build on: a pad's or bay's a fighter, a slipway's not.
    const newCraft = (): Blueprint => {
        const taken = [
            doc.blueprint.name,
            ...choices.keys(),
            ...Object.keys(inFleet?.fleet.designs ?? {}),
            ...library.list().map((entry) => entry.name),
        ];
        const core: ModuleSpec = { ...DEFAULTS.core, x: 0, y: 0 };
        return { name: unusedName(pad ? "New fighter" : "New ship", taken), modules: [core], ...(pad ? { fighter: true } : {}) };
    };
    const editable = spec.craft !== undefined && spec.craft !== doc.blueprint.name && choices.has(spec.craft);

    return (
        <>
            <Field id="dockedRow">
                <WarnLabel htmlFor="propDocked" id="propDockedLabel" data-warn={chosen?.label.includes("✗") === true}>
                    {pad ? "fighter" : "builds"}
                </WarnLabel>
                <select
                    id="propDocked"
                    title="What this pad, hangar or slipway builds. A pad tends a fighter, the one it sets out with and the one it builds, marked ✗ when too big to lie inside it. A hangar holds any ship that fits in it, fighter or not, marked ✗ when one is too big for the bay; only a fighter comes back to it. A slipway builds any other ship, or this one, out of its face, marked ✗ when wider than it the way it lies."
                    value={spec.craft ?? ""}
                    onChange={(event) => {
                        const path = doc.selection;
                        if (path === null) return;
                        const name = event.target.value;
                        const craft = name === NEW_CRAFT ? newCraft() : name === "" ? null : (choices.get(name) ?? null);
                        editing.change(dockFighter(doc.blueprint, path, craft));
                    }}
                >
                    <option value="">none</option>
                    <option value={NEW_CRAFT}>{pad ? "new fighter…" : "new ship…"}</option>
                    {byCategory(options, (option) => option.category).map(([category, group]) => (
                        <optgroup key={category} label={category}>
                            {group.map((option) => (
                                <option key={option.name} value={option.name}>
                                    {option.label}
                                </option>
                            ))}
                        </optgroup>
                    ))}
                </select>
            </Field>
            {named && onEdit !== undefined && (
                <Buttons>
                    <Button
                        id="editCraft"
                        disabled={!editable}
                        title={
                            editable
                                ? `Edit ${spec.craft} for this ${spec.kind}, with a way back up to this ship`
                                : spec.craft === doc.blueprint.name
                                  ? "It builds this ship, which is the one being edited"
                                  : `${spec.craft} is missing`
                        }
                        onClick={() => spec.craft !== undefined && onEdit(spec.craft)}
                    >
                        {`Edit ${spec.craft ?? ""}`}
                    </Button>
                </Buttons>
            )}
            {/* Whether it sets out with one, how many it keeps and how it lies mean nothing until it names one. */}
            {named && spec.kind === "fighterBay" && (
                <Field id="bayDockedRow">
                    <label htmlFor="propBayDocked">sets out stowed</label>
                    <LiveNumber
                        id="propBayDocked"
                        step={1}
                        min={0}
                        title={`How many of its fighter set out stowed in the bay, up to the ${chosen?.holds ?? 0} it holds, each mended and filled from this ship's before it launches.`}
                        value={bayDocked(spec)}
                        onStart={editing.endGesture}
                        onDone={editing.endGesture}
                        onEdit={(value) => {
                            const docked = Math.max(0, Math.floor(value));
                            update((placement) => {
                                const { docked: _, ...rest } = placement as ModuleSpec;
                                return (docked > 0 ? { ...rest, docked } : rest) as Placement;
                            }, true);
                        }}
                    />
                </Field>
            )}
            {named && spec.kind === "fighterBay" && (
                <>
                    <Field id="baySlotsRow">
                        <label htmlFor="propBaySlots">slots</label>
                        <LiveNumber
                            id="propBaySlots"
                            step={1}
                            min={1}
                            title="How many of its fighter the bay has room for, each in a slot its size. A smaller fighter takes a whole slot, and a bigger one as many as it covers. What its slots and its catapult leave of its inside is workshop, which mends and builds: more slots hold more, and build slower. As many as fit by default."
                            value={spec.slots ?? chosen?.holds ?? 1}
                            onStart={editing.endGesture}
                            onDone={editing.endGesture}
                            onEdit={(value) => {
                                const slots = Math.max(1, Math.floor(value));
                                // No more set out stowed than it has slots for.
                                update((placement) => {
                                    const next = { ...(placement as ModuleSpec), slots };
                                    if (bayDocked(next) > slots) next.docked = slots;
                                    return next as Placement;
                                }, true);
                            }}
                        />
                    </Field>
                    {slotsNotes}
                    <Field id="bayCatapultRow">
                        <label htmlFor="propBayCatapult">catapult %</label>
                        <LiveNumber
                            id="propBayCatapult"
                            step={5}
                            min={0}
                            max={100}
                            title="How far its catapult reaches in from the door, per cent of the way from one fighter's length to the whole bay. Longer launches its fighters faster, and leaves less room for slots and workshop. The whole bay, 100, by default; 0 is just enough for a push out."
                            value={Math.round((spec.catapult ?? 1) * 1000) / 10}
                            onStart={editing.endGesture}
                            onDone={editing.endGesture}
                            onEdit={(value) => {
                                const catapult = Math.min(Math.max(value, 0), 100) / 100;
                                update((placement) => {
                                    const { catapult: _, ...rest } = placement as ModuleSpec;
                                    return (catapult < 1 ? { ...rest, catapult } : rest) as Placement;
                                }, true);
                            }}
                        />
                    </Field>
                    {catapultNotes}
                </>
            )}
            {named && spec.kind === "pad" && readsDocked(spec.kind) && (
                <Field id="padDockedRow">
                    <label htmlFor="propPadDocked">sets out docked</label>
                    <input
                        id="propPadDocked"
                        type="checkbox"
                        title="The pad sets out with its fighter docked on it, its tanks topped up from this ship's before it lifts off."
                        checked={spec.docked === true || (typeof spec.docked === "number" && spec.docked > 0)}
                        onChange={(event) => flag("docked", event.target.checked)}
                    />
                </Field>
            )}
            {named && (
                <Field id="buildAnchoredRow">
                    <label htmlFor="propBuildAnchored">builds anchored</label>
                    <input
                        id="propBuildAnchored"
                        type="checkbox"
                        title="Lays down a new craft only while this ship's claw holds something; a slipway works only then, and the claw holds on until what it builds is let go. Off, it builds wherever the ship is."
                        checked={spec.buildAnchored === true}
                        onChange={(event) => flag("buildAnchored", event.target.checked)}
                    />
                </Field>
            )}
            {named && (
                <Field id="keepRow">
                    <label htmlFor="propKeep">keep</label>
                    <LiveNumber
                        id="propKeep"
                        step={1}
                        min={0}
                        title="How many of what it builds it keeps in the fight, counting a fighter a pad sets out with: short of that, it builds another, paid for in this ship's metal and charge, one at a time. None by default."
                        value={moduleField(spec, "keep")}
                        onStart={editing.endGesture}
                        onDone={editing.endGesture}
                        onEdit={(value) => {
                            const keep = Math.max(0, Math.floor(value));
                            // None is what a pad keeps when nothing says otherwise, so it is left unsaid.
                            update((placement) => {
                                const { keep: _, ...rest } = placement as ModuleSpec;
                                return (keep > 0 ? { ...rest, keep } : rest) as Placement;
                            }, true);
                        }}
                    />
                </Field>
            )}
            {named && keepNotes}
            {named && readsCraftAngle(spec.kind) && (
                <Field id="craftAngleRow">
                    <label htmlFor="propCraftAngle">lies</label>
                    <select
                        id="propCraftAngle"
                        title="Which way the ship it builds lies on it. Bow first builds it out of the face bow leading; side first turns it a quarter, so a ship shorter than it is wide comes out across a slipway as wide as it is long. Picking a ship turns the slipway for you when only a turned ship fits."
                        value={lies?.degrees ?? radiansToDegrees(turn)}
                        onChange={(event) => {
                            const angle = degreesToRadians(Number(event.target.value));
                            update((placement) => {
                                if (!("kind" in placement)) return placement;
                                const { craftAngle: _, ...rest } = placement;
                                return angle === 0 ? rest : { ...rest, craftAngle: angle };
                            });
                        }}
                    >
                        {CRAFT_ANGLES.map(({ degrees, label }) => (
                            <option key={degrees} value={degrees}>
                                {label}
                            </option>
                        ))}
                        {lies === undefined && (
                            <option value={radiansToDegrees(turn)}>{`turned ${radiansToDegrees(turn).toFixed(0)}°`}</option>
                        )}
                    </select>
                </Field>
            )}
        </>
    );
}
