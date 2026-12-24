import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { SHIP_SECTIONS, shipDefault, type DoctrineContext, type DoctrineValues } from "~/editor/doctrine";
import { DEFAULT_DOCTRINE } from "~/sim/index";
import { DoctrineBoxes } from "./DoctrineDetails";

// Radius 30 m, reach 2,000 m: by default it keeps within 240 m of its charge, with its inside edge half way, 120 m.
const SHIP: DoctrineContext = { mass: 1000, radius: 30, reach: 2000, accelFore: 2, accelAft: 2, brakeHolding: 2, brakeTurned: 5, guns: 1 };

function Escort({ onValues }: { readonly onValues: (values: DoctrineValues) => void }) {
    const [values, setValues] = useState<DoctrineValues>({
        targeting: { ...DEFAULT_DOCTRINE.targeting, escortWeight: 50 },
        approach: DEFAULT_DOCTRINE.approach,
    });
    return (
        <DoctrineBoxes
            scope="ship"
            sections={SHIP_SECTIONS}
            values={values}
            context={SHIP}
            held={(row) => (values[row.half as "targeting" | "approach"] as unknown as Record<string, number>)[row.field]}
            fallback={(row) => shipDefault(row.half as "targeting" | "approach", row.field)}
            open={new Set(["ship:Escorting"])}
            onOpen={() => {}}
            onType={() => {}}
            onStart={() => {}}
            onChoose={(sets) => {
                const next = { ...values, approach: { ...values.approach, ...sets } };
                setValues(next);
                onValues(next);
            }}
        />
    );
}

describe("a worked-out doctrine box", () => {
    it("sets its fields from the doctrine as it was entered, not from the key before", () => {
        let last: DoctrineValues | null = null;
        render(<Escort onValues={(values) => (last = values)} />);
        const box = screen.getByLabelText(/keeps within/);
        fireEvent.focus(box);
        for (const typed of ["3", "30", "300"]) fireEvent.change(box, { target: { value: typed } });
        // The inside edge keeps its 120 m: two fifths of 300.
        expect(last!.approach.escortRadii).toBe(10);
        expect(last!.approach.escortInner).toBeCloseTo(0.4);
    });

    it("puts back what it rescaled when emptied a key at a time", () => {
        let last: DoctrineValues | null = null;
        render(<Escort onValues={(values) => (last = values)} />);
        const box = screen.getByLabelText(/keeps within/);
        fireEvent.focus(box);
        for (const typed of ["24", "2", ""]) fireEvent.change(box, { target: { value: typed } });
        expect(last!.approach.escortRadii).toBe(DEFAULT_DOCTRINE.approach.escortRadii);
        expect(last!.approach.escort).toBe(DEFAULT_DOCTRINE.approach.escort);
        expect(last!.approach.escortInner).toBe(DEFAULT_DOCTRINE.approach.escortInner);
    });
});
