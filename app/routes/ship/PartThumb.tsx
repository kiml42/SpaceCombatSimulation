import { styled } from "@linaria/react";
import { useEffect, useRef } from "react";
import { drawCentred } from "~/host/fleetPicture";
import { previewSnapshot } from "~/editor/preview";
import { compileDraft, math, moduleOutline, moduleStats, Snapshot, type ModuleSpec } from "~/sim/index";

/** A thumbnail's side, CSS pixels. */
export const THUMB_PX = 56;

/** What the smallest part's longer side tends to, CSS pixels: a floor the curve flattens onto rather than a cut-off. */
const FLOOR_PX = 14;

/** What the largest part's longer side fills, CSS pixels. */
const FILL_PX = THUMB_PX * 0.9;

/** The box a part is drawn in: its block with its bell or barrel, not the block alone. */
export function drawnBox(spec: ModuleSpec): { x: number; y: number; length: number; width: number } {
    const outline: number[] = [];
    moduleOutline(spec, outline);
    // A turret's barrel reaches out from its middle, over the edge of its block.
    if (spec.kind === "turret" || spec.kind === "beamTurret") {
        const reach = moduleStats(spec).gun?.barrelLength ?? 0;
        const angle = spec.angle ?? 0;
        outline.push(spec.x + math.cos(angle) * reach, spec.y + math.sin(angle) * reach);
    }
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let k = 0; k < outline.length; k += 2) {
        minX = Math.min(minX, outline[k]!);
        maxX = Math.max(maxX, outline[k]!);
        minY = Math.min(minY, outline[k + 1]!);
        maxY = Math.max(maxY, outline[k + 1]!);
    }
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, length: maxX - minX, width: maxY - minY };
}

/** The longer side of the box a part is drawn in, metres. */
function longerSide(spec: ModuleSpec): number {
    const { length, width } = drawnBox(spec);
    return Math.max(1e-6, length, width);
}

/** The longest side among the parts shown, metres, which fills its tile. */
export function largestSide(specs: readonly ModuleSpec[]): number {
    return Math.max(1e-6, ...specs.map(longerSide));
}

/**
 * Pixels a metre to draw a part at: between every part to one scale and every part filling its tile.
 * Its longer side grows with the square root of its share of the largest, from a floor, so a bigger
 * part always looks bigger but a small one is still made out.
 */
export function thumbScale(spec: ModuleSpec, largest: number): number {
    const side = longerSide(spec);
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
        const box = drawnBox(part);
        const radius = Math.max(box.length, box.width) / 2;
        drawCentred(
            into,
            // Its own snapshot, not the one handed over, which the fleet pictures fill with ships of another shape.
            () => {
                const shot = previewSnapshot(design, thumbShot);
                // Centred on the box it is drawn in, not where it is placed or its centre of mass.
                shot.minX = box.x - radius;
                shot.maxX = box.x + radius;
                shot.minY = box.y - radius;
                shot.maxY = box.y + radius;
                return shot;
            },
            scale * ratio,
        );
    }, [shown, scale]);
    return <Canvas ref={canvas} aria-hidden="true" data-thumb="" />;
}
