import { styled } from "@linaria/react";
import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import { battleView, type BattleView } from "~/host/battleView";
import type { Battle } from "~/scenarios/types";
import type { Snapshot } from "~/sim/index";

const Stage = styled.div`
    /* Firefox opens its own menu on a greyed-out control without telling the page, which could not stop it. */
    & :disabled {
        pointer-events: none;
    }

    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
`;

const Canvas = styled.canvas`
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;

    /* So a held finger orders rather than offering to save the picture. */
    -webkit-touch-callout: none;
    user-select: none;
    cursor: grab;

    &:active {
        cursor: grabbing;
    }
`;

/** Whether the browser's own menu and middle-click are of use on `target`: what is typed in, or a link. */
const isBrowsers = (target: EventTarget): boolean => target instanceof Element && target.closest("input, textarea, a") !== null;

export interface BattleCanvasProps {
    readonly id?: string;
    /** The view once it exists, and null once it is gone. */
    readonly onView: (view: BattleView | null) => void;
    /** Every step of the battle: for rules that watch it, never for state. */
    readonly onStepped?: (battle: Battle) => void;
    /** Every frame: keep what it says in a ref, never in state (DESIGN.md non-negotiable 5). */
    readonly onDrawn?: (shown: Snapshot) => void;
    readonly onRunningChanged?: (running: boolean) => void;
    readonly onRewound?: (battle: Battle) => void;
    /** Drawn over the battle, placed absolutely within it. */
    readonly children?: ReactNode;
    /** Whether the battle answers the keyboard; not for one only to be looked at. */
    readonly keys?: boolean;
}

/**
 * A battle drawn and run on the wall clock: a canvas React mounts and then
 * leaves to `battleView`, which owns the clock, the camera and the input.
 */
export function BattleCanvas({ id, onView, onStepped, onDrawn, onRunningChanged, onRewound, children, keys = true }: BattleCanvasProps) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const created = useEffectEvent((view: BattleView | null) => onView(view));
    const stepped = useEffectEvent((battle: Battle) => onStepped?.(battle));
    const drawn = useEffectEvent((shown: Snapshot) => onDrawn?.(shown));
    const runningChanged = useEffectEvent((running: boolean) => onRunningChanged?.(running));
    const rewound = useEffectEvent((battle: Battle) => onRewound?.(battle));

    useEffect(() => {
        const view = battleView(canvas.current!, stepped, drawn, runningChanged, rewound, keys);
        created(view);
        return () => {
            view.dispose();
            created(null);
        };
        // Whether it takes the keyboard is settled for as long as the view lives.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <Stage
            // Over what is drawn on the battle too: a right-click gives orders and a middle-drag pans, which may end anywhere.
            onContextMenu={(event) => {
                if (!isBrowsers(event.target)) event.preventDefault();
            }}
            // The browser's scrolling starts with this, not with the pointer event the canvas takes.
            onMouseDown={(event) => {
                if (event.button === 1 && !isBrowsers(event.target)) event.preventDefault();
            }}
        >
            <Canvas ref={canvas} id={id} aria-label="Battle" />
            {children}
        </Stage>
    );
}
