import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ArcsNote } from "~/features/battle/ArcsNote";
import type { BattleView } from "~/host/battleView";

it("says what the shading is while arcs show where enemy guns reach, and nothing otherwise", () => {
    const view = (arcs: string) => ({ look: { arcs } }) as unknown as BattleView;
    const { unmount } = render(<ArcsNote view={view("threat")} />);
    expect(screen.getByRole("note").textContent).toMatch(/where enemy guns can reach/);
    unmount();
    render(<ArcsNote view={view("none")} />);
    expect(screen.queryByRole("note")).toBeNull();
});
