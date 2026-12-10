import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewGestures, type Picking } from "../host/viewGestures.js";

/** Enough of a canvas for the gestures: 200 by 100 CSS pixels at one canvas pixel each, at the page's corner. */
function fakeCanvas(): HTMLCanvasElement {
    return Object.assign(new EventTarget(), {
        width: 200,
        height: 100,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }),
        setPointerCapture: () => {},
    }) as unknown as HTMLCanvasElement;
}

function finger(canvas: HTMLCanvasElement, type: string, x: number, y: number, id = 1): void {
    canvas.dispatchEvent(Object.assign(new Event(type), { pointerType: "touch", pointerId: id, button: 0, clientX: x, clientY: y }));
}

describe("holding a finger on the battle", () => {
    let canvas: HTMLCanvasElement;
    let commanded: ReturnType<typeof vi.fn<Picking["commanded"]>>;
    let tapped: ReturnType<typeof vi.fn<(x: number, y: number, reach: number, shift: boolean, queue: boolean) => void>>;

    beforeEach(() => {
        vi.useFakeTimers();
        canvas = fakeCanvas();
        commanded = vi.fn<Picking["commanded"]>();
        tapped = vi.fn<(x: number, y: number, reach: number, shift: boolean, queue: boolean) => void>();
        const picking: Picking = { commanded, doubled: () => {}, boxed: () => {}, boxing: () => {} };
        viewGestures(canvas, { x: 0, y: 0, scale: 1 }, () => {}, tapped, picking);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("orders as a right-click does, where it was put down, and is not a tap as well", () => {
        finger(canvas, "pointerdown", 150, 50);
        vi.advanceTimersByTime(600);
        expect(commanded).toHaveBeenCalledOnce();
        expect(commanded.mock.calls[0]!.slice(0, 2)).toEqual([50, 0]);
        finger(canvas, "pointerup", 150, 50);
        expect(tapped).not.toHaveBeenCalled();
    });

    it("is only a tap when lifted sooner", () => {
        finger(canvas, "pointerdown", 150, 50);
        vi.advanceTimersByTime(200);
        finger(canvas, "pointerup", 150, 50);
        vi.advanceTimersByTime(600);
        expect(tapped).toHaveBeenCalledOnce();
        expect(commanded).not.toHaveBeenCalled();
    });

    it("gives no order once it has panned", () => {
        finger(canvas, "pointerdown", 150, 50);
        finger(canvas, "pointermove", 180, 50);
        vi.advanceTimersByTime(600);
        expect(commanded).not.toHaveBeenCalled();
    });

    it("gives no order when a second finger lands to pinch", () => {
        finger(canvas, "pointerdown", 150, 50);
        finger(canvas, "pointerdown", 100, 50, 2);
        vi.advanceTimersByTime(600);
        expect(commanded).not.toHaveBeenCalled();
    });

    it("orders once where the browser also sends contextmenu for it", () => {
        finger(canvas, "pointerdown", 150, 50);
        canvas.dispatchEvent(Object.assign(new Event("contextmenu"), { pointerType: "touch", clientX: 150, clientY: 50 }));
        vi.advanceTimersByTime(600);
        canvas.dispatchEvent(Object.assign(new Event("contextmenu"), { pointerType: "touch", clientX: 150, clientY: 50 }));
        expect(commanded).toHaveBeenCalledOnce();
    });
});
