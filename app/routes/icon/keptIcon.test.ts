import { describe, expect, it } from "vitest";
import { memoryStore } from "~/features/storage/observedStorage";
import { iconSettingsFile, keepIcon, keptIcon, parseIconSettings, ICON_KEY, type KeptIcon } from "./keptIcon";

const DEFAULTS: KeptIcon = {
    entrant: "ship:Corvette",
    embedded: "",
    facing: 0,
    side: "0",
    pushAngle: 0,
    push: 0,
    turn: 0,
    guns: [],
    fired: [],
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
        keepIcon(kept, { ...DEFAULTS, facing: 45, grid: true, guns: [30, null, -90] });
        expect(keptIcon(kept, DEFAULTS)).toEqual({ ...DEFAULTS, facing: 45, grid: true, guns: [30, null, -90] });
    });

    it("takes the defaults for what is missing or of the wrong type", () => {
        const kept = memoryStore({ [ICON_KEY]: JSON.stringify({ facing: "north", outline: 0.1, guns: [10, "up"] }) });
        expect(keptIcon(kept, DEFAULTS)).toEqual({ ...DEFAULTS, outline: 0.1, guns: [10, null] });
    });

    it("starts from the defaults where what was kept is unreadable", () => {
        const kept = memoryStore({ [ICON_KEY]: "{" });
        expect(keptIcon(kept, DEFAULTS)).toEqual(DEFAULTS);
    });
});

describe("an icon's settings file", () => {
    it("names a stock design, and reads back as it was", () => {
        const settings = { ...DEFAULTS, facing: 30, entrant: "ship:Stock/Corvette" };
        const file = iconSettingsFile(settings, null);
        expect(JSON.parse(file)).not.toHaveProperty("embedded");
        expect(parseIconSettings(file, DEFAULTS)).toEqual(settings);
    });

    it("carries any other design whole", () => {
        const design = { name: "Mine", modules: [] };
        const file = iconSettingsFile({ ...DEFAULTS, entrant: "ship:My ships/Mine" }, { design });
        expect(JSON.parse(file)).toMatchObject({ entrant: "file:design", design });
        expect(parseIconSettings(file, DEFAULTS)).toMatchObject({ entrant: "file:design", embedded: JSON.stringify(design) });
    });

    it("is not read from what is not JSON", () => {
        expect(parseIconSettings("{", DEFAULTS)).toBeNull();
    });

    it("is not read from JSON that holds none of its settings", () => {
        expect(parseIconSettings('{"x":1}', DEFAULTS)).toBeNull();
        expect(parseIconSettings("[1, 2]", DEFAULTS)).toBeNull();
    });
});
