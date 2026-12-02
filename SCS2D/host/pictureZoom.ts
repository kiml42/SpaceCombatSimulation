import { Snapshot, type Livery } from "../sim/index.js";
import { fitScale } from "../render/camera.js";
import { drawCentred } from "./fleetPicture.js";

/**
 * A fleet or ship picture shown big, over the page: a dialog with the same
 * picture drawn to fill it, which a click anywhere or Escape takes away.
 */

/** The largest it is drawn, CSS pixels, and the share of the window it may take. */
const MOST_WIDTH = 960;
const MOST_HEIGHT = 640;
const WINDOW_SHARE = 0.85;

/** Show what `make` draws big, under `title`, in `livery`'s colours. */
export function showBigger(title: string, make: (into: Snapshot) => Snapshot, livery?: Livery): void {
    const width = Math.round(Math.min(MOST_WIDTH, window.innerWidth * WINDOW_SHARE));
    const height = Math.round(Math.min(MOST_HEIGHT, window.innerHeight * WINDOW_SHARE - 40));
    const ratio = window.devicePixelRatio || 1;

    const dialog = document.createElement("dialog");
    dialog.className = "picture-zoom";
    dialog.setAttribute("aria-label", title);
    Object.assign(dialog.style, {
        padding: "0.6rem 0.8rem",
        border: "1px solid var(--colour-control-border)",
        borderRadius: "6px",
        background: "var(--colour-background)",
        color: "var(--colour-text)",
        cursor: "zoom-out",
    });
    const heading = document.createElement("div");
    heading.textContent = title;
    Object.assign(heading.style, { marginBottom: "0.4rem", color: "var(--colour-heading)" });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    Object.assign(canvas.style, {
        display: "block",
        width: `${width}px`,
        height: `${height}px`,
        background: "#0d1219",
        borderRadius: "3px",
    });
    dialog.append(heading, canvas);
    dialog.addEventListener("click", () => dialog.close());
    // Its keys are its own: Escape closes it and nothing else, as the pause menu's dialog does.
    dialog.addEventListener("keydown", (event) => {
        event.stopPropagation();
        if (event.key === "Escape") {
            event.preventDefault();
            dialog.close();
        }
    });
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    drawCentred(canvas, make, fitScale(make(new Snapshot()), canvas.width, canvas.height), livery);
}

/** Make `canvas` show its picture bigger when clicked, without the click going on to what it sits in. */
export function zoomsTo(canvas: HTMLCanvasElement, title: string, make: (into: Snapshot) => Snapshot, livery?: Livery): void {
    canvas.style.cursor = "zoom-in";
    canvas.addEventListener("click", (event) => {
        event.stopPropagation();
        showBigger(title, make, livery);
    });
}
