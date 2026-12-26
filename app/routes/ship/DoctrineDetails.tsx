import { styled } from "@linaria/react";
import { Fragment, useRef } from "react";
import {
    chosenOption,
    describedValue,
    fieldRange,
    shownNumber,
    shownRange,
    storedNumber,
    withinRange,
    kindName,
    mountDefault,
    mountSummary,
    MOUNT_SECTIONS,
    WARHEAD_SECTIONS,
    shipDefault,
    shipSummary,
    SHIP_SECTIONS,
    withMountField,
    withShipField,
    type DoctrineContext,
    type DoctrineEntry,
    type DoctrineScale,
    type DoctrineSection,
    type DoctrineValues,
} from "~/editor/doctrine";
import { updatePlacement } from "~/editor/edit";
import { presetDoctrine } from "~/editor/doctrinePresets";
import { PresetPicker } from "~/features/doctrine/PresetPicker";
import { designStats, moduleReadout, type Envelopes } from "~/editor/stats";
import {
    DEFAULT_DOCTRINE,
    defaultTargeting,
    inReachDesign,
    isWeaponMount,
    resolveTargeting,
    SHIP_TARGETING_FIELDS,
    type ModuleSpec,
    type Placement,
    berthsRobots,
} from "~/sim/index";
import { Button } from "~/ui/buttons/Button";
import { FieldLabel } from "~/ui/fields/FieldLabel";
import { LiveText } from "~/ui/fields/LiveText";
import { Buttons, Field } from "./shipLayout";
import type { ShipEditing } from "./shipEditing";

/*
 * Always there, but each section shut by default and quiet when shut: building a
 * ship is the common case, and a heading with what it changes is all a section
 * owes someone who is not setting doctrine.
 */
const Doctrine = styled.section`
    margin-top: 0.7rem;
    padding-top: 0.6rem;
    border-top: 1px solid var(--colour-border);

    > header {
        color: var(--colour-muted);
    }

    > header span {
        color: var(--colour-heading);
    }

    summary {
        margin: 0.8rem 0 0.4rem;
        color: var(--colour-muted);
        cursor: pointer;
        font-size: var(--font-size-small);
    }

    summary:hover {
        color: var(--colour-text);
    }

    summary h3 {
        display: inline;
        margin: 0;
        font-size: inherit;
        font-weight: 400;
        letter-spacing: 0.08em;
        text-transform: uppercase;
    }

    summary span {
        display: block;
        margin: 0.15rem 0 0 1.1em;
        color: var(--colour-warning);
    }

    h4 {
        margin: 0.5rem 0 0.3rem;
        color: var(--colour-muted);
        font-size: var(--font-size-small);
        font-weight: 400;
    }

    /* Muted rather than faint: it is always shown, so it has to be readable. */
    p {
        margin: 0.5rem 0 0;
        color: var(--colour-muted);
    }

    /* A stated number stands out from the ones still at their default. */
    input[data-stated="true"] {
        border-color: #4a3f24;
        color: var(--colour-warning);
    }
`;

/* Under its box rather than beside it, as a long one would squeeze the box to nothing. */
const Absolute = styled.span`
    flex-basis: 100%;
    margin: -0.15rem 0 0.15rem 6.9rem;
    color: var(--colour-faint);
    font-size: var(--font-size-small);
`;

/** The fields a choice can set that are a ship's targeting, rather than its approach. */
const TARGETING: ReadonlySet<string> = new Set(SHIP_TARGETING_FIELDS);

const DoctrineField = styled(Field)`
    flex-wrap: wrap;

    /* A choice is read whole: too wide beside its label, it goes under it. */
    > select {
        flex: 1 0 auto;
    }
`;

/** Which sections are open, by `scope` and title, so the next module picked opens as this one was left. */
export type DoctrineOpen = ReadonlySet<string>;

/**
 * The boxes of one doctrine, laid out by what each decision is about. Every box
 * says what its number comes to for this ship, and is left out while a setting
 * above it has made it mean nothing. Empty is the default, shown as the
 * placeholder: what the box will do if left alone.
 */
/** What is typed into a box, in what its field stores: as typed where it is not a number yet. */
function storedText(typed: string, scale: DoctrineScale | null): string {
    const text = typed.trim();
    return scale === null || text === "" || !Number.isFinite(Number(text)) ? typed : String(storedNumber(Number(text), scale));
}

/** What a row's partner in its band holds, by field: nothing for a field with none. */
function partnerIn(values: DoctrineValues, row: DoctrineEntry): (field: string) => number[] {
    return (field) => (row.half === "approach" ? [(values.approach as unknown as Record<string, number>)[field]!] : []);
}

export function DoctrineBoxes({
    scope,
    sections,
    values,
    context,
    held,
    fallback,
    open,
    onOpen,
    onType,
    onChoose,
    onStart,
}: {
    readonly scope: "mount" | "ship";
    readonly sections: readonly DoctrineSection[];
    readonly values: DoctrineValues;
    readonly context: DoctrineContext | null;
    readonly held: (row: DoctrineEntry) => number | undefined;
    readonly fallback: (row: DoctrineEntry) => number;
    readonly open: DoctrineOpen;
    readonly onOpen: (open: DoctrineOpen) => void;
    /** What is typed, in what the field stores. */
    readonly onType: (row: DoctrineEntry, typed: string) => void;
    /** A dropdown's choice: the approach fields it sets. */
    readonly onChoose?: (sets: Readonly<Record<string, number>>, typing?: boolean) => void;
    readonly onStart: () => void;
}) {
    // A worked-out box sets its fields from the doctrine as it was entered, so each key starts from there, not from the last.
    const entered = useRef<DoctrineValues | null>(null);
    /** What a box states, or undefined where it is left to the default. */
    const stated = (row: DoctrineEntry): number | undefined => {
        const value = held(row);
        return value === undefined || value === fallback(row) ? undefined : value;
    };
    return sections.map((section, index) => {
        const key = `${scope}:${section.title}`;
        const changes = section.groups
            .flatMap((group) => group.entries)
            // What this ship's panel has no box for, it does not list either: a distance it holds at says its range cap.
            .filter((row) => row.evolutionOnly === true || row.shown === undefined || row.shown(values, context))
            .flatMap((row) => {
                const derived = row.derived?.(values, context) ?? null;
                // A distance worked out from several fields is a change when any of them is.
                const value = derived?.fields.some((field) => stated({ ...row, field }) !== undefined)
                    ? (held(row) ?? fallback(row))
                    : stated(row);
                const label = derived?.label ?? row.label;
                return value === undefined ? [] : [`${label} ${describedValue(row, values, context, value)}`];
            });
        const note = section.note?.(context) ?? null;
        const groups = section.groups
            .map((group) => ({
                group,
                rows: group.entries.filter((row) => row.evolutionOnly !== true && (row.shown === undefined || row.shown(values, context))),
            }))
            .filter(({ rows }) => rows.length > 0);
        return (
            <details
                key={section.title}
                id={`${scope}DoctrineSection${index}`}
                open={open.has(key)}
                onToggle={(event) => {
                    if (event.currentTarget.open === open.has(key)) return;
                    const next = new Set(open);
                    if (event.currentTarget.open) next.add(key);
                    else next.delete(key);
                    onOpen(next);
                }}
            >
                <summary>
                    <h3>{section.title}</h3>
                    {changes.length > 0 && <span id={`${scope}DoctrineSection${index}Changes`}>{changes.join(", ")}</span>}
                </summary>
                {note !== null && <p>{note}</p>}
                {groups.map(({ group, rows }) => (
                    <div key={group.title}>
                        {/* A section of one group says it once. */}
                        {group.title !== section.title && <h4>{group.title}</h4>}
                        {rows.map((row) => {
                            const id = `doctrine-${row.half}-${row.field}`;
                            const value = stated(row);
                            const scale = row.scale?.(values, context) ?? null;
                            const shown = value === undefined ? "" : shownNumber(value, scale);
                            const absolute = context === null ? "" : (row.absolute?.(values, context) ?? "");
                            const range = shownRange(fieldRange(row.field, partnerIn(values, row)), scale);
                            const input = (
                                <LiveText
                                    id={id}
                                    type="number"
                                    step={scale?.step ?? row.step}
                                    min={range.min}
                                    max={range.max}
                                    title={row.hint}
                                    placeholder={shownNumber(fallback(row), scale)}
                                    stepFrom={Number(shownNumber(fallback(row), scale))}
                                    data-stated={shown !== ""}
                                    value={shown}
                                    onStart={onStart}
                                    onType={(typed) => onType(row, storedText(typed, scale))}
                                />
                            );
                            const readout = absolute !== "" && <Absolute>{absolute}</Absolute>;
                            const derived = row.derived?.(values, context) ?? null;
                            if (derived !== null) {
                                const of = (field: string): DoctrineEntry => ({ ...row, field });
                                const said = derived.fields.some((field) => stated(of(field)) !== undefined);
                                const text = String(Number(derived.value.toFixed(derived.digits)));
                                return (
                                    <DoctrineField key={row.field} title={row.hint}>
                                        <FieldLabel htmlFor={id} unit={derived.unit}>
                                            {derived.label}
                                        </FieldLabel>
                                        <LiveText
                                            id={id}
                                            type="number"
                                            step={derived.step}
                                            min={0}
                                            title={row.hint}
                                            placeholder={text}
                                            stepFrom={Number(text)}
                                            data-stated={said}
                                            value={said ? text : ""}
                                            onStart={() => {
                                                entered.current = values;
                                                onStart();
                                            }}
                                            onType={(typed) => {
                                                const typedText = typed.trim();
                                                if (typedText === "") {
                                                    // Its own fields go back to their defaults, and any other it rescales to as it was entered.
                                                    const from = entered.current ?? values;
                                                    const others = Object.keys(derived.sets(derived.value)).filter(
                                                        (field) => !derived.fields.includes(field),
                                                    );
                                                    onChoose?.(
                                                        {
                                                            ...Object.fromEntries(
                                                                others.map((field) => [
                                                                    field,
                                                                    (from.approach as unknown as Record<string, number>)[field]!,
                                                                ]),
                                                            ),
                                                            ...Object.fromEntries(
                                                                derived.fields.map((field) => [field, fallback(of(field))]),
                                                            ),
                                                        },
                                                        true,
                                                    );
                                                } else if (Number.isFinite(Number(typedText)) && Number(typedText) >= 0)
                                                    onChoose?.(
                                                        (row.derived?.(entered.current ?? values, context) ?? derived).sets(
                                                            Number(typedText),
                                                        ),
                                                        true,
                                                    );
                                            }}
                                        />
                                        {readout}
                                    </DoctrineField>
                                );
                            }
                            const unit = scale?.unit ?? row.unit;
                            if (row.toggle !== undefined) {
                                const on = row.toggle.on;
                                return (
                                    <DoctrineField key={row.field} title={row.hint}>
                                        <FieldLabel htmlFor={id}>{row.label}</FieldLabel>
                                        <input
                                            id={id}
                                            type="checkbox"
                                            checked={(held(row) ?? fallback(row)) > 0}
                                            title={row.hint}
                                            onChange={(event) => onType(row, event.target.checked ? String(on) : "0")}
                                        />
                                        {readout}
                                    </DoctrineField>
                                );
                            }
                            if (row.options !== undefined) {
                                const options = row.options;
                                const option = chosenOption(row, values);
                                // A choice that needs a number gets the box on a row of its own, under the dropdown.
                                return (
                                    <Fragment key={row.field}>
                                        <DoctrineField title={row.hint}>
                                            <FieldLabel htmlFor={`${id}-choice`}>{row.label}</FieldLabel>
                                            <select
                                                id={`${id}-choice`}
                                                title={row.hint}
                                                value={option}
                                                onChange={(event) => onChoose?.(options[Number(event.target.value)]!.sets(values))}
                                            >
                                                {options.map((choice, n) => (
                                                    <option key={choice.label} value={n}>
                                                        {choice.label}
                                                    </option>
                                                ))}
                                            </select>
                                        </DoctrineField>
                                        {options[option]?.box === true && (
                                            <DoctrineField title={row.hint}>
                                                <FieldLabel htmlFor={id} unit={unit}>
                                                    {options[option]?.boxLabel ?? "at or below"}
                                                </FieldLabel>
                                                {input}
                                                {readout}
                                            </DoctrineField>
                                        )}
                                    </Fragment>
                                );
                            }
                            return (
                                <DoctrineField key={row.field} title={row.hint}>
                                    <FieldLabel htmlFor={id} unit={unit}>
                                        {row.label}
                                    </FieldLabel>
                                    {input}
                                    {readout}
                                </DoctrineField>
                            );
                        })}
                    </div>
                ))}
            </details>
        );
    });
}

/**
 * Which doctrine the selected module is about, if any. A weapon is asked what
 * it shoots at, and a core what its ship does — the ship's one doctrine, since
 * a core is only where it is edited from. Anything else is asked nothing.
 */
export function DoctrineDetails({
    editing,
    spec,
    envelope,
    open,
    onOpen,
}: {
    readonly editing: ShipEditing;
    readonly spec: ModuleSpec;
    readonly envelope: Envelopes | null;
    readonly open: DoctrineOpen;
    readonly onOpen: (open: DoctrineOpen) => void;
}) {
    const { doc } = editing;
    const weapon = isWeaponMount(spec.kind) || spec.kind === "warhead";
    const core = spec.kind === "core";
    if (!weapon && !core) return null;

    /** What relative numbers are said in terms of: the ship being edited. */
    const context = (fireRange: number | null = null): DoctrineContext | null => {
        const design = doc.view.design;
        if (design === null || envelope === null) return null;
        const stats = designStats(inReachDesign(design), envelope);
        const count = (kind: string): number => design.modules.filter((m) => m.spec.kind === kind).length;
        return {
            mass: design.mass,
            radius: design.radius,
            reach: design.reach,
            accelFore: stats.accelFore,
            accelAft: stats.accelAft,
            brakeHolding: stats.brakeHolding,
            brakeTurned: stats.brakeTurned,
            guns: design.turrets.filter((turret) => turret.main).length,
            fireRange,
            lands: !design.fighter || design.cores.some((core) => design.modules[core]!.spec.landingGear !== false),
            fighter: design.fighter,
            ports: count("port"),
            claws: count("claw"),
            robots: design.modules.filter((module) => berthsRobots(module.spec)).length,
            gives:
                design.modules.filter((module) => berthsRobots(module.spec)).length +
                    count("slipway") +
                    count("pad") +
                    count("fighterBay") +
                    count("port") >
                0,
        };
    };
    /** An empty box takes the statement back out, rather than writing a zero. */
    const typedValue = (typed: string): number | null | undefined => {
        const text = typed.trim();
        if (text !== "" && !Number.isFinite(Number(text))) return undefined;
        return text === "" ? null : Number(text);
    };

    if (weapon) {
        const held = (spec.targeting ?? {}) as Record<string, number | undefined>;
        const index = doc.selectedModules()[0] ?? -1;
        const design = doc.view.design;
        // A warhead's is its compiled reach, which its doctrine's fire range already takes its share of.
        const fireRange =
            spec.kind === "warhead"
                ? (design?.warheads.find((head) => design.modules[head.module]!.index === index)?.reach ?? null)
                : (moduleReadout(doc.view.modules[index] ?? spec, doc.view.modules, index, design?.radius ?? 0).gun?.triggerRange ?? null);
        return (
            <Doctrine id="mountDoctrine">
                <header>
                    What it shoots at — <span id="mountDoctrineSummary">{mountSummary(spec.kind, spec.targeting)}</span>
                </header>
                <div id="mountDoctrineFields">
                    <DoctrineBoxes
                        scope="mount"
                        open={open}
                        onOpen={onOpen}
                        sections={spec.kind === "warhead" ? WARHEAD_SECTIONS : MOUNT_SECTIONS}
                        values={{
                            targeting: resolveTargeting(spec.targeting, defaultTargeting(spec.kind)),
                            approach: (doc.blueprint.doctrine ?? DEFAULT_DOCTRINE).approach,
                        }}
                        context={context(fireRange)}
                        held={(row) => held[row.field]}
                        fallback={(row) => mountDefault(spec.kind, row.field)}
                        onStart={editing.endGesture}
                        onType={(row, typed) => {
                            let value = typedValue(typed);
                            const path = doc.selection;
                            if (value === undefined || path === null) return;
                            // What the archetype already does is not a statement, so the file stops carrying one.
                            if (value === mountDefault(spec.kind, row.field)) value = null;
                            editing.change(
                                updatePlacement(doc.blueprint, path, (placement) => {
                                    const next = { ...placement } as ModuleSpec;
                                    const targeting = withMountField(next.targeting, row.field, value);
                                    if (targeting === undefined) delete next.targeting;
                                    else next.targeting = targeting;
                                    return next as Placement;
                                }),
                                true,
                            );
                        }}
                    />
                </div>
                <p>Empty is this archetype&apos;s own default. Clear a box to go back to it.</p>
                <Buttons>
                    <Button
                        id="mountDoctrineReset"
                        disabled={spec.targeting === undefined}
                        title={`Take this ${kindName(spec.kind)} back to what its archetype does`}
                        onClick={() => {
                            const path = doc.selection;
                            if (path === null) return;
                            editing.change(
                                updatePlacement(doc.blueprint, path, (placement) => {
                                    const next = { ...placement } as ModuleSpec;
                                    delete next.targeting;
                                    return next as Placement;
                                }),
                            );
                        }}
                    >
                        Back to default
                    </Button>
                </Buttons>
            </Doctrine>
        );
    }

    const doctrine = doc.blueprint.doctrine;
    return (
        <Doctrine id="shipDoctrine">
            <header>
                What the ship does — <span id="shipDoctrineSummary">{shipSummary(doctrine)}</span>
            </header>
            <Field>
                <label htmlFor="shipDoctrinePreset">Fight as</label>
                <PresetPicker
                    id="shipDoctrinePreset"
                    onPick={(preset) => {
                        const changed = presetDoctrine(preset);
                        const next = { ...doc.blueprint };
                        if (changed === undefined) delete next.doctrine;
                        else next.doctrine = changed;
                        editing.change(next);
                    }}
                />
            </Field>
            <div id="shipDoctrineFields">
                <DoctrineBoxes
                    scope="ship"
                    open={open}
                    onOpen={onOpen}
                    sections={SHIP_SECTIONS}
                    values={doctrine ?? DEFAULT_DOCTRINE}
                    context={context()}
                    held={(row) =>
                        (doctrine?.[row.half as "targeting" | "approach"] as unknown as Record<string, number> | undefined)?.[row.field]
                    }
                    fallback={(row) => shipDefault(row.half as "targeting" | "approach", row.field)}
                    onStart={editing.endGesture}
                    onChoose={(sets, typing) => {
                        let changed = doc.blueprint.doctrine;
                        for (const [field, value] of Object.entries(sets))
                            changed = withShipField(changed, TARGETING.has(field) ? "targeting" : "approach", field, value);
                        const next = { ...doc.blueprint };
                        if (changed === undefined) delete next.doctrine;
                        else next.doctrine = changed;
                        editing.change(next, typing === true);
                    }}
                    onType={(row, typed) => {
                        let value = typedValue(typed);
                        if (value === undefined) return;
                        // Never past its partner, so the least and most of a band cannot cross; nor emptied to a default that would.
                        const half = row.half as "targeting" | "approach";
                        const meant = value ?? shipDefault(half, row.field);
                        const kept = withinRange(meant, fieldRange(row.field, partnerIn(doctrine ?? DEFAULT_DOCTRINE, row)));
                        if (kept !== meant) value = kept;
                        const changed = withShipField(doc.blueprint.doctrine, half, row.field, value);
                        const next = { ...doc.blueprint };
                        if (changed === undefined) delete next.doctrine;
                        else next.doctrine = changed;
                        editing.change(next, true);
                    }}
                />
            </div>
            <p>The ship&apos;s own doctrine, not this core&apos;s. Empty is the default.</p>
            <Buttons>
                <Button
                    id="shipDoctrineReset"
                    disabled={doctrine === undefined}
                    onClick={() => {
                        const next = { ...doc.blueprint };
                        delete next.doctrine;
                        editing.change(next);
                    }}
                >
                    Back to default
                </Button>
            </Buttons>
        </Doctrine>
    );
}
