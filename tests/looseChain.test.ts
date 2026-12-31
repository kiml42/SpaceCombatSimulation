import { describe, expect, it } from "vitest";
import { chainFrom, jointsOf, swingChain, type LooseChain } from "../render/looseChain.js";

const AT = [0, 0.4, 0.3, 0.6, 0.6, 0.5, 0.8, 0.2];
const joints = (chain: LooseChain): number[] => {
    const out = Float64Array.from(AT);
    jointsOf(chain, out);
    return [...out];
};
const swing = (chain: LooseChain, along: number, out: number, seconds: number, spin = 0): void => {
    for (let k = 0; k < Math.round(seconds * 60); k++) swingChain(chain, along, out, spin, 0, 1 / 60);
};

describe("a loose chain", () => {
    it("rests as it was made, with nothing moving it", () => {
        const chain = chainFrom(AT);
        swing(chain, 0, 0, 5);
        joints(chain).forEach((v, k) => expect(v).toBeCloseTo(AT[k]!, 9));
    });

    it("lags behind what it hangs from, then comes back to rest", () => {
        const chain = chainFrom(AT);
        // Knocked out to one side at 0.25 m/s, in one step.
        swingChain(chain, 0, 15, 0, 0, 1 / 60);
        swing(chain, 0, 0, 0.3);
        expect(joints(chain)[7]).toBeLessThan(AT[7]! - 0.03);
        swing(chain, 0, 0, 25);
        joints(chain).forEach((v, k) => expect(v).toBeCloseTo(AT[k]!, 2));
    });

    it("is thrown outwards, away from the middle of a hull that spins", () => {
        const chain = chainFrom(AT);
        // Its shoulder 3 m out along the axis of a hull turning at 3 rad/s, so accelerating back towards its middle.
        swing(chain, -27, 0, 20, 3);
        expect(joints(chain)[6]).toBeGreaterThan(AT[6]! + 0.05);
    });

    it("keeps its links' lengths and stays in reach however hard it is thrown about", () => {
        const chain = chainFrom(AT);
        for (let k = 0; k < 600; k++) {
            swingChain(chain, 5000 * Math.sin(k), 5000 * Math.cos(3 * k), 20 * Math.sin(k), 900 * Math.cos(k), k % 7 === 0 ? 0.4 : 1 / 60);
            const at = joints(chain);
            for (let j = 0; j < 3; j++) {
                const long = Math.hypot(at[2 * j + 2]! - at[2 * j]!, at[2 * j + 3]! - at[2 * j + 1]!);
                expect(long).toBeCloseTo(chain.long[j]!, 9);
            }
            expect(at[2]).toBeGreaterThan(0);
        }
    });
});
