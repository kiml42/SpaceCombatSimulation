import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Scrub, type Marked } from "~/features/battle/Scrub";
import type { BattleView } from "~/host/battleView";

it("winds back to just before an FTL probe came, but to exactly where a step began", () => {
    const seek = vi.fn();
    const view = { reached: 6000, at: 6000, running: false, sides: [], battle: { dt: 1 / 60 }, events: [], seek } as unknown as BattleView;
    const mark = (kind: Marked["kind"], step: number, text: string): Marked => ({ kind, step, time: step / 60, team: -1, ship: -1, text });
    const marks = [mark("step", 1200, "Build an engine"), mark("probe", 3000, "The FTL probe arrived")];
    render(<Scrub view={view} marksOf={() => marks} />);

    fireEvent.click(screen.getByRole("button", { name: "0:20 Build an engine" }));
    fireEvent.click(screen.getByTitle("Wind back to the start of this"));
    expect(seek).toHaveBeenLastCalledWith(1200);

    fireEvent.click(screen.getByRole("button", { name: "0:50 The FTL probe arrived" }));
    fireEvent.click(screen.getByTitle("Wind back to just before this"));
    expect(seek).toHaveBeenLastCalledWith(3000 - 120);
});
