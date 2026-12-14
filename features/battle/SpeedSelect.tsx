import { styled } from "@linaria/react";
import { useSampled } from "~/features/battle/useSampled";
import type { BattleView } from "~/host/battleView";

/** The label's word, which a phone keeps for screen readers alone: the list says what it is. */
const Word = styled.span`
    @media (width <= 800px), (height <= 500px) {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
    }
`;

export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16];

/** How Auto's speed is written: to a tenth below 10x, whole above. */
export function autoLabel(speed: number): string {
    return `Auto (${speed < 9.95 ? speed.toFixed(1) : Math.round(speed)}x)`;
}

/** The battle's speed: one of `SPEEDS`, or Auto, which shows the speed it has picked. */
export function SpeedSelect({
    view,
    speed,
    auto,
    onChange,
}: {
    readonly view: BattleView | null;
    readonly speed: number;
    readonly auto: boolean;
    readonly onChange: (next: { speed: number; auto: boolean }) => void;
}) {
    const live = useSampled(() => view?.speed ?? 1);
    return (
        <label>
            <Word>speed</Word>
            <select
                id="speed"
                title="How fast the battle runs"
                value={auto ? "auto" : speed}
                onChange={(event) => {
                    const value = event.target.value;
                    const next = value === "auto" ? { speed, auto: true } : { speed: Number(value), auto: false };
                    onChange(next);
                    view?.setSpeed(next.auto ? "auto" : next.speed);
                }}
            >
                <option value="auto" title="Fast while the sides close, 1x while they fight">
                    {auto ? autoLabel(live) : "Auto"}
                </option>
                {SPEEDS.map((each) => (
                    <option key={each} value={each}>
                        {each}x
                    </option>
                ))}
            </select>
        </label>
    );
}
