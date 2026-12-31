import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScenePlay } from "~/campaign/scene";
import type { BattleView } from "~/host/battleView";
import { PROLOGUE_STEPS } from "~/scenarios/prologue";
import { useTalk } from "./useTalk";

const stepAt = (name: string): number => PROLOGUE_STEPS.findIndex((step) => step.name === name);
const GREETING = stepAt("greeting");
/** The steps after it that say anything. */
const NEXT = stepAt("fuel");
const says = (step: number): readonly string[] => PROLOGUE_STEPS[step]!.says!;

/** The page's part: a view that runs or not, and where the scene is. */
function talking(first: number, isRead = false, starts = true) {
    const issue = vi.fn();
    const view = { issue, setRunning: (running: boolean) => update({ running }) } as unknown as BattleView;
    let props = {
        step: first,
        skipped: [] as readonly number[],
        remark: "",
        hints: [] as readonly string[],
        call: null as readonly string[] | null,
        news: null as readonly string[] | null,
        running: starts,
    };
    // Its lists made afresh each time, as the page's are.
    const { result, rerender } = renderHook(
        (at: typeof props) =>
            useTalk(view, at.running, { ...(JSON.parse(JSON.stringify(at)) as typeof props), isOver: false }, first, isRead),
        { initialProps: props },
    );
    const update = (change: Partial<typeof props>): void => {
        props = { ...props, ...change };
        rerender(props);
    };
    /** The battle steps into step `step` of the scene, and the page sees it. */
    const reach = (step: number, skipped: readonly number[] = props.skipped): void => {
        act(() => result.current.stepped({ playing: step, ran: 600, finished: [600], lost: null } as unknown as ScenePlay));
        update({ step, skipped });
    };
    const readAll = (): void => {
        while (result.current.waits === "reading") act(() => result.current.answer());
    };
    return { talk: () => result.current, running: () => props.running, issue, update, reach, readAll };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("what the companion says", () => {
    it("tries again and again until the player does anything", () => {
        const { talk, issue } = talking(0);
        expect(talk().waits).toBe("anything");
        // Caught partway through, and there from the start.
        expect(talk().said).toEqual(["rt: attempt 41"]);
        expect(talk().before).toBe(1);
        for (let i = 0; i < 6; i++) act(() => vi.advanceTimersByTime(3000));
        expect(talk().said).toHaveLength(7);
        expect(talk().said.at(-1)).toBe("core restart: attempt 47");
        expect(talk().isStuck).toBe(true);
        act(() => talk().answer());
        expect(issue).toHaveBeenCalledWith({ kind: "readOn" });
    });

    it("listens for an answer once one try has been there to read whole, keeping one given sooner until then", () => {
        for (const isEarly of [true, false]) {
            const { talk, issue } = talking(0);
            if (isEarly) act(() => talk().answer());
            act(() => vi.advanceTimersByTime(3000));
            expect(talk().said.at(-1)).toBe("core restart: attempt 42");
            act(() => vi.advanceTimersByTime(500));
            expect(issue).not.toHaveBeenCalled();
            act(() => vi.advanceTimersByTime(1000));
            expect(issue).toHaveBeenCalledTimes(isEarly ? 1 : 0);
            if (!isEarly) act(() => talk().answer());
            expect(issue).toHaveBeenCalledTimes(1);
        }
    });

    it("takes an answer given just as a try has been there to read whole", () => {
        const { talk, issue } = talking(0);
        act(() => vi.advanceTimersByTime(3000));
        act(() => {
            const { answer } = talk();
            // Whole by now, and the page not drawn again since.
            vi.advanceTimersByTime(1500);
            answer();
        });
        act(() => vi.advanceTimersByTime(100));
        expect(issue).toHaveBeenCalledTimes(1);
        expect(issue).toHaveBeenCalledWith({ kind: "readOn" });
    });

    it("comes a line at a time, the battle held from the step it begins on until the last is read", () => {
        const { talk, running, reach, update } = talking(0);
        reach(GREETING);
        for (const line of says(GREETING)) {
            expect(running()).toBe(false);
            expect(talk().said.at(-1)).toBe(line);
            // However it is set going, it stays held.
            act(() => update({ running: true }));
            expect(running()).toBe(false);
            act(() => talk().answer());
        }
        expect(talk().waits).toBeNull();
        expect(running()).toBe(true);
    });

    it("puts up all there is to read as the battle is set going", () => {
        const { talk, running, reach } = talking(0);
        reach(GREETING);
        expect(talk().isHeld).toBe(true);
        act(() => talk().play());
        expect(talk().said).toEqual(expect.arrayContaining([...says(GREETING)]));
        expect(talk().waits).toBeNull();
        expect(running()).toBe(true);
    });

    it("holds nothing up for a remark, nor for what was read before the scene was wound back", () => {
        const { talk, running, reach, readAll, update } = talking(0);
        reach(GREETING);
        readAll();
        reach(NEXT);
        readAll();
        act(() => update({ remark: "On it." }));
        expect(talk().said.at(-1)).toBe("On it.");
        expect(running()).toBe(true);
        act(() => update({ step: GREETING, remark: "" }));
        expect(talk().said).toEqual(says(GREETING));
        expect(talk().waits).toBeNull();
        reach(NEXT);
        expect(running()).toBe(true);
        expect(talk().said).toEqual([...says(GREETING), ...says(NEXT)]);
        reach(NEXT + 1);
        expect(talk().waits).toBe("reading");
    });

    it("says nothing of steps the story left out, and waits over the words of another way through it", () => {
        const [loose, claiming, wasted, destroyed] = ["claiming_loose_gun", "claiming_gun_derelict", "guns_wasted", "guns_destroyed"].map(
            stepAt,
        ) as [number, number, number, number];
        const { talk, reach, readAll, update } = talking(stepAt("grabbing_wreck"), true);
        const from = talk().said.length;
        reach(destroyed, [loose, claiming, wasted]);
        readAll();
        expect(talk().said.slice(from)).toEqual(says(destroyed));
        act(() => update({ step: stepAt("grabbing_wreck"), skipped: [] }));
        reach(claiming, [loose]);
        expect(talk().waits).toBe("reading");
        readAll();
        reach(wasted);
        expect(talk().waits).toBe("reading");
        readAll();
        expect(talk().said.slice(from)).toEqual([...says(claiming), ...says(wasted)]);
    });

    it("says again that the wreck is let go of, each time it is", () => {
        const { talk, update, readAll } = talking(stepAt("claiming_gun_derelict"), true);
        readAll();
        const lost = "We've lost hold of it.";
        for (const remark of [lost, "", lost, ""]) act(() => update({ remark }));
        expect(talk().said.filter((line) => line === lost)).toHaveLength(2);
    });

    it("lets the battle go on behind the words of a step that says so, which is read on from at the last", () => {
        const { talk, running, reach, issue } = talking(stepAt("fuel"), true);
        const metal = stepAt("metal");
        reach(metal);
        for (const line of says(metal)) {
            expect(running()).toBe(true);
            expect(talk().isHeld).toBe(false);
            expect(talk().said.at(-1)).toBe(line);
            expect(issue).not.toHaveBeenCalled();
            act(() => talk().answer());
        }
        expect(issue).toHaveBeenCalledWith({ kind: "readOn" });
    });

    it("says each hint once, the battle going on, though one said before still stands", () => {
        const { talk, running, readAll, update } = talking(NEXT, true);
        readAll();
        act(() => update({ hints: ["Try an engine."] }));
        act(() => update({ hints: ["Try an engine.", "It is spinning."] }));
        act(() => update({ hints: [] }));
        act(() => update({ hints: ["It is spinning."] }));
        expect(talk().said.slice(-2)).toEqual(["Try an engine.", "It is spinning."]);
        expect(talk().waits).toBeNull();
        expect(running()).toBe(true);
    });

    it("holds the battle for what it calls out for, each time that happens", () => {
        const { talk, running, readAll, update } = talking(NEXT, true);
        const call = ["I missed!", "Come and get me."];
        for (let i = 1; i <= 2; i++) {
            act(() => update({ call }));
            expect(running()).toBe(false);
            expect(talk().said.at(-1)).toBe(call[0]);
            readAll();
            expect(running()).toBe(true);
            expect(talk().said.filter((line) => line === call[1])).toHaveLength(i);
            act(() => update({ call: null }));
            expect(running()).toBe(true);
        }
    });

    it("tells of what it learns as it goes, and not of what it knew already", () => {
        const { talk, running, readAll, update } = talking(NEXT, true);
        readAll();
        act(() => update({ news: ["Tank: learnt."] }));
        expect(talk().said).not.toContain("Tank: learnt.");
        act(() => update({ news: ["Tank: learnt.", "Hold: learnt."] }));
        expect(talk().said.at(-1)).toBe("Hold: learnt.");
        expect(talk().said).not.toContain("Tank: learnt.");
        expect(running()).toBe(true);
    });

    it("is read again from a save only where it had not been read to the end", () => {
        expect(talking(NEXT, true, false).talk().waits).toBeNull();
        const { talk } = talking(NEXT, false, false);
        expect(talk().waits).toBe("reading");
        expect(talk().said).toEqual([...says(GREETING), says(NEXT)[0]]);
    });
});
