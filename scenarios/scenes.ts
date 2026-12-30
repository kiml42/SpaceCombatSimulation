import type { Battle } from "./types.js";
import { LIGHTS, lit } from "./lights.js";
import { DUEL_VARIANTS, duel } from "./duel.js";
import { LONG_RANGE_VARIANTS, longRange } from "./longRange.js";
import { armour, ARMOUR_ATTACKERS, ARMOUR_LEVELS } from "./armour.js";
import { swarm } from "./swarm.js";
import { torpedoes } from "./torpedoes.js";
import { torpedoBoat } from "./torpedoBoat.js";
import { DISARMERS, disarm } from "./disarm.js";
import { BEAM_GUNSHIP, CIWS_GUNSHIP, GUN_PLATFORM, KKV, SHAPED_TORPEDO, TORPEDO } from "./blueprints.js";
import { starWars } from "./starWars.js";
import { standoff } from "./standoff.js";
import { column } from "./column.js";
import { split } from "./split.js";
import { crash } from "./crash.js";
import { torchRun } from "./torchRun.js";
import { binary } from "./binary.js";
import { kernels } from "./kernels.js";
import { asteroidField } from "./asteroidField.js";
import { mining } from "./mining.js";
import { rivalMines } from "./rivalMines.js";
import { broadside } from "./broadside.js";
import { hooked } from "./hooked.js";
import { probe, ProbeCast, probeDuel } from "./probe.js";
import { prologue } from "./prologue.js";
import { salvageRun } from "./salvage.js";
import { leap, LEAPS } from "./leap.js";
import { catamaranRefits, mending, refitting } from "./mending.js";
import { scavenge } from "./scavenge.js";
import { factory, padRebuild } from "./carrier.js";
import { shipyard } from "./shipyard.js";
import { beamCarrier } from "./beamCarrier.js";
import { circling, passes } from "./passes.js";
import { rearm } from "./rearm.js";
import { tanker } from "./tanker.js";
import { CRIPPLINGS, crippledLanding } from "./crippledLanding.js";
import { ROCK_CRIPPLINGS, rockLanding } from "./rockLanding.js";
import { APPROACHES, SPINNING_WRECKS, spinningWreck } from "./spinningWreck.js";
import { ORBITING_VARIANTS, orbiting } from "./orbiting.js";

/** The seed every scene is built from, so a scene looks the same each time it is opened. */
export const SCENE_SEED = 20260905;

export interface Scene {
    readonly name: string;
    /** The versions of this scene a viewer can pick between, by name; `create` takes the index of one. */
    readonly variants?: readonly string[];
    create(variant?: number): Battle;
    /** The ships the camera follows in a variant, by index, rather than all of them. */
    follows?(variant: number): readonly number[];
    /** How the fleet strips show it, where not as usual: the wrecks side `salvager` could take listed too, and tiles for `most` ships a side before they share. */
    readonly strips?: { readonly salvager: number; readonly most: number };
}

/** The battles a viewer offers, by name, in the order it lists them, each in a light of its own. */
export const SCENES: readonly Scene[] = [
    {
        name: "Duel",
        variants: DUEL_VARIANTS.map((v) => v.name),
        create: (variant = 0) =>
            lit(
                duel(SCENE_SEED, DUEL_VARIANTS[variant]),
                [LIGHTS.daylight, LIGHTS.eclipse, LIGHTS.blueGiant, LIGHTS.redDwarf, LIGHTS.ice, LIGHTS.nebula][variant]!,
            ),
    },
    {
        name: "Long Range",
        variants: LONG_RANGE_VARIANTS.map(([name]) => name),
        create: (variant = 0) => lit(longRange(SCENE_SEED, variant), LIGHTS.violet),
    },
    {
        name: "Armour",
        // Each attacker against the Gun Platform's plating, at each reinforcement from none to extreme.
        variants: ARMOUR_ATTACKERS.flatMap(([name]) => ARMOUR_LEVELS.map((level) => `${name}, reinforced ${level}`)),
        create: (variant = 0) =>
            lit(
                armour(
                    SCENE_SEED,
                    (variant - (variant % ARMOUR_LEVELS.length)) / ARMOUR_LEVELS.length,
                    ARMOUR_LEVELS[variant % ARMOUR_LEVELS.length]!,
                ),
                LIGHTS.daylight,
            ),
    },
    { name: "Star Wars", create: () => lit(starWars(SCENE_SEED), LIGHTS.noon) },
    {
        name: "Swarm",
        variants: ["20 fighters", "300 fighters", "20 fighters, CIWS Gunships", "300 fighters, CIWS Gunships"],
        create: (variant = 0) =>
            lit(
                swarm(SCENE_SEED, variant % 2 === 1 ? 300 : 20, variant < 2 ? undefined : CIWS_GUNSHIP),
                variant % 2 === 1 ? LIGHTS.redDwarf : LIGHTS.dusk,
            ),
    },
    {
        name: "Torpedoes",
        // Each torpedo against the Beam Gunship, as in a real battle, then against the Gun Platform, whose guns
        // cannot follow them, to see what each does when it gets there.
        variants: [
            "KKVs, Beam Gunship",
            "Torpedoes, Beam Gunship",
            "Shaped Torpedoes, Beam Gunship",
            "KKVs, Gun Platform",
            "Torpedoes, Gun Platform",
            "Shaped Torpedoes, Gun Platform",
        ],
        create: (variant = 0) =>
            lit(
                torpedoes(SCENE_SEED, undefined, variant < 3 ? BEAM_GUNSHIP : GUN_PLATFORM, [KKV, TORPEDO, SHAPED_TORPEDO][variant % 3]),
                LIGHTS.violet,
            ),
    },
    {
        name: "Torpedo Boat",
        variants: ["KKVs", "Torpedoes", "KKVs, CIWS Gunship", "Torpedoes, CIWS Gunship", "KKVs, Beam Gunship", "Torpedoes, Beam Gunship"],
        create: (variant = 0) =>
            lit(
                torpedoBoat(
                    SCENE_SEED,
                    variant % 2 === 1 ? TORPEDO : undefined,
                    variant < 2 ? undefined : variant < 4 ? CIWS_GUNSHIP : BEAM_GUNSHIP,
                ),
                LIGHTS.dusk,
            ),
    },
    {
        name: "Disarm",
        variants: DISARMERS.map((d) => d.name),
        create: (variant = 0) => lit(disarm(SCENE_SEED, DISARMERS[variant]!.blueprint, DISARMERS[variant]!.count), LIGHTS.noon),
    },
    { name: "Standoff", create: () => lit(standoff(SCENE_SEED), LIGHTS.ice) },
    { name: "Line Ahead", create: () => lit(column(SCENE_SEED), LIGHTS.gold) },
    { name: "Split", create: () => lit(split(SCENE_SEED), LIGHTS.nebula) },
    { name: "Crash", create: () => lit(crash(SCENE_SEED), LIGHTS.daylight) },
    { name: "Torch Run", create: () => lit(torchRun(SCENE_SEED), LIGHTS.eclipse) },
    { name: "Binary", create: () => lit(binary(SCENE_SEED), LIGHTS.blueGiant) },
    { name: "Kernels", create: () => lit(kernels(SCENE_SEED), LIGHTS.violet) },
    { name: "Asteroid Field", create: () => lit(asteroidField(SCENE_SEED), LIGHTS.dusk) },
    { name: "Mining", create: () => lit(mining(SCENE_SEED), LIGHTS.gold) },
    { name: "Rival Mines", create: () => lit(rivalMines(SCENE_SEED), LIGHTS.ice) },
    { name: "Hooked", create: () => lit(hooked(SCENE_SEED), LIGHTS.nebula) },
    { name: "Broadside", create: () => lit(broadside(SCENE_SEED), LIGHTS.eclipse) },
    { name: "Salvage Run", create: () => lit(salvageRun(SCENE_SEED), LIGHTS.redDwarf) },
    { name: "Mending", create: () => lit(mending(SCENE_SEED), LIGHTS.noon) },
    { name: "Refitting", create: () => lit(refitting(SCENE_SEED), LIGHTS.daylight) },
    { name: "Campaign 1 - Prologue", create: () => lit(prologue(SCENE_SEED), LIGHTS.nebula) },
    {
        name: "Companion's Leap",
        variants: LEAPS,
        create: (variant = 0) => lit(leap(SCENE_SEED, undefined, variant === 1), LIGHTS.nebula),
    },
    {
        name: "FTL Probe",
        variants: ["Left behind", "Going with it", "Fighting in the bubble"],
        create: (variant = 0) => lit(variant === 2 ? probeDuel(SCENE_SEED) : probe(SCENE_SEED, variant === 1), LIGHTS.nebula),
        follows: (variant) => (variant === 1 ? [ProbeCast.Traveller] : []),
    },
    { name: "Catamaran Refits", create: () => lit(catamaranRefits(SCENE_SEED), LIGHTS.ice) },
    { name: "Scavenge", create: () => lit(scavenge(SCENE_SEED), LIGHTS.dusk) },
    { name: "Pad Rebuild", create: () => lit(padRebuild(SCENE_SEED), LIGHTS.noon) },
    { name: "Factory", create: () => lit(factory(SCENE_SEED), LIGHTS.daylight) },
    { name: "Shipyard", create: () => lit(shipyard(SCENE_SEED), LIGHTS.gold) },
    { name: "Rearm", create: () => lit(rearm(SCENE_SEED), LIGHTS.violet) },
    { name: "Tanker", create: () => lit(tanker(SCENE_SEED), LIGHTS.blueGiant) },
    { name: "Beam Carrier", create: () => lit(beamCarrier(SCENE_SEED), LIGHTS.nebula) },
    { name: "Passes", create: () => lit(passes(SCENE_SEED), LIGHTS.dusk) },
    { name: "Circling", create: () => lit(circling(SCENE_SEED), LIGHTS.ice) },
    {
        name: "Crippled Landing",
        variants: CRIPPLINGS.map((crippling) => crippling.name),
        create: (variant = 0) => lit(crippledLanding(SCENE_SEED, CRIPPLINGS[variant]), LIGHTS.gold),
    },
    {
        name: "Rock Landing",
        variants: ROCK_CRIPPLINGS.map((crippling) => crippling.name),
        create: (variant = 0) => lit(rockLanding(SCENE_SEED, ROCK_CRIPPLINGS[variant]), LIGHTS.daylight),
    },
    {
        name: "Spinning Wreck",
        variants: SPINNING_WRECKS.map((trial) => trial.name),
        create: (variant = 0) => lit(spinningWreck(SCENE_SEED, SPINNING_WRECKS[variant]), LIGHTS.gold),
        // All of them, so that which wrecks have been caught, and so are no longer listed, can be told at a glance.
        strips: { salvager: 0, most: APPROACHES },
    },
    {
        name: "Orbiting",
        variants: ORBITING_VARIANTS.map((v) => v.name),
        create: (variant = 0) => lit(orbiting(SCENE_SEED, ORBITING_VARIANTS[variant]), LIGHTS.dusk),
    },
];
