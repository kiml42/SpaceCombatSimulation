import { styled } from "@linaria/react";
import type { PointerEvent } from "react";
import { fighterBarred, type ModuleSpec, type ShipModuleKind } from "~/sim/index";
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
    readonly onAdd: (kind: ShipModuleKind) => void;
    /** Pressed, perhaps to be dragged onto the drawing. */
    readonly onPress?: (kind: ShipModuleKind, event: PointerEvent<HTMLElement>) => void;
    /** What a click would add of a kind, at the size it would arrive, which its tile shows. */
    readonly arriving: (kind: ShipModuleKind) => ModuleSpec;
    /** The kind to add next, shown as the thing to do: a blank ship's core. */
    readonly suggest?: ShipModuleKind | null;
    /** The kinds that may be added, the rest hidden: a skirmish's unlocked modules. Every kind where null. */
    readonly allowed?: readonly ShipModuleKind[] | null;
    /** Whether mirror mode is on: what is added gains a reflected copy across the centreline. */
    readonly mirror?: boolean;
    readonly onMirror?: (on: boolean) => void;
}

/** "2×1.5 m", without trailing zeroes, short enough for a tile. */
function sizeOf(spec: ModuleSpec): string {
    // Three figures at most, so the line stays short.
    const side = (metres: number): string => String(Number(metres.toFixed(metres >= 100 ? 0 : metres >= 10 ? 1 : 2)));
    return `${side(spec.length)}×${side(spec.width)} m`;
}

/** The core first, alone and unheaded: a ship has to have one, so it is the first thing to know about. */
const CORE_GROUP = {
    title: "",
    kinds: [{ kind: "core" as ShipModuleKind, label: "Core", title: "The ship's control compartment: every ship needs one" }],
};

/**
 * A tile for each kind of module, by what it is for, clicked to add one or dragged to put one where it goes.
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
    mirror = false,
    onMirror,
}: AddModuleProps) {
    const shown = (kind: ShipModuleKind): boolean => allowed === null || allowed.includes(kind);
    const groups = [CORE_GROUP, ...MODULE_GROUPS]
        .map((group) => ({ ...group, kinds: group.kinds.filter(({ kind }) => shown(kind)) }))
        .filter((group) => group.kinds.length > 0);
    const specs = new Map(groups.flatMap((group) => group.kinds.map(({ kind }) => [kind, arriving(kind)] as const)));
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
                                ? "Give every module added a reflected copy on the other side of the centreline. One on the centreline stays single."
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
                    {group.kinds.map(({ kind, label, title }) => {
                        const spec = specs.get(kind)!;
                        const barred = fighter ? fighterBarred(kind) : null;
                        return (
                            <Button
                                key={kind}
                                data-add={kind}
                                title={barred !== null ? `${sentence(barred)}.` : title}
                                variant={kind === suggest ? "primary" : "plain"}
                                disabled={barred !== null}
                                onClick={() => onAdd(kind)}
                                onPointerDown={(event) => onPress?.(kind, event)}
                            >
                                <PartThumb spec={spec} scale={thumbScale(spec, largest)} />
                                <Name>{label}</Name>
                                <Size>{sizeOf(spec)}</Size>
                            </Button>
                        );
                    })}
                </Group>
            ))}
        </Palette>
    );
}
