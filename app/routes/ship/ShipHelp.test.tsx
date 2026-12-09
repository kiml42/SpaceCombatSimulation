import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { ShipHelp } from "./ShipHelp";

function help(skirmish: boolean): string {
    const { container } = render(<ShipHelp open onClose={() => {}} onTutorial={() => {}} skirmish={skirmish} />);
    return container.ownerDocument.body.textContent ?? "";
}

test("points the sandbox's editor at the Simulator", () => {
    expect(help(false)).toContain("Test in Simulator");
});

test("in a skirmish, which has no Simulator, points back to the skirmish", () => {
    const text = help(true);
    expect(text).not.toContain("Simulator");
    expect(text).toContain("Back to Skirmish");
});
