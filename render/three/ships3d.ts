import {
    AmbientLight,
    BoxGeometry,
    BufferAttribute,
    BufferGeometry,
    CanvasTexture,
    Color,
    CylinderGeometry,
    DirectionalLight,
    Group,
    InstancedMesh,
    type Material,
    Matrix4,
    Mesh,
    MeshLambertMaterial,
    type MeshLambertMaterialParameters,
    NoColorSpace,
    PCFShadowMap,
    Quaternion,
    RepeatWrapping,
    Scene,
    SphereGeometry,
    Vector3,
    type WebGLRenderer,
} from "three";
import {
    SCAR_VIEW_STRIDE,
    DECK_HEIGHT,
    bayDoor,
    bayDoorLeaves,
    bayInside,
    bayWall,
    domeRadius,
    engineGeometry,
    HULL_LAYER,
    isDomed,
    isHullMount,
    hullMountGeometry,
    mountTraverse,
    isMagnetic,
    originOf,
    WEAPONS_LAYER,
    type ModuleSpec,
    type ShipDesign,
    type ShipView,
    type Snapshot,
    TubeFlow,
} from "../../sim/index.js";
import { BEVEL_OF_RADIUS, BEVEL_STRIDE, bevelQuad, drawnBevels, drawnMounts, isBevelled } from "../bevels.js";
import { barrelLines } from "../barrels.js";
import type { Camera } from "../camera.js";
import { engineLayout } from "../engineLayout.js";
import { tooSmall } from "../icons.js";
import type { Lights } from "../glows.js";
import { DEFAULT_LIGHT, FIGHTER_SHADOW_M, fighterHeight, LANDED_SHADOW_M, type Light } from "../light.js";
import {
    BARREL,
    fillColour,
    isFighterModule,
    moduleFills,
    paintedSide,
    ringBars,
    ringThickness,
    CLAW_ARM,
    CLAW_KNUCKLE,
    warheadLines,
    type Fill,
} from "../moduleFills.js";
import { armKnuckles, armLinks, clawFront } from "../clawArms.js";
import { clawPose, hasArms, poseClawsIn } from "../clawPose.js";
import {
    TUBE_BORE,
    TUBE_COLLAR,
    TUBE_FUEL,
    TUBE_GLASS,
    TUBE_GLASS_SHOWS,
    TUBE_FLECK_DARK,
    TUBE_FLECK_LIGHT,
    TUBE_TIP,
    tubeNozzle,
    tubeRadius,
    tubeFlecks,
} from "../clawTube.js";
import { parseColour } from "../pixiCanvas.js";
import { fighterColours, shipColours, teamLivery } from "../teams.js";
import { patternColour, patternTile, patternTransform, tileKey, type Affine } from "../livery.js";
import { WEAR_TILE, wearLevel, wearSeed, wearTile, wearTransform } from "../wear.js";
import { boundsOf } from "../hullLayer.js";
import { holeMarkWidth, leakHoleShapes, scratchShows } from "../leakHoles.js";
import { MIN_SCAR_PX, scarSeen, scarShapes, type ScarShape } from "../scars.js";
import { BAR, jumpFlash } from "../probe.js";
import { Companions3D } from "./companion3d.js";
import { DynamicLights } from "./dynamicLights.js";
import { Probe3D } from "./probe3d.js";
import { Robots3D } from "./robots3d.js";
import { triangulate } from "./threeCanvas.js";

/**
 * Ships as solid models, made from their modules: each module's fills, as the
 * 2D view draws them, stood up into prisms as deep as the module is, so seen
 * from straight above a ship looks as it does in 2D. Engines' bells become
 * cones, tanks cylinders, and turrets' domes hemispheres with their barrels
 * as cylinders, turned each frame. Lit by the battle's light, with shadows,
 * and by the brightest of the dynamic lights.
 */

/** How deep a module is drawn: by its layer, thin 3 m and thick 9 m, or by the depth its stats were worked out with. */

/** A box on the deck, metres from the camera's point. */
export interface DeckBox {
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly maxY: number;
}

/**
 * The layers' heights (DESIGN.md §3), metres from the plane between them: the
 * hull's middle below it, where thin modules and their guns are; the weapons
 * layer's above, where fighters fly and turrets fire; and between them, a thick
 * module's middle and its guns', which meet both. The plane is the thin hull's
 * top and the deck's, which a pad's top is.
 */
const THIN = DECK_HEIGHT;
export const HULL_HEIGHT = -THIN / 2;
export const FIGHTER_HEIGHT = THIN / 2;
export const DECK_TOP = 0;
/** The least a thick module is deep: through both layers. */
const THICK_LEAST = 2 * THIN;
/** How much higher each fill of a module stands than the one under it, so their tops do not fight. */
const STACK = 0.02;
/** Corners round a cylinder, dome or cone. */
const ROUND = 20;
/** How much narrower an engine bell is inside than outside at its throat, as a share of the throat. */
const BELL_WALL = 0.25;
/** An engine's throat, looking up its bell: black, whatever lights it. */
const THROAT = [0, 0, 0] as const;
/** How far a livery's band stands proud of the pump it goes round, as a share of its radius. */
const BAND_PROUD = 1.02;

class Builder {
    readonly pos: number[] = [];
    readonly nor: number[] = [];
    readonly col: number[] = [];
    readonly uv: number[] = [];
    /** Where a texture is on a point of the module, from where it is and which way it faces, in the module's frame. */
    uvMap: ((x: number, y: number, z: number, nx: number, ny: number, nz: number) => readonly [number, number]) | null = null;
    /** Module frame to ship frame, and how high its middle is. */
    x = 0;
    y = 0;
    c = 1;
    s = 0;
    z = 0;
    /** How far what is built is turned from the module's frame, which a texture is laid in. */
    private tc = 1;
    private ts = 0;

    place(x: number, y: number, angle: number, z: number, turn = 0): void {
        this.x = x;
        this.y = y;
        this.c = Math.cos(angle);
        this.s = Math.sin(angle);
        this.z = z;
        this.tc = Math.cos(turn);
        this.ts = Math.sin(turn);
    }

    private vertex(px: number, py: number, pz: number, nx: number, ny: number, nz: number, r: number, g: number, b: number): void {
        this.pos.push(this.x + px * this.c - py * this.s, this.y + px * this.s + py * this.c, this.z + pz);
        this.nor.push(nx * this.c - ny * this.s, nx * this.s + ny * this.c, nz);
        this.col.push(r, g, b);
        if (this.uvMap !== null) {
            const [c, s] = [this.tc, this.ts];
            this.uv.push(...this.uvMap(px * c - py * s, px * s + py * c, pz, nx * c - ny * s, nx * s + ny * c, nz));
        }
    }

    /** A triangle in the module's frame, its normal worked out from its corners. */
    tri(a: readonly number[], b: readonly number[], c: readonly number[], rgb: readonly number[]): void {
        const ux = b[0]! - a[0]!;
        const uy = b[1]! - a[1]!;
        const uz = b[2]! - a[2]!;
        const vx = c[0]! - a[0]!;
        const vy = c[1]! - a[1]!;
        const vz = c[2]! - a[2]!;
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const n = Math.hypot(nx, ny, nz) || 1;
        nx /= n;
        ny /= n;
        nz /= n;
        for (const p of [a, b, c]) this.vertex(p[0]!, p[1]!, p[2]!, nx, ny, nz, rgb[0]!, rgb[1]!, rgb[2]!);
    }

    /** Polygon `points` stood up from `bottom` to `top`. */
    prism(points: readonly number[], bottom: number, top: number, rgb: readonly number[]): void {
        const n = points.length / 2;
        // Anticlockwise, so the sides face out.
        let area = 0;
        for (let k = 0; k < n; k++) {
            const j = (k + 1) % n;
            area += points[2 * k]! * points[2 * j + 1]! - points[2 * j]! * points[2 * k + 1]!;
        }
        const p: number[] = [];
        if (area >= 0) p.push(...points);
        else for (let k = n - 1; k >= 0; k--) p.push(points[2 * k]!, points[2 * k + 1]!);
        const caps: number[] = [];
        triangulate(p, (x, y) => caps.push(x, y));
        for (let k = 0; k < caps.length; k += 6) {
            const [ax, ay, bx, by, cx, cy] = caps.slice(k, k + 6) as [number, number, number, number, number, number];
            const ccw = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) >= 0;
            if (ccw) {
                this.tri([ax, ay, top], [bx, by, top], [cx, cy, top], rgb);
                this.tri([ax, ay, bottom], [cx, cy, bottom], [bx, by, bottom], rgb);
            } else {
                this.tri([ax, ay, top], [cx, cy, top], [bx, by, top], rgb);
                this.tri([ax, ay, bottom], [bx, by, bottom], [cx, cy, bottom], rgb);
            }
        }
        for (let k = 0; k < n; k++) {
            const j = (k + 1) % n;
            const a0 = [p[2 * k]!, p[2 * k + 1]!, bottom];
            const b0 = [p[2 * j]!, p[2 * j + 1]!, bottom];
            const a1 = [p[2 * k]!, p[2 * k + 1]!, top];
            const b1 = [p[2 * j]!, p[2 * j + 1]!, top];
            this.tri(a0, b0, b1, rgb);
            this.tri(a0, b1, a1, rgb);
        }
    }

    /**
     * Polygon `points` stood up from `bottom` to `top`, its top edges cut at 45°
     * along each of `bevels` (`Bevels`) on its outline, `width` deep at most,
     * mitred where two meet as Pixi draws them.
     */
    bevelled(
        points: readonly number[],
        bevels: readonly number[],
        width: number,
        bottom: number,
        top: number,
        rgb: readonly number[],
    ): void {
        const n = points.length / 2;
        let area = 0;
        for (let k = 0; k < n; k++) {
            const j = (k + 1) % n;
            area += points[2 * k]! * points[2 * j + 1]! - points[2 * j]! * points[2 * k + 1]!;
        }
        // Anticlockwise, as the bevels' outline is.
        const p: number[] = [];
        if (area >= 0) p.push(...points);
        else for (let k = n - 1; k >= 0; k--) p.push(points[2 * k]!, points[2 * k + 1]!);
        const quad = [0, 0, 0, 0, 0, 0, 0, 0];
        const cap: number[] = [];
        const near = (ax: number, ay: number, bx: number, by: number): boolean => Math.abs(ax - bx) + Math.abs(ay - by) < 1e-6;
        for (let k = 0; k < n; k++) {
            const j = (k + 1) % n;
            const [ax, ay, bx, by] = [p[2 * k]!, p[2 * k + 1]!, p[2 * j]!, p[2 * j + 1]!];
            const ex = bx - ax;
            const ey = by - ay;
            const span = Math.hypot(ex, ey);
            if (!(span > 0)) continue;
            // The stretches of this edge that are bevelled, in order along it.
            const on = (x: number, y: number): number =>
                Math.abs((x - ax) * ey - (y - ay) * ex) / span < 1e-4 ? ((x - ax) * ex + (y - ay) * ey) / (span * span) : NaN;
            const runs: { t: number; e: number }[] = [];
            for (let e = 0; e < bevels.length; e += BEVEL_STRIDE) {
                const t0 = on(bevels[e]!, bevels[e + 1]!);
                const t1 = on(bevels[e + 2]!, bevels[e + 3]!);
                if (t0 >= -1e-6 && t1 <= 1 + 1e-6 && t1 > t0) runs.push({ t: t0, e });
            }
            runs.sort((r, q) => r.t - q.t);
            cap.push(ax, ay);
            let from = [ax, ay];
            for (const { e } of runs) {
                bevelQuad(bevels, e, width, quad);
                const deep = Math.min(width, bevels[e + 6]!);
                const low = top - deep;
                const [px, py, qx, qy, iqx, iqy, ipx, ipy] = quad as [number, number, number, number, number, number, number, number];
                this.wall(from[0]!, from[1]!, px, py, bottom, top, rgb);
                this.wall(px, py, qx, qy, bottom, low, rgb);
                this.tri([px, py, low], [qx, qy, low], [iqx, iqy, top], rgb);
                this.tri([px, py, low], [iqx, iqy, top], [ipx, ipy, top], rgb);
                // An end meeting no other bevel stops square.
                if (!(bevels[e + 9]! > 0)) this.tri([px, py, low], [ipx, ipy, top], [px, py, top], rgb);
                if (!(bevels[e + 12]! > 0)) this.tri([qx, qy, low], [qx, qy, top], [iqx, iqy, top], rgb);
                cap.push(px, py, ipx, ipy, iqx, iqy, qx, qy);
                from = [qx, qy];
            }
            this.wall(from[0]!, from[1]!, bx, by, bottom, top, rgb);
        }
        // The top inside the bevels: where two meet at a corner, the corner itself is cut away.
        let changed = true;
        while (changed && cap.length > 6) {
            changed = false;
            const m = cap.length / 2;
            for (let k = 0; k < m; k++) {
                const j = (k + 1) % m;
                const h = (k + m - 1) % m;
                if (near(cap[2 * k]!, cap[2 * k + 1]!, cap[2 * j]!, cap[2 * j + 1]!)) {
                    cap.splice(2 * k, 2);
                    changed = true;
                    break;
                }
                if (near(cap[2 * h]!, cap[2 * h + 1]!, cap[2 * j]!, cap[2 * j + 1]!)) {
                    // A spike out to the corner and back.
                    cap.splice(2 * k, 2);
                    changed = true;
                    break;
                }
            }
        }
        const flat = (outline: readonly number[], z: number, up: boolean): void => {
            const tris: number[] = [];
            triangulate(outline, (x, y) => tris.push(x, y));
            for (let k = 0; k < tris.length; k += 6) {
                const [ax, ay, bx, by, cx, cy] = tris.slice(k, k + 6) as [number, number, number, number, number, number];
                const ccw = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) >= 0;
                if (ccw === up) this.tri([ax, ay, z], [bx, by, z], [cx, cy, z], rgb);
                else this.tri([ax, ay, z], [cx, cy, z], [bx, by, z], rgb);
            }
        };
        flat(cap, top, true);
        flat(p, bottom, false);
    }

    /** A wall up the outline from `(ax, ay)` to `(bx, by)`, anticlockwise, between `bottom` and `top`. */
    private wall(ax: number, ay: number, bx: number, by: number, bottom: number, top: number, rgb: readonly number[]): void {
        if (Math.abs(ax - bx) + Math.abs(ay - by) < 1e-9) return;
        this.tri([ax, ay, bottom], [bx, by, bottom], [bx, by, top], rgb);
        this.tri([ax, ay, bottom], [bx, by, top], [ax, ay, top], rgb);
    }

    /**
     * A cylinder or cone lying along the module's x from `x0` to `x1`, round
     * `y` at height `z`, `r0` and `r1` across at its ends and `squash` as deep
     * as it is wide.
     */
    lying(
        x0: number,
        x1: number,
        y: number,
        z: number,
        r0: number,
        r1: number,
        squash: number,
        rgb: readonly number[],
        capped = true,
        inward = false,
    ): void {
        this.lathe([x0, r0, x1, r1], y, z, squash, rgb, capped, inward);
    }

    /**
     * `profile`, pairs of x and radius, turned round the module's x at `y`, `z`,
     * `squash` as deep as it is wide; capped flat at its ends, and facing in if `inward`.
     */
    lathe(profile: readonly number[], y: number, z: number, squash: number, rgb: readonly number[], capped = true, inward = false): void {
        const p: number[] = [];
        // Along +x, so the winding faces out.
        if (profile[0]! <= profile[profile.length - 2]!) p.push(...profile);
        else for (let k = profile.length - 2; k >= 0; k -= 2) p.push(profile[k]!, profile[k + 1]!);
        const ring = (x: number, r: number, k: number): number[] => {
            const a = (k / ROUND) * 2 * Math.PI;
            return [x, y + Math.cos(a) * r, z + Math.sin(a) * r * squash];
        };
        const last = p.length - 2;
        // The way along the profile at each of its points, the two stretches either side of it averaged, so it is shaded smooth.
        const along: number[] = [];
        for (let j = 0; j <= last; j += 2) {
            let dx = 0;
            let dr = 0;
            for (const [from, to] of [
                [j - 2, j],
                [j, j + 2],
            ] as const) {
                if (from < 0 || to > last) continue;
                const ex = p[to]! - p[from]!;
                const er = p[to + 1]! - p[from + 1]!;
                const l = Math.hypot(ex, er);
                if (l > 1e-9) {
                    dx += ex / l;
                    dr += er / l;
                }
            }
            along.push(dx, dr);
        }
        const r = rgb[0]!;
        const g = rgb[1]!;
        const bl = rgb[2]!;
        // Point `j` of the profile `k`th of the way round, with the surface's normal there.
        const put = (j: number, k: number): void => {
            const a = (k / ROUND) * 2 * Math.PI;
            const [dx, dr] = [along[j]!, along[j + 1]!];
            let nx = -squash * dr;
            let ny = squash * dx * Math.cos(a);
            let nz = dx * Math.sin(a);
            const n = (inward ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1);
            nx *= n;
            ny *= n;
            nz *= n;
            const at = ring(p[j]!, p[j + 1]!, k);
            this.vertex(at[0]!, at[1]!, at[2]!, nx, ny, nz, r, g, bl);
        };
        for (let k = 0; k < ROUND; k++) {
            for (let j = 0; j < last; j += 2) {
                if (Math.abs(p[j]! - p[j + 2]!) + Math.abs(p[j + 1]! - p[j + 3]!) < 1e-9) continue;
                if (inward) {
                    put(j, k);
                    put(j + 2, k);
                    put(j + 2, k + 1);
                    put(j, k);
                    put(j + 2, k + 1);
                    put(j, k + 1);
                } else {
                    put(j, k);
                    put(j + 2, k + 1);
                    put(j + 2, k);
                    put(j, k);
                    put(j, k + 1);
                    put(j + 2, k + 1);
                }
            }
            if (capped) {
                this.tri([p[0]!, y, z], ring(p[0]!, p[1]!, k + 1), ring(p[0]!, p[1]!, k), rgb);
                this.tri([p[last]!, y, z], ring(p[last]!, p[last + 1]!, k), ring(p[last]!, p[last + 1]!, k + 1), rgb);
            }
        }
    }

    /**
     * A bar along x from `x0` to `x1`, `w` either side of it and `h` above and
     * below, its long sides at +y and -y rounded where `roundPlus` and
     * `roundMinus` say: each corner there part of a cylinder as deep as the bar,
     * or as wide as it allows.
     */
    bar(x0: number, x1: number, w: number, h: number, roundPlus: boolean, roundMinus: boolean, rgb: readonly number[]): void {
        const most = roundPlus && roundMinus ? w : 2 * w;
        const rPlus = roundPlus ? Math.min(h, most) : 0;
        const rMinus = roundMinus ? Math.min(h, most) : 0;
        // Round it anticlockwise in y and z, from the +y side up: where, and which way out.
        const ring: number[] = [];
        const corner = (cy: number, cz: number, r: number, from: number): void => {
            const steps = r > 0 ? ROUND / 4 : 1;
            for (let k = 0; k <= steps; k++) {
                const a = from + (k / steps) * (Math.PI / 2);
                ring.push(cy + Math.cos(a) * r, cz + Math.sin(a) * r, Math.cos(a), Math.sin(a));
            }
        };
        corner(w - rPlus, h - rPlus, rPlus, 0);
        corner(-w + rMinus, h - rMinus, rMinus, Math.PI / 2);
        corner(-w + rMinus, -h + rMinus, rMinus, Math.PI);
        corner(w - rPlus, -h + rPlus, rPlus, (3 * Math.PI) / 2);
        const n = ring.length / 4;
        const [r, g, bl] = [rgb[0]!, rgb[1]!, rgb[2]!];
        for (let k = 0; k < n; k++) {
            const j = (k + 1) % n;
            const [ay, az, any, anz] = ring.slice(4 * k, 4 * k + 4) as [number, number, number, number];
            const [by, bz, bny, bnz] = ring.slice(4 * j, 4 * j + 4) as [number, number, number, number];
            if (Math.abs(ay - by) + Math.abs(az - bz) < 1e-9) continue;
            this.vertex(x0, ay, az, 0, any, anz, r, g, bl);
            this.vertex(x1, by, bz, 0, bny, bnz, r, g, bl);
            this.vertex(x1, ay, az, 0, any, anz, r, g, bl);
            this.vertex(x0, ay, az, 0, any, anz, r, g, bl);
            this.vertex(x0, by, bz, 0, bny, bnz, r, g, bl);
            this.vertex(x1, by, bz, 0, bny, bnz, r, g, bl);
            this.tri([x0, 0, 0], [x0, by, bz], [x0, ay, az], rgb);
            this.tri([x1, 0, 0], [x1, ay, az], [x1, by, bz], rgb);
        }
    }

    /** A disc `r` across at `x`, round `y`, `z`, `squash` as deep as it is wide, facing -x. */
    disc(x: number, y: number, z: number, r: number, squash: number, rgb: readonly number[]): void {
        for (let k = 0; k < ROUND; k++) {
            const a0 = (k / ROUND) * 2 * Math.PI;
            const a1 = ((k + 1) / ROUND) * 2 * Math.PI;
            this.tri(
                [x, y, z],
                [x, y + Math.cos(a1) * r, z + Math.sin(a1) * r * squash],
                [x, y + Math.cos(a0) * r, z + Math.sin(a0) * r * squash],
                rgb,
            );
        }
    }

    /** Half a sphere `r` across on the plane at `z`, round `(x, y)`. */
    dome(x: number, y: number, z: number, r: number, rgb: readonly number[]): void {
        const rows = 6;
        const at = (row: number, k: number): number[] => {
            const up = (row / rows) * (Math.PI / 2);
            const a = (k / ROUND) * 2 * Math.PI;
            return [x + Math.cos(a) * Math.cos(up) * r, y + Math.sin(a) * Math.cos(up) * r, z + Math.sin(up) * r];
        };
        for (let row = 0; row < rows; row++) {
            for (let k = 0; k < ROUND; k++) {
                const a0 = at(row, k);
                const a1 = at(row, k + 1);
                const b0 = at(row + 1, k);
                const b1 = at(row + 1, k + 1);
                this.smoothTri(a0, a1, b1, x, y, z, rgb);
                if (row < rows - 1) this.smoothTri(a0, b1, b0, x, y, z, rgb);
            }
        }
    }

    /** A triangle on a sphere round `(cx, cy, cz)`, each corner's normal pointing out of it. */
    private smoothTri(a: number[], b: number[], c: number[], cx: number, cy: number, cz: number, rgb: readonly number[]): void {
        for (const p of [a, b, c]) {
            const nx = p[0]! - cx;
            const ny = p[1]! - cy;
            const nz = p[2]! - cz;
            const n = Math.hypot(nx, ny, nz) || 1;
            this.vertex(p[0]!, p[1]!, p[2]!, nx / n, ny / n, nz / n, rgb[0]!, rgb[1]!, rgb[2]!);
        }
    }

    geometry(): BufferGeometry {
        const g = new BufferGeometry();
        g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
        g.setAttribute("normal", new BufferAttribute(new Float32Array(this.nor), 3));
        g.setAttribute("color", new BufferAttribute(new Float32Array(this.col), 3));
        if (this.uv.length > 0) g.setAttribute("uv", new BufferAttribute(new Float32Array(this.uv), 2));
        g.computeBoundingSphere();
        return g;
    }
}

const rgbs = new Map<string, readonly number[]>();
function rgbOf(colour: string): readonly number[] {
    let rgb = rgbs.get(colour);
    if (rgb === undefined) {
        const [n] = parseColour(colour);
        rgb = [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255];
        rgbs.set(colour, rgb);
    }
    return rgb;
}

const SOOT_SHARE = 0.25;
const fills: Fill[] = [];

/**
 * How deep module `i` is drawn: as deep as its stats take it, within its
 * layer, and a thick one at least through both.
 */
export function moduleDepth(design: ShipDesign, i: number): number {
    const m = design.modules[i]!;
    const kind = m.spec.kind;
    const stats = m.stats.thickness;
    if (kind === "rock" || kind === "kernel") return stats;
    if (isThick(design, i)) return Math.max(stats, THICK_LEAST);
    return Math.min(stats, THIN);
}

/** Whether module `i` stands through both layers. A turret's is hull, and a fighter's flies in the weapons layer alone. */
function isThick(design: ShipDesign, i: number): boolean {
    const m = design.modules[i]!;
    return m.weaponsLayer && !isDomed(m.spec.kind) && !isFighterModule(design, i);
}

/** How high module `i`'s middle is in its ship's frame: in its layer, or a fighter's piece parked aboard sitting on the deck. */
function moduleMiddle(design: ShipDesign, i: number): number {
    const kind = design.modules[i]!.spec.kind;
    if (kind === "rock" || kind === "kernel" || design.fighter) return 0;
    if (isFighterModule(design, i)) return DECK_TOP + moduleDepth(design, i) / 2;
    return isThick(design, i) ? 0 : HULL_HEIGHT;
}

/** How high what flies in `layers` (a `HULL_LAYER` / `WEAPONS_LAYER` mask) is drawn: in its layer, or between them in both. */
export function layerHeight(layers: number): number {
    const hull = (layers & HULL_LAYER) !== 0;
    const weapons = (layers & WEAPONS_LAYER) !== 0;
    return hull && weapons ? 0 : weapons ? FIGHTER_HEIGHT : HULL_HEIGHT;
}

/** A livery's pattern over the fills it is laid on, in one colour, as a model. */
interface Patterned {
    readonly geometry: BufferGeometry;
    readonly key: string;
    readonly tile: HTMLCanvasElement | OffscreenCanvas;
}

/**
 * A ship's modules as one model, in its own frame, its middle at the deck; its
 * worn modules again, a model a level of wear; and its liveries' patterns, a
 * model a tile.
 */
export function build(ship: ShipView): { model: BufferGeometry; worn: Map<number, BufferGeometry>; patterned: Patterned[] } {
    const design = ship.currentStructure;
    const base = new Builder();
    const wear = new Map<number, Builder>();
    const patterns = new Map<string, { builder: Builder; tile: HTMLCanvasElement | OffscreenCanvas }>();
    const seed = wearSeed(ship);
    for (let i = 0; i < design.modules.length; i++) {
        if (ship.drawn?.[i] === false) continue;
        const m = design.modules[i]!;
        const spec = m.spec;
        const integrity = ship.integrity?.[i] ?? 1;
        /** The module into `b`: all of it, or only fill `only`. */
        const emit = (b: Builder, only = -1): void => {
            const side = paintedSide(ship, i);
            const colours = isFighterModule(design, i) ? fighterColours(side) : shipColours(side);
            const burnt = integrity <= 0 && spec.kind !== "rock" && spec.kind !== "kernel";
            const shade = (rgb: readonly number[]): readonly number[] => (burnt ? rgb.map((v) => v * SOOT_SHARE) : rgb);
            const depth = moduleDepth(design, i);
            b.place(m.x, m.y, m.angle, moduleMiddle(design, i));
            moduleFills(spec, fillColour(spec, colours), colours, integrity, fills, drawnMounts(design, i).polygons);
            const half = depth / 2;
            if (spec.kind === "engine") {
                if (only >= 0) return;
                const layout = engineLayout(spec);
                const l = spec.length / 2;
                const w = spec.width / 2;
                const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
                const mounts = drawnMounts(design, i);
                // What joins it to its neighbours is half its depth, and runs into it.
                const joint = half / 2;
                const firstMount = fills.length - mounts.polygons.length;
                const magnetic = isMagnetic(spec);
                const nozzles = layout.centres.length;
                // Every chamber has the same outline, moved across.
                const chamberTop: number[] = [];
                for (let v = 0; v < layout.chamber.length; v += 2)
                    if (layout.chamber[v + 1]! >= 0) chamberTop.push(layout.chamber[v]!, layout.chamber[v + 1]!);
                fills.forEach((fill, k) => {
                    // A magnetic nozzle's bars and ring, drawn flat as boxes, are rods and rings round each jet below.
                    if (magnetic && ((k >= nozzles && k < 3 * nozzles) || k === 4 * nozzles)) return;
                    const p = fill.points;
                    const rgb = shade(rgbOf(fill.colour));
                    let x0 = Infinity;
                    let x1 = -Infinity;
                    let y0 = Infinity;
                    let y1 = -Infinity;
                    for (let v = 0; v < p.length; v += 2) {
                        x0 = Math.min(x0, p[v]!);
                        x1 = Math.max(x1, p[v]!);
                        y0 = Math.min(y0, p[v + 1]!);
                        y1 = Math.max(y1, p[v + 1]!);
                    }
                    const y = (y0 + y1) / 2;
                    if (k >= firstMount) {
                        b.prism(p, -joint - k * STACK, joint + k * STACK, rgb);
                        return;
                    }
                    // A bell, behind the block: a cone from its exit to its throat, its inside
                    // a shallower one thickening towards the throat, which is black.
                    if (x1 <= layout.mouth + 1e-6 && p.length >= 6) {
                        const widthAt = (x: number): number => {
                            let most = 0;
                            for (let v = 0; v < p.length; v += 2)
                                if (Math.abs(p[v]! - x) < (x1 - x0) * 0.05 + 1e-6) most = Math.max(most, Math.abs(p[v + 1]! - y));
                            return most;
                        };
                        const exit = Math.max(widthAt(x0), 0.05);
                        const throat = Math.max(widthAt(x1), 0.05);
                        const squash = Math.min(1, half / Math.max(exit, throat, 1e-6));
                        const inner = throat * (1 - BELL_WALL);
                        b.lying(x0, x1, y, 0, exit, throat, squash, rgb, false);
                        b.lying(x0, x1, y, 0, exit, inner, squash, rgb, false, true);
                        // Just out of the chamber's flat end, so they do not fight.
                        b.disc(x1 - STACK, y, 0, inner, squash, THROAT);
                        return;
                    }
                    // A chamber: a sphere, cut flat where it meets the throat and the pump.
                    if (p.length === layout.chamber.length && near(p[0]!, layout.chamber[0]!) && layout.radius > 0) {
                        b.lathe(chamberTop, p[1]! - layout.chamber[1]!, 0, Math.min(1, half / layout.radius), rgb);
                        return;
                    }
                    // The pump, and a livery's band round it: a cylinder along the thrust.
                    if (p.length === 8 && near(y0, -w) && near(y1, w) && near(x1, l) && x0 >= layout.pumpAft - 1e-6) {
                        const pump = near(x0, layout.pumpAft);
                        const r = pump ? w : w * BAND_PROUD;
                        b.lying(x0, x1, 0, 0, r, r, Math.min(1, half / w), rgb);
                        // Against something beside it, a block across it holds it there.
                        if (pump && !mounts.round) b.prism(p, -joint, joint, rgb);
                        return;
                    }
                    b.prism(p, -half - k * STACK, half + k * STACK, rgb);
                });
                if (magnetic) magneticNozzles(b, spec, layout, half, shade(rgbOf(colours.hull)));
                return;
            }
            if (spec.kind === "tank" && fills.length > 0 && fills[0]!.points.length === 8) {
                // A tank: a bar along its length, rounded as a cylinder on each long side
                // with nothing beside it, as Pixi bevels it there, and square where it is joined.
                const long = spec.length >= spec.width;
                const across = (long ? spec.width : spec.length) / 2;
                const l = (long ? spec.length : spec.width) / 2;
                const rgb = shade(rgbOf(fills[0]!.colour));
                const z = b.z;
                const bevels = drawnBevels(design, i);
                // Whether the side facing `side` across the bar is open at `t` along it, in the module's frame.
                const open = (t: number, side: number): boolean => {
                    const [px, py, nx, ny] = long ? [t, side * across, 0, side] : [-side * across, t, -side, 0];
                    for (let e = 0; e < bevels.length; e += BEVEL_STRIDE) {
                        if (bevels[e + 4]! * nx + bevels[e + 5]! * ny < 0.9) continue;
                        const ax = bevels[e]!;
                        const ay = bevels[e + 1]!;
                        const ex = bevels[e + 2]! - ax;
                        const ey = bevels[e + 3]! - ay;
                        const u = ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey || 1);
                        if (u >= 0 && u <= 1 && Math.abs((px - ax) * ey - (py - ay) * ex) / Math.hypot(ex, ey) < 1e-3) return true;
                    }
                    return false;
                };
                // Where along it a side opens or closes.
                const cuts = [-l, l];
                for (let e = 0; e < bevels.length; e += BEVEL_STRIDE)
                    for (const v of [0, 2]) {
                        const t = long ? bevels[e + v]! : bevels[e + v + 1]!;
                        if (t > -l && t < l) cuts.push(t);
                    }
                cuts.sort((a, c) => a - c);
                if (only > 0) {
                    const fill = fills[only]!;
                    b.prism(fill.points, half - STACK, half + STACK, shade(rgbOf(fill.colour)));
                    return;
                }
                if (!long) b.place(m.x, m.y, m.angle + Math.PI / 2, z, Math.PI / 2);
                for (let c = 0; c + 1 < cuts.length; c++) {
                    const x0 = cuts[c]!;
                    const x1 = cuts[c + 1]!;
                    if (x1 - x0 < 1e-6) continue;
                    const mid = (x0 + x1) / 2;
                    b.bar(x0, x1, across, half, open(mid, 1), open(mid, -1), rgb);
                }
                if (!long) b.place(m.x, m.y, m.angle, z);
                if (only === 0) return;
                fills.slice(1).forEach((fill) => b.prism(fill.points, half - STACK, half + STACK, shade(rgbOf(fill.colour))));
                return;
            }
            if (spec.kind === "claw") {
                const w = spec.width / 2;
                const front = clawFront(spec);
                const squash = clawSquash(design, i);
                // Its block, a cylinder along its arms, with a block across it where something beside it holds it.
                if (only <= 0) {
                    const rgb = shade(rgbOf(fills[0]!.colour));
                    b.lying(-spec.length / 2, front, 0, 0, w, w, squash, rgb);
                    if (!drawnMounts(design, i).round) b.prism(fills[0]!.points, -half / 2, half / 2, rgb);
                }
                return;
            }
            if (spec.kind === "fighterBay") {
                hangarShell(b, design, i, half, only, (k) => shade(rgbOf(fills[k]!.colour)));
                return;
            }
            // The body is chamfered where Pixi bevels it, as wide as its bevels.
            const bevels = isBevelled(spec) ? drawnBevels(design, i) : [];
            const width = BEVEL_OF_RADIUS * originOf(design, i).design.radius;
            const mount = isHullMount(spec.kind) ? hullMountGeometry(spec) : null;
            fills.forEach((fill, k) => {
                if (only >= 0 && only !== k) return;
                const rgb = shade(rgbOf(fill.colour));
                // A pillbox's block and cap, with a slot cut in the cap for its barrels.
                if (k === 0 && mount !== null && mount.cap > 0 && spec.kind !== "railGun")
                    pillboxBody(b, spec, fill.points, bevels, width, half, rgb);
                else if (k === 0 && bevels.length > 0) b.bevelled(fill.points, bevels, width, -half, half, rgb);
                // A platform: a low deck out of the block's face, its turret standing on it.
                else if (k === 1 && mount !== null && mount.dome > 0) b.prism(fill.points, -half, platformTop(mount.dome, half), rgb);
                else b.prism(fill.points, -half - k * STACK, half + k * STACK, rgb);
            });
            if (only < 0 && spec.kind === "warhead") warheadRods(b, m, half, shade(rgbOf(BARREL)));
            if (only < 0 && mount !== null && mount.dome > 0) {
                // As a turret's is, its barrels at the hull's weapons' height.
                const top = platformTop(mount.dome, half);
                b.dome(
                    -spec.length / 2 + mount.blockLength + mount.standoff,
                    0,
                    top,
                    mount.dome,
                    shade(rgbOf(colours.highlight ?? colours.pivot)),
                );
            }
            if (only < 0 && isDomed(spec.kind)) {
                // Raised on a pedestal where it is too low to bring its barrels up to where they fire from.
                const r = domeRadius(spec);
                const rgb = shade(rgbOf(colours.highlight ?? colours.pivot));
                const base = Math.max(half, firingHeight(design, i) - moduleMiddle(design, i) - r * BARREL_ON_DOME);
                if (base > half + 1e-6) b.prism(disc(r * PEDESTAL), half, base, rgb);
                b.dome(0, 0, base, r, rgb);
            }
        };
        emit(base);
        const level = spec.kind === "rock" || spec.kind === "kernel" ? 0 : wearLevel(integrity);
        if (level > 0) {
            let worn = wear.get(level);
            if (worn === undefined) wear.set(level, (worn = new Builder()));
            worn.uvMap = wearUv(wearTransform(design, i, seed));
            emit(worn);
        }
        // A livery's pattern over each fill in the hull's tones, as Pixi lays it (canvas2d.ts's `fillModule`), unless it is burnt.
        const side = paintedSide(ship, i);
        const livery = spec.kind === "rock" || spec.kind === "kernel" || integrity <= 0 ? undefined : teamLivery(side);
        if (livery !== undefined && livery.pattern !== "none") {
            const colours = isFighterModule(design, i) ? fighterColours(side) : shipColours(side);
            moduleFills(spec, fillColour(spec, colours), colours, integrity, fills, drawnMounts(design, i).polygons);
            const overs = fills.map((fill) => patternColour(spec.kind, fill.colour, colours));
            const t = patternTransform(livery, design, i);
            overs.forEach((over, k) => {
                if (over === null) return;
                const tile = patternTile(livery, over);
                if (tile === null) return;
                const key = tileKey(livery, over);
                let pattern = patterns.get(key);
                if (pattern === undefined) patterns.set(key, (pattern = { builder: new Builder(), tile }));
                pattern.builder.uvMap = tileUv(t, tile.width, tile.height);
                emit(pattern.builder, k);
            });
        }
    }
    const worn = new Map<number, BufferGeometry>();
    for (const [level, b] of wear) worn.set(level, b.geometry());
    const patterned = [...patterns].map(([key, { builder, tile }]) => ({ geometry: builder.geometry(), key, tile }));
    return { model: base.geometry(), worn, patterned };
}

/** Steps round each of a rod's round ends. */
const ROD_END_STEPS = 6;

/** A hangar's light panel: how thick it stands off the back of its hollow, and its colour. */
const LIGHT_PANEL = 0.02;
const WHITE = [1, 1, 1] as const;

/**
 * A hangar as the hollow it is: a floor and a roof as thick as its walls are
 * drawn (`bayWall`), its back and side walls standing the module's whole
 * depth, and its front open where its door's leaves swing (posed each frame,
 * `Ships3D`). Its workshop, what its slots and catapult leave of its interior
 * (`BayOrder.workshop`), stands against its back wall the inside's height,
 * as deep as that volume needs and no deeper than the room behind the slot a
 * craft waits in to be launched. Its arrows lie on its roof. Fill `k`'s
 * colour is `rgb(k)`: its deck first, then its walls; `only`, if not -1,
 * the one fill to emit.
 */
function hangarShell(b: Builder, design: ShipDesign, i: number, half: number, only: number, rgb: (k: number) => readonly number[]): void {
    const spec = design.modules[i]!.spec;
    const l = spec.length / 2;
    const w = spec.width / 2;
    const wall = Math.min(bayWall(spec), half);
    const door = bayDoor(spec);
    const rect = (x0: number, y0: number, x1: number, y1: number): number[] => [x0, y0, x1, y0, x1, y1, x0, y1];
    if (only < 0 || only === 0) {
        const deck = rgb(0);
        // Between its walls, so no face of either lies on one of theirs.
        b.prism(rect(-l + wall, -w + wall, l - door, w - wall), -half, -half + wall, deck);
        b.prism(rect(-l + wall, -w + wall, l - door, w - wall), half - wall, half, deck);
        const order = design.bays?.find((bay) => bay.bay === i);
        let deep = 0;
        if (order !== undefined) {
            const inside = bayInside(spec);
            const height = Math.max(0, 2 * (half - wall));
            const across = inside.across;
            const room = Math.max(0, inside.depth - order.layout.runway);
            deep = height > 0 && across > 0 ? Math.min(room, order.workshop / (across * height)) : 0;
            if (deep > 1e-3) b.prism(rect(-l + wall, -w + wall, -l + wall + deep, w - wall), -half + wall, half - wall, rgb(1));
        }
        // The back of the hollow, the workshop's face or the back wall, a white panel the light seems to come from.
        const back = -l + wall + deep;
        b.prism(rect(back, -w + wall, back + LIGHT_PANEL, w - wall), -half + wall, half - wall, WHITE);
    }
    // Its walls, the whole depth; its arrows, on its roof.
    for (let k = 1; k < 4; k++) {
        const fill = fills[k];
        if (fill !== undefined && (only < 0 || only === k)) b.prism(fill.points, -half, half, rgb(k));
    }
    for (let k = 4; k < fills.length; k++) if (only < 0 || only === k) b.prism(fills[k]!.points, half, half + STACK, rgb(k));
}

/** A warhead's rods (`warheadLines`) as capsules half sunk into the top of its block, `half` its depth. */
function warheadRods(b: Builder, m: { x: number; y: number; angle: number; spec: ModuleSpec }, half: number, rgb: readonly number[]): void {
    const { widths, ends } = warheadLines(m.spec);
    const z = b.z;
    const c = Math.cos(m.angle);
    const s = Math.sin(m.angle);
    // A profile of x and radius: a half circle at each end of a straight run.
    const profile = (span: number, r: number): number[] => {
        const p: number[] = [];
        for (let k = 0; k <= ROD_END_STEPS; k++) {
            const a = (k / ROD_END_STEPS) * (Math.PI / 2);
            p.push(-r * Math.cos(a), r * Math.sin(a));
        }
        for (let k = ROD_END_STEPS; k >= 0; k--) {
            const a = (k / ROD_END_STEPS) * (Math.PI / 2);
            p.push(span + r * Math.cos(a), r * Math.sin(a));
        }
        return p;
    };
    for (let k = 0; k < ends.length; k += 4) {
        const x0 = ends[k]!;
        const y0 = ends[k + 1]!;
        const dx = ends[k + 2]! - x0;
        const dy = ends[k + 3]! - y0;
        const r = widths[k / 4]! / 2;
        b.place(m.x + x0 * c - y0 * s, m.y + x0 * s + y0 * c, m.angle + Math.atan2(dy, dx), z);
        b.lathe(profile(Math.hypot(dx, dy), r), 0, half, 1, rgb, false);
    }
    b.place(m.x, m.y, m.angle, z);
}

/** Where on a tile laid through `t` (tile pixels to the module's frame) a point is, seen from above: down a side, as on its top. */
function tileUv(t: Affine, width: number, height: number): (x: number, y: number) => readonly [number, number] {
    const det = t.a * t.d - t.b * t.c;
    return (x, y) => {
        const dx = x - t.e;
        const dy = y - t.f;
        return [(t.d * dx - t.c * dy) / det / width, (-t.b * dx + t.a * dy) / det / height];
    };
}

/**
 * Where on the wear tile a point of a module is: on what faces up or down,
 * through `t` (`wearTransform`), as the 2D view lays it; on a side, by how far
 * along the side and how high, at the same scale.
 */
function wearUv(t: Affine): (x: number, y: number, z: number, nx: number, ny: number, nz: number) => readonly [number, number] {
    const det = t.a * t.d - t.b * t.c;
    const metre = 1 / Math.sqrt(Math.abs(det)) / WEAR_TILE;
    return (x, y, z, nx, ny, nz) => {
        if (Math.abs(nz) > 0.5) {
            const dx = x - t.e;
            const dy = y - t.f;
            return [(t.d * dx - t.c * dy) / det / WEAR_TILE, (-t.b * dx + t.a * dy) / det / WEAR_TILE];
        }
        return [(-x * ny + y * nx) * metre, z * metre];
    };
}

/**
 * How high a platform's deck stands, from its module's middle, so the dome
 * standing on it brings its barrels out at the middle: the hull's weapons'
 * height, as every hull weapon fires at. No lower than just over the bottom.
 */
function platformTop(dome: number, half: number): number {
    return Math.max(-dome * BARREL_ON_DOME, -half * 0.9);
}

/**
 * A pillbox's block and cap, `outline`, bevelled on top, with a slot cut into
 * the cap at its barrels' height, `half` its depth: round the arc they swing
 * through, a little further, and on back along the block's sides where a wide
 * row needs it. Its back wall is black, and a barrel is seen crossing it.
 */
function pillboxBody(
    b: Builder,
    spec: ModuleSpec,
    outline: readonly number[],
    bevels: readonly number[],
    width: number,
    half: number,
    rgb: readonly number[],
): void {
    const mount = hullMountGeometry(spec);
    const a = spec.width / 2;
    const d = mount.cap;
    const l = spec.length / 2;
    const face = -l + mount.blockLength;
    const high = Math.min(mount.outletWidth * SLOT_HEIGHT, half * 0.8);
    const deep = Math.min(SLOT_DEPTH * d, a * 0.5);
    // How far round, as the ellipse's own angle: the arc, the row either side, a barrel more.
    const arc = mountTraverse(spec);
    const row = Math.asin(Math.min(1, mount.barrelWidth / 2 / a));
    const more = Math.asin(Math.min(1, mount.outletWidth / 2 / a));
    const most = Math.atan2(d * Math.sin(arc), a * Math.cos(arc)) + row + more;
    const round = Math.min(most, Math.PI / 2);
    // Past the face's corners, back along the block's sides.
    const back = Math.min(Math.max(0, (most - Math.PI / 2) * a), mount.blockLength * 0.5);
    /** The slot's back, `inset` in from the outside: along the sides, round the cap, back along the other side. */
    const slot = (inset: number): number[] => {
        const out: number[] = [];
        if (back > 0) out.push(face - back, -(a - inset));
        for (let k = 0; k <= SLOT_STEPS; k++) {
            const t = -round + (k / SLOT_STEPS) * 2 * round;
            out.push(face + Math.cos(t) * Math.max(d - inset, 0), Math.sin(t) * (a - inset));
        }
        if (back > 0) out.push(face - back, a - inset);
        return out;
    };
    /** The cap's outside from angle `from` to `to`. */
    const curve = (from: number, to: number): number[] => {
        const out: number[] = [];
        for (let k = 0; k <= SLOT_STEPS; k++) {
            const t = from + (k / SLOT_STEPS) * (to - from);
            out.push(face + Math.cos(t) * d, Math.sin(t) * a);
        }
        return out;
    };
    // Above and below the slot, whole; across it, cut back to the slot's back.
    b.bevelled(outline, bevels, width, high, half, rgb);
    b.prism(outline, -half, -high, rgb);
    const cut =
        back > 0
            ? [-l, -a, face - back, -a, ...slot(deep), face - back, a, -l, a]
            : [-l, -a, ...curve(-Math.PI / 2, -round), ...slot(deep), ...curve(round, Math.PI / 2), -l, a];
    b.prism(cut, -high, high, rgb);
    // Its floor and ceiling in shade, just inside them, so it reads as inside under a flat light.
    const outside = back > 0 ? [face - back, -a, ...curve(-Math.PI / 2, Math.PI / 2), face - back, a] : curve(-round, round);
    const inside = slot(deep);
    const groove: number[] = [...outside];
    for (let k = inside.length - 2; k >= 0; k -= 2) groove.push(inside[k]!, inside[k + 1]!);
    const dark = rgb.map((v) => v * SLOT_SHADE);
    const lining = Math.max(STACK, SLOT_PROUD * a);
    b.prism(groove, high - lining, high, dark);
    b.prism(groove, -high, -high + lining, dark);
    // Its back wall black, just proud of the cut.
    const wall = lining;
    const front = slot(deep - wall);
    const behind = slot(deep + wall);
    const black: number[] = [...front];
    for (let k = behind.length - 2; k >= 0; k -= 2) black.push(behind[k]!, behind[k + 1]!);
    b.prism(black, -high, high, THROAT);
}

/** Straight edges a pillbox's slot is drawn with. */
const SLOT_STEPS = 32;
/** How thick a pillbox's slot's black back wall is, as a share of half the block's width. */
const SLOT_PROUD = 0.01;
/** How far a pillbox's slot reaches up and down from its barrels' middle, in barrel widths. */
const SLOT_HEIGHT = 0.75;
/** How much of the hull's colour a pillbox's slot's floor and ceiling keep, in its shade. */
const SLOT_SHADE = 0.5;
/** How deep a pillbox's slot is cut into its cap, as a share of how far the cap stands out. */
const SLOT_DEPTH = 0.35;

/** How far up a turret's dome its barrels are, in its radii. */
const BARREL_ON_DOME = 0.55;
/** How wide a turret's pedestal is, in its dome's radii. */
const PEDESTAL = 0.6;

/** A circle `r` across round the module's middle, as corners. */
/** How many bars carry each magnetic nozzle's ring, set round its jet in an X. */
const RING_RODS = 4;

/**
 * Each of an engine's magnetic nozzles as a ring round its jet at the engine's
 * aft end, carried by rods in an X round the bell from the machinery block, or
 * from the engine's front where it has none, as Pixi draws them seen from above.
 */
function magneticNozzles(
    b: Builder,
    spec: ModuleSpec,
    layout: ReturnType<typeof engineLayout>,
    half: number,
    rgb: readonly number[],
): void {
    const engine = engineGeometry(spec);
    const l = spec.length / 2;
    const thickness = ringThickness(engine);
    const root = layout.pumpAft < l ? layout.pumpAft : l;
    for (const across of layout.centres) {
        const [[from, to]] = ringBars(engine, across);
        const rod = (to - from) / 2;
        // Round the bell's exit, just clear of it, and squashed as the bell is to stay in its module's depth.
        const reach = across - to + rod;
        const squash = Math.min(1, half / (reach + rod));
        for (let k = 0; k < RING_RODS; k++) {
            const a = ((k + 0.5) / RING_RODS) * 2 * Math.PI;
            b.lying(-l + thickness, root, across + Math.cos(a) * reach, Math.sin(a) * reach * squash, rod, rod, 1, rgb);
        }
        const inner = reach - rod;
        const outer = reach + rod;
        // Each face on its own, so its edges are sharp rather than shaded round as one profile's corners are.
        const aft = -l;
        const fore = -l + thickness;
        b.lathe([aft, inner, aft, outer], across, 0, squash, rgb, false);
        b.lying(aft, fore, across, 0, outer, outer, squash, rgb, false);
        b.lathe([fore, outer, fore, inner], across, 0, squash, rgb, false);
        b.lying(aft, fore, across, 0, inner, inner, squash, rgb, false, true);
    }
}

function disc(r: number): number[] {
    const out: number[] = [];
    for (let k = 0; k < ROUND; k++) out.push(Math.cos((k / ROUND) * 2 * Math.PI) * r, Math.sin((k / ROUND) * 2 * Math.PI) * r);
    return out;
}

const halfDepths = new WeakMap<ShipDesign, number>();
/** Half the depth of the deepest module of a fighter: how far its middle stands above what it sits on. */
function halfDepthOf(design: ShipDesign): number {
    let half = halfDepths.get(design);
    if (half === undefined) {
        half = 0;
        for (let i = 0; i < design.modules.length; i++) half = Math.max(half, moduleDepth(design, i) / 2);
        halfDepths.set(design, half);
    }
    return half;
}

/**
 * How high a ship's middle is: a capital ship's at the plane between the
 * layers; a fighter's in the weapons layer flying, sitting on a pad's top when
 * landed, and lowered from one to the other.
 */
export function liftOf(ship: ShipView): number {
    const design = ship.currentStructure;
    if (!design.fighter) return 0;
    const landed = DECK_TOP + halfDepthOf(design);
    const up =
        (fighterHeight(ship.riding, ship.inBay === true ? 0 : ship.lowered) - LANDED_SHADOW_M) / (FIGHTER_SHADOW_M - LANDED_SHADOW_M);
    return landed + Math.max(0, Math.min(1, up)) * (FIGHTER_HEIGHT - landed);
}

/** How high module `i`'s middle is. */
export function moduleLift(ship: ShipView, i: number): number {
    return liftOf(ship) + moduleMiddle(ship.currentStructure, i);
}

/** How high module `i`'s top is. */
export function moduleTop(ship: ShipView, i: number): number {
    return moduleLift(ship, i) + moduleDepth(ship.currentStructure, i) / 2;
}

/** How high the top of the hull at world point (`x`, `y`) is, or null where no capital hull is there. */
export function surfaceAt(snapshot: Snapshot, x: number, y: number): number | null {
    let top: number | null = null;
    for (let s = 0; s < snapshot.shipCount; s++) {
        const ship = snapshot.ships[s]!;
        const design = ship.currentStructure;
        const dx = x - ship.x;
        const dy = y - ship.y;
        if (design.fighter || dx * dx + dy * dy > design.radius * design.radius) continue;
        const c = Math.cos(ship.angle);
        const n = Math.sin(ship.angle);
        const hx = dx * c + dy * n;
        const hy = dy * c - dx * n;
        for (let i = 0; i < design.modules.length; i++) {
            if (ship.drawn?.[i] === false || isFighterModule(design, i)) continue;
            const m = design.modules[i]!;
            const mc = Math.cos(m.angle);
            const ms = Math.sin(m.angle);
            const mx = hx - m.x;
            const my = hy - m.y;
            if (Math.abs(mx * mc + my * ms) > m.spec.length / 2 || Math.abs(my * mc - mx * ms) > m.spec.width / 2) continue;
            top = Math.max(top ?? -Infinity, moduleTop(ship, i));
        }
    }
    return top;
}

/**
 * How high a gun on module `i` fires from, in its ship's frame: in the layer
 * its rounds fly in; a fighter's, and a turret's, the weapons layer's.
 */
function firingHeight(design: ShipDesign, i: number): number {
    if (design.fighter) return 0;
    if (isFighterModule(design, i)) return moduleMiddle(design, i);
    const spec = design.modules[i]!.spec;
    if (isDomed(spec.kind)) return FIGHTER_HEIGHT;
    return moduleMiddle(design, i);
}

/** How high turret `t`'s barrels are: where its rounds fly. */
export function barrelLift(ship: ShipView, t: number): number {
    return liftOf(ship) + firingHeight(ship.currentStructure, ship.currentStructure.turrets[t]!.module);
}

interface Kept {
    /** What its model was built from (`keyOf`). */
    readonly key: number[];
    /** The ship, placed each frame, holding its model and its wear. */
    group: Group;
    model: Mesh;
    worn: Mesh[];
    /** Its scars and leaks' holes, and what they were built from. */
    marks: Mesh | null;
    readonly marksKey: number[];
    /** Frames since it was last in view. */
    unseen: number;
    /** How high it is drawn, eased towards `liftOf` so it rises rather than jumps, and when that was. */
    lift: number;
    liftAt: number;
}

/** How fast a ship's drawn height catches up with where it should be, m/s: a craft rising out of a hangar's floor. */
const LIFT_RATE = 3;

/** How far above a module's top its scars and holes lie, so the top does not hide them. */
const MARK_ABOVE = 0.01;
const markShapes: ScarShape[] = [];

/** What a ship's marks are built from, into `key`: its scars, its leaks' holes, and the zoom's band, which decides what is too small to draw. */
function marksKeyOf(ship: ShipView, band: number, key: number[]): void {
    key.length = 0;
    key.push(designId(ship.currentStructure), ship.scarsVersion ?? 0, band);
    const xs = ship.leakX;
    for (let k = 0; xs !== undefined && k < xs.length; k++) {
        key.push(ship.leakModule?.[k] ?? -1, Math.round(xs[k]! * 1000), Math.round(ship.leakY![k]! * 1000));
        key.push(Math.round(ship.leakWidth![k]! * 1000), Math.round(scratchShows(ship, k) * 32));
    }
}

/**
 * A ship's scars, and its leaks' holes in their patches of scratched plate, in
 * its own frame, on the tops of the modules they are in, as Pixi lays them
 * over its hull (render/hullLayer.ts): null where it has none to show.
 */
function marks(ship: ShipView, band: number): BufferGeometry | null {
    const design = ship.currentStructure;
    const least = MIN_SCAR_PX / 2 ** band;
    const position: number[] = [];
    const colour: number[] = [];
    const lay = (i: number): void => {
        const m = design.modules[i]!;
        const z = moduleMiddle(design, i) + moduleDepth(design, i) / 2 + MARK_ABOVE;
        const c = Math.cos(m.angle);
        const s = Math.sin(m.angle);
        for (const shape of markShapes) {
            const r = ((shape.colour >> 16) & 0xff) / 255;
            const g = ((shape.colour >> 8) & 0xff) / 255;
            const b = (shape.colour & 0xff) / 255;
            triangulate(shape.points, (x, y) => {
                position.push(m.x + x * c - y * s, m.y + x * s + y * c, z);
                colour.push(r, g, b, shape.alpha);
            });
        }
    };
    const marked = (i: number): boolean => {
        const m = design.modules[i];
        return m !== undefined && m.spec.kind !== "rock" && m.spec.kind !== "kernel" && !isFighterModule(design, i);
    };
    const scars = ship.scars ?? [];
    for (let k = 0; k + SCAR_VIEW_STRIDE <= scars.length; k += SCAR_VIEW_STRIDE) {
        const i = scars[k]!;
        if (!marked(i) || ship.drawn?.[i] === false) continue;
        const spec = design.modules[i]!.spec;
        if (scarSeen(scars, k, spec) < least) continue;
        // One landed off what it is held to, on a bell, would be squashed against its edge.
        const box = boundsOf(spec);
        const cx = (scars[k + 3]! + scars[k + 5]!) / 2;
        const cy = (scars[k + 4]! + scars[k + 6]!) / 2;
        if (cx < box.x0 || cx > box.x1 || cy < box.y0 || cy > box.y1) continue;
        markShapes.length = 0;
        scarShapes(scars, k, spec, box, markShapes);
        lay(i);
    }
    const xs = ship.leakX ?? [];
    for (let k = 0; ship.leakModule !== undefined && k < xs.length; k++) {
        const i = ship.leakModule[k]!;
        if (!marked(i) || ship.drawn?.[i] === false) continue;
        const m = design.modules[i]!;
        const width = ship.leakWidth![k]!;
        const opened = ship.leakOpened?.[k] ?? width;
        if (holeMarkWidth(opened) < least) continue;
        const shows = scratchShows(ship, k);
        if (!(shows > 0) && !(width > 0)) continue;
        // Into the module's frame, to be kept inside its box.
        const c = Math.cos(m.angle);
        const s = Math.sin(m.angle);
        const bx = xs[k]! - m.x;
        const by = ship.leakY![k]! - m.y;
        const dx = ship.leakDirX![k]!;
        const dy = ship.leakDirY![k]!;
        markShapes.length = 0;
        leakHoleShapes(
            bx * c + by * s,
            -bx * s + by * c,
            dx * c + dy * s,
            -dx * s + dy * c,
            opened,
            width,
            shows,
            boundsOf(m.spec),
            markShapes,
        );
        lay(i);
    }
    if (position.length === 0) return null;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute("color", new BufferAttribute(new Float32Array(colour), 4));
    const normal = new Float32Array(position.length);
    for (let v = 2; v < normal.length; v += 3) normal[v] = 1;
    geometry.setAttribute("normal", new BufferAttribute(normal, 3));
    return geometry;
}

/** How deep claw `i`'s block and arms are for how wide they are. */
function clawSquash(design: ShipDesign, i: number): number {
    return Math.min(1, moduleDepth(design, i) / design.modules[i]!.spec.width);
}

/** A claw's arms, spaced evenly round the rim of its block: how far out and up each is, the two seen from above first. */
const CLAW_ARMS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
] as const;
/** Corners round an arm's links and knuckles. */
const ARM_ROUND = 8;
/** How thick a link's far end is for its near one, near enough to all but the talon's point to be one shape. */
const LINK_TAPER = 0.76;

/** Round rods of one shape and material, however many are wanted, placed afresh each frame. */
class Rods {
    private mesh: InstancedMesh;
    private room = 256;
    private used = 0;
    private readonly matrix = new Matrix4();
    private readonly quaternion = new Quaternion();
    private readonly up = new Vector3(0, 1, 0);
    private readonly along = new Vector3();
    private readonly at = new Vector3();
    private readonly size = new Vector3();

    /** `taper` is how thick a rod is at its far end, as a share of its near one. */
    constructor(
        private readonly scene: Scene,
        private readonly material: MeshLambertMaterial,
        taper: number,
        private readonly shape: BufferGeometry = new CylinderGeometry(taper, 1, 1, ARM_ROUND, 1),
    ) {
        this.mesh = this.make();
    }

    private make(): InstancedMesh {
        const mesh = new InstancedMesh(this.shape, this.material, this.room);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        return mesh;
    }

    begin(): void {
        this.used = 0;
    }

    /** One from the first point to the second, `radius` thick either side of its middle at the first. */
    add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, radius: number): void {
        this.along.set(x1 - x0, y1 - y0, z1 - z0);
        const long = this.along.length();
        if (!(long > 0)) return;
        if (this.used >= this.room) {
            const old = this.mesh;
            this.room *= 2;
            this.mesh = this.make();
            this.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
            this.scene.remove(old);
            old.dispose();
        }
        this.quaternion.setFromUnitVectors(this.up, this.along.divideScalar(long));
        this.at.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        this.mesh.setMatrixAt(this.used++, this.matrix.compose(this.at, this.quaternion, this.size.set(radius, long, radius)));
    }

    end(): void {
        this.mesh.count = this.used;
        this.mesh.instanceMatrix.needsUpdate = true;
    }

    dispose(): void {
        this.scene.remove(this.mesh);
        this.mesh.dispose();
        this.shape.dispose();
        this.material.dispose();
    }
}

/** What is added to a body to tell the next ship drawn on it from the first: more than any body. */
const NEXT_ON_BODY = 2 ** 40;

/** Frames a ship's model is kept once it is out of view: ten seconds or so. */
const UNSEEN_KEPT = 600;

export class Ships3D {
    /** Scratch for the ships drawn this frame, by slot, the bodies there are, and a key being made. */
    private readonly shown = new Set<number>();
    private readonly live = new Set<number>();
    private readonly key: number[] = [];
    readonly scene = new Scene();
    private readonly dynamic = new DynamicLights();
    private readonly material = this.dynamic.light(new MeshLambertMaterial({ vertexColors: true }));
    /** Each ship's model, by its body, and `NEXT_ON_BODY` more for each ship on the same one. */
    private readonly kept = new Map<number, Kept>();
    private readonly sun = new DirectionalLight(0xffffff, 1);
    private readonly ambient = new AmbientLight(0xffffff, 1);
    private readonly ships = new Group();
    private readonly companionMaterial = this.dynamic.light(new MeshLambertMaterial({ color: 0xffffff }));
    private readonly companions = new Companions3D(this.material, this.companionMaterial, DECK_TOP);
    private readonly robots = new Robots3D(this.material);
    private barrels: InstancedMesh;
    private readonly markMaterial = this.dynamic.light(
        new MeshLambertMaterial({
            vertexColors: true,
            transparent: true,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -8,
        }),
    );
    private readonly barrelMaterial = this.dynamic.light(new MeshLambertMaterial({ color: BARREL }));
    private readonly probeMaterial = this.dynamic.light(new MeshLambertMaterial({ color: BAR }));
    private readonly probe = new Probe3D(this.probeMaterial);
    private readonly unitBarrel = new CylinderGeometry(0.5, 0.5, 1, 8, 1);
    /** Hangars' door leaves, posed each frame as their doors swing, each a box in its hull's colour. */
    private leaves: InstancedMesh;
    private leafRoom = 0;
    private readonly leafMaterial = this.dynamic.light(new MeshLambertMaterial({ color: 0xffffff }));
    private readonly unitLeaf = new BoxGeometry(1, 1, 1);
    private readonly leafColour = new Color();
    private readonly doorLeaves = new Float64Array(17);
    private readonly matrix = new Matrix4();
    private readonly quaternion = new Quaternion();
    private readonly up = new Vector3(0, 1, 0);
    private readonly zAxis = new Vector3(0, 0, 1);
    private readonly along = new Vector3();
    private readonly at = new Vector3();
    private readonly size = new Vector3();

    /** Claws' arms, posed each frame: their links, their talons' points and their knuckles. */
    private readonly links: Rods;
    private readonly points: Rods;
    private readonly knuckles: Rods;
    /** Their fuel tubes' clear walls, and the fuel in them and its flecks. */
    private readonly glass: Rods;
    private readonly fuel: Rods;
    private readonly lightFlecks: Rods;
    private readonly darkFlecks: Rods;

    constructor(renderer: WebGLRenderer) {
        const steel = (): MeshLambertMaterial => this.dynamic.light(new MeshLambertMaterial({ color: CLAW_ARM }));
        this.links = new Rods(this.scene, steel(), LINK_TAPER);
        this.points = new Rods(this.scene, steel(), 0);
        this.knuckles = new Rods(this.scene, this.dynamic.light(new MeshLambertMaterial({ color: CLAW_KNUCKLE })), 1);
        const flat = (options: MeshLambertMaterialParameters): Rods =>
            new Rods(this.scene, this.dynamic.light(new MeshLambertMaterial(options)), 1);
        this.glass = flat({ color: TUBE_GLASS, transparent: true, opacity: TUBE_GLASS_SHOWS, depthWrite: false });
        // Lit a little from within, as they would be dark in the wall's shadow.
        this.fuel = flat({ color: TUBE_FUEL, emissive: TUBE_FUEL, emissiveIntensity: 0.35 });
        const flecks = (color: string): Rods => {
            const material = this.dynamic.light(new MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.35 }));
            return new Rods(this.scene, material, 1, new SphereGeometry(1, ARM_ROUND, 6).scale(1, 0.5, 1));
        };
        this.lightFlecks = flecks(TUBE_FLECK_LIGHT);
        this.darkFlecks = flecks(TUBE_FLECK_DARK);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = PCFShadowMap;
        this.sun.castShadow = true;
        this.sun.shadow.mapSize.set(2048, 2048);
        this.sun.shadow.bias = -0.0005;
        this.sun.shadow.normalBias = 0.02;
        this.scene.add(this.sun, this.sun.target, this.ambient, this.ships, this.companions.group, this.robots.group, this.probe.group);
        this.barrels = this.makeBarrels(256);
        this.leaves = this.makeLeaves(64);
    }

    private makeLeaves(count: number): InstancedMesh {
        this.leafRoom = count;
        const mesh = new InstancedMesh(this.unitLeaf, this.leafMaterial, count);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        return mesh;
    }

    /**
     * Ship `ship`'s hangars' door leaves, as they stand this frame (`bayDoorLeaves`), from
     * `leaves` on, its middle `dx`, `dy` from the camera and `z` up: each standing from the
     * hangar's floor to its roof. How many leaves there are after.
     */
    private poseLeaves(ship: ShipView, dx: number, dy: number, z: number, leaves: number): number {
        const design = ship.currentStructure;
        const c = Math.cos(ship.angle);
        const s = Math.sin(ship.angle);
        for (let i = 0; i < design.modules.length; i++) {
            const m = design.modules[i]!;
            if (m.spec.kind !== "fighterBay" || ship.drawn?.[i] === false) continue;
            const spec = m.spec;
            const at = bayDoorLeaves(spec, ship.bayDoor?.[i] ?? 0, this.doorLeaves);
            const half = moduleDepth(design, i) / 2;
            const tall = Math.max(0.01, 2 * (half - Math.min(bayWall(spec), half)));
            const mc = Math.cos(m.angle);
            const ms = Math.sin(m.angle);
            this.leafColour.set(fillColour(spec, shipColours(paintedSide(ship, i))));
            for (let k = 0; k < 4; k++) {
                if (leaves >= this.leafRoom) {
                    const old = this.leaves;
                    this.leaves = this.makeLeaves(this.leafRoom * 2);
                    this.leaves.instanceMatrix.array.set(old.instanceMatrix.array);
                    if (old.instanceColor !== null) this.leaves.instanceColor?.array.set(old.instanceColor.array);
                    this.scene.remove(old);
                    old.dispose();
                }
                const lx = at[k * 4]!;
                const ly = at[k * 4 + 1]!;
                const mx = m.x + lx * mc - ly * ms;
                const my = m.y + lx * ms + ly * mc;
                this.at.set(dx + mx * c - my * s, dy + mx * s + my * c, z + moduleMiddle(design, i));
                this.quaternion.setFromAxisAngle(this.zAxis, ship.angle + m.angle + Math.atan2(at[k * 4 + 3]!, at[k * 4 + 2]!));
                this.size.set(at[16]!, bayDoor(spec), tall);
                this.leaves.setMatrixAt(leaves, this.matrix.compose(this.at, this.quaternion, this.size));
                this.leaves.setColorAt(leaves, this.leafColour);
                leaves++;
            }
        }
        return leaves;
    }

    /** Ship `ship`'s claws' arms as they are held this frame (`clawPose`), its middle `dx`, `dy` from the camera and `z` up. */
    private poseArms(ship: ShipView, dx: number, dy: number, z: number, scale: number): void {
        const design = ship.currentStructure;
        for (let i = 0; i < design.modules.length; i++) {
            const m = design.modules[i]!;
            const spec = m.spec;
            if (spec.kind !== "claw" || ship.drawn?.[i] === false || !hasArms(ship, i, scale)) continue;
            const pose = clawPose(ship, i);
            const c = Math.cos(ship.angle);
            const s = Math.sin(ship.angle);
            const ux = Math.cos(ship.angle + m.angle);
            const uy = Math.sin(ship.angle + m.angle);
            const front = clawFront(spec);
            const x = dx + m.x * c - m.y * s + front * ux;
            const y = dy + m.x * s + m.y * c + front * uy;
            const mid = z + moduleMiddle(design, i);
            const squash = clawSquash(design, i);
            const tube = (rods: Rods, x0: number, x1: number, radius: number): void =>
                rods.add(x + x0 * ux, y + x0 * uy, mid, x + x1 * ux, y + x1 * uy, mid, radius);
            const { tip, flow } = pose.tube;
            const radius = tubeRadius(spec);
            const nozzle = tubeNozzle(spec);
            tube(this.knuckles, 0, nozzle, TUBE_COLLAR * radius);
            if (tip > nozzle) {
                tube(this.glass, nozzle, tip, radius);
                tube(this.knuckles, Math.max(nozzle, tip - TUBE_TIP * radius), tip, TUBE_COLLAR * radius);
                if (flow !== TubeFlow.None) tube(this.fuel, nozzle, tip, TUBE_BORE * radius);
                // Over the top half of the fuel, which is all that is seen.
                tubeFlecks(spec, pose.tube, (x0, x1, round, thick, lighter) => {
                    // Only a little of it stands out of the fuel, or it would look like beads.
                    const deep = TUBE_BORE * radius - 0.85 * thick;
                    const out = Math.sin(round) * deep;
                    const z0 = mid + Math.cos(round) * deep;
                    (lighter ? this.lightFlecks : this.darkFlecks).add(
                        x + x0 * ux - out * uy,
                        y + x0 * uy + out * ux,
                        z0,
                        x + x1 * ux - out * uy,
                        y + x1 * uy + out * ux,
                        z0,
                        thick,
                    );
                });
            }
            for (const [side, rise] of CLAW_ARMS) {
                const arm = side > 0 ? pose.plus : side < 0 ? pose.minus : pose.upright;
                const up = rise * squash;
                armLinks(spec, arm, (x0, r0, x1, r1, thick0, thick1) =>
                    (thick1 > 0 ? this.links : this.points).add(
                        x + x0 * ux - side * r0 * uy,
                        y + x0 * uy + side * r0 * ux,
                        mid + r0 * up,
                        x + x1 * ux - side * r1 * uy,
                        y + x1 * uy + side * r1 * ux,
                        mid + r1 * up,
                        thick0,
                    ),
                );
                // Each a hinge pin across the plane its arm moves in.
                armKnuckles(spec, arm, (x0, r, radius) => {
                    const kx = x + x0 * ux - side * r * uy;
                    const ky = y + x0 * uy + side * r * ux;
                    const kz = mid + r * up;
                    const px = -uy * rise * radius;
                    const py = ux * rise * radius;
                    const pz = side * radius;
                    this.knuckles.add(kx - px, ky - py, kz - pz, kx + px, ky + py, kz + pz, radius);
                });
            }
        }
    }

    private rods(): Rods[] {
        return [this.links, this.points, this.knuckles, this.glass, this.fuel, this.lightFlecks, this.darkFlecks];
    }

    /** How many barrels the instanced mesh has room for, whatever it is drawing this frame. */
    private barrelRoom = 0;

    private makeBarrels(count: number): InstancedMesh {
        this.barrelRoom = count;
        const mesh = new InstancedMesh(this.unitBarrel, this.barrelMaterial, count);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        return mesh;
    }

    /** Place every ship over the deck `seen`, its barrels, and the lights. */
    update(snapshot: Snapshot, camera: Camera, seen: DeckBox, light: Light = DEFAULT_LIGHT): void {
        this.light(light, seen);
        poseClawsIn(snapshot);
        for (const rods of this.rods()) rods.begin();
        const shown = this.shown;
        shown.clear();
        let barrels = 0;
        let leaves = 0;
        const ends: number[] = [];
        this.probe.group.visible = false;
        for (let s = 0; s < snapshot.shipCount; s++) {
            const ship = snapshot.ships[s]!;
            const design = ship.currentStructure;
            if (ship.probe === true) {
                // White all over as it flashes, or its bars would show dark through that.
                this.probeMaterial.emissive.setScalar(snapshot.jump === null ? 0 : jumpFlash(snapshot.jump));
                this.probe.place(ship.x - camera.x, ship.y - camera.y, snapshot.time, camera.scale);
                continue;
            }
            if (tooSmall(design.radius, camera.scale)) continue;
            const dx = ship.x - camera.x;
            const dy = ship.y - camera.y;
            const reach = design.radius * 1.5 + 10;
            if (dx + reach < seen.minX || dx - reach > seen.maxX || dy + reach < seen.minY || dy - reach > seen.maxY) continue;
            // Ships joined together share a body, and each is a model of its own.
            let slot = ship.body;
            while (shown.has(slot)) slot += NEXT_ON_BODY;
            shown.add(slot);
            const key = this.key;
            keyOf(ship, key);
            let kept = this.kept.get(slot);
            if (kept === undefined || !same(kept.key, key)) {
                if (kept === undefined) {
                    const model = new Mesh(undefined, this.material);
                    model.castShadow = true;
                    model.receiveShadow = true;
                    const group = new Group();
                    group.add(model);
                    this.ships.add(group);
                    kept = {
                        key: [],
                        group,
                        model,
                        worn: [],
                        marks: null,
                        marksKey: [],
                        unseen: 0,
                        lift: liftOf(ship),
                        liftAt: snapshot.time,
                    };
                    this.kept.set(slot, kept);
                }
                this.fill(kept, ship);
                copyKey(key, kept.key);
            }
            // Eased, so a craft leaving a hangar, lowered to its deck while inside, rises out of it rather than jumping.
            const want = liftOf(ship);
            const elapsed = snapshot.time - kept.liftAt;
            // Time gone back, as a rewind takes it: where it was then is not known, so where it should be.
            if (!(elapsed >= 0)) kept.lift = want;
            else {
                const step = elapsed * LIFT_RATE;
                kept.lift = Math.abs(want - kept.lift) <= step ? want : kept.lift + Math.sign(want - kept.lift) * step;
            }
            kept.liftAt = snapshot.time;
            const z = kept.lift;
            kept.group.position.set(dx, dy, z);
            leaves = this.poseLeaves(ship, dx, dy, z, leaves);
            this.poseArms(ship, dx, dy, z, camera.scale);
            kept.group.rotation.set(0, 0, ship.angle);
            kept.group.visible = true;
            kept.unseen = 0;
            const band = Math.round(Math.log2(camera.scale));
            marksKeyOf(ship, band, key);
            if (!same(kept.marksKey, key)) {
                copyKey(key, kept.marksKey);
                this.unmark(kept);
                const geometry = marks(ship, band);
                if (geometry !== null) {
                    kept.marks = new Mesh(geometry, this.markMaterial);
                    kept.marks.receiveShadow = true;
                    kept.marks.renderOrder = 3;
                    kept.group.add(kept.marks);
                }
            }
            // Barrels, turned each frame: on top of a turret's dome, along a hull mount's middle.
            for (let t = 0; t < design.turrets.length; t++) {
                const module = design.turrets[t]!.module;
                if (ship.drawn?.[module] === false) continue;
                // On the hull as it is drawn, risen as far as it has.
                const lift = barrelLift(ship, t) - liftOf(ship) + z;
                ends.length = 0;
                const width = barrelLines(ship, t, (x0, y0, x1, y1) =>
                    ends.push(x0 - camera.x, y0 - camera.y, x1 - camera.x, y1 - camera.y),
                );
                for (let k = 0; k < ends.length; k += 4) {
                    if (barrels >= this.barrelRoom) {
                        const old = this.barrels;
                        this.barrels = this.makeBarrels(this.barrelRoom * 2);
                        this.barrels.instanceMatrix.array.set(old.instanceMatrix.array);
                        this.scene.remove(old);
                        old.dispose();
                    }
                    const [x0, y0, x1, y1] = [ends[k]!, ends[k + 1]!, ends[k + 2]!, ends[k + 3]!];
                    this.along.set(x1 - x0, y1 - y0, 0);
                    const length = this.along.length();
                    if (length <= 0) continue;
                    this.quaternion.setFromUnitVectors(this.up, this.along.normalize());
                    this.at.set((x0 + x1) / 2, (y0 + y1) / 2, lift);
                    const w = Math.max(width, 0.05);
                    this.size.set(w, length, w);
                    this.barrels.setMatrixAt(barrels++, this.matrix.compose(this.at, this.quaternion, this.size));
                }
            }
        }
        this.companions.update(snapshot, camera, light, (x, y) => surfaceAt(snapshot, x, y));
        this.robots.update(snapshot, camera, light, (x, y) => surfaceAt(snapshot, x, y), moduleTop);
        for (const rods of this.rods()) rods.end();
        this.barrels.count = barrels;
        this.barrels.instanceMatrix.needsUpdate = true;
        this.leaves.count = leaves;
        this.leaves.instanceMatrix.needsUpdate = true;
        if (this.leaves.instanceColor !== null) this.leaves.instanceColor.needsUpdate = true;
        const live = this.live;
        live.clear();
        for (let s = 0; s < snapshot.shipCount; s++) live.add(snapshot.ships[s]!.body);
        for (const [slot, kept] of this.kept) {
            if (shown.has(slot)) continue;
            // Out of view: hidden, and let go once its ship is gone, or has been out of view a good while.
            kept.group.visible = false;
            if (live.has(slot % NEXT_ON_BODY) && ++kept.unseen < UNSEEN_KEPT) continue;
            this.empty(kept);
            this.unmark(kept);
            this.ships.remove(kept.group);
            this.kept.delete(slot);
        }
    }

    /** The battle's light as the sun, and the brightest dynamic lights, given in canvas pixels, as point lights. */
    private light(light: Light, seen: DeckBox): void {
        const slant = light.slant ?? 1;
        const toward = new Vector3(Math.cos(light.from) * slant, Math.sin(light.from) * slant, 1).normalize();
        this.sun.color = new Color(light.colour);
        // Lambert in three.js is divided by π, and a top facing up takes the light at a slant.
        this.sun.intensity = (Math.PI * (1 - light.ambient)) / toward.z;
        this.ambient.color = new Color(light.ambientColour ?? light.colour);
        this.ambient.intensity = Math.PI * light.ambient;
        // The shadows' map over what is in view, square on to the light.
        const cx = (seen.minX + seen.maxX) / 2;
        const cy = (seen.minY + seen.maxY) / 2;
        const reach = Math.hypot(seen.maxX - seen.minX, seen.maxY - seen.minY) / 2 + 20;
        this.sun.position
            .copy(toward)
            .multiplyScalar(reach * 2)
            .add(new Vector3(cx, cy, 0));
        this.sun.target.position.set(cx, cy, 0);
        this.sun.target.updateMatrixWorld();
        const shadow = this.sun.shadow.camera;
        shadow.left = -reach;
        shadow.right = reach;
        shadow.top = reach;
        shadow.bottom = -reach;
        shadow.near = 0.1;
        shadow.far = reach * 4;
        shadow.updateProjectionMatrix();
    }

    /** Light `material`, laid flat on the models, by what lights them. */
    lightFlat(material: Material): void {
        this.dynamic.light(material, true);
    }

    /** `lights`, canvas pixels on a canvas `widthPx` by `heightPx` at `scale`, lighting the models as Pixi's hulls are lit. */
    shed(lights: Lights, widthPx: number, heightPx: number, scale: number): void {
        this.dynamic.set(lights, widthPx, heightPx, scale);
    }

    /** Build `ship`'s model and its wear afresh into `kept`. */
    private fill(kept: Kept, ship: ShipView): void {
        this.empty(kept);
        const built = build(ship);
        kept.model.geometry = built.model;
        // Over the model's own faces: a livery, then wear over that.
        for (const { geometry, key, tile } of built.patterned) {
            const mesh = new Mesh(geometry, this.patternMaterial(key, tile));
            mesh.receiveShadow = true;
            mesh.renderOrder = 1;
            kept.group.add(mesh);
            kept.worn.push(mesh);
        }
        for (const [level, geometry] of built.worn) {
            const mesh = new Mesh(geometry, this.wearMaterial(level));
            mesh.receiveShadow = true;
            mesh.renderOrder = 2;
            kept.group.add(mesh);
            kept.worn.push(mesh);
        }
    }

    private unmark(kept: Kept): void {
        if (kept.marks === null) return;
        kept.marks.geometry.dispose();
        kept.group.remove(kept.marks);
        kept.marks = null;
    }

    private empty(kept: Kept): void {
        kept.model.geometry.dispose();
        for (const mesh of kept.worn) {
            mesh.geometry.dispose();
            kept.group.remove(mesh);
        }
        kept.worn.length = 0;
    }

    private readonly patternMaterials = new Map<string, MeshLambertMaterial>();

    /** A livery's tile, repeating, the right way up, lit as the hull is and laid just over it. */
    private patternMaterial(key: string, tile: HTMLCanvasElement | OffscreenCanvas): MeshLambertMaterial {
        let material = this.patternMaterials.get(key);
        if (material === undefined) {
            const map = new CanvasTexture(tile as HTMLCanvasElement);
            map.colorSpace = NoColorSpace;
            map.wrapS = RepeatWrapping;
            map.wrapT = RepeatWrapping;
            map.flipY = false;
            map.anisotropy = 4;
            material = this.dynamic.light(
                new MeshLambertMaterial({
                    map,
                    transparent: true,
                    depthWrite: false,
                    polygonOffset: true,
                    polygonOffsetFactor: -1,
                    polygonOffsetUnits: -4,
                }),
            );
            this.patternMaterials.set(key, material);
        }
        return material;
    }

    private readonly wearMaterials = new Map<number, MeshLambertMaterial>();

    /** The wear tile for `level`, repeating, lit as the hull is and laid just over it. */
    private wearMaterial(level: number): MeshLambertMaterial {
        let material = this.wearMaterials.get(level);
        if (material === undefined) {
            const tile = wearTile(level);
            let map: CanvasTexture | null = null;
            if (tile !== null) {
                map = new CanvasTexture(tile as HTMLCanvasElement);
                map.colorSpace = NoColorSpace;
                map.wrapS = RepeatWrapping;
                map.wrapT = RepeatWrapping;
                map.anisotropy = 4;
            }
            material = this.dynamic.light(
                new MeshLambertMaterial({
                    map,
                    transparent: true,
                    depthWrite: false,
                    polygonOffset: true,
                    polygonOffsetFactor: -1,
                    polygonOffsetUnits: -4,
                }),
            );
            this.wearMaterials.set(level, material);
        }
        return material;
    }

    dispose(): void {
        for (const kept of this.kept.values()) {
            this.empty(kept);
            this.unmark(kept);
        }
        this.markMaterial.dispose();
        this.kept.clear();
        for (const rods of this.rods()) rods.dispose();
        this.barrels.dispose();
        this.leaves.dispose();
        this.leafMaterial.dispose();
        this.unitLeaf.dispose();
        this.material.dispose();
        this.companions.dispose();
        this.robots.dispose();
        this.companionMaterial.dispose();
        this.unitBarrel.dispose();
        this.probe.dispose();
        this.probeMaterial.dispose();
        this.dynamic.dispose();
        this.barrelMaterial.dispose();
        for (const material of [...this.patternMaterials.values(), ...this.wearMaterials.values()]) {
            material.map?.dispose();
            material.dispose();
        }
        this.patternMaterials.clear();
        this.wearMaterials.clear();
    }
}

/** What a ship's model is built from, into `key`, which changes as it is damaged or built. */
export function keyOf(ship: ShipView, key: number[]): void {
    const design = ship.currentStructure;
    key.length = 0;
    key.push(designId(design), ship.team);
    for (let i = 0; i < design.modules.length; i++) {
        const integrity = ship.integrity?.[i] ?? 1;
        if (ship.drawn?.[i] === false) key.push(-1);
        else if (integrity <= 0) key.push(-2);
        else key.push(((ship.sides?.[i] ?? ship.team) + 2) * 100 + wearLevel(integrity));
    }
    // Each side's colours and livery, so a change to either is seen.
    for (let side = -1; side < SIDES_KEYED; side++) key.push(idOf(shipColours(side)), idOf(teamLivery(side)));
}

function copyKey(from: readonly number[], to: number[]): void {
    to.length = 0;
    for (const part of from) to.push(part);
}

/** Whether two keys are the same. */
function same(p: readonly number[], q: readonly number[]): boolean {
    if (p.length !== q.length) return false;
    for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return false;
    return true;
}

/** Sides whose colours a model's key follows; enough for any battle's. */
const SIDES_KEYED = 8;
const ids = new WeakMap<object, number>();
let nextId = 0;
function idOf(thing: object | undefined): number {
    if (thing === undefined) return -1;
    let id = ids.get(thing);
    if (id === undefined) ids.set(thing, (id = nextId++));
    return id;
}

const designIds = new WeakMap<ShipDesign, number>();
let nextDesign = 0;
function designId(design: ShipDesign): number {
    let id = designIds.get(design);
    if (id === undefined) designIds.set(design, (id = nextDesign++));
    return id;
}
