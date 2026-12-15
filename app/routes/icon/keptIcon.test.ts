import { describe, expect, it } from "vitest";
import { memoryStore } from "~/features/storage/observedStorage";
import { keepIcon, keptIcon, ICON_KEY, type KeptIcon } from "./keptIcon";

const DEFAULTS: KeptIcon = {
    entrant: "ship:Corvette",
    facing: 0,
    side: "0",
    pushAngle: 0,
    push: 0,
    turn: 0,
    aimGuns: false,
    aimAngle: 0,
    light: "builder",
    detail: 256,
    grid: false,
    arrowhead: "off",
    names: false,
    ring: false,
    arcs: "none",
    padding: 0.05,
    offsetX: 0,
    offsetY: 0,
    outline: 0.03,
    outlineColour: "#000000",
    background: "none",
    backgroundColour: "#0b0f16",
    backgroundSize: 1,
    saturation: 1,
    contrast: 1,
};

describe("how the Icon maker was left", () => {
    it("gives back what was kept", () => {
        const kept = memoryStore();
        keepIcon(kept, { ...DEFAULTS, facing: 45, grid: true });
        expect(keptIcon(kept, DEFAULTS)).toEqual({ ...DEFAULTS, facing: 45, grid: true });
    });

    it("takes the defaults for what is missing or of the wrong type", () => {
        const kept = memoryStore({ [ICON_KEY]: JSON.stringify({ facing: "north", outline: 0.1 }) });
        expect(keptIcon(kept, DEFAULTS)).toEqual({ ...DEFAULTS, outline: 0.1 });
    });

    it("starts from the defaults where what was kept is unreadable", () => {
        const kept = memoryStore({ [ICON_KEY]: "{" });
        expect(keptIcon(kept, DEFAULTS)).toEqual(DEFAULTS);
    });
});
