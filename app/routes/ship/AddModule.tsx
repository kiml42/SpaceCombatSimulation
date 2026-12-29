import { styled } from "@linaria/react";
import type { PointerEvent } from "react";
import { canShape, fighterBarred, type ModuleSpec, type ShipModuleKind } from "~/sim/index";
import { Button, ToggleButton } from "~/ui/buttons/Button";
import { largestSide, PartThumb, thumbScale } from "./PartThumb";
import { MODULE_GROUPS, sentence } from "./shipFields";

/** Every part's tile the same size, as many to a row as fit. */
const Group = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(4.6rem, 1fr));
    gap: 0.3rem;
    margin-bottom: 0.5rem;

    h3 {
        grid-column: 1 / -1;
        margin: 0.2rem 0 0;
        color: var(--colour-muted);
        font-size: var(--font-size-small);
        font-weight: 400;
    }
`;

const Hint = styled.p`
    margin: 0 0 0.5rem;
    color: var(--colour-muted);
    font-size: var(--font-size-small);
`;

const Mirror = styled.div`
    margin-bottom: 0.5rem;
`;

/** Pressed to be dragged, so a touch drags the module rather than scrolling the page. */
const Palette = styled.section`
    button {
        display: flex;
        flex-direction: column;
        gap: 0.15rem;
        align-items: center;
        padding: 0.3rem 0.1rem;
        touch-action: none;
        line-height: 1.15;
    }
`;

/** One line each, cut short rather than wrapped, so no tile grows taller than the rest and moves the list. */
const Name = styled.span`
    max-width: 100%;
    overflow: hidden;
    font-size: var(--font-size-small);
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
`;

const Size = styled.span`
    max-width: 100%;
    overflow: hidden;
    color: var(--colour-muted);
    font-size: var(--font-size-small);
    letter-spacing: -0.04em;
    text-overflow: ellipsis;
    white-space: nowrap;

    [data-variant="primary"] & {
        color: inherit;
    }
`;

export interface AddModuleProps {
    /** The assembly a new module goes into, if one is selected. */
    readonly into: string | null;
    /** A fighter has no turrets. */
    readonly fighter: boolean;
    /** `triangle` for a hull part's triangle tile (`canShape`), which adds it with a corner cut off. */
    readonly onAdd: (kind: ShipModuleKind, triangle: boolean) => void;
    /** Pressed, perhaps to be dragged onto the drawing. */
    readonly onPress?: (kind: ShipModuleKind, triangle: boolean, event: PointerEvent<HTMLElement>) => void;
    /** What a click would add of a kind, at the size it would arrive, which its tile shows. */
    readonly arriving: (kind: ShipModuleKind, triangle: boolean) => ModuleSpec;
    /** The kind to add next, shown as the thing to do: a blank ship's core. */
    readonly suggest?: ShipModuleKind | null;
    /** The kinds that may be added, the rest hidden: a skirmish's unlocked modules. Every kind where null. */
    readonly allowed?: readonly ShipModuleKind[] | null;
    /** Those of the rest to show as locked instead, each with how far the player has got towards building it, 0 to 1. */
    readonly known?: Readonly<Partial<Record<ShipModuleKind, number>>>;
    /** Whether mirror mode is on: what is added gains a reflected copy across the centre line. */
    readonly mirror?: boolean;
    readonly onMirror?: (on: boolean) => void;
}

/** "2×1.5 m", without trailing zeroes, short enough for a tile. */
function sizeOf(spec: ModuleSpec): string {
    // Three figures at most, so the line stays short.
    const side = (metres: number): string => String(Number(metres.toFixed(metres >= 100 ? 0 : metres >= 10 ? 1 : 2)));
    return `${side(spec.length)}×${side(spec.width)} m`;
}

const NONE_KNOWN: NonNullable<AddModuleProps["known"]> = {};

/** "40%", and never all of it for one still locked. */
const percent = (share: number): string => `${Math.min(99, Math.round(share * 100))}%`;

/** Why a kind that may not be added is not. */
const locks = (learnt: number): string =>
    `not unlocked yet: ${percent(learnt)} of the experience it takes. Take more of them apart to learn how to build one`;

/** The core first, alone and unheaded: a ship has to have one, so it is the first thing to know about. */
const CORE_GROUP = {
    title: "",
    kinds: [{ kind: "core" as ShipModuleKind, label: "Core", title: "The ship's control compartment: every ship needs one" }],
};

interface Tile {
    readonly kind: ShipModuleKind;
    readonly triangle: boolean;
    readonly label: string;
    readonly title?: string;
}

/** A kind that can be a triangle offered as one too, straight after its box, so the player sees it can be. */
function withTriangles(kinds: readonly { kind: ShipModuleKind; label: string; title?: string }[]): Tile[] {
    return kinds.flatMap((tile) =>
        canShape(tile.kind)
            ? [
                  { ...tile, triangle: false },
                  {
                      kind: tile.kind,
                      triangle: true,
                      label: `${tile.label} wedge`,
                      title: `${tile.label} as a triangle, each corner dragged on its own. Untick "triangle" to square it off`,
                  },
              ]
            : [{ ...tile, triangle: false }],
    );
}

/** The tile's `data-add`: its kind, and "-wedge" after it for a triangle. */
function tileKey(tile: Tile): string {
    return tile.triangle ? `${tile.kind}-wedge` : tile.kind;
}

/**
 * A tile for each kind of module, and a triangle tile for each that can be one, by what it is for, clicked to add one or dragged to put one where it goes.
 * Each shows the part at the size it would arrive, a bigger part drawn bigger (`thumbScale`).
 */
export function AddModule({
    into,
    fighter,
    onAdd,
    onPress,
    arriving,
    suggest = null,
    allowed = null,
    known = NONE_KNOWN,
    mirror = false,
    onMirror,
}: AddModuleProps) {
    const locked = (kind: ShipModuleKind): boolean => allowed !== null && !allowed.includes(kind);
    const shown = (kind: ShipModuleKind): boolean => !locked(kind) || known[kind] !== undefined;
    const groups = [CORE_GROUP, ...MODULE_GROUPS]
        .map((group) => ({ ...group, kinds: withTriangles(group.kinds.filter(({ kind }) => shown(kind))) }))
        .filter((group) => group.kinds.length > 0);
    const specs = new Map(
        groups.flatMap((group) => group.kinds.map((tile) => [tileKey(tile), arriving(tile.kind, tile.triangle)] as const)),
    );
    const largest = largestSide([...specs.values()]);
    return (
        <Palette>
            <h2 id="addHeading">{into === null ? "Add a module" : `Add a module to ${into}`}</h2>
            <Hint>Click one to put it on the ship, or drag it where you want it.</Hint>
            {onMirror !== undefined && (
                <Mirror>
                    <ToggleButton
                        id="mirrorMode"
                        title={
                            into === null
                                ? "Give every module added a reflected copy on the other side of the centre line. One on the centre line stays single."
                                : "Mirror mode adds to the mirrored side, which it cannot do while an assembly is selected"
                        }
                        pressed={mirror}
                        onPressedChange={onMirror}
                    >
                        Mirror mode
                    </ToggleButton>
                </Mirror>
            )}
            {groups.map((group) => (
                <Group key={group.title || "core"}>
                    {group.title !== "" && <h3>{group.title}</h3>}
                    {group.kinds.map((tile) => {
                        const { kind, triangle, label, title } = tile;
                        const key = tileKey(tile);
                        const spec = specs.get(key)!;
                        const barred = locked(kind) ? locks(known[kind] ?? 0) : fighter ? fighterBarred(kind) : null;
                        return (
                            <Button
                                key={key}
                                data-add={key}
                                data-locked={locked(kind) || undefined}
                                title={barred !== null ? `${sentence(barred)}.` : title}
                                variant={kind === suggest && !triangle ? "primary" : "plain"}
                                disabled={barred !== null}
                                onClick={() => onAdd(kind, triangle)}
                                onPointerDown={(event) => onPress?.(kind, triangle, event)}
                            >
                                <PartThumb spec={spec} scale={thumbScale(spec, largest)} />
                                <Name>{locked(kind) ? `🔒 ${label}` : label}</Name>
                                <Size>{locked(kind) ? `${percent(known[kind] ?? 0)} learnt` : sizeOf(spec)}</Size>
                            </Button>
                        );
                    })}
                </Group>
            ))}
        </Palette>
    );
}
