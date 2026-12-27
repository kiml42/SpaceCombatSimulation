import { ColorMatrixFilter, Container, type Filter, Graphics, GraphicsContext, Matrix, Texture } from "pixi.js";
import {
    bayDoor,
    bayDoorLeaves,
    isDomed,
    originOf,
    type Livery,
    type ModuleSpec,
    type ShipDesign,
    type ShipView,
    type Snapshot,
} from "../sim/index.js";
import { patternColour, patternTile, patternTransform, tileKey } from "./livery.js";
import {
    BEVEL_DARK,
    BEVEL_LIGHT,
    BEVEL_OF_RADIUS,
    BEVEL_STRIDE,
    bevelOutline,
    bevelQuad,
    drawnBevels,
    drawnMounts,
    MIN_BEVEL_LIT,
    MIN_BEVEL_PX,
    mountsOf,
    type Mounts,
} from "./bevels.js";
import { domeOutline, footprintOf, shapesOf } from "./blocks.js";
import { tooSmall } from "./icons.js";
import { engineLayout } from "./engineLayout.js";
import { lightSlope } from "./shading.js";
import type { Camera } from "./camera.js";
import {
    BARREL_SHADOW_M,
    DEFAULT_LIGHT,
    fighterHeight,
    KERNEL_RISE,
    LANDED_SHADOW_M,
    rockHeight,
    THICK_ROCK_RISE,
    shadowTint,
    THICK_SHADOW_M,
    type Light,
} from "./light.js";
import { barrelLines, MIN_BARREL_PX } from "./barrels.js";
import { armLines, hasArms, poseClawsIn } from "./clawPose.js";
import { fillAlpha, fillColour, isFighterModule, moduleFills, padMark, paintedSide, type Fill } from "./moduleFills.js";
import { legibleWidth } from "./strokes.js";
import { pushLitBevel } from "./bevelLighting.js";
import { MIN_SCAR_PX, scarShapes, scarWidth, type Bounds, type ScarShape } from "./scars.js";
import { SCAR_VIEW_STRIDE } from "../sim/index.js";
import { holeMarkWidth, leakHoleShapes, scratchShows } from "./leakHoles.js";
import { SOOT, SOOT_ALPHA, wearLevel, wearSeed, wearShows, wearTile, wearTransform } from "./wear.js";
import { shipColours, teamLivery, type Palette } from "./teams.js";

/**
 * The capital ships' module fills, drawn by Pixi under the Canvas2D view, lit
 * and shadowed as the battle's light falls. Each module's fills are
 * triangulated once into a `GraphicsContext`, shared by every module of that
 * spec in those colours, so a frame only places them.
 *
 * Lighting takes a module as one of two depths, thin (the hull) or thick
 * (the weapons layer), and a fighter as higher still. In order: the thin
 * fills; the thick modules' and the fighters' shadows, on thin hull only, as
 * a fighter flies at a thick module's height and so never over one; and the
 * thick fills. A turret's block is thin and its dome
 * casts a thick module's shadow. Asteroids stand higher than any ship,
 * thin rock, thick rock and kernel each a step above the last. Fighters themselves stay with
 * Canvas2D, drawn above robots and the details of the decks they sit on,
 * which a layer underneath cannot be; a shadow needs only their outline.
 */
export class HullLayer {
    /** Holds the fills in metres from the camera, y up: the world container's frame. */
    readonly container = new Container();
    readonly thin = new Pool();
    readonly thick = new Pool();
    /** Hangars' door leaves, which stand as their hangars do and swing as they open: filled and lit as thick hull. */
    readonly doors = new Pool();
    /** An asteroid's thin rock, standing higher than any ship. */
    readonly rock = new Pool();
    /** An asteroid's thick rock, a step higher. */
    readonly thickRock = new Pool();
    /** An asteroid's kernel, higher still. */
    readonly kernel = new Pool();
    /** Thick modules' shadows, on thin hull. */
    readonly thickShadows: BlockShadows;
    /** Rock's shadows, on ships' hulls. */
    readonly rockShadows: BlockShadows;
    /** Thick rock's shadows, on thin rock. */
    readonly thickRockShadows: BlockShadows;
    /** Kernels' shadows, on rock. */
    readonly kernelShadows: BlockShadows;
    readonly fighterShadows = new Pool();
    /** The fighters' barrels' shadows, cast from their height with the rest of them, and how many were cast in the last frame. */
    readonly fighterBarrels = new Graphics();
    fighterBarrelCount = 0;
    /**
     * What hangs over the thin hull, under the thick modules, as leaking
     * vapour does: drawn in canvas pixels, so placed back out of the world's
     * frame each frame.
     */
    readonly deck = new Container();
    /**
     * Every module's fill again, untinted, for the dynamic lights to light
     * through the filters `litBy` sets: filled only while there are some. The
     * thin hull and rock in one, lit as the deck is; the thick modules in the
     * other, lit as their tops a thick module's height above it are.
     */
    readonly lit = new Pool();
    readonly litThick = new Pool();
    readonly litDoors = new Pool();
    /**
     * The lit fills with the bevels over them, sharing their geometry, so the
     * light added to a bevel turned from the battle's light is dimmer and to
     * one turned to it brighter, as the hull under it is: the deck's and the
     * thick modules', each what its filter is on.
     */
    readonly litLayer = new Container();
    private readonly litDeck = new Container();
    private readonly litTop = new Container();
    /**
     * Every bevel again, for the dynamic lights to light from the side it faces
     * (`render/litBevels.ts`), as `render/bevelLighting.ts` lays them out: the
     * thin hull's and the thick modules'. Filled only while lit.
     */
    readonly litBevelsThin: number[] = [];
    readonly litBevelsThick: number[] = [];
    /** The bevels along the thin hull's outside edges, and the thick modules'. */
    readonly thinBevels = new Graphics();
    readonly thickBevels = new Graphics();
    /** Each ship's scars over its thin hull, and over its thick modules. */
    readonly thinScars = new Pool();
    readonly thickScars = new Pool();
    /** Each ship's leaks' holes, and the scratches round them, on the same depths. */
    readonly thinHoles = new Pool();
    readonly thickHoles = new Pool();
    /** Where a thick module's shadow may fall: the thin hull. */
    readonly thinHull = new Pool();
    /** Where a fighter's shadow may fall: the thin hull, as a thick module's does. */
    readonly hull = new Pool();
    /** Where rock's shadow may fall: any ship's hull. */
    readonly hullUnderRock = new Pool();
    /** Where thick rock's shadow may fall: thin rock. */
    readonly thinRock = new Pool();
    /** Where a kernel's shadow may fall: rock. */
    readonly rockUnderKernel = new Pool();
    private readonly fighterShade: Shade;
    private light: Light | null = null;
    /** Scratch for a bevel's corners. */
    private readonly quad: number[] = [];
    private readonly barrelEnds: number[] = [];

    /**
     * `shade` makes what a shadow layer is darkened through, all at once so
     * that where shadows overlap is no darker; a test, without a browser to
     * build one in, passes a stand-in.
     */
    constructor(shade: () => Shade = multiplyShade) {
        this.thickShadows = new BlockShadows(shade(), this.thinHull.container);
        this.rockShadows = new BlockShadows(shade(), this.hullUnderRock.container);
        this.thickRockShadows = new BlockShadows(shade(), this.thinRock.container);
        this.kernelShadows = new BlockShadows(shade(), this.rockUnderKernel.container);
        this.fighterShade = shade();
        // This copy carries the sun's highlights too, which a shadow has none of; the dynamic lights' own
        // light on a bevel is `litBevelsThin`'s.
        const litBevels = new Graphics(this.thinBevels.context);
        const litShaded = this.thickShadows.outline();
        litBevels.setMask({ mask: litShaded, inverse: true });
        this.litDeck.addChild(this.lit.container, litShaded, litBevels);
        this.litTop.addChild(this.litThick.container, this.litDoors.container, new Graphics(this.thickBevels.context));
        this.litLayer.addChild(this.litDeck, this.litTop);
        this.litLayer.visible = false;
        this.fighterShadows.container.addChild(this.fighterBarrels);
        this.fighterShadows.container.mask = this.hull.container;
        this.fighterShadows.container.filters = [this.fighterShade.filter];
        // Only the ambient light reaches into a shadow, so a bevel there is neither lit nor dark.
        const shaded = this.thickShadows.outline();
        this.thinBevels.setMask({ mask: shaded, inverse: true });
        // Lowest first: each depth's shadows fall on what is drawn before them.
        this.container.addChild(
            this.thin.container,
            shaded,
            this.thinBevels,
            this.thinScars.container,
            this.thinHoles.container,
            this.thickShadows.layer,
            this.fighterShadows.container,
            this.deck,
            this.thick.container,
            this.doors.container,
            this.thickBevels,
            this.thickScars.container,
            this.thickHoles.container,
            this.rockShadows.layer,
            this.rock.container,
            this.thickRockShadows.layer,
            this.thickRock.container,
            this.kernelShadows.layer,
            this.kernel.container,
            this.litLayer,
            this.thinHull.container,
            this.hull.container,
            this.hullUnderRock.container,
            this.thinRock.container,
            this.rockUnderKernel.container,
        );
    }

    update(snapshot: Snapshot, camera: Camera, widthPx: number, heightPx: number, light: Light = DEFAULT_LIGHT): void {
        this.see(light);
        poseClawsIn(snapshot);
        // The inverse of the world's own placing, metres up from the middle of the canvas.
        this.deck.position.set(-widthPx / 2 / camera.scale, heightPx / 2 / camera.scale);
        this.deck.scale.set(1 / camera.scale, -1 / camera.scale);
        const halfW = widthPx / 2 / camera.scale;
        const halfH = heightPx / 2 / camera.scale;
        // Away from the light, so a shadow falls on the side it is not lit from.
        const slant = light.slant ?? 1;
        const awayX = -Math.cos(light.from) * slant;
        const awayY = -Math.sin(light.from) * slant;
        for (const pool of this.pools()) pool.begin();
        this.litBevelsThin.length = 0;
        this.litBevelsThick.length = 0;
        this.fighterBarrels.clear();
        this.fighterBarrelCount = 0;
        for (const shadows of this.blockShadows()) shadows.clear();
        this.thinBevels.clear();
        this.thickBevels.clear();
        this.bevelled = 0;
        const { across } = lightSlope(light);
        const towardX = Math.cos(light.from) * across;
        const towardY = Math.sin(light.from) * across;
        for (let s = 0; s < snapshot.shipCount; s++) {
            const ship = snapshot.ships[s]!;
            const design = ship.currentStructure;
            if (ship.probe === true || tooSmall(design.radius, camera.scale)) continue;
            const dx = ship.x - camera.x;
            const dy = ship.y - camera.y;
            const rock = rockHeight(design.radius);
            const reach = design.radius + rock * KERNEL_RISE;
            if (Math.abs(dx) - reach > halfW || Math.abs(dy) - reach > halfH) continue;
            const sc = Math.cos(ship.angle);
            const ss = Math.sin(ship.angle);
            const worn = wearShows(design.radius, camera.scale);
            // A ghost is faint and casts nothing: it is not there.
            const ghost = ship.ghost ?? 1;
            const there = ghost >= 1;
            for (let i = 0; i < design.modules.length; i++) {
                if (ship.drawn?.[i] === false) continue;
                const m = design.modules[i]!;
                const x = dx + m.x * sc - m.y * ss;
                const y = dy + m.x * ss + m.y * sc;
                const angle = ship.angle + m.angle;
                const mounts = drawnMounts(design, i);
                const outline = outlineFor(m.spec, mounts);
                if (isFighterModule(design, i)) {
                    // A fighter of its own is flying, unless parked on a pad; one that is part of its carrier is on one.
                    const height = design.fighter ? fighterHeight(ship.riding, ship.lowered) : LANDED_SHADOW_M;
                    if (there) place(this.fighterShadows.next(outline), x + awayX * height, y + awayY * height, angle);
                    continue;
                }
                // A piece hooked on from another ship keeps that ship's colours.
                const fill = contextFor(design, i, paintedSide(ship, i), ship.integrity?.[i] ?? 1, worn ? wearSeed(ship) : null);
                const kind = m.spec.kind;
                // A turret's block is hull; its dome stands on it, drawn with the turrets.
                const domed = isDomed(kind);
                const depth =
                    kind === "kernel"
                        ? this.kernel
                        : kind === "rock"
                          ? m.weaponsLayer
                              ? this.thickRock
                              : this.rock
                          : m.weaponsLayer && !domed
                            ? this.thick
                            : this.thin;
                const alpha = fillAlpha(ship, i) * ghost;
                place(depth.next(fill), x, y, angle).alpha = alpha;
                if (this.lighting) place((depth === this.thick ? this.litThick : this.lit).next(fill), x, y, angle).alpha = alpha;
                // A hangar's door leaves as they stand, filled and lit as the rest of it is.
                if (kind === "fighterBay") {
                    const leaves = bayDoorLeaves(m.spec, ship.bayDoor?.[i] ?? 0, DOOR_LEAVES);
                    const leaf = leafContext(m.spec, fillColour(m.spec, shipColours(paintedSide(ship, i))), leaves[16]!);
                    const ca = Math.cos(angle);
                    const sa = Math.sin(angle);
                    for (let k = 0; k < 4; k++) {
                        const lx = leaves[k * 4]!;
                        const ly = leaves[k * 4 + 1]!;
                        const at = angle + Math.atan2(leaves[k * 4 + 3]!, leaves[k * 4 + 2]!);
                        const px = x + lx * ca - ly * sa;
                        const py = y + lx * sa + ly * ca;
                        place(this.doors.next(leaf), px, py, at).alpha = alpha;
                        if (this.lighting) place(this.litDoors.next(leaf), px, py, at).alpha = alpha;
                    }
                }
                if (!there) continue;
                if (depth === this.thin || depth === this.thick) {
                    // As wide on every module of a ship, by the size it was built: a piece keeps its ship's.
                    const origin = originOf(design, i);
                    const bevel = BEVEL_OF_RADIUS * origin.design.radius;
                    if (bevel * camera.scale >= MIN_BEVEL_PX && this.lighting) {
                        this.litBevel(
                            depth === this.thin ? this.litBevelsThin : this.litBevelsThick,
                            drawnBevels(design, i),
                            x,
                            y,
                            angle,
                            bevel,
                            albedoOf(fillColour(m.spec, shipColours(paintedSide(ship, i)))),
                        );
                    }
                    if (bevel * camera.scale >= MIN_BEVEL_PX) {
                        this.bevel(
                            depth === this.thin ? this.thinBevels : this.thickBevels,
                            drawnBevels(design, i),
                            x,
                            y,
                            angle,
                            bevel,
                            towardX,
                            towardY,
                            alpha,
                        );
                    }
                }
                if (depth === this.thin) {
                    place(this.thinHull.next(outline), x, y, angle);
                    place(this.hull.next(outline), x, y, angle);
                }
                if (depth === this.thin || depth === this.thick) place(this.hullUnderRock.next(outline), x, y, angle);
                if (depth === this.rock) place(this.thinRock.next(outline), x, y, angle);
                if (depth === this.rock || depth === this.thickRock) place(this.rockUnderKernel.next(outline), x, y, angle);
                // A module standing above what is below it is a block, so its shadow
                // runs from its foot out to where its top's shadow falls, as long as
                // it stands above what the shadow falls on.
                const cast = (on: BlockShadows, length: number): void =>
                    on.cast(m.spec, x, y, angle, awayX * length, awayY * length, footprintOf(m.spec, mounts));
                if (depth === this.thick) cast(this.thickShadows, THICK_SHADOW_M);
                // A dome as a short cylinder as high as a thick module: its rounded top
                // is left for when mounts are shaded as rounded.
                else if (domed)
                    this.thickShadows.cast(m.spec, x, y, angle, awayX * THICK_SHADOW_M, awayY * THICK_SHADOW_M, [domeOutline(m.spec)]);
                // Thin rock is at the deck, so casts nothing; thick rock stands as high above either.
                else if (depth === this.thickRock) {
                    cast(this.rockShadows, rock * (THICK_ROCK_RISE - 1));
                    cast(this.thickRockShadows, rock * (THICK_ROCK_RISE - 1));
                }
                // On thick rock; thin rock under a kernel takes the same, a little short.
                else if (depth === this.kernel) cast(this.kernelShadows, rock * (KERNEL_RISE - THICK_ROCK_RISE));
            }
            if (!there) continue;
            this.armShadows(ship, awayX, awayY, camera);
            if ((ship.scars?.length ?? 0) > 0) {
                const scars = scarsOf(ship, camera.scale);
                if (scars.thin !== null) place(this.thinScars.next(scars.thin), dx, dy, ship.angle);
                if (scars.thick !== null) place(this.thickScars.next(scars.thick), dx, dy, ship.angle);
            }
            if ((ship.leakX?.length ?? 0) > 0) {
                const holes = holesOf(ship, camera.scale);
                if (holes.thin !== null) place(this.thinHoles.next(holes.thin), dx, dy, ship.angle);
                if (holes.thick !== null) place(this.thickHoles.next(holes.thick), dx, dy, ship.angle);
            }
            // A capital ship's turrets' barrels, standing on their domes as high as a
            // thick module, as the thick modules' shadows are on the thin hull. A
            // hull mount's are at the deck, with nothing lower to fall on.
            const bx = awayX * BARREL_SHADOW_M - camera.x;
            const by = awayY * BARREL_SHADOW_M - camera.y;
            for (let t = 0; t < design.turrets.length; t++) {
                const module = design.turrets[t]!.module;
                if (ship.drawn?.[module] === false || isFighterModule(design, module)) continue;
                if (!isDomed(design.modules[module]!.spec.kind)) continue;
                const ends = this.barrelEnds;
                ends.length = 0;
                const width = barrelLines(ship, t, (x0, y0, x1, y1) => ends.push(x0 + bx, y0 + by, x1 + bx, y1 + by));
                this.thickShadows.lines(ends, legibleWidth(width, MIN_BARREL_PX, camera.scale));
            }
            // A fighter's, hull mounts' as well, as high as the fighter, as the rest of its shadow is.
            const height = design.fighter ? fighterHeight(ship.riding, ship.lowered) : LANDED_SHADOW_M;
            const fx = awayX * height - camera.x;
            const fy = awayY * height - camera.y;
            for (let t = 0; t < design.turrets.length; t++) {
                const module = design.turrets[t]!.module;
                if (ship.drawn?.[module] === false || !isFighterModule(design, module)) continue;
                const ends = this.barrelEnds;
                ends.length = 0;
                const width = barrelLines(ship, t, (x0, y0, x1, y1) => ends.push(x0 + fx, y0 + fy, x1 + fx, y1 + fy));
                for (let k = 0; k < ends.length; k += 4) {
                    this.fighterBarrels.moveTo(ends[k]!, ends[k + 1]!).lineTo(ends[k + 2]!, ends[k + 3]!);
                    this.fighterBarrelCount++;
                }
                if (ends.length > 0)
                    this.fighterBarrels.stroke({ width: legibleWidth(width, MIN_BARREL_PX, camera.scale), color: 0x000000 });
            }
        }
        for (const pool of this.pools()) pool.end();
    }

    /** The shadows of `ship`'s claws' arms: a fighter's, and those as high as a thick module, as nothing is lower than the rest. */
    private armShadows(ship: ShipView, awayX: number, awayY: number, camera: Camera): void {
        const design = ship.currentStructure;
        for (let i = 0; i < design.modules.length; i++) {
            const m = design.modules[i]!;
            if (m.spec.kind !== "claw" || ship.drawn?.[i] === false || !hasArms(ship, i, camera.scale)) continue;
            const fighter = isFighterModule(design, i);
            if (!fighter && !m.weaponsLayer) continue;
            const height = !fighter ? THICK_SHADOW_M : design.fighter ? fighterHeight(ship.riding, ship.lowered) : LANDED_SHADOW_M;
            const ox = awayX * height - camera.x;
            const oy = awayY * height - camera.y;
            const ends = this.barrelEnds;
            ends.length = 0;
            const width = armLines(ship, i, (x0, y0, x1, y1) => ends.push(x0 + ox, y0 + oy, x1 + ox, y1 + oy));
            if (!fighter) {
                this.thickShadows.lines(ends, width);
                continue;
            }
            for (let k = 0; k < ends.length; k += 4) {
                this.fighterBarrels.moveTo(ends[k]!, ends[k + 1]!).lineTo(ends[k + 2]!, ends[k + 3]!);
                this.fighterBarrelCount++;
            }
            if (ends.length > 0) this.fighterBarrels.stroke({ width, color: 0x000000 });
        }
    }

    private lighting = false;

    /**
     * Light the hull by the dynamic lights, the deck and rock through `deck`
     * and the thick modules through `thick`, or not at all, as where there is
     * no WebGL to run them.
     */
    litBy(deck: Filter | null, thick: Filter | null = deck): void {
        this.lighting = deck !== null;
        this.litDeck.filters = deck === null ? [] : [deck];
        this.litTop.filters = thick === null ? [] : [thick];
        this.litLayer.visible = this.lighting;
    }

    /** Bevels drawn in the last frame. */
    bevelled = 0;

    /**
     * A module's bevelled `edges`, each a strip `width` wide inside it, lighter
     * as it faces `toward` the light and darker as it faces away.
     */
    private bevel(
        into: Graphics,
        edges: readonly number[],
        x: number,
        y: number,
        angle: number,
        width: number,
        towardX: number,
        towardY: number,
        alpha: number,
    ): void {
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        for (let k = 0; k < edges.length; k += BEVEL_STRIDE) {
            const nx = edges[k + 4]! * c - edges[k + 5]! * s;
            const ny = edges[k + 4]! * s + edges[k + 5]! * c;
            const lit = nx * towardX + ny * towardY;
            if (Math.abs(lit) < MIN_BEVEL_LIT) continue;
            // Its own array: Pixi keeps the one it is given until it draws.
            const quad: number[] = [];
            bevelQuad(edges, k, width, quad);
            for (let v = 0; v < 8; v += 2) {
                const qx = quad[v]!;
                const qy = quad[v + 1]!;
                quad[v] = x + qx * c - qy * s;
                quad[v + 1] = y + qx * s + qy * c;
            }
            into.poly(quad).fill({
                color: lit > 0 ? 0xffffff : 0x000000,
                alpha: alpha * Math.abs(lit) * (lit > 0 ? BEVEL_LIGHT : BEVEL_DARK),
            });
            this.bevelled++;
        }
    }

    /** Each of `edges`' bevels, all round, into `out` for the dynamic lights, facing as it does in the hull layer's frame. */
    private litBevel(
        out: number[],
        edges: readonly number[],
        x: number,
        y: number,
        angle: number,
        width: number,
        colour: readonly number[],
    ): void {
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const quad = this.quad;
        for (let k = 0; k < edges.length; k += BEVEL_STRIDE) {
            bevelQuad(edges, k, width, quad);
            for (let v = 0; v < 8; v += 2) {
                const qx = quad[v]!;
                const qy = quad[v + 1]!;
                quad[v] = x + qx * c - qy * s;
                quad[v + 1] = y + qx * s + qy * c;
            }
            pushLitBevel(out, quad, edges[k + 4]! * c - edges[k + 5]! * s, edges[k + 4]! * s + edges[k + 5]! * c, colour);
        }
    }

    /** What is lit is tinted the light's colour; what is in shadow keeps only its ambient share. */
    private see(light: Light): void {
        if (this.light === light) return;
        this.light = light;
        for (const lit of [this.thin, this.thick, this.doors, this.rock, this.thickRock, this.kernel]) lit.container.tint = light.colour;
        // A bevel's highlight is the light's colour too.
        this.thinBevels.tint = light.colour;
        this.thickBevels.tint = light.colour;
        const [r, g, b] = shadowTint(light);
        for (const shadows of this.blockShadows()) shadows.shade.tint(r, g, b);
        this.fighterShade.tint(r, g, b);
    }

    private blockShadows(): BlockShadows[] {
        return [this.thickShadows, this.rockShadows, this.thickRockShadows, this.kernelShadows];
    }

    private pools(): Pool[] {
        return [
            this.thin,
            this.thick,
            this.doors,
            this.thinScars,
            this.thickScars,
            this.thinHoles,
            this.thickHoles,
            this.rock,
            this.thickRock,
            this.kernel,
            this.fighterShadows,
            this.lit,
            this.litThick,
            this.litDoors,
            this.thinHull,
            this.hull,
            this.hullUnderRock,
            this.thinRock,
            this.rockUnderKernel,
        ];
    }
}

/**
 * The shadows of blocks standing above what they fall on, made afresh each
 * frame, since each falls a different way across its block as its ship turns:
 * for each of a block's shapes, the hull round it and it moved away from the
 * light. Masked to what is low enough to take them, and darkened all at once.
 */
export class BlockShadows {
    readonly layer = new Container();
    private readonly graphics = new Graphics();
    /** What was drawn in the last frame, each shadow's corners in metres from the camera. */
    readonly shapes: number[][] = [];

    constructor(
        readonly shade: Shade,
        under: Container,
    ) {
        this.layer.addChild(this.graphics);
        this.layer.mask = under;
        this.layer.filters = [shade.filter];
    }

    /** The same shapes, drawn by another Graphics, as a mask. */
    outline(): Graphics {
        return new Graphics(this.graphics.context);
    }

    clear(): void {
        this.graphics.clear();
        this.shapes.length = 0;
        this.strokes = 0;
    }

    /** How many lines were drawn in the last frame. */
    strokes = 0;

    /** Lines `width` wide, each four numbers in `ends`, as the shadows of things standing clear of the hull. */
    lines(ends: readonly number[], width: number): void {
        for (let k = 0; k < ends.length; k += 4) {
            this.graphics.moveTo(ends[k]!, ends[k + 1]!).lineTo(ends[k + 2]!, ends[k + 3]!);
            this.strokes++;
        }
        if (ends.length > 0) this.graphics.stroke({ width, color: 0x000000 });
    }

    cast(
        spec: ModuleSpec,
        x: number,
        y: number,
        angle: number,
        dx: number,
        dy: number,
        footprint: readonly (readonly number[])[] = shapesOf(spec),
    ): void {
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        for (const corners of footprint) {
            const placed: number[] = [];
            for (let k = 0; k < corners.length; k += 2) {
                placed.push(x + corners[k]! * c - corners[k + 1]! * s, y + corners[k]! * s + corners[k + 1]! * c);
            }
            const shadow = blockShadow(placed, dx, dy);
            this.graphics.poly(shadow, true).fill(0x000000);
            this.shapes.push(shadow);
        }
    }
}

/**
 * What a shadow layer is seen through: its shapes, drawn black, multiply what
 * is under them by `tint`, the ambient light over the sun's
 * (`render/light.ts`, `shadowTint`).
 */
export interface Shade {
    readonly filter: Filter;
    tint(r: number, g: number, b: number): void;
}

function multiplyShade(): Shade {
    const filter = new ColorMatrixFilter();
    filter.blendMode = "multiply";
    return {
        filter,
        tint: (r, g, b) => {
            // Every pixel the tint, keeping its own alpha, so a shape's edge blends as it is covered.
            filter.matrix = [0, 0, 0, 0, r, 0, 0, 0, 0, g, 0, 0, 0, 0, b, 0, 0, 0, 1, 0];
        },
    };
}

/** Graphics kept from frame to frame, placed afresh each one. */
export class Pool {
    readonly container = new Container();
    private readonly items: Graphics[] = [];
    private used = 0;

    begin(): void {
        this.used = 0;
    }

    next(context: GraphicsContext): Graphics {
        let g = this.items[this.used];
        if (g === undefined) {
            g = new Graphics();
            this.items.push(g);
            this.container.addChild(g);
        }
        this.used++;
        g.context = context;
        g.alpha = 1;
        g.visible = true;
        return g;
    }

    end(): void {
        for (let k = this.used; k < this.items.length; k++) this.items[k]!.visible = false;
    }

    /** How many were placed in the last frame. */
    get count(): number {
        return this.used;
    }

    /** What was placed in the last frame. */
    shown(): Graphics[] {
        return this.items.slice(0, this.used);
    }
}

function place(g: Graphics, x: number, y: number, angle: number): Graphics {
    g.position.set(x, y);
    g.rotation = angle;
    return g;
}

const DOOR_LEAVES = new Float64Array(17);
const leaves = new WeakMap<ModuleSpec, Map<string, GraphicsContext>>();

/** One of hangar `spec`'s door leaves, `length` long and its door thick, centred on its middle along +x, in `colour`. */
function leafContext(spec: ModuleSpec, colour: string, length: number): GraphicsContext {
    let bySpec = leaves.get(spec);
    if (bySpec === undefined) {
        bySpec = new Map();
        leaves.set(spec, bySpec);
    }
    let context = bySpec.get(colour);
    if (context === undefined) {
        const thick = bayDoor(spec);
        context = new GraphicsContext().rect(-length / 2, -thick / 2, length, thick).fill(colour);
        bySpec.set(colour, context);
    }
    return context;
}

const contexts = new WeakMap<ModuleSpec, Map<string, GraphicsContext>>();
const outlines = new WeakMap<ModuleSpec, Map<string, GraphicsContext>>();
const fills: Fill[] = [];

/**
 * Module `i`'s fills on side `side`, built the first time they are asked for:
 * shared by every module of its spec, unless its side's livery has a pattern
 * or it is worn, either of which falls on each module of a design differently.
 * `seed` is the ship's (`wearSeed`), null where wear would not show at this
 * zoom; a destroyed module's soot shows at any.
 */
function contextFor(design: ShipDesign, i: number, side: number, integrity: number, seed: number | null): GraphicsContext {
    const m = design.modules[i]!;
    const spec = m.spec;
    const ground = spec.kind === "rock" || spec.kind === "kernel";
    const livery = ground ? undefined : teamLivery(side);
    const level = ground || seed === null ? 0 : wearLevel(integrity);
    const burnt = !ground && integrity <= 0;
    if (level > 0 || burnt) return wornContext(design, i, side, integrity, livery, level, burnt, seed ?? 0);
    if (livery !== undefined && livery.pattern !== "none") return patternedContext(design, i, side, integrity, livery);
    return plainContext(spec, side, integrity, drawnMounts(design, i));
}

/** Module fills for `spec` on side `side`, in its colours alone. */
function plainContext(spec: ModuleSpec, side: number, integrity: number, mounts: Mounts): GraphicsContext {
    const colours = shipColours(side);
    const colour = fillColour(spec, colours);
    // What else moduleFills reads: the side's palette, and whether it is destroyed.
    const key = `${colour}|${colours.hull}${colours.trim}${colours.pivot}|${integrity <= 0}|${mounts.key}`;
    let bySpec = contexts.get(spec);
    if (bySpec === undefined) {
        bySpec = new Map();
        contexts.set(spec, bySpec);
    }
    let context = bySpec.get(key);
    if (context === undefined) {
        context = new GraphicsContext();
        moduleFills(spec, colour, colours, integrity, fills, mounts.polygons);
        for (const fill of fills) context.poly(fill.points).fill(fill.colour);
        markPad(context, spec, colours);
        bySpec.set(key, context);
    }
    return context;
}

function markPad(context: GraphicsContext, spec: ModuleSpec, colours: Palette): void {
    if (spec.kind !== "pad") return;
    const mark = padMark(spec);
    context.rect(mark.x, mark.y, mark.width, mark.height).stroke({ width: mark.line, color: colours.highlight ?? colours.trim });
}

/** By the design each module was built in, then its module there and what it is painted with. */
const patterned = new WeakMap<ShipDesign, Map<string, GraphicsContext>>();
const patternTextures = new Map<string, Texture>();

/**
 * Module `i`'s fills with its side's pattern over those in its hull colour,
 * laid in the frame of the design it was built in (`patternTransform`).
 */
function patternedContext(design: ShipDesign, i: number, side: number, integrity: number, livery: Livery): GraphicsContext {
    const m = design.modules[i]!;
    const colours = shipColours(side);
    const colour = fillColour(m.spec, colours);
    const origin = originOf(design, i);
    const key =
        `${origin.module}|${colour}|${colours.hull}${colours.trim}${colours.pivot}${colours.highlight}|${integrity <= 0}|` +
        `${tileKey(livery, "")}|${livery.width}|${livery.spacing}|${livery.offset}|${livery.along}|${livery.angle}`;
    let byDesign = patterned.get(origin.design);
    if (byDesign === undefined) {
        byDesign = new Map();
        patterned.set(origin.design, byDesign);
    }
    let context = byDesign.get(key);
    if (context === undefined) {
        context = new GraphicsContext();
        moduleFills(m.spec, colour, colours, integrity, fills, mountsOf(origin.design, origin.module).polygons);
        const t = patternTransform(livery, design, i);
        const matrix = new Matrix(t.a, t.b, t.c, t.d, t.e, t.f);
        for (const fill of fills) {
            context.poly(fill.points).fill(fill.colour);
            const over = patternColour(m.spec.kind, fill.colour, colours);
            const texture = over === null ? null : tileTexture(livery, over);
            if (texture !== null) context.poly(fill.points).fill({ texture, matrix, textureSpace: "global" });
        }
        markPad(context, m.spec, colours);
        byDesign.set(key, context);
    }
    return context;
}

interface ShipScars {
    readonly design: ShipDesign;
    readonly version: number;
    readonly band: number;
    readonly thin: GraphicsContext | null;
    readonly thick: GraphicsContext | null;
}

/** Each body's scars as last built, rebuilt when they, its design or the zoom's band change. */
const scarContexts = new Map<number, ShipScars>();
const scarShapesScratch: ScarShape[] = [];

/** A ship's scars in its own frame, split by the depth of the module each is on. */
function scarsOf(ship: Snapshot["ships"][number], scale: number): ShipScars {
    const design = ship.currentStructure;
    const version = ship.scarsVersion ?? 0;
    // Halving or doubling the zoom changes which scars are too small to draw.
    const band = Math.round(Math.log2(scale));
    const kept = scarContexts.get(ship.body);
    if (kept !== undefined && kept.design === design && kept.version === version && kept.band === band) return kept;
    const scars = ship.scars ?? [];
    let thin: GraphicsContext | null = null;
    let thick: GraphicsContext | null = null;
    const least = MIN_SCAR_PX / 2 ** band;
    for (let k = 0; k + SCAR_VIEW_STRIDE <= scars.length; k += SCAR_VIEW_STRIDE) {
        const i = scars[k]!;
        const m = design.modules[i];
        if (m === undefined || m.spec.kind === "rock" || m.spec.kind === "kernel" || isFighterModule(design, i)) continue;
        if (scarWidth(scars, k, m.spec) < least) continue;
        const into = m.weaponsLayer && !isDomed(m.spec.kind) ? (thick ??= new GraphicsContext()) : (thin ??= new GraphicsContext());
        // One landed off what it is held to — on a bell — would be squashed against its edge.
        const box = boundsOf(m.spec);
        const cx = (scars[k + 3]! + scars[k + 5]!) / 2;
        const cy = (scars[k + 4]! + scars[k + 6]!) / 2;
        if (cx < box.x0 || cx > box.x1 || cy < box.y0 || cy > box.y1) continue;
        scarShapesScratch.length = 0;
        scarShapes(scars, k, m.spec, box, scarShapesScratch);
        const c = Math.cos(m.angle);
        const s = Math.sin(m.angle);
        for (const shape of scarShapesScratch) {
            const p = shape.points;
            for (let v = 0; v < p.length; v += 2) {
                const x = p[v]!;
                const y = p[v + 1]!;
                p[v] = m.x + x * c - y * s;
                p[v + 1] = m.y + x * s + y * c;
            }
            into.poly(p).fill({ color: shape.colour, alpha: shape.alpha });
        }
    }
    kept?.thin?.destroy();
    kept?.thick?.destroy();
    const made = { design, version, band, thin, thick };
    scarContexts.set(ship.body, made);
    return made;
}

interface ShipHoles {
    readonly design: ShipDesign;
    /** What they were built from: each hole's place, width and scratches, and the zoom's band. */
    readonly key: string;
    readonly thin: GraphicsContext | null;
    readonly thick: GraphicsContext | null;
}

/** Each body's leak holes as last built, rebuilt when one narrows, fades, comes or goes. */
const holeContexts = new Map<number, ShipHoles>();
const holeKey: number[] = [];

/** A ship's leaks' holes in its own frame, split by the depth of the module each is in, as its scars are. */
function holesOf(ship: Snapshot["ships"][number], scale: number): ShipHoles {
    const design = ship.currentStructure;
    const band = Math.round(Math.log2(scale));
    const xs = ship.leakX!;
    const modules = ship.leakModule;
    holeKey.length = 0;
    holeKey.push(band);
    for (let k = 0; k < xs.length; k++) {
        holeKey.push(
            modules?.[k] ?? -1,
            Math.round(xs[k]! * 1000),
            Math.round(ship.leakY![k]! * 1000),
            Math.round(ship.leakWidth![k]! * 1000),
            Math.round(scratchShows(ship, k) * 32),
        );
    }
    const key = holeKey.join();
    const kept = holeContexts.get(ship.body);
    if (kept !== undefined && kept.design === design && kept.key === key) return kept;
    let thin: GraphicsContext | null = null;
    let thick: GraphicsContext | null = null;
    const least = MIN_SCAR_PX / 2 ** band;
    for (let k = 0; modules !== undefined && k < xs.length; k++) {
        const i = modules[k]!;
        const m = design.modules[i];
        if (m === undefined || m.spec.kind === "rock" || m.spec.kind === "kernel" || isFighterModule(design, i)) continue;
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
        scarShapesScratch.length = 0;
        leakHoleShapes(
            bx * c + by * s,
            -bx * s + by * c,
            dx * c + dy * s,
            -dx * s + dy * c,
            opened,
            width,
            shows,
            boundsOf(m.spec),
            scarShapesScratch,
        );
        if (scarShapesScratch.length === 0) continue;
        const into = m.weaponsLayer && !isDomed(m.spec.kind) ? (thick ??= new GraphicsContext()) : (thin ??= new GraphicsContext());
        for (const shape of scarShapesScratch) {
            const p = shape.points;
            for (let v = 0; v < p.length; v += 2) {
                const x = p[v]!;
                const y = p[v + 1]!;
                p[v] = m.x + x * c - y * s;
                p[v + 1] = m.y + x * s + y * c;
            }
            into.poly(p).fill({ color: shape.colour, alpha: shape.alpha });
        }
    }
    kept?.thin?.destroy();
    kept?.thick?.destroy();
    const made = { design, key, thin, thick };
    holeContexts.set(ship.body, made);
    return made;
}

/** By the design each module was built in, as `patterned` is. */
const wornContexts = new WeakMap<ShipDesign, Map<string, GraphicsContext>>();
const wearTextures = new Map<number, Texture | null>();

/**
 * Module `i`'s fills, patterned as its livery says, with soot over them if it
 * is destroyed and wear `level` over that.
 */
function wornContext(
    design: ShipDesign,
    i: number,
    side: number,
    integrity: number,
    livery: Livery | undefined,
    level: number,
    burnt: boolean,
    seed: number,
): GraphicsContext {
    const m = design.modules[i]!;
    const colours = shipColours(side);
    const colour = fillColour(m.spec, colours);
    const origin = originOf(design, i);
    const pattern = livery !== undefined && livery.pattern !== "none" ? livery : undefined;
    const shell = m.shell;
    const mounts = drawnMounts(design, i);
    // A shell is its own shape, smaller each step it goes up or comes down.
    const key =
        `${origin.module}|${shell === undefined ? "" : `${shell.face}|${shell.share}`}|${mounts.key}|` +
        `${colour}|${colours.hull}${colours.trim}${colours.pivot}${colours.highlight}|${level}|${burnt}|${level > 0 ? seed : ""}|` +
        (pattern === undefined
            ? ""
            : `${tileKey(pattern, "")}|${pattern.width}|${pattern.spacing}|${pattern.offset}|${pattern.along}|${pattern.angle}`);
    let byDesign = wornContexts.get(origin.design);
    if (byDesign === undefined) {
        byDesign = new Map();
        wornContexts.set(origin.design, byDesign);
    }
    let context = byDesign.get(key);
    if (context === undefined) {
        context = new GraphicsContext();
        moduleFills(m.spec, colour, colours, integrity, fills, mounts.polygons);
        const t = pattern === undefined ? null : patternTransform(pattern, design, i);
        const matrix = t === null ? null : new Matrix(t.a, t.b, t.c, t.d, t.e, t.f);
        for (const fill of fills) {
            context.poly(fill.points).fill(fill.colour);
            const over = pattern === undefined ? null : patternColour(m.spec.kind, fill.colour, colours);
            const texture = over === null ? null : tileTexture(pattern!, over);
            if (texture !== null) context.poly(fill.points).fill({ texture, matrix: matrix!, textureSpace: "global" });
        }
        markPad(context, m.spec, colours);
        const w = wearTransform(design, i, seed);
        const wearMatrix = new Matrix(w.a, w.b, w.c, w.d, w.e, w.f);
        const wear = level > 0 ? wearTexture(level) : null;
        for (const fill of fills) {
            if (burnt) context.poly(fill.points).fill({ color: SOOT, alpha: SOOT_ALPHA });
            if (wear !== null) context.poly(fill.points).fill({ texture: wear, matrix: wearMatrix, textureSpace: "global" });
        }
        byDesign.set(key, context);
    }
    return context;
}

function wearTexture(level: number): Texture | null {
    let texture = wearTextures.get(level);
    if (texture === undefined) {
        const tile = wearTile(level);
        texture = tile === null ? null : Texture.from(tile as HTMLCanvasElement);
        wearTextures.set(level, texture);
    }
    return texture;
}

function tileTexture(livery: Livery, colour: string): Texture | null {
    const key = tileKey(livery, colour);
    let texture = patternTextures.get(key);
    if (texture === undefined) {
        const tile = patternTile(livery, colour);
        if (tile === null) return null;
        texture = Texture.from(tile as HTMLCanvasElement);
        patternTextures.set(key, texture);
    }
    return texture;
}

/** `spec`'s fills in black: the shape a shadow or a mask takes from it. */
function outlineFor(spec: ModuleSpec, mounts: Mounts): GraphicsContext {
    let byMounts = outlines.get(spec);
    if (byMounts === undefined) {
        byMounts = new Map();
        outlines.set(spec, byMounts);
    }
    let context = byMounts.get(mounts.key);
    if (context === undefined) {
        context = new GraphicsContext();
        moduleFills(spec, "#000000", shipColours(0), 1, fills, mounts.polygons);
        for (const fill of fills) context.poly(fill.points).fill(0x000000);
        byMounts.set(mounts.key, context);
    }
    return context;
}

const bounds = new WeakMap<ModuleSpec, Bounds>();

/** The box `spec`'s fills lie in: an engine's or claw's block alone, as a scar held to a bell's or an arm's box would hang off it. */
export function boundsOf(spec: ModuleSpec): Bounds {
    let box = bounds.get(spec);
    if (box === undefined) {
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        // An engine's block, whatever of it is drawn.
        const layout = spec.kind === "engine" ? engineLayout(spec) : null;
        const all =
            spec.kind === "claw"
                ? [bevelOutline(spec)]
                : layout === null
                  ? shapesOf(spec)
                  : [[layout.mouth, -layout.halfWidth, layout.front, layout.halfWidth]];
        for (const points of all) {
            for (let v = 0; v < points.length; v += 2) {
                x0 = Math.min(x0, points[v]!);
                x1 = Math.max(x1, points[v]!);
                y0 = Math.min(y0, points[v + 1]!);
                y1 = Math.max(y1, points[v + 1]!);
            }
        }
        box = { x0, y0, x1, y1 };
        bounds.set(spec, box);
    }
    return box;
}

/**
 * The shadow a convex block casts on the surface it stands on: the convex hull
 * of its footprint `points` and the footprint moved by `dx`, `dy`.
 */
export function blockShadow(points: readonly number[], dx: number, dy: number): number[] {
    const all: [number, number][] = [];
    for (let k = 0; k + 1 < points.length; k += 2) {
        all.push([points[k]!, points[k + 1]!], [points[k]! + dx, points[k + 1]! + dy]);
    }
    all.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cross = (o: [number, number], a: [number, number], b: [number, number]): number =>
        (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    // Andrew's monotone chain: the lower hull, then the upper, each without its last point.
    const half = (ordered: readonly [number, number][]): [number, number][] => {
        const out: [number, number][] = [];
        for (const p of ordered) {
            while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
            out.push(p);
        }
        out.pop();
        return out;
    };
    return [...half(all), ...half([...all].reverse())].flat();
}

/** A module's colour, `#rrggbb`, as its channels, kept. */
const albedos = new Map<string, readonly number[]>();
function albedoOf(colour: string): readonly number[] {
    let albedo = albedos.get(colour);
    if (albedo === undefined) {
        const n = Number.parseInt(colour.slice(1, 7), 16);
        albedo = [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
        albedos.set(colour, albedo);
    }
    return albedo;
}
