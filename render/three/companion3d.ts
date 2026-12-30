import {
    BufferAttribute,
    BufferGeometry,
    Color,
    CylinderGeometry,
    Group,
    IcosahedronGeometry,
    InstancedMesh,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    MeshLambertMaterial,
    Quaternion,
    Vector3,
} from "three";
import type { ShipView, Snapshot } from "../../sim/index.js";
import { companionColours } from "../canvas2d.js";
import type { Camera } from "../camera.js";
import {
    ABDOMEN_FACETS,
    cellLevel,
    EYES,
    eyeAt,
    GAUGE_CELLS,
    gaugeCell,
    HEAD_FACETS,
    JOINTS,
    LEG_WIDTH,
    legOf,
    LEGS,
    place,
    TIP_WIDTH,
    TOOL_WIDTH,
    toolsOf,
    type CompanionPose,
    type Facet,
} from "../companion.js";
import { EYE_COLOUR, GLINT_COLOUR, JOINT_COLOUR, LEG_COLOUR, litColour, TIP_COLOUR, type CompanionColours } from "../companionPaint.js";
import { COMPANION_MIN_PX, companionsOf } from "../companionPoses.js";
import type { Light } from "../light.js";

/**
 * The companion (render/companion.ts) as a solid model: the same shells, gauge
 * cells, eyes and legs the 2D view paints, held by the same poses, casting and
 * taking the battle's shadows.
 */

const BODY_FACETS: readonly Facet[] = [...HEAD_FACETS, ...ABDOMEN_FACETS];
/** Corners round an eye, a joint and a leg. */
const LEG_SIDES = 8;
/** How fast it climbs or drops where its hull steps up or down, m/s. */
const CLIMB = 6;
/** The most one foot stands above or below the hull under its body, m: past that its leg would not reach. */
const FOOT_STEP = 0.6;

/** How high the hull is at a world point, or null where there is none. */
export type SurfaceAt = (x: number, y: number) => number | null;

/** One companion's model. */
interface Model {
    readonly group: Group;
    readonly body: Mesh<BufferGeometry, MeshLambertMaterial>;
    readonly cells: Mesh<BufferGeometry, MeshBasicMaterial>;
    readonly eyes: InstancedMesh;
    readonly links: InstancedMesh;
    readonly joints: InstancedMesh;
    /** What its gauges were last built to show. */
    gauges: string;
    /** How high the hull under it is drawn, eased. */
    ground: number;
    time: number;
}

export class Companions3D {
    readonly group = new Group();
    private readonly models = new Map<string, Model>();
    private readonly ball = new IcosahedronGeometry(1, 2);
    private readonly rod = new CylinderGeometry(0.5, 0.5, 1, LEG_SIDES, 1);
    private readonly matrix = new Matrix4();
    private readonly turn = new Quaternion();
    private readonly at = new Vector3();
    private readonly along = new Vector3();
    private readonly size = new Vector3();
    private readonly colour = new Color();
    private readonly up = new Vector3(0, 1, 0);
    private readonly leg = new Float64Array(9);
    private readonly tools = new Float64Array(18);
    private readonly point = new Float64Array(3);

    /** `material` is what is lit as the ships are, in each corner's own colour; `lit` one lit so in one colour. */
    constructor(
        private readonly material: MeshLambertMaterial,
        private readonly lit: MeshLambertMaterial,
        /** How high a ship's deck is. */
        private readonly deck: number,
    ) {}

    /** Hold every companion of `snapshot` as it is now, about `camera`'s point. */
    update(snapshot: Snapshot, camera: Camera, light: Light, surfaceAt: SurfaceAt): void {
        const shown = new Set<string>();
        if (camera.scale >= COMPANION_MIN_PX) {
            for (let s = 0; s < snapshot.shipCount; s++) {
                const ship = snapshot.ships[s]!;
                let nth = 0;
                companionsOf(ship, (pose, charge, metal) => {
                    const key = `${ship.body}.${ship.serial}.${nth++}`;
                    shown.add(key);
                    let model = this.models.get(key);
                    if (model === undefined) this.models.set(key, (model = this.make()));
                    this.hold(model, ship, pose, charge, metal, snapshot.time, camera, light, surfaceAt);
                });
            }
        }
        for (const [key, model] of this.models) {
            if (shown.has(key)) continue;
            this.drop(model);
            this.models.delete(key);
        }
    }

    private make(): Model {
        const flat = new BufferGeometry();
        const corners: number[] = [];
        for (const { points } of BODY_FACETS) corners.push(...fanned(points));
        flat.setAttribute("position", new BufferAttribute(new Float32Array(corners), 3));
        flat.setAttribute("color", new BufferAttribute(new Float32Array(corners.length), 3));
        flat.computeVertexNormals();
        const instanced = (geometry: BufferGeometry, count: number): InstancedMesh => {
            const mesh = new InstancedMesh(geometry, this.lit, count);
            mesh.frustumCulled = false;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            return mesh;
        };
        const model: Model = {
            group: new Group(),
            body: new Mesh(flat, this.material),
            // Its gauges are lit from within, as every gauge is.
            cells: new Mesh(new BufferGeometry(), this.glowing),
            eyes: instanced(this.ball, 4 * EYES.length),
            links: instanced(this.rod, 2 * LEGS + 4),
            joints: instanced(this.ball, 3 * LEGS),
            gauges: "",
            ground: NaN,
            time: 0,
        };
        model.body.castShadow = true;
        model.body.receiveShadow = true;
        model.group.add(model.body, model.cells, model.eyes, model.links, model.joints);
        this.group.add(model.group);
        return model;
    }

    private readonly glowing = new MeshBasicMaterial({ vertexColors: true });

    private hold(
        model: Model,
        ship: ShipView,
        pose: CompanionPose,
        charge: number,
        metal: number,
        time: number,
        camera: Camera,
        light: Light,
        surfaceAt: SurfaceAt,
    ): void {
        const colours = companionColours(ship.team);
        // Over open space it keeps the height it left at.
        const want = this.standsOn(pose, surfaceAt) ?? (Number.isNaN(model.ground) ? 0 : model.ground);
        const elapsed = time - model.time;
        if (Number.isNaN(model.ground) || !(elapsed >= 0)) model.ground = want;
        else {
            const step = elapsed * CLIMB;
            model.ground = Math.abs(want - model.ground) <= step ? want : model.ground + Math.sign(want - model.ground) * step;
        }
        model.time = time;
        for (let k = 0; k < LEGS; k++) {
            const hull = surfaceAt(pose.feet[3 * k]!, pose.feet[3 * k + 1]!);
            if (hull !== null) pose.feet[3 * k + 2]! += Math.max(-FOOT_STEP, Math.min(FOOT_STEP, hull - model.ground));
        }
        model.group.position.set(-camera.x, -camera.y, model.ground);

        for (const part of [model.body, model.cells]) {
            part.position.set(pose.x, pose.y, pose.height);
            part.rotation.set(0, pose.tilt, pose.heading, "ZYX");
        }
        this.shade(model.body.geometry, pose, colours, light);
        this.gauge(model, charge, metal, colours);

        for (let k = 0; k < EYES.length; k++) {
            for (const side of [1, -1]) {
                const eye = eyeAt(k, side);
                place(pose, eye[0], eye[1], eye[2], this.point);
                const n = 2 * k + (side > 0 ? 0 : 1);
                this.put(model.eyes, n, this.point, 0, EYES[k]!.r);
                model.eyes.setColorAt(n, this.colour.set(EYE_COLOUR));
                // A glint on the side the light comes from, as in 2D.
                const { r } = EYES[k]!;
                this.point[0]! += 0.45 * r * Math.cos(light.from);
                this.point[1]! += 0.45 * r * Math.sin(light.from);
                this.point[2]! += 0.65 * r;
                this.put(model.eyes, 2 * EYES.length + n, this.point, 0, 0.3 * r);
                model.eyes.setColorAt(2 * EYES.length + n, this.seen(GLINT_COLOUR, light));
            }
        }
        const metalled = this.seen(LEG_COLOUR, light).clone();
        const jointed = this.seen(JOINT_COLOUR, light).clone();
        const kneed = this.seen(colours.shell, light).clone();
        for (let k = 0; k < LEGS; k++) {
            legOf(pose, k, this.leg);
            for (let j = 0; j < 3; j++) {
                this.put(model.joints, 3 * k + j, this.leg, 3 * j, JOINTS[j]!);
                model.joints.setColorAt(3 * k + j, j === 1 ? kneed : jointed);
                if (j === 2) continue;
                this.link(model.links, 2 * k + j, this.leg, 3 * j, LEG_WIDTH * (j === 0 ? 1 : 0.8));
                model.links.setColorAt(2 * k + j, metalled);
            }
        }
        toolsOf(pose, this.tools);
        for (let t = 0; t < 4; t++) {
            const at = 9 * (t >> 1) + 3 * (t % 2);
            this.link(model.links, 2 * LEGS + t, this.tools, at, t % 2 === 0 ? TOOL_WIDTH : TIP_WIDTH);
            model.links.setColorAt(2 * LEGS + t, t % 2 === 0 ? jointed : this.seen(TIP_COLOUR, light));
        }
        for (const mesh of [model.eyes, model.links, model.joints]) {
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
        }
    }

    /**
     * How high the hull it stands on is: under its body, or, beside a hull or over
     * a part lower than the deck, as high as the deck its feet reach. Null for none.
     */
    private standsOn(pose: CompanionPose, surfaceAt: SurfaceAt): number | null {
        let high = surfaceAt(pose.x, pose.y);
        for (let k = 0; k < LEGS; k++) {
            const hull = surfaceAt(pose.feet[3 * k]!, pose.feet[3 * k + 1]!);
            if (hull !== null) high = Math.max(high ?? -Infinity, Math.min(this.deck, hull));
        }
        return high;
    }

    /** Rod `n` of `mesh`, `width` wide, from the point at `at` of `points` to the next. */
    private link(mesh: InstancedMesh, n: number, points: Float64Array, at: number, width: number): void {
        const [x, y, z] = [points[at]!, points[at + 1]!, points[at + 2]!];
        this.along.set(points[at + 3]! - x, points[at + 4]! - y, points[at + 5]! - z);
        const long = this.along.length();
        this.at.set(x, y, z).addScaledVector(this.along, 0.5);
        this.turn.setFromUnitVectors(this.up, this.along.normalize());
        mesh.setMatrixAt(n, this.matrix.compose(this.at, this.turn, this.size.set(width, long, width)));
    }

    private put(mesh: InstancedMesh, n: number, from: Float64Array, at: number, r: number): void {
        this.at.set(from[at]!, from[at + 1]!, from[at + 2]!);
        mesh.setMatrixAt(n, this.matrix.compose(this.at, this.turn.identity(), this.size.set(r, r, r)));
    }

    /**
     * `colour` such that once the light has multiplied it, it is as the 2D view
     * paints it on a surface facing up: tinted by only part of the light's colour.
     */
    private seen(colour: string, light: Light): Color {
        const lit = litColour(colour, light, 0, 0, 1);
        const by = this.under.set(light.colour);
        const over = (c: number, l: number): number => c / 255 / Math.max(0.05, l);
        return this.colour.setRGB(over(lit[0], by.r), over(lit[1], by.g), over(lit[2], by.b));
    }

    private readonly under = new Color();

    /**
     * Colour each panel. The sun shades those it falls on, but light from all
     * round shades nothing, and its shape would be lost where there is little
     * else: that share of each panel's light is taken as the 2D view shades it.
     */
    private shade(geometry: BufferGeometry, pose: CompanionPose, colours: CompanionColours, light: Light): void {
        const colour = geometry.getAttribute("color") as BufferAttribute;
        const base = this.seen(colours.shell, light).clone();
        const level = litColour(colours.shell, light, 0, 0, 1);
        const [ct, st] = [Math.cos(pose.tilt), Math.sin(pose.tilt)];
        const [c, s] = [Math.cos(pose.heading), Math.sin(pose.heading)];
        let v = 0;
        for (const { normal, points } of BODY_FACETS) {
            const ahead = normal[0] * ct + normal[2] * st;
            const up = normal[2] * ct - normal[0] * st;
            const lit = litColour(colours.shell, light, ahead * c - normal[1] * s, ahead * s + normal[1] * c, up);
            const share = (k: 0 | 1 | 2): number => light.ambient * (lit[k] / Math.max(1, level[k])) + 1 - light.ambient;
            const [r, g, b] = [base.r * share(0), base.g * share(1), base.b * share(2)];
            for (let k = 0; k < points.length - 6; k += 3) for (let n = 0; n < 3; n++) colour.setXYZ(v++, r, g, b);
        }
        colour.needsUpdate = true;
    }

    /** Build its gauges' cells afresh, where what they show has changed. */
    private gauge(model: Model, charge: number, metal: number, colours: CompanionColours): void {
        const step = (share: number): number => Math.round(share * 100);
        const key = `${step(charge)} ${step(metal)} ${colours.charge}${colours.metal}`;
        if (model.gauges === key) return;
        model.gauges = key;
        const position: number[] = [];
        const colour: number[] = [];
        const add = ({ points }: Facet, painted: string): void => {
            const corners = fanned(points);
            position.push(...corners);
            this.colour.set(painted);
            for (let k = 0; k < corners.length; k += 3) colour.push(this.colour.r, this.colour.g, this.colour.b);
        };
        for (let k = 0; k < GAUGE_CELLS; k++) {
            for (const side of [1, -1]) {
                add(gaugeCell(side, k), colours.empty);
                const level = cellLevel(side > 0 ? charge : metal, k);
                if (level > 0) add(gaugeCell(side, k, level), side > 0 ? colours.charge : colours.metal);
            }
        }
        model.cells.geometry.dispose();
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
        geometry.setAttribute("color", new BufferAttribute(new Float32Array(colour), 3));
        model.cells.geometry = geometry;
    }

    private drop(model: Model): void {
        this.group.remove(model.group);
        model.body.geometry.dispose();
        model.cells.geometry.dispose();
        for (const mesh of [model.eyes, model.links, model.joints]) mesh.dispose();
    }

    dispose(): void {
        for (const model of this.models.values()) this.drop(model);
        this.models.clear();
        this.ball.dispose();
        this.rod.dispose();
        this.glowing.dispose();
    }
}

/** A flat panel's corners as triangles fanned from its first. */
export function fanned(points: readonly number[]): number[] {
    const out: number[] = [];
    for (let k = 3; k + 3 < points.length; k += 3) out.push(...points.slice(0, 3), ...points.slice(k, k + 6));
    return out;
}
