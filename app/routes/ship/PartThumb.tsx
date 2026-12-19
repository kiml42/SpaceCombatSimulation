import { styled } from "@linaria/react";
import { useEffect, useRef } from "react";
import { drawCentred } from "~/host/fleetPicture";
import { previewSnapshot } from "~/editor/preview";
import { compileDraft, math, moduleCentre, shapeOf, Snapshot, triangleBounds, type ModuleSpec } from "~/sim/index";

/** A thumbnail's side, CSS pixels. */
export const THUMB_PX = 56;

/** What the smallest part's longer side tends to, CSS pixels: a floor the curve flattens onto rather than a cut-off. */
const FLOOR_PX = 14;

/** What the largest part's longer side fills, CSS pixels. */
const FILL_PX = THUMB_PX * 0.9;

/** The longest side among the parts shown, metres, which fills its tile. */
export function largestSide(specs: readonly ModuleSpec[]): number {
    return Math.max(1e-6, ...specs.map((spec) => Math.max(spec.length, spec.width)));
}

/**
 * Pixels a metre to draw a part at: between every part to one scale and every part filling its tile.
 * Its longer side grows with the square root of its share of the largest, from a floor, so a bigger
 * part always looks bigger but a small one is still made out.
 */
export function thumbScale(spec: ModuleSpec, largest: number): number {
    const side = Math.max(1e-6, spec.length, spec.width);
    return (FLOOR_PX + (FILL_PX - FLOOR_PX) * Math.sqrt(Math.min(1, side / largest))) / side;
}

/** What every part picture is drawn from, one at a time. */
const thumbShot = new Snapshot();

const Canvas = styled.canvas`
    display: block;
    width: ${THUMB_PX}px;
    height: ${THUMB_PX}px;
    margin: 0 auto;
`;

/** The middle of the box a part is drawn in. */
function boxMiddle(part: ModuleSpec): { x: number; y: number } {
    const centre = moduleCentre(part);
    const triangle = shapeOf(part);
    if (triangle === null) return centre;
    const bounds = triangleBounds(triangle);
    const angle = part.angle ?? 0;
    const c = math.cos(angle);
    const s = math.sin(angle);
    return { x: centre.x + bounds.x * c - bounds.y * s, y: centre.y + bounds.x * s + bounds.y * c };
}

/** One part alone, drawn as the editor draws it, at `scale` pixels a metre. */
export function PartThumb({ spec, scale }: { readonly spec: ModuleSpec; readonly scale: number }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    // Redrawn only when the part's shape changes, not where it would arrive, which follows the view.
    const shown = JSON.stringify({ ...spec, x: 0, y: 0 });
    useEffect(() => {
        const into = canvas.current;
        if (into === null) return;
        const ratio = window.devicePixelRatio || 1;
        into.width = Math.round(THUMB_PX * ratio);
        into.height = Math.round(THUMB_PX * ratio);
        const part = JSON.parse(shown) as ModuleSpec;
        let design;
        try {
            design = compileDraft({ name: part.kind, modules: [part] });
        } catch {
            return;
        }
        const radius = Math.max(part.length, part.width);
        // The middle of its box, which for an engine or a triangle is not where it is placed.
        const middle = boxMiddle(part);
        drawCentred(
            into,
            // Its own snapshot, not the one handed over, which the fleet pictures fill with ships of another shape.
            () => {
                const shot = previewSnapshot(design, thumbShot);
                // Centred on the part's box, not its centre of mass.
                shot.minX = middle.x - radius;
                shot.maxX = middle.x + radius;
                shot.minY = middle.y - radius;
                shot.maxY = middle.y + radius;
                return shot;
            },
            scale * ratio,
        );
    }, [shown, scale]);
    return <Canvas ref={canvas} aria-hidden="true" data-thumb="" />;
}
