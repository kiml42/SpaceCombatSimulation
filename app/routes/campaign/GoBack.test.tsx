import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { GoBack } from "./GoBack";

it("tells once of each thing going wrong, and again if it does after being undone", () => {
    const { rerender } = render(<GoBack mishap={null} />);
    const isTold = (): boolean => screen.queryByText(/Drag the timeline back/) !== null;
    const becomes = (mishap: string | null): boolean => {
        rerender(<GoBack mishap={mishap} />);
        return isTold();
    };
    expect(isTold()).toBe(false);
    expect(becomes("claw")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(isTold()).toBe(false);
    expect(becomes("companion")).toBe(true);
    expect(becomes(null)).toBe(false);
    expect(becomes("claw")).toBe(true);
});
