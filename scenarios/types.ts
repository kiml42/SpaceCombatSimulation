import type { Light } from "../render/light.js";
import type {
    World,
    WellSpec,
    Ships,
    Projectiles,
    Beams,
    SpatialGrid,
    ProjectileHits,
    BeamHits,
    Impacts,
    Collisions,
    ContactGrades,
    Credit,
    Livery,
    FtlProbe,
} from "../sim/index.js";

/**
 * The shapes every scenario in this directory implements. No scenario of its
 * own lives here — which is why the file is named for what it holds rather
 * than for a battle, since `battle.ts` would sooner or later collide with an
 * actual battle.
 */

/**
 * A scenario, ready to run: the simulation it is composed of, and one step of
 * it.
 *
 * The value of a shared shape is that nothing driving a scenario has to know
 * which one it has. The viewer switches between them, and the golden fixtures
 * wrap them, both through this alone — so a new scenario is picked up by both
 * without either being touched.
 *
 * `step` carries the load-bearing part. Turrets are commanded before the world
 * advances and guns fire after the index is rebuilt, and a caller that had its
 * own copy of that order would drift from the one being checksummed without
 * anything failing. Implement it once per scenario and hand it over.
 */
export interface Battle {
    readonly dt: number;
    readonly world: World;
    /** Wells acting on the battle. Rounds curve through them as the ships do. */
    readonly wells: readonly WellSpec[];
    /** The light it is seen in, where not the default (render/light.ts). Only drawn. */
    readonly light?: Light;
    /** Each side's livery by team, where it wears one rather than its side's colours. Only drawn. */
    readonly liveries?: readonly (Livery | undefined)[];
    readonly ships: Ships;
    readonly projectiles: Projectiles;
    readonly beams: Beams;
    readonly grid: SpatialGrid;
    readonly hits: ProjectileHits;
    readonly beamHits: BeamHits;
    /** What the hits did, and the log of them a renderer draws flashes from. */
    readonly impacts: Impacts;
    /** Hulls meeting each other, and the contacts from the last step. */
    readonly collisions: Collisions;
    /**
     * Who hit whom this step, and for how much. Refilled every step, so a
     * caller scoring a battle reads it after each one.
     */
    readonly credit: Credit;
    /** Cumulative, so a duel that stops shooting or stops hitting is detectable. */
    totalProjectilesFired: number;
    totalProjectileHits: number;
    totalBeamsFired: number;
    totalBeamHits: number;
    /** Cumulative contacts, every step two hulls touch, so a scenario that stops colliding is detectable. */
    totalContacts: number;
    /** The same contacts by encounter, as bumps, rams, crashes, and crashes nothing in could steer clear of: what to judge piloting by. */
    readonly contactGrades: ContactGrades;
    /** By body index, those a ship could steer this step (`Ships.markSteering`), which is what a crash is judged by. */
    steering: Uint8Array;
    /** By body index, the body a ship flying it is ramming this step, or -1 (`Ships.markSteering`). */
    ramming: Int32Array;
    /** Cumulative pieces broken off hulls, which is how severing shows up. */
    totalSevered: number;
    /** Cumulative warheads gone off from damage rather than fired. */
    totalCookOffs: number;
    /** Pairs of bodies a slow ragged contact has hooked into one. */
    totalWelded: number;
    /** Wreckage the world stopped tracking, as pieces let go. */
    totalCulled: number;
    /** The FTL probe coming to the battle, here or gone. */
    readonly probe: FtlProbe;
    /** What it carried off with it as it left, as a battle that plays on by itself, away from everything else; null until then. */
    carried: Battle | null;
    /** Whether the player has read on since a scene's step began; absent outside a scene (campaign/scene.ts). */
    readOn?: boolean;
    /** Whether the player has asked to skip a scene's introduction, until it is; absent outside a scene. */
    skipping?: boolean;
    step(): void;
    /** The same as it was made, without what a scene has added to `step`: how what a probe carries off is stepped. */
    plainStep: () => void;
}
