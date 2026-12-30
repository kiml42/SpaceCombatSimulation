import {
    AdditiveBlending,
    AmbientLight,
    BufferAttribute,
    BufferGeometry,
    Color,
    ConeGeometry,
    CylinderGeometry,
    DirectionalLight,
    DynamicDrawUsage,
    Group,
    HemisphereLight,
    InstancedMesh,
    LineBasicMaterial,
    LineSegments,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    MeshLambertMaterial,
    Points,
    PointsMaterial,
    Quaternion,
    Scene,
    ShaderMaterial,
    Vector3,
} from "three";
import { shipColours } from "~/render/teams";
import { DT, type Battle3, type Ship3 } from "~/spike3d/battle3";
import { modelOf, scorch } from "./models";

/** SPIKE: one battle as a three.js scene, with every way of showing depth it offers. */

export interface Aids {
    /** A flat grid, with a line from each ship down or up to it. */
    readonly plane: boolean;
    /** Rings on that plane round the picked ship, a kilometre apart. */
    readonly rings: boolean;
    /** The picked ship's reach as a sphere. */
    readonly sphere: boolean;
    /** Where each ship has been. */
    readonly trails: boolean;
    /** Each ship's name, how far it is from the picked one and how far above or below. */
    readonly labels: boolean;
    /** A disc in the corner with every ship on a stalk. */
    readonly scanner: boolean;
}

export const ALL_AIDS: Aids = { plane: true, rings: true, sphere: false, trails: true, labels: true, scanner: true };

interface Kept {
    readonly group: Group;
    readonly mesh: Mesh<BufferGeometry, MeshLambertMaterial>;
    readonly barrels: Group[];
    looks: number;
    alive: boolean;
    /** Where it has been, three numbers a time, oldest first. */
    readonly trail: number[];
    /** Where it is drawn, between steps. */
    readonly at: Vector3;
}

interface Flash {
    x: number;
    y: number;
    z: number;
    size: number;
    life: number;
    age: number;
    colour: Color;
}

const TRAIL_STEPS = 160;
const TRAIL_EVERY = 0.2;
const GRID = 500;
const GRID_SPAN = 9000;
const WHITE_HOT = new Color(1, 0.85, 0.55);
const SPARK = new Color(1, 0.6, 0.25);
const FIREBALL = new Color(1, 0.4, 0.12);
const Z = new Vector3(0, 0, 1);
const X = new Vector3(1, 0, 0);

const sides = new Map<number, Color>();
/** A side's colour, bright enough for a line. */
export function sideColour(team: number): Color {
    let colour = sides.get(team);
    if (colour === undefined) sides.set(team, (colour = new Color(shipColours(team).hull)));
    return colour;
}

/** Line segments whose ends and colours are written afresh each frame. */
class Lines {
    readonly object: LineSegments;
    private position: Float32Array;
    private colour: Float32Array;
    private count = 0;
    private readonly geometry = new BufferGeometry();

    constructor(
        private room = 4096,
        opacity = 1,
    ) {
        this.position = new Float32Array(room * 3);
        this.colour = new Float32Array(room * 3);
        this.object = new LineSegments(
            this.geometry,
            new LineBasicMaterial({ vertexColors: true, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false }),
        );
        this.object.frustumCulled = false;
        this.attach();
    }

    private attach(): void {
        this.geometry.setAttribute("position", new BufferAttribute(this.position, 3).setUsage(DynamicDrawUsage));
        this.geometry.setAttribute("color", new BufferAttribute(this.colour, 3).setUsage(DynamicDrawUsage));
    }

    begin(): void {
        this.count = 0;
    }

    point(x: number, y: number, z: number, c: Color, bright: number): void {
        if (this.count === this.room) {
            this.room *= 2;
            const [position, colour] = [new Float32Array(this.room * 3), new Float32Array(this.room * 3)];
            position.set(this.position);
            colour.set(this.colour);
            this.position = position;
            this.colour = colour;
            this.geometry.dispose();
            this.attach();
        }
        const k = this.count++ * 3;
        this.position[k] = x;
        this.position[k + 1] = y;
        this.position[k + 2] = z;
        this.colour[k] = c.r * bright;
        this.colour[k + 1] = c.g * bright;
        this.colour[k + 2] = c.b * bright;
    }

    line(ax: number, ay: number, az: number, bx: number, by: number, bz: number, c: Color, from: number, to = from): void {
        this.point(ax, ay, az, c, from);
        this.point(bx, by, bz, c, to);
    }

    end(): void {
        this.geometry.setDrawRange(0, this.count);
        this.geometry.getAttribute("position").needsUpdate = true;
        this.geometry.getAttribute("color").needsUpdate = true;
    }

    dispose(): void {
        this.geometry.dispose();
        (this.object.material as LineBasicMaterial).dispose();
    }
}

/** Glowing dots, each its own size in metres, never smaller than a pixel or two. */
class Glows {
    readonly object: Points;
    readonly material = new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { scale: { value: 1 }, least: { value: 2 } },
        vertexShader: `
            attribute vec3 tint; attribute float size; uniform float scale; uniform float least; varying vec3 vTint;
            void main() {
                vec4 at = modelViewMatrix * vec4(position, 1.0);
                float px = size * scale / max(1.0, -at.z);
                gl_PointSize = clamp(px, least, 420.0);
                vTint = tint * min(1.0, 0.4 + px / least);
                gl_Position = projectionMatrix * at;
            }`,
        fragmentShader: `
            varying vec3 vTint;
            void main() {
                float r = length(gl_PointCoord - 0.5) * 2.0;
                if (r > 1.0) discard;
                float a = pow(1.0 - r, 1.6);
                gl_FragColor = vec4(vTint * a, a);
            }`,
    });
    private count = 0;
    private readonly geometry = new BufferGeometry();
    private readonly position: Float32Array;
    private readonly tint: Float32Array;
    private readonly size: Float32Array;

    constructor(private readonly room: number) {
        this.position = new Float32Array(room * 3);
        this.tint = new Float32Array(room * 3);
        this.size = new Float32Array(room);
        this.geometry.setAttribute("position", new BufferAttribute(this.position, 3).setUsage(DynamicDrawUsage));
        this.geometry.setAttribute("tint", new BufferAttribute(this.tint, 3).setUsage(DynamicDrawUsage));
        this.geometry.setAttribute("size", new BufferAttribute(this.size, 1).setUsage(DynamicDrawUsage));
        this.object = new Points(this.geometry, this.material);
        this.object.frustumCulled = false;
    }

    begin(): void {
        this.count = 0;
    }

    add(x: number, y: number, z: number, size: number, c: Color, bright: number): void {
        if (this.count === this.room) return;
        const i = this.count++;
        this.position.set([x, y, z], i * 3);
        this.tint.set([c.r * bright, c.g * bright, c.b * bright], i * 3);
        this.size[i] = size;
    }

    end(): void {
        this.geometry.setDrawRange(0, this.count);
        for (const name of ["position", "tint", "size"]) this.geometry.getAttribute(name).needsUpdate = true;
    }

    dispose(): void {
        this.geometry.dispose();
        this.material.dispose();
    }
}

export class BattleScene {
    readonly scene = new Scene();
    readonly kept: Kept[] = [];
    private readonly material = new MeshLambertMaterial({ vertexColors: true });
    private readonly steel = new MeshLambertMaterial({ color: 0x8b949e });
    private readonly tube = new CylinderGeometry(0.5, 0.5, 1, 8, 1).rotateZ(-Math.PI / 2).translate(0.5, 0, 0);
    private readonly flame: InstancedMesh;
    private readonly beams: InstancedMesh;
    private readonly shots = new Lines(8192);
    private readonly aids = new Lines(8192);
    private readonly grid = new Lines(2048, 0.5);
    private readonly glows = new Glows(6000);
    private flashes: Flash[] = [];
    private readonly matrix = new Matrix4();
    private readonly turn = new Quaternion();
    private readonly p = new Vector3();
    private readonly q = new Vector3();
    private readonly s = new Vector3();
    private trailAt = 0;
    /** The height the reference plane is drawn at. */
    level = 0;

    constructor(readonly battle: Battle3) {
        const sun = new DirectionalLight(0xfff4e0, 2.4);
        sun.position.set(-0.4, -0.55, 0.75);
        this.scene.add(sun, new AmbientLight(0xffffff, 0.55), new HemisphereLight(0x9fbfff, 0x30384a, 0.7));
        for (const ship of battle.ships) this.add(ship);
        const engines = battle.ships.reduce((sum, ship) => sum + ship.of.design.engines.length, 0);
        const cone = new ConeGeometry(0.5, 1, 10, 1, true).rotateZ(Math.PI / 2).translate(-0.5, 0, 0);
        this.flame = new InstancedMesh(
            cone,
            new MeshBasicMaterial({ color: 0x5aa8ff, transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false }),
            Math.max(1, engines * 2),
        );
        this.beams = new InstancedMesh(
            new CylinderGeometry(0.5, 0.5, 1, 8, 1, true).rotateZ(-Math.PI / 2).translate(0.5, 0, 0),
            new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false }),
            256,
        );
        this.flame.frustumCulled = this.beams.frustumCulled = false;
        this.flame.count = this.beams.count = 0;
        this.scene.add(this.flame, this.beams, this.shots.object, this.aids.object, this.grid.object, this.glows.object, stars());
    }

    private add(ship: Ship3): void {
        const group = new Group();
        const mesh = new Mesh(modelOf(ship), this.material);
        group.add(mesh);
        const barrels = ship.of.mounts.map((mount) => {
            const pivot = new Group();
            pivot.position.set(mount.x, mount.y, mount.z);
            const { gun } = mount;
            for (let k = 0; k < gun.barrelCount; k++) {
                const tube = new Mesh(this.tube, this.steel);
                const wide = Math.max(0.08, 2 * gun.calibre * (gun.plasmaReach > 0 ? 0.5 : 1));
                tube.scale.set(Math.max(0.2, mount.muzzle), wide, wide);
                tube.position.y = (k - (gun.barrelCount - 1) / 2) * gun.barrelSpacing;
                pivot.add(tube);
            }
            group.add(pivot);
            return pivot;
        });
        this.scene.add(group);
        this.kept.push({ group, mesh, barrels, looks: -1, alive: true, trail: [], at: new Vector3(ship.x, ship.y, ship.z) });
    }

    /** Take what the battle did since last asked, for flashes. */
    private hear(): void {
        for (const event of this.battle.events) {
            const big = Math.cbrt(Math.max(1, event.energy) / 1e6);
            const flash = (size: number, life: number, colour: Color): void => {
                this.flashes.push({ x: event.x, y: event.y, z: event.z, size, life, age: 0, colour });
            };
            if (event.kind === "muzzle") flash(3 + 2.2 * big, 0.12, WHITE_HOT);
            else if (event.kind === "hit") flash(3 + 3 * big, 0.35, SPARK);
            else if (event.kind === "burst") flash(5 + 5 * big, 0.3, WHITE_HOT);
            else if (event.kind === "bump") flash(8 + 4 * big, 0.6, SPARK);
            else {
                const size = 40 + 3 * Math.cbrt(event.energy);
                flash(size, 1.8, FIREBALL);
                flash(size / 2, 0.7, WHITE_HOT);
            }
        }
        this.battle.events = [];
        if (this.flashes.length > 3000) this.flashes.splice(0, this.flashes.length - 3000);
    }

    /** Put everything where it is `share` of the way through the last step. `eye` is the camera, `elapsed` battle seconds since last time. */
    update(share: number, elapsed: number, eye: Vector3, aids: Aids, picked: number, scale: number): void {
        const { battle } = this;
        this.hear();
        this.glows.material.uniforms["scale"]!.value = scale;
        const trailing = battle.time - this.trailAt >= TRAIL_EVERY;
        if (trailing) this.trailAt = battle.time;
        let flames = 0;
        battle.ships.forEach((ship, i) => {
            const kept = this.kept[i]!;
            const w = ship.was;
            const started = battle.tick > 0;
            const mix = (a: number, b: number): number => (started ? a + (b - a) * share : b);
            kept.at.set(mix(w[9]!, ship.x), mix(w[10]!, ship.y), mix(w[11]!, ship.z));
            const r = (k: number): number => mix(w[k]!, ship.r[k]!);
            this.matrix.set(r(0), r(1), r(2), 0, r(3), r(4), r(5), 0, r(6), r(7), r(8), 0, 0, 0, 0, 1);
            kept.group.position.copy(kept.at);
            kept.group.quaternion.setFromRotationMatrix(this.matrix);
            if (kept.looks !== ship.looks || kept.alive !== ship.alive) {
                kept.looks = ship.looks;
                kept.alive = ship.alive;
                scorch(kept.mesh.geometry, battle, ship);
            }
            ship.mounts.forEach((mount, k) => {
                this.p.set(mount.dx, mount.dy, mount.dz);
                this.q.crossVectors(Z, this.p);
                if (this.q.lengthSq() < 1e-6) this.q.set(0, 1, 0);
                this.q.normalize();
                this.s.crossVectors(this.p, this.q);
                this.matrix.makeBasis(this.p, this.q, this.s);
                kept.barrels[k]!.quaternion.setFromRotationMatrix(this.matrix);
            });
            if (trailing && ship.alive) {
                kept.trail.push(ship.x, ship.y, ship.z);
                if (kept.trail.length > TRAIL_STEPS * 3) kept.trail.splice(0, 3);
            }
            kept.group.updateMatrix();
            ship.of.design.engines.forEach((engine, k) => {
                const spec = engine.module === undefined ? null : ship.of.design.modules[engine.module]!.spec;
                const wide = spec === null ? 2 : spec.width / (spec.barrels ?? 1);
                const back = spec === null ? 0 : spec.length / 2;
                const burn = ship.throttles[k]!;
                if (burn > 0.03) this.flare(flames++, kept.group.matrix, engine, -engine.dirX, -engine.dirY, 0, back, wide, burn);
                const push = ship.lifting[k]!;
                if (Math.abs(push) > 0.03)
                    this.flare(flames++, kept.group.matrix, engine, 0, 0, -Math.sign(push), wide / 2, wide * 0.7, Math.abs(push));
            });
        });
        this.flame.count = flames;
        this.flame.instanceMatrix.needsUpdate = true;

        // Rounds, as streaks behind where they are.
        this.shots.begin();
        this.glows.begin();
        const back = (1 - share) * DT;
        for (let i = 0; i < battle.count; i++) {
            const [vx, vy, vz] = [battle.vx[i]!, battle.vy[i]!, battle.vz[i]!];
            const [x, y, z] = [battle.px[i]! - vx * back, battle.py[i]! - vy * back, battle.pz[i]! - vz * back];
            const colour = sideColour(battle.ships[battle.owner[i]!]!.team);
            const big = battle.calibre[i]!;
            const long = 0.02 + Math.min(0.06, big * 0.12);
            this.shots.line(x, y, z, x - vx * long, y - vy * long, z - vz * long, colour, 1.6, 0);
            this.glows.add(x, y, z, 1 + big * 14, big > 0.15 ? WHITE_HOT : colour, big > 0.15 ? 1 : 0.7);
        }
        this.shots.end();
        this.flashes = this.flashes.filter((flash) => {
            flash.age += elapsed;
            if (flash.age >= flash.life) return false;
            const left = 1 - flash.age / flash.life;
            this.glows.add(flash.x, flash.y, flash.z, flash.size * (1.4 - 0.4 * left), flash.colour, left * left * 1.6);
            return true;
        });
        this.glows.end();

        let n = 0;
        const list = battle.beams;
        for (let k = 0; k + 8 < list.length && n < 256; k += 9) {
            this.p.set(list[k]!, list[k + 1]!, list[k + 2]!);
            this.q.set(list[k + 3]!, list[k + 4]!, list[k + 5]!).sub(this.p);
            const long = this.q.length();
            this.turn.setFromUnitVectors(X, this.q.normalize());
            // Never thinner than can be seen from here.
            const near = Math.min(
                this.p.distanceTo(eye),
                this.s.copy(this.p).addScaledVector(this.q, Math.min(long, 3000)).distanceTo(eye),
            );
            const wide = Math.max(list[k + 6]!, near * 0.0025);
            this.beams.setMatrixAt(n, this.matrix.compose(this.p, this.turn, this.s.set(long, wide, wide)));
            this.beams.setColorAt(n, list[k + 8] === 1 ? WHITE_HOT : sideColour(list[k + 7]!));
            n++;
        }
        this.beams.count = n;
        this.beams.instanceMatrix.needsUpdate = true;
        if (this.beams.instanceColor !== null) this.beams.instanceColor.needsUpdate = true;
        this.drawAids(aids, picked);
    }

    private flare(
        n: number,
        ship: Matrix4,
        engine: { x: number; y: number },
        dx: number,
        dy: number,
        dz: number,
        out: number,
        wide: number,
        burn: number,
    ): void {
        this.p.set(engine.x + dx * out, engine.y + dy * out, dz * out);
        // The cone runs back along -x from its mouth.
        this.turn.setFromUnitVectors(X, this.q.set(-dx, -dy, -dz));
        this.matrix.compose(this.p, this.turn, this.s.set(wide * (1 + 3 * burn), wide * 0.8, wide * 0.8));
        this.flame.setMatrixAt(n, this.matrix.premultiply(ship));
    }

    private drawAids(aids: Aids, picked: number): void {
        const { battle, aids: lines } = this;
        const about = picked >= 0 ? this.kept[picked]!.at : null;
        const level = this.level;
        lines.begin();
        const white = new Color("#8fb4e8");
        if (aids.plane) {
            battle.ships.forEach((ship, i) => {
                const { x, y, z } = this.kept[i]!.at;
                const colour = sideColour(ship.team);
                const above = z >= level;
                // Whole above the plane, broken below it.
                const dim = ship.alive ? 0.75 : 0.2;
                const parts = above ? 1 : Math.max(2, Math.min(24, Math.round(Math.abs(z - level) / 25)));
                for (let k = 0; k < parts; k++) {
                    const [a, b] = above ? [0, 1] : [k / parts, (k + 0.55) / parts];
                    lines.line(x, y, level + (z - level) * a, x, y, level + (z - level) * b, colour, dim * 0.8);
                }
                ring(lines, x, y, level, Math.max(ship.of.design.radius, 12), colour, dim, 24);
            });
        }
        if (about !== null && aids.rings) {
            for (let k = 1; k <= 4; k++) ring(lines, about.x, about.y, level, k * 1000, white, 0.45 - k * 0.06, 96);
        }
        if (about !== null) {
            const ship = battle.ships[picked]!;
            const target = ship.target >= 0 ? this.kept[ship.target]!.at : null;
            if (target !== null && ship.alive) {
                lines.line(about.x, about.y, about.z, target.x, target.y, target.z, white, 0.5, 0.15);
            }
            if (aids.sphere) globe(lines, about, Math.max(ship.bandMax, 100), sideColour(ship.team), 0.35);
            if (aids.sphere && target !== null)
                globe(lines, target, Math.max(battle.ships[ship.target]!.bandMax, 100), sideColour(1 - ship.team), 0.15);
        }
        if (aids.trails) {
            battle.ships.forEach((ship, i) => {
                const { trail, at } = this.kept[i]!;
                const colour = sideColour(ship.team);
                const n = trail.length / 3;
                for (let k = 0; k < n; k++) {
                    const next = k + 1 < n ? [trail[k * 3 + 3]!, trail[k * 3 + 4]!, trail[k * 3 + 5]!] : [at.x, at.y, at.z];
                    if (k + 1 === n && !ship.alive) break;
                    const bright = (0.7 * (k + 1)) / n;
                    lines.line(trail[k * 3]!, trail[k * 3 + 1]!, trail[k * 3 + 2]!, next[0]!, next[1]!, next[2]!, colour, bright);
                }
            });
        }
        lines.end();
    }

    /** The reference grid under `centre`, fading out from it. */
    drawGrid(shown: boolean, centre: Vector3): void {
        this.grid.begin();
        if (shown) {
            const colour = new Color("#34557f");
            const [cx, cy] = [Math.round(centre.x / GRID) * GRID, Math.round(centre.y / GRID) * GRID];
            const n = GRID_SPAN / GRID;
            const pieces = 12;
            const fade = (x: number, y: number): number => Math.max(0, 1 - Math.hypot(x - centre.x, y - centre.y) / GRID_SPAN) ** 1.5;
            for (let k = -n; k <= n; k++) {
                const main = Math.round((cx + k * GRID) / GRID) % 4 === 0;
                const mainY = Math.round((cy + k * GRID) / GRID) % 4 === 0;
                for (let j = 0; j < pieces; j++) {
                    const [a, b] = [(j / pieces) * 2 - 1, ((j + 1) / pieces) * 2 - 1];
                    const x = cx + k * GRID;
                    const y = cy + k * GRID;
                    const [ya, yb] = [cy + a * GRID_SPAN, cy + b * GRID_SPAN];
                    const [xa, xb] = [cx + a * GRID_SPAN, cx + b * GRID_SPAN];
                    this.grid.line(
                        x,
                        ya,
                        this.level,
                        x,
                        yb,
                        this.level,
                        colour,
                        fade(x, ya) * (main ? 1 : 0.4),
                        fade(x, yb) * (main ? 1 : 0.4),
                    );
                    this.grid.line(
                        xa,
                        y,
                        this.level,
                        xb,
                        y,
                        this.level,
                        colour,
                        fade(xa, y) * (mainY ? 1 : 0.4),
                        fade(xb, y) * (mainY ? 1 : 0.4),
                    );
                }
            }
        }
        this.grid.end();
    }

    dispose(): void {
        for (const kept of this.kept) kept.mesh.geometry.dispose();
        for (const of of [this.shots, this.aids, this.grid, this.glows]) of.dispose();
        for (const of of [this.flame, this.beams]) {
            of.geometry.dispose();
            (of.material as MeshBasicMaterial).dispose();
            of.dispose();
        }
        this.tube.dispose();
        this.material.dispose();
        this.steel.dispose();
    }
}

function ring(lines: Lines, x: number, y: number, z: number, r: number, colour: Color, bright: number, steps: number): void {
    for (let k = 0; k < steps; k++) {
        const [a, b] = [(k / steps) * 2 * Math.PI, ((k + 1) / steps) * 2 * Math.PI];
        lines.line(x + Math.cos(a) * r, y + Math.sin(a) * r, z, x + Math.cos(b) * r, y + Math.sin(b) * r, z, colour, bright);
    }
}

/** A sphere drawn as circles of latitude and longitude. */
function globe(lines: Lines, at: Vector3, r: number, colour: Color, bright: number): void {
    for (let k = -2; k <= 2; k++) {
        const el = (k / 6) * Math.PI;
        ring(lines, at.x, at.y, at.z + Math.sin(el) * r, Math.cos(el) * r, colour, bright * (k === 0 ? 1.5 : 0.7), 64);
    }
    for (let m = 0; m < 6; m++) {
        const az = (m / 6) * Math.PI;
        const [c, s] = [Math.cos(az), Math.sin(az)];
        for (let k = 0; k < 64; k++) {
            const [a, b] = [(k / 64) * 2 * Math.PI, ((k + 1) / 64) * 2 * Math.PI];
            const h = (t: number): [number, number, number] => [
                at.x + Math.cos(t) * c * r,
                at.y + Math.cos(t) * s * r,
                at.z + Math.sin(t) * r,
            ];
            lines.line(...h(a), ...h(b), colour, bright * 0.6);
        }
    }
}

/** Something far off and still, so turning the camera shows. */
function stars(): Points {
    const n = 1500;
    const at = new Float32Array(n * 3);
    // A fixed scatter, by the golden angle, roughened.
    for (let k = 0; k < n; k++) {
        const z = 1 - (2 * (k + 0.5)) / n + 0.03 * Math.sin(k * 91.7);
        const a = k * 2.399963 + 0.6 * Math.sin(k * 12.9898);
        const h = Math.sqrt(Math.max(0, 1 - z * z));
        at.set([Math.cos(a) * h * 1e5, Math.sin(a) * h * 1e5, z * 1e5], k * 3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(at, 3));
    const points = new Points(
        geometry,
        new PointsMaterial({ color: 0x8fa2b8, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.7 }),
    );
    points.frustumCulled = false;
    return points;
}
