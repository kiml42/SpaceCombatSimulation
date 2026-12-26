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
    /** How far from the ship the black begins, m, so that it stays put as the view zooms. */
    private reach = 0;
    private drawn = "";

    /** Show on `dark`, laid over the view, `metres` round `place`: nothing at 0, or everything where undefined. */
    draw(dark: HTMLElement, metres: number | undefined, place: { left: number; top: number; scale: number } | null): void {
        // To the corner of the view furthest from the ship, wherever the view has gone.
        const all =
            place === null
                ? 0
                : Math.hypot(Math.max(place.left, dark.clientWidth - place.left), Math.max(place.top, dark.clientHeight - place.top)) /
                  place.scale;
        const wanted = Math.min(all, metres ?? all);
        this.reach = Math.min(all, this.reach + (wanted - this.reach) * (reduced() ? 1 : EASE));
        if (Math.abs(wanted - this.reach) * (place?.scale ?? 0) < 1) this.reach = wanted;
        const edge = this.reach * (place?.scale ?? 0);
        const seen = metres === undefined && this.reach === wanted;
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
