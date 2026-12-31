import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { GoBack } from "./GoBack";

it("tells once of each thing going wrong, and again if it does after being undone", () => {
    const { rerender } = render(<GoBack mishaps={[]} />);
    const isTold = (): boolean => screen.queryByText(/Drag the timeline back/) !== null;
    const becomes = (...mishaps: string[]): boolean => {
        rerender(<GoBack mishaps={mishaps} />);
        return isTold();
    };
    expect(isTold()).toBe(false);
    expect(becomes("claw")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(isTold()).toBe(false);
    // The first still stands.
    expect(becomes("claw", "companion")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(becomes("claw")).toBe(false);
    expect(becomes("claw", "companion")).toBe(true);
    expect(becomes()).toBe(false);
    expect(becomes("claw")).toBe(true);
});
