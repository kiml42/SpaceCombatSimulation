import { styled } from "@linaria/react";
import { useState } from "react";

/** Holds the row, so the row can lay itself out by the field's width rather than the window's. */
const Field = styled.div`
    container-type: inline-size;
    margin-top: 0.3rem;
`;

const Row = styled.div`
    display: grid;
    grid-template-areas: "label slider box unit";
    grid-template-columns: 6.5rem minmax(0, 1fr) 3.2rem 0.8rem;
    gap: 0.2rem 0.4rem;
    align-items: center;

    /* Beside the label and box, the slider would be too short to drag. */
    @container (width < 18rem) {
        grid-template-areas:
            "label . box unit"
            "slider slider slider slider";
    }

    > label {
        grid-area: label;
        color: var(--colour-muted);
    }

    > input[type="range"] {
        grid-area: slider;
        min-width: 0;
    }

    > input[type="text"] {
        grid-area: box;
        min-width: 0;
        padding: 0.1rem 0.25rem;
        border: 1px solid var(--colour-control-border);
        border-radius: 3px;
        background: var(--colour-background);
        color: var(--colour-text);
        text-align: right;
    }

    > span {
        grid-area: unit;
        color: var(--colour-faint);
    }
`;

export interface SliderFieldProps {
    /** The slider's id; the box's is it with `Value` after. */
    readonly id: string;
    readonly label: string;
    /** What the setting means, shown on hover. */
    readonly title: string;
    readonly value: number;
    readonly min: number;
    readonly max: number;
    readonly step: number;
    /** Written after the box: "%", "°", "×". */
    readonly unit?: string;
    /** A number typed past either end comes round from the other, as an angle does, rather than stopping there. */
    readonly wrap?: boolean;
    /** A new value: `continues` while the slider is still being dragged, and not for one typed. */
    onChange(value: number, continues: boolean): void;
    /** The drag is over. */
    onEnd?(): void;
}

/** Decimal places a step of `step` needs. */
function places(step: number): number {
    const text = String(step);
    const dot = text.indexOf(".");
    return dot < 0 ? 0 : text.length - dot - 1;
}

/**
 * A setting as a slider and the number it is at, one value shown both ways.
 * The number can be typed, taking effect on Enter or on leaving the box, and
 * held to the slider's range, or brought round into it with `wrap`; Escape, or something that is not a number, puts
 * back what it was. Where it is too narrow for the slider to be any use beside
 * the box, the slider takes a line of its own under them.
 */
export function SliderField({ id, label, title, value, min, max, step, unit, wrap = false, onChange, onEnd }: SliderFieldProps) {
    // What is in the box while it is being typed in; the value itself otherwise.
    const [typed, setTyped] = useState<string | null>(null);
    const shown = value.toFixed(places(step));
    const commit = (): void => {
        if (typed === null) return;
        setTyped(null);
        const number = Number(typed.trim());
        if (typed.trim() === "" || !Number.isFinite(number)) return;
        const span = max - min;
        const held = wrap && span > 0 ? min + ((((number - min) % span) + span) % span) : Math.min(max, Math.max(min, number));
        if (held !== value) onChange(held, false);
    };
    return (
        <Field title={title}>
            <Row>
                <label htmlFor={id}>{label}</label>
                <input
                    id={id}
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={value}
                    onChange={(event) => onChange(Number(event.currentTarget.value), true)}
                    onPointerUp={onEnd}
                    onKeyUp={onEnd}
                    onBlur={onEnd}
                />
                <input
                    id={`${id}Value`}
                    type="text"
                    inputMode="decimal"
                    aria-label={`${label}, typed`}
                    value={typed ?? shown}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => setTyped(event.currentTarget.value)}
                    onBlur={commit}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") commit();
                        else if (event.key === "Escape") setTyped(null);
                    }}
                />
                <span aria-hidden="true">{unit}</span>
            </Row>
        </Field>
    );
}
