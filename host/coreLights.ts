import type { CoreLight } from "../campaign/scene.js";
import { drawCoreLights } from "../render/canvas2d.js";
import { isCompanionCore, type ShipView } from "../sim/index.js";

/** How long each light takes to come up, ms: the generator as though powering up. */
const COMES_UP: Readonly<Record<CoreLight, number>> = { generator: 2500, battery: 400, fuel: 600, metal: 600, control: 900 };
/** The status light catching as it comes on, lit or not. */
const CATCHES = [true, false, false, true, false, true, true, false, true];

const reduced = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

type PlaceOf = (x: number, y: number) => { left: number; top: number; scale: number };

/**
 * The lights of the player's core, laid over the black there is until they can
 * see (`Sight`), each coming up as the scene first shows it. The view alone
 * knows of it, and goes by the wall clock, as the battle is held while they come up.
 */
export class CoreLights {
    /** When each of those on show came on, ms. */
    private readonly since = new Map<CoreLight, number>();

    /** Show `shown` of the lights of `player`'s core on `canvas`, or, with it undefined, leave them all to the battle once they are up. */
    draw(
        canvas: HTMLCanvasElement,
        shown: readonly CoreLight[] | undefined,
        /** Whether the ship itself can be seen, and so its status light though unlit. */
        isSeen: boolean,
        player: ShipView | undefined,
        placeOf: PlaceOf,
        now = performance.now(),
    ): void {
        // The last to come up does so as the scene leaves off saying which are lit.
        const isLast = shown === undefined && this.since.size > 0;
        if (shown !== undefined) for (const light of [...this.since.keys()]) if (!shown.includes(light)) this.since.delete(light);
        const all: readonly CoreLight[] = shown ?? (isLast ? ["generator", "battery", "fuel", "metal", "control"] : []);
        for (const light of all) if (!this.since.has(light)) this.since.set(light, now);
        const level = (light: CoreLight): number => {
            const since = this.since.get(light);
            return since === undefined ? 0 : reduced() ? 1 : Math.min(1, Math.max(0, now - since) / COMES_UP[light]);
        };
        if (isLast && all.every((light) => level(light) === 1)) this.since.clear();
        const core = player?.currentStructure.modules.findIndex(({ spec }) => isCompanionCore(spec)) ?? -1;
        canvas.hidden = player === undefined || core < 0 || (shown === undefined && this.since.size === 0) || (all.length === 0 && !isSeen);
        if (canvas.hidden || player === undefined) return;

        const ratio = window.devicePixelRatio || 1;
        const [width, height] = [Math.round(canvas.clientWidth * ratio), Math.round(canvas.clientHeight * ratio)];
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (ctx === null) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, width, height);
        // By three points of the ship, however the view is turned.
        const at = placeOf(player.x, player.y);
        const [c, s] = [Math.cos(player.angle), Math.sin(player.angle)];
        const ahead = placeOf(player.x + c, player.y + s);
        const aside = placeOf(player.x - s, player.y + c);
        const from = ({ left, top }: typeof at): [number, number] => [(left - at.left) * ratio, (top - at.top) * ratio];
        ctx.setTransform(...from(ahead), ...from(aside), at.left * ratio, at.top * ratio);
        const control = level("control");
        const isCaught = control === 1 || (control > 0 && CATCHES[Math.floor(control * CATCHES.length)]!);
        drawCoreLights(ctx, player, core, {
            generator: level("generator") ** 2,
            battery: level("battery"),
            fuel: level("fuel"),
            metal: level("metal"),
            control: isSeen ? (isCaught ? 1 : 0) : undefined,
        });
    }
}
