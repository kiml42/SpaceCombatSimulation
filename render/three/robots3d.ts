import {
    BufferAttribute,
    BufferGeometry,
    Color,
    CylinderGeometry,
    DynamicDrawUsage,
    Euler,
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
import { berthGrid, berthsRobots, isCompanionCore, ROBOT_VIEW_STRIDE, type ShipView, type Snapshot } from "../../sim/index.js";
import { companionColours, ROBOT_SHAPE_PX } from "../canvas2d.js";
import type { Camera } from "../camera.js";
import { EYE_COLOUR, GLINT_COLOUR, JOINT_COLOUR, TIP_COLOUR } from "../companionPaint.js";
import type { Light } from "../light.js";
import {
    ROBOT_BODY_FACETS,
    ROBOT_EYE,
    ROBOT_HEAD_FACETS,
    ROBOT_HEIGHT,
    ROBOT_LENGTH,
    ROBOT_TILT,
    ROBOT_TILT_LIFT,
    ROBOT_TIP_WIDTH,
    ROBOT_TOOL_WIDTH,
    ROBOT_WINDOWS,
    robotCells,
    robotEye,
    robotTool,
} from "../robot.js";
import { fanned, type SurfaceAt } from "./companion3d.js";

/**
 * Every repair robot (render/robot.ts) in the battle as a solid model, all of
 * them drawn at once: their shells in their side's colour, then what is the
 * same on every one, then what their gauges show.
 */

/** How much darker a panel facing sideways is than one facing up, as light from all round shades nothing. */
const SIDE_SHADE = 0.62;
/** Half the length its slope is taken over, m, so that it climbs a step in the hull rather than jumping it. */
const STRADDLES = 0.35;
/** The steepest it stands, radians. */
const STEEPEST = 0.5;
/** How many are made room for at first. */
const ROOM = 64;
/** The furthest from the middle of the view one is drawn, px. */
const FARTHEST_PX = 3000;

export class Robots3D {
    readonly group = new Group();
    private readonly shellShape = painted(
        [...ROBOT_HEAD_FACETS, ...ROBOT_BODY_FACETS].map((facet) => {
            const shade = SIDE_SHADE + (1 - SIDE_SHADE) * Math.max(0, facet.normal[2]);
            return { corners: fanned(facet.points), colour: new Color(shade, shade, shade) };
        }),
    );
    private readonly trimShape = trim();
    private shells: InstancedMesh;
    private trims: InstancedMesh;
    private room = ROOM;
    private readonly glowing = new MeshBasicMaterial({ vertexColors: true });
    private readonly cells = new Mesh(new BufferGeometry(), this.glowing);
    private cellAt = new Float32Array(0);
    private cellColour = new Float32Array(0);
    private corners = 0;
    private count = 0;

    private readonly matrix = new Matrix4();
    private readonly at = new Vector3();
    private readonly corner = new Vector3();
    private readonly euler = new Euler(0, 0, 0, "ZYX");
    private readonly turn = new Quaternion();
    private readonly one = new Vector3(1, 1, 1);
    private readonly colour = new Color();
    private readonly charged = new Color();
    private readonly laden = new Color();

    /** `material` is what is lit as the ships are, in each corner's own colour. */
    constructor(private readonly material: MeshLambertMaterial) {
        this.shells = this.make(this.shellShape);
        this.trims = this.make(this.trimShape);
        this.cells.frustumCulled = false;
        this.group.add(this.cells);
    }

    private make(shape: BufferGeometry): InstancedMesh {
        const mesh = new InstancedMesh(shape, this.material, this.room);
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.count = 0;
        this.group.add(mesh);
        return mesh;
    }

    /** Every robot of `snapshot`, out or home, as it is now, about `camera`'s point. */
    update(
        snapshot: Snapshot,
        camera: Camera,
        light: Light,
        surfaceAt: SurfaceAt,
        moduleTop: (ship: ShipView, module: number) => number,
    ): void {
        this.count = 0;
        this.corners = 0;
        if (ROBOT_LENGTH * camera.scale >= ROBOT_SHAPE_PX) {
            this.reserve(snapshot);
            const reach = FARTHEST_PX / camera.scale;
            for (let s = 0; s < snapshot.shipCount; s++) this.ship(snapshot.ships[s]!, camera, reach, light, surfaceAt, moduleTop);
        }
        for (const mesh of [this.shells, this.trims]) {
            mesh.count = this.count;
            mesh.instanceMatrix.needsUpdate = true;
        }
        if (this.shells.instanceColor !== null) this.shells.instanceColor.needsUpdate = true;
        const { geometry } = this.cells;
        geometry.setDrawRange(0, this.corners);
        for (const name of ["position", "color"]) {
            const attribute = geometry.getAttribute(name) as BufferAttribute | undefined;
            if (attribute === undefined) continue;
            attribute.clearUpdateRanges();
            attribute.addUpdateRange(0, 3 * this.corners);
            attribute.needsUpdate = true;
        }
    }

    private ship(
        ship: ShipView,
        camera: Camera,
        reach: number,
        light: Light,
        surfaceAt: SurfaceAt,
        moduleTop: (ship: ShipView, module: number) => number,
    ): void {
        const robots = ship.robots ?? [];
        const docked = ship.docked ?? [];
        if (robots.length + docked.length === 0) return;
        const c = Math.cos(ship.angle);
        const s = Math.sin(ship.angle);
        for (let r = 0; r + ROBOT_VIEW_STRIDE <= robots.length; r += ROBOT_VIEW_STRIDE) {
            if (robots[r + 5]! > 0) continue;
            const x = ship.x + robots[r]! * c - robots[r + 1]! * s;
            const y = ship.y + robots[r]! * s + robots[r + 1]! * c;
            if (Math.abs(x - camera.x) > reach || Math.abs(y - camera.y) > reach) continue;
            const heading = ship.angle + robots[r + 2]!;
            const ax = STRADDLES * Math.cos(heading);
            const ay = STRADDLES * Math.sin(heading);
            const behind = surfaceAt(x - ax, y - ay);
            const before = surfaceAt(x + ax, y + ay);
            // Half off an edge, it stands on the half that is on.
            const tail = behind ?? before ?? 0;
            const nose = before ?? behind ?? 0;
            const slope = Math.max(-STEEPEST, Math.min(STEEPEST, Math.atan2(tail - nose, 2 * STRADDLES)));
            const working = robots[r + 6]! > 0;
            const tilt = slope + (working ? ROBOT_TILT : 0);
            const ground = (tail + nose) / 2 + (working ? ROBOT_TILT_LIFT : 0);
            this.stand(x - camera.x, y - camera.y, ground, heading, tilt, robots[r + 3]!, robots[r + 4]!, ship.team, light);
        }
        const design = ship.currentStructure;
        for (let r = 0; r + 4 <= docked.length; r += 4) {
            const bay = docked[r]!;
            const module = design.modules[bay];
            if (module === undefined || !berthsRobots(module.spec) || isCompanionCore(module.spec) || ship.drawn?.[bay] === false) continue;
            const { across, down } = berthGrid(module.spec);
            const berth = docked[r + 3]!;
            const along = module.spec.length * (((berth % across) + 0.5) / Math.max(1, across) - 0.5);
            const aside = module.spec.width * ((Math.floor(berth / Math.max(1, across)) + 0.5) / Math.max(1, down) - 0.5);
            const mc = Math.cos(module.angle);
            const ms = Math.sin(module.angle);
            const hx = module.x + along * mc - aside * ms;
            const hy = module.y + along * ms + aside * mc;
            const x = ship.x + hx * c - hy * s;
            const y = ship.y + hx * s + hy * c;
            if (Math.abs(x - camera.x) > reach || Math.abs(y - camera.y) > reach) continue;
            const team = ship.sides?.[bay] ?? ship.team;
            const top = moduleTop(ship, bay);
            this.stand(x - camera.x, y - camera.y, top, ship.angle + module.angle, 0, docked[r + 1]!, docked[r + 2]!, team, light);
        }
    }

    /** One more, on hull `ground` high. */
    private stand(
        x: number,
        y: number,
        ground: number,
        heading: number,
        tilt: number,
        charge: number,
        metal: number,
        team: number,
        light: Light,
    ): void {
        const colours = companionColours(team);
        const n = this.count++;
        this.turn.setFromEuler(this.euler.set(0, tilt, heading));
        this.matrix.compose(this.at.set(x, y, ground + ROBOT_HEIGHT), this.turn, this.one);
        this.shells.setMatrixAt(n, this.matrix);
        this.trims.setMatrixAt(n, this.matrix);
        this.shells.setColorAt(n, seenIn(this.colour.set(colours.shell), light));
        this.charged.set(colours.charge);
        this.laden.set(colours.metal);
        robotCells(charge, metal, ({ points }, side) => {
            const { r, g, b } = side > 0 ? this.charged : this.laden;
            for (let k = 3; k + 3 < points.length; k += 3) {
                for (const from of [0, k, k + 3]) {
                    this.corner.set(points[from]!, points[from + 1]!, points[from + 2]!).applyMatrix4(this.matrix);
                    const to = 3 * this.corners++;
                    this.cellAt[to] = this.corner.x;
                    this.cellAt[to + 1] = this.corner.y;
                    this.cellAt[to + 2] = this.corner.z;
                    this.cellColour[to] = r;
                    this.cellColour[to + 1] = g;
                    this.cellColour[to + 2] = b;
                }
            }
        });
    }

    /** Make room for every robot of `snapshot`. */
    private reserve(snapshot: Snapshot): void {
        let robots = 0;
        for (let s = 0; s < snapshot.shipCount; s++) {
            const ship = snapshot.ships[s]!;
            robots += (ship.robots?.length ?? 0) / ROBOT_VIEW_STRIDE + (ship.docked?.length ?? 0) / 4;
        }
        if (robots > this.room) {
            while (this.room < robots) this.room *= 2;
            for (const mesh of [this.shells, this.trims]) {
                this.group.remove(mesh);
                mesh.dispose();
            }
            this.shells = this.make(this.shellShape);
            this.trims = this.make(this.trimShape);
        }
        const needed = this.room * CORNERS_EACH * 3;
        if (this.cellAt.length >= needed) return;
        this.cellAt = new Float32Array(needed);
        this.cellColour = new Float32Array(needed);
        this.cells.geometry.dispose();
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new BufferAttribute(this.cellAt, 3).setUsage(DynamicDrawUsage));
        geometry.setAttribute("color", new BufferAttribute(this.cellColour, 3).setUsage(DynamicDrawUsage));
        this.cells.geometry = geometry;
    }

    dispose(): void {
        for (const mesh of [this.shells, this.trims]) mesh.dispose();
        this.shellShape.dispose();
        this.trimShape.dispose();
        this.cells.geometry.dispose();
        this.glowing.dispose();
    }
}

/** Corners of every gauge cell of one robot: two triangles each. */
const CORNERS_EACH = 6 * ROBOT_WINDOWS.length;

/** How much of the light's colour a robot is seen in, as `litColour` has it: not all, as it must stand out on a dim hull. */
const TINTED = 0.35;
const cast = new Color();

/** `colour` such that, once the light has multiplied it, only part of the light's colour is in it. */
function seenIn(colour: Color, light: Light): Color {
    cast.set(light.colour);
    const by = (l: number): number => (1 - TINTED + TINTED * l) / Math.max(0.05, l);
    return colour.setRGB(colour.r * by(cast.r), colour.g * by(cast.g), colour.b * by(cast.b));
}

/** Its eyes, tools and empty gauges, which are the same on every robot. */
function trim(): BufferGeometry {
    const parts: { corners: number[]; colour: Color }[] = [];
    const empty = new Color(companionColours(0).empty);
    for (const { points } of ROBOT_WINDOWS) parts.push({ corners: fanned(points), colour: empty });
    const ball = new IcosahedronGeometry(1, 1).toNonIndexed();
    const add = (shape: BufferGeometry, by: Matrix4, colour: string): void => {
        const at = shape.clone().applyMatrix4(by).getAttribute("position");
        parts.push({ corners: Array.from(at.array), colour: new Color(colour) });
    };
    const rod = new CylinderGeometry(0.5, 0.5, 1, 6, 1).toNonIndexed();
    const up = new Vector3(0, 1, 0);
    for (const side of [1, -1]) {
        const [x, y, z] = robotEye(side);
        const size = (r: number): Vector3 => new Vector3(r, r, r);
        const still = new Quaternion();
        add(ball, new Matrix4().compose(new Vector3(x, y, z), still, size(ROBOT_EYE)), EYE_COLOUR);
        const [gx, gy, gz] = [x + 0.35 * ROBOT_EYE, y + 0.2 * ROBOT_EYE, z + 0.8 * ROBOT_EYE];
        add(ball, new Matrix4().compose(new Vector3(gx, gy, gz), still, size(0.28 * ROBOT_EYE)), GLINT_COLOUR);
        const joints = robotTool(side).map((p) => new Vector3(p[0], p[1], p[2]));
        for (const [k, width, colour] of [
            [0, ROBOT_TOOL_WIDTH, JOINT_COLOUR],
            [1, ROBOT_TIP_WIDTH, TIP_COLOUR],
        ] as const) {
            const along = joints[k + 1]!.clone().sub(joints[k]!);
            const long = along.length();
            const middle = joints[k]!.clone().addScaledVector(along, 0.5);
            const turn = new Quaternion().setFromUnitVectors(up, along.normalize());
            add(rod, new Matrix4().compose(middle, turn, new Vector3(width, long, width)), colour);
        }
    }
    ball.dispose();
    rod.dispose();
    return painted(parts);
}

/** One shape of triangles, each lot in its own colour, flat-shaded. */
function painted(parts: readonly { corners: readonly number[]; colour: Color }[]): BufferGeometry {
    const position: number[] = [];
    const colour: number[] = [];
    for (const part of parts) {
        for (const v of part.corners) position.push(v);
        for (let k = 0; k < part.corners.length; k += 3) colour.push(part.colour.r, part.colour.g, part.colour.b);
    }
    const shape = new BufferGeometry();
    shape.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    shape.setAttribute("color", new BufferAttribute(new Float32Array(colour), 3));
    shape.computeVertexNormals();
    return shape;
}
