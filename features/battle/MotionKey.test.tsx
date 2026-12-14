import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { MotionKey } from "./MotionKey";

const ROWS = [{ label: "Total", colour: "#ffffff", size: 4.4 }];

/** A screen that is, or is not, a phone's. */
function screenIs(small: boolean): void {
    vi.stubGlobal("matchMedia", () => ({ matches: small, addEventListener() {}, removeEventListener() {} }));
}

afterEach(() => {
    vi.unstubAllGlobals();
});

test("on a phone the key starts folded behind a button", () => {
    screenIs(true);
    render(<MotionKey rows={ROWS} />);
    expect(screen.queryByRole("table", { name: "Arrows" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Arrows" }));
    expect(screen.getByRole("table", { name: "Arrows" })).toHaveTextContent("4.4 m/s²");
});

test("on a wider screen it is shown, with no button", () => {
    screenIs(false);
    render(<MotionKey rows={ROWS} />);
    expect(screen.getByRole("table", { name: "Arrows" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Arrows" })).toBeNull();
});
