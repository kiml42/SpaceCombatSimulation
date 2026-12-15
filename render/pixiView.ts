import { autoDetectRenderer, Container, Graphics, RendererType, type Renderer } from "pixi.js";
import type { Snapshot } from "../sim/index.js";
import { BACKGROUND, GRID, gridSegments, Segments, WELL, wellSegments } from "./backdrop.js";
import type { Camera } from "./camera.js";
import { HullLayer } from "./hullLayer.js";
import type { Light } from "./light.js";
import { PixiCanvas } from "./pixiCanvas.js";
import { cleanPicture, markers, seenLights, seenRounded } from "./canvas2d.js";
import { LightBuffer, type LightsWanted } from "./lightBuffer.js";
import { LitBevels } from "./litBevels.js";
import { LitRounded } from "./litRounded.js";
import { drawnInSoftware } from "./softwareGl.js";

/**
 * The battle drawn with PixiJS, on a canvas under the Canvas2D one, which is
 * left clear. The backdrop and the capital ships' fills are Pixi's own; the
 * rest is canvas2d.ts drawing into `PixiCanvas`, in its true order over them.
 */
export interface PixiView {
    /** Whether the renderer has started. Until it has, nothing is drawn. */
    readonly ready: boolean;
    /** Whether it could not start, as where WebGL is unavailable. */
    readonly failed: boolean;
    /** What it draws on. */
    readonly canvas: HTMLCanvasElement;
    /** Settles once it has started, true, or could not, false. */
    readonly started: Promise<boolean>;
    /**
     * Draw the backdrop and the capital ships' fills, and hand back the context
     * the rest of the frame is drawn into, until `end`.
     */
    begin(snapshot: Snapshot, camera: Camera, widthPx: number, heightPx: number, light?: Light): PixiCanvas | null;
    /** Put the frame on screen. */
    end(): void;
    dispose(): void;
}

/** `clear` leaves what is not drawn on transparent rather than filling it with the battle's background. */
export function pixiView(canvas: HTMLCanvasElement, clear = false): PixiView {
    let renderer: Renderer | null = null;
    let failed = false;
    let disposed = false;
    const stage = new Container();
    // World to screen, as canvas2d.ts's drawScene: metres up, y flipped. What
    // it holds is placed relative to the camera, so float32 stays steady far out.
    const world = new Container();
    const backdrop = new Graphics();
    const hulls = new HullLayer();
    world.addChild(backdrop, hulls.container);
    const context = new PixiCanvas();
    context.deck = hulls.deck;
    /** Rounded parts lit by the dynamic lights, over everything the canvas draws, as its turrets are. */
    const roundedLayer = new Container();
    stage.addChild(world, context.root, roundedLayer);
    const segments = new Segments();
    let lightBuffer: LightBuffer | null = null;
    /** The bevels lit from the side they face, the thin hull's and the thick modules', where there are dynamic lights at all. */
    let bevels: { thin: LitBevels; thick: LitBevels } | null = null;
    /** Rounded parts lit by which way each point of them faces, over everything the canvas draws, as its turrets are. */
    let rounded: { deck: LitRounded; middle: LitRounded; thick: LitRounded } | null = null;
    let size = { width: 0, height: 0 };
    /** Pixels to the metre, as the frame being drawn sees the world. */
    let scale = 1;

    const started = autoDetectRenderer({
        canvas,
        // Pixi's own Canvas2D where WebGL is missing, which does without filters and so lighting.
        preference: ["webgl", "canvas"],
        background: BACKGROUND,
        backgroundAlpha: clear ? 0 : 1,
        antialias: !drawnInSoftware(),
        width: canvas.width,
        height: canvas.height,
        resolution: 1,
        autoDensity: false,
    }).then(
        (made) => {
            if (disposed) made.destroy();
            else {
                renderer = made;
                // Pixi's Canvas2D renderer has no filters to light by.
                if (made.type === RendererType.WEBGL) {
                    lightBuffer = new LightBuffer();
                    hulls.litBy(lightBuffer.deckFilter, lightBuffer.thickFilter);
                    bevels = {
                        thin: new LitBevels(lightBuffer.deckLight, lightBuffer.deckDirection),
                        thick: new LitBevels(lightBuffer.thickLight, lightBuffer.thickDirection),
                    };
                    hulls.litLayer.addChild(bevels.thin.mesh, bevels.thick.mesh);
                    rounded = {
                        deck: new LitRounded(lightBuffer.deckLight, lightBuffer.deckDirection),
                        middle: new LitRounded(lightBuffer.middleLight, lightBuffer.middleDirection),
                        thick: new LitRounded(lightBuffer.thickLight, lightBuffer.thickDirection),
                    };
                    roundedLayer.addChild(rounded.deck.mesh, rounded.middle.mesh, rounded.thick.mesh);
                }
            }
            return !disposed;
        },
        () => {
            failed = true;
            return false;
        },
    );

    /** The light buffers this frame reads: the deck's always, the rest only where something stands at that height. */
    const wanted = (): LightsWanted => {
        const thickSides = hulls.litBevelsThick.length > 0 || seenRounded.thick.length > 0;
        return {
            deck: { light: true, direction: hulls.litBevelsThin.length > 0 || seenRounded.deck.length > 0 },
            thick: { light: thickSides || hulls.litThick.count > 0, direction: thickSides },
            middle: { light: seenRounded.middle.length > 0, direction: seenRounded.middle.length > 0 },
        };
    };

    const stroke = (colour: string): void => {
        const { data, count } = segments;
        for (let i = 0; i < count; i++) {
            const k = i * 4;
            backdrop.moveTo(data[k]!, data[k + 1]!).lineTo(data[k + 2]!, data[k + 3]!);
        }
        backdrop.stroke({ color: colour, pixelLine: true });
    };

    return {
        get ready() {
            return renderer !== null;
        },
        get failed() {
            return failed;
        },
        canvas,
        started,
        begin(snapshot, camera, widthPx, heightPx, light) {
            if (renderer === null) return null;
            if (renderer.width !== widthPx || renderer.height !== heightPx) renderer.resize(widthPx, heightPx);
            size = { width: widthPx, height: heightPx };
            scale = camera.scale;
            world.position.set(widthPx / 2, heightPx / 2);
            world.scale.set(camera.scale, -camera.scale);
            backdrop.clear();
            segments.clear();
            // Markers for the player, not the battle: left out of a picture of it alone.
            if (!cleanPicture.on && markers.grid) {
                gridSegments(segments, camera, widthPx, heightPx);
                stroke(GRID);
                segments.clear();
                wellSegments(segments, snapshot, camera);
                stroke(WELL);
            }
            hulls.update(snapshot, camera, widthPx, heightPx, light);
            context.begin();
            return context;
        },
        end() {
            context.end();
            if (renderer === null) return;
            // Lit only while there is something to light it.
            hulls.litLayer.visible = lightBuffer?.update(renderer, seenLights, size.width, size.height, scale, wanted()) ?? false;
            if (hulls.litLayer.visible && bevels !== null) {
                bevels.thin.set(hulls.litBevelsThin, size.width, size.height);
                bevels.thick.set(hulls.litBevelsThick, size.width, size.height);
            }
            roundedLayer.visible = hulls.litLayer.visible && rounded !== null;
            if (roundedLayer.visible && rounded !== null) {
                rounded.deck.set(seenRounded.deck, size.width, size.height);
                rounded.middle.set(seenRounded.middle, size.width, size.height);
                rounded.thick.set(seenRounded.thick, size.width, size.height);
            }
            renderer.render(stage);
        },
        dispose() {
            disposed = true;
            renderer?.destroy();
            renderer = null;
            stage.destroy({ children: true });
        },
    };
}

/**
 * A view on a canvas of its own, put under `over`, which stays the one taking
 * input and holds whatever is still drawn in 2D over it.
 */
export function pixiUnder(over: HTMLCanvasElement): { readonly view: PixiView; readonly canvas: HTMLCanvasElement; remove(): void } {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
    // Positioned too, so that the order they are in decides which is on top.
    over.style.position = "relative";
    over.before(canvas);
    const view = pixiView(canvas);
    return {
        view,
        canvas,
        remove() {
            view.dispose();
            canvas.remove();
        },
    };
}
