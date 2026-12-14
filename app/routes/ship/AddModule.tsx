import { styled } from "@linaria/react";
import type { PointerEvent } from "react";
import { fighterBarred, type ShipModuleKind } from "~/sim/index";
import { Button } from "~/ui/buttons/Button";
import { MODULE_GROUPS, sentence } from "./shipFields";

const Group = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    align-items: center;
    margin-bottom: 0.4rem;

    h3 {
        flex: 0 0 100%;
        margin: 0.2rem 0 0;
        color: var(--colour-muted);
        font-size: var(--font-size-small);
        font-weight: 400;
    }
`;

/** The core alone, across the panel: a ship has to have one, so it is the first thing to know about. */
const Core = styled.div`
    margin-bottom: 0.4rem;

    > button {
        width: 100%;
    }
`;

const Hint = styled.p`
    margin: 0 0 0.5rem;
    color: var(--colour-muted);
    font-size: var(--font-size-small);
`;

/** Pressed to be dragged, so a touch drags the module rather than scrolling the page. */
const Palette = styled.section`
    button {
        touch-action: none;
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
    /** The kind to add next, shown as the thing to do: a blank ship's core. */
    readonly suggest?: ShipModuleKind | null;
    /** The kinds that may be added, the rest hidden: a skirmish's unlocked modules. Every kind where null. */
    readonly allowed?: readonly ShipModuleKind[] | null;
}

/** A button for each kind of module, by what it is for, clicked to add one or dragged to put one where it goes. */
export function AddModule({ into, fighter, onAdd, onPress, suggest = null, allowed = null }: AddModuleProps) {
    const shown = (kind: ShipModuleKind): boolean => allowed === null || allowed.includes(kind);
    return (
        <Palette>
            <h2 id="addHeading">{into === null ? "Add a module" : `Add a module to ${into}`}</h2>
            <Hint>Click one to put it on the ship, or drag it where you want it.</Hint>
            <Core>
                <Button
                    data-add="core"
                    title="The ship's control compartment: every ship needs one"
                    variant={suggest === "core" ? "primary" : "plain"}
                    onClick={() => onAdd("core")}
                    onPointerDown={(event) => onPress?.("core", event)}
                >
                    Core
                </Button>
            </Core>
            {MODULE_GROUPS.filter((group) => group.kinds.some(({ kind }) => shown(kind))).map((group) => (
                <Group key={group.title}>
                    <h3>{group.title}</h3>
                    {group.kinds
                        .filter(({ kind }) => shown(kind))
                        .map(({ kind, label, title }) => (
                            <Button
                                key={kind}
                                data-add={kind}
                                title={fighter && fighterBarred(kind) !== null ? `${sentence(fighterBarred(kind)!)}.` : title}
                                variant={kind === suggest ? "primary" : "plain"}
                                disabled={fighter && fighterBarred(kind) !== null}
                                onClick={() => onAdd(kind)}
                                onPointerDown={(event) => onPress?.(kind, event)}
                            >
                                {label}
                            </Button>
                        ))}
                </Group>
            ))}
        </Palette>
    );
}
