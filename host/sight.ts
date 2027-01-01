/** How much of the way to what it should be the edge goes each frame. */
const EASE = 0.06;
const RING = "#4d6a86";

const reduced = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Black laid over a battle beyond how far the player can see round their ship,
 * easing as that changes. The view alone knows of it: nothing in the battle is
 * limited by it.
 */
export class Sight {
    /** How far from the ship the black begins, m, however the view is zoomed; `Infinity` once everything shows. */
    private reach = 0;
    private isOpening = false;
    /** The background last set; null before the first draw, which so always sets it. */
    private drawn: string | null = null;

    /** How far the player sees while that is opening out to everything, m; null otherwise. */
    get opening(): number | null {
        return this.isOpening && this.reach < Infinity ? this.reach : null;
    }

    /** Show on `dark`, laid over the view, `metres` round `place`: nothing at 0, or everything where undefined. */
    draw(dark: HTMLElement, metres: number | undefined, place: { left: number; top: number; scale: number } | null): void {
        this.isOpening = metres === undefined;
        if (place !== null) {
            // To the corner of the view furthest from the ship, wherever the view has gone.
            const corner =
                Math.hypot(Math.max(place.left, dark.clientWidth - place.left), Math.max(place.top, dark.clientHeight - place.top)) /
                place.scale;
            if (metres === undefined) {
                // Growing by a share of itself, so that its pace has nothing to do with the zoom either.
                this.reach = Math.max(1, this.reach * (1 + EASE));
                if (this.reach > corner || reduced()) this.reach = Infinity;
            } else {
                // Closing in again from everything, it starts at the edge of the view.
                const from = this.reach === Infinity ? corner : this.reach;
                this.reach = from + (metres - from) * (reduced() ? 1 : EASE);
                if (Math.abs(metres - this.reach) * place.scale < 1) this.reach = metres;
            }
        } else if (metres === undefined) this.reach = Infinity;
        const edge = this.reach * (place?.scale ?? 0);
        const seen = this.reach === Infinity;
        const background =
            edge < 1 || place === null
                ? "#000"
                : `radial-gradient(circle at ${place.left.toFixed(1)}px ${place.top.toFixed(1)}px, transparent ${(edge - 2).toFixed(1)}px, ${RING} ${(edge - 1).toFixed(1)}px, ${RING} ${edge.toFixed(1)}px, #000 ${(edge + 1).toFixed(1)}px)`;
        const next = seen ? "" : background;
        if (next === this.drawn) return;
        this.drawn = next;
        dark.hidden = seen;
        dark.style.background = next;
    }
}
