import { styled } from "@linaria/react";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import type { EditorDocument } from "~/editor/document";
import { shipCanvas, type DiagramBox, type Refitting, type ShipCanvas as Engine, type ShipCanvasHooks } from "~/editor/shipCanvas";

const Stage = styled.div`
    display: flex;
    flex: 1;
    min-width: 0;
    min-height: 0;

    @media (width <= 800px) {
        flex-direction: column;
    }
`;

/** The canvas and what is drawn over it. */
const View = styled.div`
    position: relative;
    display: flex;
    flex: 1;
    min-width: 0;
    min-height: 0;
`;

/** How far the side panel sits in from the view's top and right edges, CSS pixels. */
const OVER_INSET_PX = 10;

/** The side panel over the view's top right, ending above the rosettes so they stay where they are. */
const Over = styled.div`
    position: absolute;
    top: ${OVER_INSET_PX}px;
    right: ${OVER_INSET_PX}px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 6px;

    /* Here rather than on what scrolls inside: an opaque scroller is composited
       apart, and Chromium then paints what it clips black over the WebGL view. */
    background: var(--colour-background);
    transition: opacity 0.15s;

    /* Out of the way of a rosette grown over it. */
    &[data-faded] {
        opacity: 0.2;
        pointer-events: none;
    }

    && > * {
        min-height: 0;
        border: 1px solid var(--colour-border);
        border-radius: 6px;
    }
`;

/** The least height the side panel is laid over the view at, CSS pixels: shorter, and it goes beside the view instead. */
const LEAST_OVER_PX = 360;
/** Kept between the side panel and the rosettes below it, CSS pixels. */
const OVER_GAP_PX = 8;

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

/** Nothing to see: where the thrust diagram is drawn on the canvas, for the tutorial to point at. */
const Anchor = styled.div`
    position: absolute;
    display: none;
    pointer-events: none;
`;

const place = (anchor: HTMLDivElement | null, box: DiagramBox | undefined): void => {
    if (anchor === null) return;
    anchor.style.display = box === undefined ? "none" : "block";
    if (box === undefined) return;
    Object.assign(anchor.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
};

export interface ShipCanvasProps extends ShipCanvasHooks {
    readonly id?: string;
    /** The ship in a battle this design is a refit of, settled when it is mounted. */
    readonly refit?: Refitting;
    readonly doc: EditorDocument;
    /** The engine once it exists, and null once it is gone. */
    readonly onEngine: (engine: Engine | null) => void;
    /** Drawn over the ship along its foot, which the rosettes are kept above. */
    readonly children?: ReactNode;
    /**
     * A panel over the view's top right, above the rosettes, where there is room
     * for it there; beside the view, its full height, where there is not.
     */
    readonly side?: ReactNode;
}

/** The ship drawn, and the pointer and keys on it: a canvas React mounts and leaves to `shipCanvas`. */
export function ShipCanvas({
    id = "view",
    refit,
    doc,
    onEngine,
    changed,
    gestureEnded,
    deleteSelected,
    zoomed,
    viewChanged,
    children,
    side,
}: ShipCanvasProps) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const foot = useRef<HTMLDivElement>(null);
    const diagram = useRef<HTMLDivElement>(null);
    const grown = useRef<HTMLDivElement>(null);
    const overBox = useRef<HTMLDivElement>(null);
    const engineRef = useRef<Engine | null>(null);
    const [faded, setFaded] = useState(false);
    /** How tall the side panel may be over the view, CSS pixels: what is above the rosettes. */
    const [overRoom, setOverRoom] = useState(0);
    const [narrow, setNarrow] = useState(false);
    const created = useEffectEvent((engine: Engine | null) => onEngine(engine));
    const onChanged = useEffectEvent(() => changed());
    const onGestureEnded = useEffectEvent(() => gestureEnded());
    const onDelete = useEffectEvent(() => deleteSelected());
    const onZoomed = useEffectEvent(() => zoomed?.());
    const onViewChanged = useEffectEvent(() => viewChanged?.());

    useEffect(() => {
        const engine = shipCanvas(
            canvas.current!,
            doc,
            {
                changed: onChanged,
                gestureEnded: onGestureEnded,
                deleteSelected: onDelete,
                zoomed: onZoomed,
                viewChanged: onViewChanged,
                diagramMoved: (boxes) => {
                    place(diagram.current, boxes?.shown);
                    place(grown.current, boxes?.grown);
                },
                rosetteGrown: setFaded,
            },
            refit,
        );
        engineRef.current = engine;
        created(engine);
        // From the canvas's bottom to the top of what is over its foot, kept as either resizes.
        const inset = (): void => {
            const box = foot.current;
            const view = canvas.current;
            // Unmounted, but not yet disconnected.
            if (box === null || view === null) return;
            engine.setBottomInset(box.childElementCount === 0 ? 0 : view.getBoundingClientRect().bottom - box.getBoundingClientRect().top);
            setOverRoom(Math.floor(engine.rosettesTop()) - OVER_GAP_PX - OVER_INSET_PX);
            // A narrow window stacks everything, with no room beside the view to lay it over.
            setNarrow(window.matchMedia("(width <= 800px)").matches);
        };
        const watched = new ResizeObserver(inset);
        watched.observe(canvas.current!);
        if (foot.current !== null) watched.observe(foot.current);
        inset();
        return () => {
            watched.disconnect();
            engine.dispose();
            engineRef.current = null;
            created(null);
        };
        // The refit is settled for as long as the drawing lives.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [doc]);

    const over = overRoom >= LEAST_OVER_PX && !narrow && side != null && side !== false;
    // Where the panel covers the view, kept clear of a new selection.
    useEffect(() => {
        const engine = engineRef.current;
        const box = overBox.current;
        if (engine === null) return;
        if (!over || box === null) {
            engine.setCovered(null);
            return;
        }
        const measure = (): void => {
            const view = canvas.current?.getBoundingClientRect();
            if (view === undefined) return;
            const at = box.getBoundingClientRect();
            engine.setCovered({ left: at.left - view.left, top: at.top - view.top, width: at.width, height: at.height });
        };
        const watched = new ResizeObserver(measure);
        watched.observe(box);
        measure();
        return () => watched.disconnect();
    }, [over, doc]);

    return (
        <Stage>
            <View>
                <Canvas ref={canvas} id={id} aria-label="Ship" />
                <Anchor ref={diagram} id="thrustDiagram" aria-hidden />
                <Anchor ref={grown} id="thrustDiagramGrown" aria-hidden />
                <Foot ref={foot}>{children}</Foot>
                {over && (
                    <Over ref={overBox} style={{ maxHeight: overRoom }} data-faded={faded ? "" : undefined}>
                        {side}
                    </Over>
                )}
            </View>
            {!over && side}
        </Stage>
    );
}
