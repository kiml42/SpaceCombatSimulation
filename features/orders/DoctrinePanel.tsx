import { styled } from "@linaria/react";
import { useEffect, useState } from "react";
import { useSampled } from "~/features/battle/useSampled";
import { useLibrary } from "~/features/storage/useLibrary";
import {
    chosenOption,
    fieldRange,
    MOUNT_SECTIONS,
    SHIP_SECTIONS,
    shownNumber,
    shownRange,
    storedNumber,
    type DoctrineEntry,
    type DoctrineValues,
} from "~/editor/doctrine";
import { keyOf, mountsOf, shared, slotsOf, told, valuesOf, type BuildSlot } from "~/editor/doctrineParts";
import type { BattleView } from "~/host/battleView";
import { choices, type Choice } from "~/host/designChoices";
import { byCategory } from "~/editor/library";
import { mountAt, viewOf } from "~/render/picking";
import { padHolds, placementOf, slipwayHolds, type DoctrinePart, type ShipView, type Snapshot } from "~/sim/index";
import type { OrderState } from "./orderState";
import { Button, ToggleButton } from "~/ui/buttons/Button";
import { clampedText } from "~/ui/fields/clamp";
import { FieldLabel } from "~/ui/fields/FieldLabel";
import { PresetPicker } from "~/features/doctrine/PresetPicker";
import { presetFields } from "~/editor/doctrinePresets";

const Panel = styled.aside`
    position: absolute;
    top: 0;
    right: 0;
    bottom: 3rem;
    width: 19rem;
    max-width: 60vw;
    overflow-y: auto;
    padding: 0.5rem 0.7rem;
    border-left: 1px solid var(--colour-border);
    background: #0b0f16e6;

    h3 {
        margin: 0.6rem 0 0.1rem;
        color: var(--colour-text);
        font-size: 0.85rem;
    }

    h4 {
        margin: 0.3rem 0 0;
        color: var(--colour-muted);
        font-size: 0.8rem;
        font-weight: normal;
    }

    p {
        margin: 0.4rem 0 0;
        color: var(--colour-faint);
    }
`;

const Tabs = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin-bottom: 0.5rem;
`;

const Row = styled.label`
    display: flex;
    gap: 0.3rem;
    align-items: center;
    margin-bottom: 0.25rem;

    > span {
        flex: 1;
        color: var(--colour-muted);
    }

    &[data-told="true"] > span {
        color: var(--colour-warning);
    }

    input {
        width: 5.5rem;
    }

    select {
        max-width: 8rem;
    }
`;

/** The panel's own key, `P` on the battle, as the old viewer's. */
export const DOCTRINE_KEY = "p";

export interface DoctrinePanelProps {
    readonly view: BattleView;
    readonly state: OrderState;
    readonly shown: () => Snapshot | null;
}

/**
 * The doctrine of the picked ships: the ship's, its main and its secondary weapons', one placement's
 * mounts, picked by clicking one, and what its pads and slipways keep. Each box shows what the ships go
 * by, blank where they differ; an edit is a logged command for all of them, over their blueprints, and
 * clearing a box takes it back to theirs.
 */
export function DoctrinePanel({ view, state, shown }: DoctrinePanelProps) {
    const { ships: library } = useLibrary();
    const [part, setPart] = useState<DoctrinePart>("ship");
    // Read again whenever what the boxes show changes: an order told, a craft or keep changed, a refit.
    useSampled(() => {
        const at = shown();
        if (at === null) return "";
        return JSON.stringify(
            state.picked.map((i) => {
                const s = viewOf(at, i);
                return [
                    s?.override ?? null,
                    s?.keeps ?? null,
                    Object.entries(s?.crafts ?? {}).map(([slot, c]) => [slot, c.name]),
                    s?.currentStructure.turrets.length,
                    s?.blueprint?.name,
                ];
            }),
        );
    });

    const at = shown();
    const ships = at === null ? [] : state.picked.map((i) => viewOf(at, i)).filter((s): s is ShipView => s !== null);
    const one = ships.length === 1 ? ships[0]! : null;
    // A placement belongs to the one ship it was picked on.
    const showing: DoctrinePart = part.startsWith("placement:") && one === null ? "ship" : part;

    // With the panel open on one ship, a click on one of its mounts tells that placement.
    useEffect(() => {
        view.pickPart((ship, x, y) => {
            if (view.picked.length !== 1 || ship.ship !== view.picked[0]) return false;
            const module = mountAt(ship, x, y);
            const placement = module < 0 ? undefined : placementOf(keyOf(ship.currentStructure, module));
            if (placement === undefined) return false;
            setPart(`placement:${placement}`);
            return true;
        });
        return () => view.pickPart(null);
    }, [view]);

    // The mounts it is telling, outlined on the ship; as text, so the effect runs only when they change.
    const marked = JSON.stringify(
        showing.startsWith("placement:") && one?.ship !== undefined
            ? { ship: one.ship, modules: mountsOf(one.currentStructure, showing).map((t) => one.currentStructure.turrets[t]!.module) }
            : null,
    );
    useEffect(() => {
        view.mark(JSON.parse(marked) as { ship: number; modules: number[] } | null);
        return () => view.mark(null);
    }, [view, marked]);

    const issue = (field: string, value: number | null): void =>
        view.issue({ kind: "doctrine", ships: [...state.picked], part: showing, field, value });

    const parts: [DoctrinePart, string][] = [
        ["ship", "Ship"],
        ["main", "Main weapons"],
        ["secondary", "Secondary weapons"],
    ];
    if (showing.startsWith("placement:")) parts.push([showing, "This mount"]);

    const sections = (showing === "ship" ? SHIP_SECTIONS : MOUNT_SECTIONS)
        .map((section) => ({
            section,
            groups: section.groups
                .map((group) => ({
                    group,
                    boxes: group.entries.filter(
                        (row) =>
                            row.evolutionOnly !== true &&
                            shared(ships.flatMap((ship) => valuesOf(ship, showing, row))) !== null &&
                            // A ship's row is shown while it means something to any of them.
                            (showing !== "ship" ||
                                row.shown === undefined ||
                                ships.some((ship) => ship.doctrine !== undefined && row.shown!(ship.doctrine, null))),
                    ),
                }))
                .filter(({ boxes }) => boxes.length > 0),
        }))
        .filter(({ groups }) => groups.length > 0);
    const slots = showing === "ship" ? slotsOf(ships) : [];

    return (
        <Panel id="doctrinePanel" aria-label="Doctrine">
            <Tabs>
                {parts.map(([p, name]) => (
                    <ToggleButton key={p} pressed={p === showing} onPressedChange={() => setPart(p)}>
                        {name}
                    </ToggleButton>
                ))}
            </Tabs>
            {showing === "ship" && (
                <Row>
                    <span>Fight as</span>
                    <PresetPicker
                        onPick={(preset) => {
                            for (const { field, value } of presetFields(preset)) issue(field, value);
                        }}
                    />
                </Row>
            )}
            {sections.map(({ section, groups }) => (
                <div key={section.title}>
                    <h3>{section.title}</h3>
                    {groups.map(({ group, boxes }) => (
                        <div key={group.title}>
                            {/* A section of one group says it once. */}
                            {group.title !== section.title && <h4>{group.title}</h4>}
                            {boxes.map((row) => (
                                <DoctrineBox
                                    key={row.field}
                                    row={row}
                                    ships={ships}
                                    part={showing}
                                    onIssue={issue}
                                    onIssueTo={(ship, field, value) =>
                                        view.issue({ kind: "doctrine", ships: [ship], part: showing, field, value })
                                    }
                                />
                            ))}
                        </div>
                    ))}
                </div>
            ))}
            {sections.length === 0 && showing !== "ship" && <p>No such weapons</p>}
            {slots.length > 0 && (
                <>
                    <h3>Building</h3>
                    {slots.map((slot) => (
                        <BuildBox key={slot.key} slot={slot} ships={ships} library={choices(library)} view={view} picked={state.picked} />
                    ))}
                </>
            )}
            <Button
                title="Take all of this back to what the design says"
                onClick={() => view.issue({ kind: "resetDoctrine", ships: [...state.picked], part: showing })}
            >
                ↺ Revert all
            </Button>
            {one !== null && <p>Click a mount to tell it, and every copy of it, alone.</p>}
        </Panel>
    );
}

/** A box that tells its field when left or Enter is pressed, as an edit is a command, not every keystroke. */
function CommitBox({
    value,
    step,
    min,
    max,
    onCommit,
    label,
    field,
}: {
    readonly value: number | undefined;
    readonly step: number;
    readonly min?: number | undefined;
    readonly max?: number | undefined;
    readonly onCommit: (typed: string) => void;
    readonly label: string;
    /** The doctrine field it tells, where it tells one. */
    readonly field?: string;
}) {
    const shown = value === undefined ? "" : String(value);
    const commit = (input: HTMLInputElement): void => {
        input.value = clampedText(input) ?? input.value;
        if (input.value.trim() !== shown) onCommit(input.value.trim());
    };
    return (
        <input
            // Put back to what the ships now go by whenever that changes.
            key={shown}
            type="number"
            aria-label={label}
            data-field={field}
            step={step}
            min={min}
            max={max}
            defaultValue={shown}
            placeholder={value === undefined ? "mixed" : ""}
            onBlur={(event) => commit(event.target)}
            onKeyDown={(event) => event.key === "Enter" && commit(event.currentTarget)}
        />
    );
}

function DoctrineBox({
    row,
    ships,
    part,
    onIssue,
    onIssueTo,
}: {
    readonly row: DoctrineEntry;
    readonly ships: readonly ShipView[];
    readonly part: DoctrinePart;
    readonly onIssue: (field: string, value: number | null) => void;
    /** Tells one ship, for a choice that sets each ship's fields from what it holds. */
    readonly onIssueTo: (ship: number, field: string, value: number) => void;
}) {
    const stored = shared(ships.flatMap((ship) => valuesOf(ship, part, row))) ?? undefined;
    const says = ships.some((ship) => told(ship.override, part, row));
    // Never past what any of the ships holds for its partner, so no band is crossed.
    const range = fieldRange(row.field, (field) =>
        part === "ship" ? ships.flatMap((ship) => valuesOf(ship, part, { ...row, field })) : [],
    );
    const doctrines: { ship: number; values: DoctrineValues }[] =
        part === "ship"
            ? ships.flatMap((ship) =>
                  ship.doctrine === undefined || ship.ship === undefined ? [] : [{ ship: ship.ship, values: ship.doctrine }],
              )
            : [];
    // What is shown against no ship in particular: a percentage, but never metres, which differ from ship to ship.
    // A scale can depend on a ship's other fields, so each ship's number is shown and set through its own.
    const scales = doctrines.map(({ values }) => row.scale?.(values, null) ?? null);
    const scale = scales[0] ?? null;
    const own = doctrines.length > 0 && doctrines.length === ships.length;
    const shown = own
        ? (shared(
              doctrines.flatMap(({ values }, n) => {
                  const held = (values[row.half as "targeting" | "approach"] as unknown as Record<string, number>)[row.field];
                  return held === undefined ? [] : [Number(shownNumber(held, scales[n] ?? null))];
              }),
          ) ?? undefined)
        : stored === undefined
          ? undefined
          : Number(shownNumber(stored, scale));
    const issueShown = (typed: string): void => {
        if (typed === "" || !own) return onIssue(row.field, typed === "" ? null : storedNumber(Number(typed), scale));
        doctrines.forEach(({ ship }, n) => onIssueTo(ship, row.field, storedNumber(Number(typed), scales[n] ?? null)));
    };
    const option = row.options === undefined ? -1 : (shared(doctrines.map(({ values }) => chosenOption(row, values))) ?? undefined);
    const box = option !== undefined && row.options?.[option]?.box === true;
    const reset = says && (
        // Left of the box, so the box stays put as it comes and goes.
        <Button
            variant="icon"
            title="Back to its design"
            aria-label={`${row.label} back to its design`}
            onClick={() => onIssue(row.field, null)}
        >
            ↺
        </Button>
    );
    const input = (
        <CommitBox
            label={row.label}
            field={row.field}
            value={shown}
            step={scale?.step ?? row.step}
            {...shownRange(range, scale)}
            onCommit={issueShown}
        />
    );
    if (row.toggle !== undefined) {
        const on = row.toggle.on;
        return (
            <Row title={row.hint} data-told={says}>
                <FieldLabel>{row.label}</FieldLabel>
                {reset}
                <input
                    type="checkbox"
                    aria-label={row.label}
                    data-field={row.field}
                    checked={stored !== undefined && stored > 0}
                    onChange={(event) => onIssue(row.field, event.target.checked ? on : 0)}
                />
            </Row>
        );
    }
    if (row.options !== undefined) {
        const options = row.options;
        return (
            <>
                <Row title={row.hint} data-told={says}>
                    <FieldLabel>{row.label}</FieldLabel>
                    {reset}
                    <select
                        aria-label={row.label}
                        data-field={row.field}
                        value={option ?? ""}
                        onChange={(event) => {
                            const choice = options[Number(event.target.value)];
                            if (choice === undefined) return;
                            for (const { ship, values } of doctrines)
                                for (const [field, set] of Object.entries(choice.sets(values))) onIssueTo(ship, field, set);
                        }}
                    >
                        {option === undefined && <option value="">mixed</option>}
                        {options.map((choice, n) => (
                            <option key={choice.label} value={n}>
                                {choice.label}
                            </option>
                        ))}
                    </select>
                </Row>
                {box && (
                    <Row title={row.hint} data-told={says}>
                        <FieldLabel unit={scale?.unit ?? row.unit}>
                            {(option === undefined ? undefined : options[option]?.boxLabel) ?? "at or below"}
                        </FieldLabel>
                        {input}
                    </Row>
                )}
            </>
        );
    }
    return (
        <Row title={row.hint} data-told={says}>
            <FieldLabel unit={scale?.unit ?? row.unit}>{row.label}</FieldLabel>
            {reset}
            {input}
        </Row>
    );
}

function BuildBox({
    slot,
    ships,
    library,
    view,
    picked,
}: {
    readonly slot: BuildSlot;
    readonly ships: readonly ShipView[];
    readonly library: readonly Choice[];
    readonly view: BattleView;
    readonly picked: readonly number[];
}) {
    // What it builds: as designed, or anything in the library it could build.
    const buildable = library.filter((choice) =>
        slot.pad
            ? choice.design.fighter && padHolds(choice.design, slot.spec)
            : !choice.design.fighter && slipwayHolds(choice.design, slot.spec),
    );
    return (
        <Row title="What it builds, and how many of them it keeps in the fight">
            <span>{slot.label}</span>
            {ships.some((ship) => ship.crafts?.[slot.key] !== undefined) && (
                <Button
                    variant="icon"
                    title="Back to what its design builds"
                    onClick={() => view.issue({ kind: "craft", ships: [...picked], slot: slot.key, blueprint: null })}
                >
                    ↺
                </Button>
            )}
            <select
                aria-label={`${slot.label} builds`}
                value=""
                onChange={(event) => {
                    const choice = buildable[Number(event.target.value)];
                    if (event.target.value !== "" && choice !== undefined)
                        view.issue({ kind: "craft", ships: [...picked], slot: slot.key, blueprint: choice.blueprint });
                }}
            >
                <option value="">{slot.craft ?? "mixed"}</option>
                {byCategory(
                    buildable.map((choice, n) => ({ choice, n })),
                    ({ choice }) => choice.blueprint.category,
                ).map(([category, group]) => (
                    <optgroup key={category} label={category}>
                        {group.map(({ choice, n }) => (
                            <option key={choice.label} value={n}>
                                {choice.label}
                            </option>
                        ))}
                    </optgroup>
                ))}
            </select>
            <CommitBox
                label={`${slot.label} keeps`}
                value={slot.keep}
                step={1}
                min={0}
                onCommit={(typed) =>
                    view.issue({
                        kind: "keep",
                        ships: [...picked],
                        slot: slot.key,
                        keep: typed === "" ? null : Math.max(0, Math.floor(Number(typed))),
                    })
                }
            />
        </Row>
    );
}
