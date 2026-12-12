import { styled } from "@linaria/react";
import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import type { EditorDocument } from "~/editor/document";
import { shipCanvas, type ShipCanvas as Engine, type ShipCanvasHooks } from "~/editor/shipCanvas";

const Stage = styled.div`
    position: relative;
    display: flex;
    flex: 1;
    min-width: 0;
    min-height: 0;
`;

const Canvas = styled.canvas`
    display: block;
    flex: 1;
    min-width: 0;
    touch-action: none;
    cursor: crosshair;
`;

/** Along the canvas's foot, holding what is drawn over it; the rosettes sit above it. */
const Foot = styled.div`
    position: absolute;
    right: 0.6rem;
    bottom: 0.6rem;
    left: 0.6rem;
    display: flex;
    pointer-events: none;

    & > * {
        pointer-events: auto;
    }
`;

export interface ShipCanvasProps extends ShipCanvasHooks {
    readonly doc: EditorDocument;
    /** The engine once it exists, and null once it is gone. */
    readonly onEngine: (engine: Engine | null) => void;
    /** Drawn over the ship along its foot, which the rosettes are kept above. */
    readonly children?: ReactNode;
}

/** The ship drawn, and the pointer and keys on it: a canvas React mounts and leaves to `shipCanvas`. */
export function ShipCanvas({ doc, onEngine, changed, gestureEnded, deleteSelected, zoomed, viewChanged, children }: ShipCanvasProps) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const foot = useRef<HTMLDivElement>(null);
    const created = useEffectEvent((engine: Engine | null) => onEngine(engine));
    const onChanged = useEffectEvent(() => changed());
    const onGestureEnded = useEffectEvent(() => gestureEnded());
    const onDelete = useEffectEvent(() => deleteSelected());
    const onZoomed = useEffectEvent(() => zoomed?.());
    const onViewChanged = useEffectEvent(() => viewChanged?.());

    useEffect(() => {
        const engine = shipCanvas(canvas.current!, doc, {
            changed: onChanged,
            gestureEnded: onGestureEnded,
            deleteSelected: onDelete,
            zoomed: onZoomed,
            viewChanged: onViewChanged,
        });
        created(engine);
        // From the canvas's bottom to the top of what is over its foot, kept as either resizes.
        const inset = (): void => {
            const box = foot.current;
            if (box === null) return;
            engine.setBottomInset(
                box.childElementCount === 0 ? 0 : canvas.current!.getBoundingClientRect().bottom - box.getBoundingClientRect().top,
            );
        };
        const watched = new ResizeObserver(inset);
        watched.observe(canvas.current!);
        if (foot.current !== null) watched.observe(foot.current);
        inset();
        return () => {
            watched.disconnect();
            engine.dispose();
            created(null);
        };
    }, [doc]);

    return (
        <Stage>
            <Canvas ref={canvas} id="view" aria-label="Ship" />
            <Foot ref={foot}>{children}</Foot>
        </Stage>
    );
}
