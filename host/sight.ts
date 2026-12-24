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
    /** How far out the black begins, CSS pixels. */
    private edge = 0;
    private drawn = "";

    /** Show on `dark`, laid over the view, `metres` round `place`: nothing at 0, or everything where undefined. */
    draw(dark: HTMLElement, metres: number | undefined, place: { left: number; top: number; scale: number } | null): void {
        const all = Math.hypot(dark.clientWidth, dark.clientHeight);
        const wanted = metres === undefined ? all : place === null ? 0 : Math.min(all, metres * place.scale);
        this.edge += (wanted - this.edge) * (reduced() ? 1 : EASE);
        if (Math.abs(wanted - this.edge) < 1) this.edge = wanted;
        const seen = metres === undefined && this.edge === wanted;
        const { edge } = this;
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
