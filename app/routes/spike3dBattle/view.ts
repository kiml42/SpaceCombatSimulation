import { PerspectiveCamera, Vector3, WebGLRenderer } from "three";
import { DT, Battle3, type Entry, type Settings, type Ship3 } from "~/spike3d/battle3";
import { ALL_AIDS, BattleScene, sideColour, type Aids } from "./scene";

/** SPIKE: the canvas, the clock, the camera and the pointer of the 3D battle page. */

export type Follow = "battle" | "ship" | "chase" | "free";

/** What the page shows about a battle, sampled a few times a second. */
export interface Sample {
    readonly time: number;
    readonly winner: number | null;
    readonly stepMs: number;
    readonly sides: readonly { readonly fighting: number; readonly of: number }[];
    readonly shots: number;
    readonly hits: number;
    /** Mean range of the damage done so far, m. */
    readonly range: number;
    readonly held: number;
    readonly bumps: number;
}

export interface Picked {
    readonly id: number;
    readonly name: string;
    readonly team: number;
    readonly doing: string;
    readonly speed: number;
    readonly range: number;
    readonly band: readonly [number, number];
    readonly sideways: number;
    readonly up: number;
    readonly alive: boolean;
    readonly armed: boolean;
    readonly whole: number;
    readonly hold: number | undefined;
}

interface Pane {
    readonly battle: Battle3;
    readonly scene: BattleScene;
    readonly labels: HTMLElement[];
    readonly title: HTMLElement;
    readonly box: HTMLElement;
    readonly centre: Vector3;
}

const NEAR = 2;
const FAR = 400_000;
const PICK_PX = 16;

export class View {
    speed = 1;
    paused = false;
    aids: Aids = ALL_AIDS;
    follow: Follow = "battle";
    picked = -1;
    /** Why the last battle asked for could not start, or nothing. */
    problem = "";
    private panes: Pane[] = [];
    private readonly renderer: WebGLRenderer;
    private readonly camera = new PerspectiveCamera(45, 1, NEAR, FAR);
    private readonly overlay = document.createElement("div");
    private readonly scanner = document.createElement("canvas");
    private readonly watching: ResizeObserver;
    private yaw = -1.9;
    private pitch = 0.42;
    private far = 4000;
    /** The wheel has been used, so the view no longer picks its own distance. */
    private zoomed = false;
    private readonly pan = new Vector3();
    private owed = 0;
    private last = 0;
    private frame = 0;
    private stepMs = 0;
    private readonly stop = new AbortController();
    private readonly p = new Vector3();

    /** `onChange` is told when anything the page shows is changed here: a pick, an order, the clock. */
    constructor(
        private readonly host: HTMLElement,
        private readonly onChange: () => void,
    ) {
        this.renderer = new WebGLRenderer({ antialias: true });
        this.renderer.setClearColor(0x05080d);
        this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
        this.renderer.autoClear = false;
        this.renderer.domElement.style.display = "block";
        this.overlay.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;font-size:12px";
        this.scanner.style.cssText = "position:absolute;right:10px;bottom:10px;width:230px;height:170px;pointer-events:none";
        this.host.append(this.renderer.domElement, this.overlay, this.scanner);
        this.camera.up.set(0, 0, 1);
        this.watching = new ResizeObserver(() => this.resize());
        this.watching.observe(host);
        this.resize();
        this.listen();
        this.frame = requestAnimationFrame(this.tick);
    }

    /** Fight `entries` afresh, under each of `settings` side by side. */
    start(entries: readonly Entry[], settings: readonly Settings[], titles: readonly string[]): void {
        this.clear();
        this.panes = settings.map((each, k) => {
            const battle = new Battle3(entries, { ...each, events: true });
            const box = document.createElement("div");
            const [left, width] = [(k / settings.length) * 100, 100 / settings.length];
            box.style.cssText = `position:absolute;top:0;bottom:0;left:${left}%;width:${width}%;overflow:hidden`;
            if (k > 0) box.style.borderLeft = "1px solid var(--colour-border)";
            const title = document.createElement("div");
            title.style.cssText = "position:absolute;top:8px;left:10px;color:var(--colour-heading);font-size:14px;text-shadow:0 0 4px #000";
            title.textContent = titles[k] ?? "";
            const labels = battle.ships.map((ship) => {
                const label = document.createElement("div");
                const colour = sideColour(ship.team).getStyle();
                label.style.cssText = `position:absolute;left:0;top:0;white-space:pre;color:${colour};text-shadow:0 0 3px #000,0 0 3px #000;line-height:1.15`;
                box.append(label);
                return label;
            });
            box.append(title);
            this.overlay.append(box);
            return { battle, scene: new BattleScene(battle), labels, title, box, centre: new Vector3() };
        });
        if (this.picked >= entries.length) this.picked = -1;
        this.problem = "";
        this.owed = 0;
        this.zoomed = false;
        this.pan.set(0, 0, 0);
        this.look(true);
    }

    fail(problem: string): void {
        this.problem = problem;
        this.onChange();
    }

    setSpeed(speed: number): void {
        this.speed = speed;
        this.onChange();
    }

    setPaused(paused: boolean): void {
        this.paused = paused;
        this.onChange();
    }

    setAids(aids: Aids): void {
        this.aids = aids;
        this.onChange();
    }

    get battles(): readonly Battle3[] {
        return this.panes.map((pane) => pane.battle);
    }

    dispose(): void {
        cancelAnimationFrame(this.frame);
        this.stop.abort();
        this.watching.disconnect();
        this.clear();
        this.renderer.dispose();
        this.renderer.domElement.remove();
        this.overlay.remove();
        this.scanner.remove();
    }

    private clear(): void {
        for (const pane of this.panes) {
            pane.scene.dispose();
            pane.box.remove();
        }
        this.panes = [];
    }

    private resize(): void {
        this.renderer.setSize(this.host.clientWidth, this.host.clientHeight);
    }

    // ---- Each frame ----

    private readonly tick = (now: number): void => {
        this.frame = requestAnimationFrame(this.tick);
        const elapsed = Math.min(0.1, (now - this.last) / 1000);
        this.last = now;
        const before = this.panes[0]?.battle.time ?? 0;
        if (!this.paused) {
            this.owed += elapsed * this.speed;
            const began = performance.now();
            let steps = 0;
            while (this.owed >= DT) {
                this.owed -= DT;
                for (const pane of this.panes) pane.battle.step();
                steps++;
                // Behind, rather than stuck.
                if (performance.now() - began > 60) this.owed = 0;
            }
            if (steps > 0) this.stepMs += ((performance.now() - began) / steps / Math.max(1, this.panes.length) - this.stepMs) * 0.05;
        }
        this.look(false);
        const passed = (this.panes[0]?.battle.time ?? 0) - before;
        this.draw(passed);
    };

    /** Move the camera's eye to what it follows. */
    private look(atOnce: boolean): void {
        for (const pane of this.panes) {
            const { ships } = pane.battle;
            const at = this.p.set(0, 0, 0);
            const picked = this.picked >= 0 ? ships[this.picked]! : null;
            if (picked !== null && (this.follow === "ship" || this.follow === "chase")) {
                at.copy(pane.scene.kept[picked.id]!.at);
                if (atOnce || at.distanceTo(pane.centre) < 1000) {
                    pane.centre.copy(at);
                    continue;
                }
            } else if (this.follow === "free") {
                continue;
            } else {
                // The middle of the fight, and near enough to hold all of it.
                const live = ships.filter((ship) => ship.alive);
                const of = live.length > 0 ? live : ships;
                for (const ship of of) at.add(new Vector3(ship.x, ship.y, ship.z));
                at.divideScalar(Math.max(1, of.length));
                if (!this.zoomed && pane === this.panes[0]) {
                    const wide = of.reduce(
                        (most, ship) => Math.max(most, new Vector3(ship.x, ship.y, ship.z).distanceTo(at) + ship.of.radius),
                        100,
                    );
                    const want = wide * 2.1 * (this.panes.length > 1 ? 1.5 : 1);
                    this.far = atOnce ? want : this.far + (want - this.far) * 0.02;
                }
            }
            if (atOnce) pane.centre.copy(at);
            else pane.centre.lerp(at, 0.08);
        }
    }

    private place(pane: Pane): void {
        const ship = this.picked >= 0 ? pane.battle.ships[this.picked]! : null;
        const { camera } = this;
        const target = ship !== null && ship.target >= 0 ? pane.battle.ships[ship.target]! : null;
        if (this.follow === "chase" && ship !== null && target !== null) {
            // Behind it and a little above, looking past it at what it fights.
            const at = pane.scene.kept[ship.id]!.at;
            const to = pane.scene.kept[target.id]!.at;
            const back = this.p.copy(at).sub(to).normalize();
            const far = this.zoomed ? this.far : ship.of.radius * 5;
            camera.position.copy(at).addScaledVector(back, far);
            camera.position.z += far * 0.28;
            camera.lookAt(to.clone().lerp(at, 0.5));
            return;
        }
        const h = Math.cos(this.pitch) * this.far;
        const at = this.p.copy(pane.centre).add(this.pan);
        camera.position.set(at.x + Math.cos(this.yaw) * h, at.y + Math.sin(this.yaw) * h, at.z + Math.sin(this.pitch) * this.far);
        camera.lookAt(at);
    }

    private draw(passed: number): void {
        const [width, height] = [this.host.clientWidth, this.host.clientHeight];
        if (width === 0 || height === 0) return;
        const { renderer, camera } = this;
        renderer.setScissorTest(false);
        renderer.clear();
        renderer.setScissorTest(true);
        const each = width / Math.max(1, this.panes.length);
        this.panes.forEach((pane, k) => {
            camera.aspect = each / height;
            camera.updateProjectionMatrix();
            this.place(pane);
            camera.updateMatrixWorld();
            const scale = (height * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
            const share = this.paused ? 1 : Math.min(1, this.owed / DT);
            // The plane goes through the middle of the fight, or the ship followed.
            const about = this.picked >= 0 && this.follow !== "battle" ? pane.scene.kept[this.picked]!.at.z : pane.centre.z;
            pane.scene.level += (about - pane.scene.level) * (this.paused ? 1 : 0.05);
            pane.scene.update(share, passed, camera.position, this.aids, this.picked, scale);
            pane.scene.drawGrid(this.aids.plane, pane.centre);
            renderer.setViewport(k * each, 0, each, height);
            renderer.setScissor(k * each, 0, each, height);
            renderer.render(pane.scene.scene, camera);
            this.label(pane, each, height);
        });
        this.scan();
    }

    /** Each ship's name beside it, or an arrow to it at the edge where it is out of view. */
    private label(pane: Pane, width: number, height: number): void {
        const { ships } = pane.battle;
        const from = this.picked >= 0 ? pane.scene.kept[this.picked]!.at : null;
        // Those already placed, so a later one moves clear of them: the picked one first, then the biggest.
        const taken: number[][] = [];
        const order = ships.map((_, i) => i).sort((a, b) => this.weight(ships[b]!) - this.weight(ships[a]!));
        order.forEach((i) => {
            const ship = ships[i]!;
            const label = pane.labels[i]!;
            const at = pane.scene.kept[i]!.at;
            const spot = this.p.copy(at).project(this.camera);
            const seen = spot.z < 1 && Math.abs(spot.x) < 1 && Math.abs(spot.y) < 1;
            const px = this.pixels(ship, at, height);
            if (!seen) {
                label.style.display = "none";
                return;
            }
            const picked = i === this.picked;
            const mark = picked ? "◆" : ship.alive ? (ship.armed ? "◇" : "·") : "✕";
            let lines: string[] = [];
            if (this.aids.labels && (ship.alive || picked)) {
                lines.push(` ${ship.name}`);
                if (from !== null && !picked) {
                    const up = at.z - from.z;
                    lines.push(` ${km(at.distanceTo(from))} ${Math.abs(up) < 20 ? "level" : `${up > 0 ? "▲" : "▼"}${km(Math.abs(up))}`}`);
                } else if (from === null && !pane.battle.settings.plane) {
                    const up = at.z - pane.scene.level;
                    lines.push(` ${up >= 0 ? "▲" : "▼"}${km(Math.abs(up))}`);
                }
            }
            // A mark on what is too small to see; the words clear of what is not.
            const marked = px < 14 || picked;
            const x = ((spot.x + 1) / 2) * width + (marked ? -5 : Math.min(px / 2, 200));
            let y = ((1 - spot.y) / 2) * height - 8 - (picked && px > 14 ? px / 2 : 0);
            if (lines.length > 0) {
                const wide = 7.4 * Math.max(...lines.map((line) => line.length)) + 10;
                const tall = 14 * lines.length;
                const clear = (at: number): boolean => !taken.some(([l, t, r, b]) => x < r! && x + wide > l! && at < b! && at + tall > t!);
                const lift = marked ? [0] : [0, tall, -tall];
                const found = lift.find((d) => clear(y + d));
                // No room: its mark alone, or nothing beside a ship big enough to see.
                if (found === undefined && !picked) lines = [];
                else {
                    y += found ?? 0;
                    taken.push([x, y, x + wide, y + tall]);
                }
            }
            const text = (marked ? mark : "") + lines.join("\n");
            if (text === "") {
                label.style.display = "none";
                return;
            }
            label.style.display = "block";
            label.style.opacity = ship.alive ? "1" : "0.45";
            label.style.fontWeight = picked ? "700" : "400";
            if (label.textContent !== text) label.textContent = text;
            label.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
        });
    }

    /** How much a ship's label matters where there is not room for all. */
    private weight(ship: Ship3): number {
        return ship.id === this.picked ? Infinity : (ship.alive ? 1e6 : 0) + ship.of.radius;
    }

    /** How big a ship is on screen, px. */
    private pixels(ship: Ship3, at: Vector3, height: number): number {
        const away = Math.max(1, this.camera.position.distanceTo(at));
        return ((ship.of.design.radius * 2) / away) * (height / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
    }

    /** The disc in the corner: every ship on a stalk up or down from a flat dial, as the camera is turned. */
    private scan(): void {
        const pane = this.panes[0];
        this.scanner.style.display = this.aids.scanner && pane !== undefined ? "block" : "none";
        if (pane === undefined || !this.aids.scanner) return;
        const ratio = Math.min(2, window.devicePixelRatio);
        const [w, h] = [230, 170];
        if (this.scanner.width !== w * ratio) {
            this.scanner.width = w * ratio;
            this.scanner.height = h * ratio;
        }
        const ctx = this.scanner.getContext("2d")!;
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const about = this.picked >= 0 ? pane.scene.kept[this.picked]!.at : pane.centre;
        const forward = this.camera.getWorldDirection(this.p);
        const yaw = Math.atan2(forward.y, forward.x);
        const [cx, cy, rx, ry] = [w / 2, h / 2, w / 2 - 6, 46];
        let span = 1000;
        for (const ship of pane.battle.ships) if (ship.alive) span = Math.max(span, Math.hypot(ship.x - about.x, ship.y - about.y));
        span = Math.ceil(span / 1000) * 1000;
        ctx.fillStyle = "rgba(11,15,22,0.72)";
        ctx.strokeStyle = "rgba(127,168,224,0.45)";
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, 7);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "rgba(127,168,224,0.2)";
        for (let r = 1000; r < span; r += 1000) {
            ctx.beginPath();
            ctx.ellipse(cx, cy, (rx * r) / span, (ry * r) / span, 0, 0, 7);
            ctx.stroke();
        }
        const spots = pane.battle.ships.map((ship, i) => {
            const at = pane.scene.kept[i]!.at;
            const [dx, dy] = [at.x - about.x, at.y - about.y];
            const ahead = dx * Math.cos(yaw) + dy * Math.sin(yaw);
            const right = dx * Math.sin(yaw) - dy * Math.cos(yaw);
            return { ship, x: cx + (right / span) * rx, y: cy - (ahead / span) * ry, up: ((at.z - about.z) / span) * rx * 0.9 };
        });
        spots.sort((a, b) => a.y - b.y);
        for (const { ship, x, y, up } of spots) {
            if (!ship.alive) continue;
            const colour = sideColour(ship.team).getStyle();
            ctx.strokeStyle = colour;
            ctx.fillStyle = colour;
            ctx.globalAlpha = up >= 0 ? 0.9 : 0.55;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x, y - up);
            ctx.stroke();
            const size = ship.of.design.radius > 12 ? 5 : 3;
            ctx.fillRect(x - size / 2, y - up - size / 2, size, size);
            ctx.globalAlpha = 1;
            if (ship.id === this.picked) ctx.strokeRect(x - 5, y - up - 5, 10, 10);
        }
        ctx.fillStyle = "rgba(143,162,184,0.9)";
        ctx.font = "10px sans-serif";
        ctx.fillText(`${span / 1000} km`, 6, h - 6);
    }

    // ---- The pointer ----

    private listen(): void {
        const on = { signal: this.stop.signal };
        const canvas = this.renderer.domElement;
        canvas.style.touchAction = "none";
        let down: { x: number; y: number; button: number; moved: boolean; shift: boolean } | null = null;
        canvas.addEventListener(
            "pointerdown",
            (event) => {
                canvas.setPointerCapture(event.pointerId);
                down = { x: event.clientX, y: event.clientY, button: event.button, moved: false, shift: event.shiftKey };
            },
            on,
        );
        canvas.addEventListener(
            "pointermove",
            (event) => {
                if (down === null) return;
                const [dx, dy] = [event.clientX - down.x, event.clientY - down.y];
                if (!down.moved && Math.hypot(dx, dy) < 4) return;
                down.moved = true;
                down.x = event.clientX;
                down.y = event.clientY;
                if (down.button === 0 && !down.shift) {
                    if (this.follow === "chase") this.follow = "ship";
                    this.yaw -= dx * 0.006;
                    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + dy * 0.006));
                } else {
                    const across = (this.far * 0.9) / this.host.clientHeight;
                    const right = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
                    const up = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
                    this.pan.addScaledVector(right, -dx * across).addScaledVector(up, dy * across);
                }
                this.onChange();
            },
            on,
        );
        canvas.addEventListener(
            "pointerup",
            (event) => {
                const was = down;
                down = null;
                if (was === null || was.moved) return;
                const at = this.shipAt(event);
                if (was.button === 2) this.order(at);
                else if (at >= 0) this.pick(at);
                else this.pick(-1);
            },
            on,
        );
        canvas.addEventListener(
            "dblclick",
            (event) => {
                const at = this.shipAt(event);
                if (at >= 0) {
                    this.pick(at);
                    this.setFollow("ship");
                }
            },
            on,
        );
        canvas.addEventListener("contextmenu", (event) => event.preventDefault(), on);
        canvas.addEventListener(
            "wheel",
            (event) => {
                event.preventDefault();
                if (!this.zoomed && this.follow === "chase" && this.picked >= 0) {
                    this.far = (this.panes[0]?.battle.ships[this.picked]?.of.radius ?? 100) * 5;
                }
                this.zoomed = true;
                this.far = Math.max(15, Math.min(60_000, this.far * Math.exp(event.deltaY * 0.0012)));
            },
            { ...on, passive: false },
        );
    }

    /** The ship under the pointer, the nearest to it of any close enough; -1 for none. */
    private shipAt(event: MouseEvent): number {
        const box = this.renderer.domElement.getBoundingClientRect();
        const each = box.width / Math.max(1, this.panes.length);
        const k = Math.min(this.panes.length - 1, Math.floor((event.clientX - box.left) / each));
        const pane = this.panes[k];
        if (pane === undefined) return -1;
        const [mx, my] = [event.clientX - box.left - k * each, event.clientY - box.top];
        this.camera.aspect = each / box.height;
        this.camera.updateProjectionMatrix();
        this.place(pane);
        this.camera.updateMatrixWorld();
        let best = -1;
        let least = Infinity;
        pane.battle.ships.forEach((ship, i) => {
            const at = pane.scene.kept[i]!.at;
            const px = this.pixels(ship, at, box.height);
            const spot = new Vector3().copy(at).project(this.camera);
            if (spot.z > 1) return;
            const d = Math.hypot(((spot.x + 1) / 2) * each - mx, ((1 - spot.y) / 2) * box.height - my);
            const reach = Math.max(PICK_PX, px / 2);
            // A little ship before a big one behind it.
            const score = d + reach * 0.3 + (ship.alive ? 0 : 20);
            if (d < reach && score < least) {
                least = score;
                best = i;
            }
        });
        return best;
    }

    pick(id: number): void {
        this.picked = id;
        if (id < 0 && this.follow !== "free") this.follow = "battle";
        this.onChange();
    }

    setFollow(follow: Follow): void {
        this.follow = follow;
        this.pan.set(0, 0, 0);
        const ship = this.picked >= 0 ? this.panes[0]?.battle.ships[this.picked] : undefined;
        if (follow === "ship" && ship !== undefined) {
            this.zoomed = true;
            this.far = Math.min(this.far, ship.of.radius * 7);
        } else if (follow !== "free") this.zoomed = false;
        this.onChange();
    }

    /** Tell the picked ship to attack an enemy or stay by a friend; -1 to fight as it likes. In both battles, side by side. */
    order(at: number): void {
        if (this.picked < 0 || at === this.picked) return;
        for (const { battle } of this.panes) {
            const ship = battle.ships[this.picked]!;
            const to = at >= 0 ? battle.ships[at]! : null;
            ship.order = to === null || !to.alive ? null : { kind: to.team === ship.team ? "guard" : "attack", ship: at };
            if (ship.order?.kind === "attack") ship.target = at;
        }
        this.onChange();
    }

    hold(share: number | undefined): void {
        for (const { battle } of this.panes) if (this.picked >= 0) battle.ships[this.picked]!.hold = share;
        this.onChange();
    }

    // ---- For the page ----

    sample(): Sample[] {
        return this.panes.map(({ battle }) => {
            const { tally } = battle;
            const damage = tally.damage[0]! + tally.damage[1]!;
            return {
                time: battle.time,
                winner: battle.winner,
                stepMs: this.stepMs,
                sides: [0, 1].map((team) => {
                    const of = battle.ships.filter((ship) => ship.team === team);
                    return { fighting: of.filter((ship) => ship.alive && ship.armed).length, of: of.length };
                }),
                shots: tally.shots.length,
                hits: tally.shots.reduce((sum, shot) => sum + (shot.met === "enemy" ? 1 : 0), 0),
                range: damage > 0 ? (tally.damageRange[0]! + tally.damageRange[1]!) / damage : 0,
                held: tally.held[0]! + tally.held[1]!,
                bumps: tally.bumps,
            };
        });
    }

    pickedShip(): Picked | null {
        const battle = this.panes[0]?.battle;
        const ship = this.picked >= 0 ? battle?.ships[this.picked] : undefined;
        if (battle === undefined || ship === undefined) return null;
        const target = ship.target >= 0 ? battle.ships[ship.target]! : null;
        const guard = ship.order?.kind === "guard" ? battle.ships[ship.order.ship]! : null;
        const { design } = ship.of;
        const whole = design.modules.reduce((sum, m, i) => sum + battle.integrity(ship, i) * m.stats.mass, 0) / ship.mass;
        const [c, s] = [Math.cos(design.thrustBearing), Math.sin(design.thrustBearing)];
        return {
            id: ship.id,
            name: ship.name,
            team: ship.team,
            doing: !ship.alive
                ? "wrecked"
                : !ship.armed
                  ? "disarmed, making off"
                  : guard !== null
                    ? `guarding ${guard.name}`
                    : target === null
                      ? "nothing to fight"
                      : `${ship.order !== null ? "ordered to fight" : "fighting"} ${target.team === 0 ? "Blue" : "Red"} ${target.name}`,
            speed: Math.hypot(ship.vx, ship.vy, ship.vz),
            range: target === null ? 0 : Math.hypot(target.x - ship.x, target.y - ship.y, target.z - ship.z),
            band: [ship.bandMin, ship.bandMax],
            sideways: Math.min(ship.layout.maxThrustAlong(-s, c), ship.layout.maxThrustAlong(s, -c)) / ship.mass,
            up: battle.settings.plane ? 0 : ship.lift.lift / ship.mass,
            alive: ship.alive,
            armed: ship.armed,
            whole,
            hold: ship.hold,
        };
    }
}

const km = (metres: number): string => (metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres / 10) * 10} m`);
