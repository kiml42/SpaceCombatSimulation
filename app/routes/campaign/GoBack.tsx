import { styled } from "@linaria/react";
import { useId, useState } from "react";
import { Button } from "~/ui/buttons/Button";

const Row = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.4rem;

    label {
        color: var(--colour-muted);
    }

    select {
        width: 100%;
        min-width: 0;
    }
`;

/** A step of the scene that can be gone back to the start of. */
export interface Reached {
    readonly step: number;
    /** What it asks of the player. */
    readonly asks: string;
}

/** The steps reached, latest last, to go back to the start of any: the latest unless another is chosen. */
export function GoBack({ reached, onGoBack }: { readonly reached: readonly Reached[]; readonly onGoBack: (step: number) => void }) {
    const id = useId();
    const [chosen, setChosen] = useState<number | null>(null);
    const latest = reached.at(-1);
    if (latest === undefined) return null;
    const step = reached.some((each) => each.step === chosen) ? chosen! : latest.step;
    return (
        <Row>
            <label htmlFor={id}>Go back to the start of</label>
            <select id={id} value={step} onChange={(event) => setChosen(Number(event.target.value))}>
                {[...reached].reverse().map((each) => (
                    <option key={each.step} value={each.step}>
                        {each.asks}
                    </option>
                ))}
            </select>
            <Button id="goBack" title="Put the battle and your ship back as they were then" onClick={() => onGoBack(step)}>
                Go back
            </Button>
        </Row>
    );
}
