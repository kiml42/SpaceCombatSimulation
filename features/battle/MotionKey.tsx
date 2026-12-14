import { styled } from "@linaria/react";
import { useMemo, useState } from "react";
import type { BattleView } from "~/host/battleView";
import { motionRows, type MotionRow } from "~/render/canvas2d";
import { viewOf } from "~/render/picking";
import type { Snapshot } from "~/sim/index";
import { useSmallScreen } from "~/features/layout/useSmallScreen";
import { ToggleButton } from "~/ui/buttons/Button";
import { useSampled } from "./useSampled";

const Corner = styled.div`
    position: absolute;
    top: 0;
    left: var(--strips-left, 0);
`;

const Card = styled.table`
    padding: 0.4rem 0.7rem;
    border: 1px solid var(--colour-border);
    border-width: 0 1px 1px 0;
    background: #0b0f16d9;
    font-size: 0.8rem;
    border-spacing: 0.5rem 0.1rem;

    td:last-child {
        text-align: right;
        font-variant-numeric: tabular-nums;
    }
`;

const Swatch = styled.span`
    display: inline-block;
    width: 1.2rem;
    height: 2px;
    vertical-align: middle;
`;

/**
 * What each arrow round a selected ship stands for, in its colour, and how big it is; the last row the whole.
 * On a phone it starts folded behind a button, so it does not cover the battle.
 */
export function MotionKey({ rows }: { readonly rows: readonly MotionRow[] }) {
    const small = useSmallScreen();
    const [open, setOpen] = useState(false);
    if (rows.length === 0) return null;
    return (
        <Corner>
            {small && (
                <ToggleButton id="motionKeyToggle" pressed={open} onPressedChange={setOpen}>
                    Arrows
                </ToggleButton>
            )}
            {(!small || open) && <Table rows={rows} />}
        </Corner>
    );
}

function Table({ rows }: { readonly rows: readonly MotionRow[] }) {
    return (
        <Card id="motionKey" aria-label="Arrows">
            <tbody>
                {rows.map(({ label, colour, size }) => (
                    <tr key={label}>
                        <td>
                            <Swatch style={{ background: colour }} />
                        </td>
                        <td>{label}</td>
                        <td>{`${size.toFixed(1)} m/s²`}</td>
                    </tr>
                ))}
            </tbody>
        </Card>
    );
}

/** The key's rows for the first ship picked in `view`, as last shown, read a few times a second. */
export function useMotionRows(view: BattleView | null, shown: () => Snapshot | null): readonly MotionRow[] {
    const text = useSampled(() => {
        const at = shown();
        // Only for a ship picked alone: several are drawn without their arrows.
        const ship = view === null || at === null || view.picked.length !== 1 ? null : viewOf(at, view.picked[0]);
        return ship === null || view === null ? "[]" : JSON.stringify(motionRows(ship, view.look.parts));
    });
    return useMemo(() => JSON.parse(text) as MotionRow[], [text]);
}
