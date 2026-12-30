import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoreLights } from "../host/coreLights.js";
import type { CoreLight } from "../campaign/scene.js";
import { PLAYER, PROLOGUE, PROLOGUE_STEPS } from "../scenarios/prologue.js";
import { playScene, shipIn } from "../campaign/scene.js";
import { capture, Snapshot } from "../sim/index.js";

const ALL: readonly CoreLight[] = ["generator", "battery", "fuel", "metal"];

/** A canvas that notes the colour and strength of each fill. */
function pane() {
    const fills: { colour: string; alpha: number }[] = [];
    const saved: number[] = [];
    const ctx: Record<string, unknown> = { globalAlpha: 1, fillStyle: "" };
    const note = (): void => void fills.push({ colour: String(ctx["fillStyle"]), alpha: ctx["globalAlpha"] as number });
    for (const name of ["setTransform", "translate", "rotate", "beginPath", "arc", "roundRect", "clip"]) ctx[name] = () => {};
    Object.assign(ctx, {
        fill: note,
        fillRect: note,
        clearRect: () => void fills.splice(0),
        save: () => saved.push(ctx["globalAlpha"] as number),
        restore: () => void (ctx["globalAlpha"] = saved.pop()),
    });
    const canvas = { clientWidth: 800, clientHeight: 600, width: 0, height: 0, hidden: true, getContext: () => ctx };
    return { canvas: canvas as unknown as HTMLCanvasElement, fills };
}

describe("the lights of the player's core", () => {
    beforeEach(() => {
        vi.stubGlobal("matchMedia", () => ({ matches: false }));
        vi.stubGlobal("window", { devicePixelRatio: 1 });
    });
    afterEach(() => vi.unstubAllGlobals());

    const play = playScene(PROLOGUE, 1);
    const seen = capture(new Snapshot(), play.world, play.ships, play.projectiles, play.beams, play.wells, undefined, play.probe);
    const player = shipIn(seen, PLAYER)!;
    const placeOf = (x: number, y: number) => ({ left: 400 + 20 * x, top: 300 + 20 * y, scale: 20 });

    it("come up one by one, the generator slowest, with nothing shown before", () => {
        const { canvas, fills } = pane();
        const lights = new CoreLights();
        lights.draw(canvas, [], false, player, placeOf, 0);
        expect(canvas.hidden).toBe(true);
        lights.draw(canvas, ["generator"], false, player, placeOf, 100);
        lights.draw(canvas, ["generator"], false, player, placeOf, 1100);
        expect(fills).toHaveLength(1);
        const early = fills[0]!.alpha;
        expect(early).toBeGreaterThan(0);
        lights.draw(canvas, ["generator"], false, player, placeOf, 2000);
        expect(fills[0]!.alpha).toBeGreaterThan(early);
        lights.draw(canvas, ["generator", "battery"], false, player, placeOf, 3000);
        lights.draw(canvas, ["generator", "battery"], false, player, placeOf, 4000);
        expect(fills.map(({ alpha }) => alpha)).toEqual([1, 1, 1]);
    });

    it("have the status light out until control is back, then leave them all to the battle", () => {
        const { canvas, fills } = pane();
        const lights = new CoreLights();
        const status = (): string => fills[0]!.colour;
        lights.draw(canvas, ALL, true, player, placeOf, 0);
        const dark = status();
        lights.draw(canvas, undefined, true, player, placeOf, 1000);
        const caught = new Set<string>();
        for (let t = 1010; t < 1900; t += 20) {
            lights.draw(canvas, undefined, true, player, placeOf, t);
            caught.add(status());
        }
        expect(caught.size).toBe(2);
        expect(caught.has(dark)).toBe(true);
        lights.draw(canvas, undefined, true, player, placeOf, 5000);
        lights.draw(canvas, undefined, true, player, placeOf, 5020);
        expect(canvas.hidden).toBe(true);
    });

    it("are left to the battle from the start in a scene opened later on", () => {
        const { canvas } = pane();
        new CoreLights().draw(canvas, undefined, true, player, placeOf, 0);
        expect(canvas.hidden).toBe(true);
    });
});

it("has the player see the battery start to fill from nothing", () => {
    const run = playScene(PROLOGUE, 1, { waking: () => [{ kind: "readOn" }] });
    const at = (name: string): number => PROLOGUE_STEPS.findIndex((step) => step.name === name);
    const held = (): number => run.ships.power.pieceHeld(run.world.bodies.indexOf(run.ships.body(PLAYER)), 0);
    while (run.playing < at("generator")) run.step();
    expect(held()).toBe(0);
    while (run.playing < at("battery")) run.step();
    expect(held()).toBeGreaterThan(0);
});
