import { parseBlueprint, type Blueprint, type Placement } from "../sim/index.js";
import corvetteFile from "./blueprints/corvette.json" with { type: "json" };
import beamCorvetteFile from "./blueprints/beam-corvette.json" with { type: "json" };
import railCorvetteFile from "./blueprints/rail-corvette.json" with { type: "json" };
import railGunshipFile from "./blueprints/rail-gunship.json" with { type: "json" };
import lanceCorvetteFile from "./blueprints/lance-corvette.json" with { type: "json" };
import lanceGunshipFile from "./blueprints/lance-gunship.json" with { type: "json" };
import gunshipFile from "./blueprints/gunship.json" with { type: "json" };
import beamGunshipFile from "./blueprints/beam-gunship.json" with { type: "json" };
import gunPlatformFile from "./blueprints/gun-platform.json" with { type: "json" };
import fractalFile from "./blueprints/fractal.json" with { type: "json" };
import dinkyFile from "./blueprints/dinky.json" with { type: "json" };
import catamaranFile from "./blueprints/catamaran.json" with { type: "json" };
import beamCatamaranFile from "./blueprints/beam-catamaran.json" with { type: "json" };
import bareCoreFile from "./blueprints/bare-core.json" with { type: "json" };
import torchFile from "./blueprints/torch.json" with { type: "json" };
import laserFrigateFile from "./blueprints/laser-frigate.json" with { type: "json" };
import broadsideFile from "./blueprints/broadside.json" with { type: "json" };
import kkvFile from "./blueprints/kkv.json" with { type: "json" };
import torpedoFile from "./blueprints/torpedo.json" with { type: "json" };
import shapedTorpedoFile from "./blueprints/shaped-torpedo.json" with { type: "json" };
import torpedoBoatFile from "./blueprints/torpedo-boat.json" with { type: "json" };
import scavengerFile from "./blueprints/scavenger.json" with { type: "json" };
import salvagerFile from "./blueprints/salvager.json" with { type: "json" };
import replicatorFile from "./blueprints/replicator.json" with { type: "json" };
import tankerFile from "./blueprints/tanker.json" with { type: "json" };
import beamCarrierFile from "./blueprints/beam-carrier.json" with { type: "json" };

// --- Star Wars ---
import xWingFile from "./blueprints/x-wing.json" with { type: "json" };
import aWingFile from "./blueprints/a-wing.json" with { type: "json" };
import yWingFile from "./blueprints/y-wing.json" with { type: "json" };
import ghostFile from "./blueprints/ghost.json" with { type: "json" };
import quasarFile from "./blueprints/quasar-fire-class-cruiser-carrier.json" with { type: "json" };
import tieFile from "./blueprints/tie-fighter.json" with { type: "json" };
import starDestroyerFile from "./blueprints/star-destroyer.json" with { type: "json" };

/**
 * The ship layouts that ship with the game, loaded from the same files the
 * editor writes.
 *
 * Two of them fight, which is the smallest number that can show a design
 * difference mattering: a light ship that accelerates hard and carries one
 * gun, and a heavy one that out-ranges and out-shoots it but takes a while to
 * point.
 *
 * Why each ship is drawn as it is now lives in the files themselves, in their
 * `notes`, rather than in comments here — so that editing a ship in a tool
 * cannot separate a layout from its reasoning.
 *
 * **Imported rather than read.** A JSON import is inlined by the bundler and
 * resolved by Node, so the browser and the test suite get the same ships by
 * the same route, with no fetch, no asynchrony and nothing to differ. Files a
 * player supplies are a different matter and go through `parseBlueprint` at
 * runtime — which is what these do too, so the built-in ships are held to
 * exactly the validation a stranger's file is.
 */

export const CORVETTE: Blueprint = parseBlueprint(corvetteFile);
export const BEAM_CORVETTE: Blueprint = parseBlueprint(beamCorvetteFile);
export const RAIL_CORVETTE: Blueprint = parseBlueprint(railCorvetteFile);
export const RAIL_GUNSHIP: Blueprint = parseBlueprint(railGunshipFile);
export const LANCE_CORVETTE: Blueprint = parseBlueprint(lanceCorvetteFile);
export const LANCE_GUNSHIP: Blueprint = parseBlueprint(lanceGunshipFile);
export const GUNSHIP: Blueprint = parseBlueprint(gunshipFile);
export const BEAM_GUNSHIP: Blueprint = parseBlueprint(beamGunshipFile);
export const GUN_PLATFORM: Blueprint = parseBlueprint(gunPlatformFile);
export const FRACTAL: Blueprint = parseBlueprint(fractalFile);
export const DINKY: Blueprint = parseBlueprint(dinkyFile);
export const CATAMARAN: Blueprint = parseBlueprint(catamaranFile);
export const BEAM_CATAMARAN: Blueprint = parseBlueprint(beamCatamaranFile);
export const BARE_CORE: Blueprint = parseBlueprint(bareCoreFile);
export const TORCH: Blueprint = parseBlueprint(torchFile);
export const LASER_FRIGATE: Blueprint = parseBlueprint(laserFrigateFile);
/** A torpedo with no warhead: the kinetic kill vehicle, which rams. */
export const KKV: Blueprint = parseBlueprint(kkvFile);
/** The KKV's frame with a fragmenting warhead in its nose. */
export const TORPEDO: Blueprint = parseBlueprint(torpedoFile);
/** The KKV's frame with a shaped charge, one slug, in its nose. */
export const SHAPED_TORPEDO: Blueprint = parseBlueprint(shapedTorpedoFile);
export const TORPEDO_BOAT: Blueprint = parseBlueprint(torpedoBoatFile);
export const BROADSIDE: Blueprint = parseBlueprint(broadsideFile);
export const SCAVENGER: Blueprint = parseBlueprint(scavengerFile);
export const SALVAGER: Blueprint = parseBlueprint(salvagerFile);
export const REPLICATOR: Blueprint = parseBlueprint(replicatorFile);
/** The Replicator with a pad where each of its fighter bays is, the same size: not in the library, for landing on pads. */
export const PAD_REPLICATOR: Blueprint = baysToPads(REPLICATOR);
export const TANKER: Blueprint = parseBlueprint(tankerFile);
export const BEAM_CARRIER: Blueprint = parseBlueprint(beamCarrierFile);

export const X_WING: Blueprint = parseBlueprint(xWingFile);
export const A_WING: Blueprint = parseBlueprint(aWingFile);
export const Y_WING: Blueprint = parseBlueprint(yWingFile);
export const GHOST: Blueprint = parseBlueprint(ghostFile);
export const QUASAR: Blueprint = parseBlueprint(quasarFile);
export const TIE: Blueprint = parseBlueprint(tieFile);
export const STAR_DESTROYER: Blueprint = parseBlueprint(starDestroyerFile);

export const BLUEPRINTS = {
    corvette: CORVETTE,
    beamCorvette: BEAM_CORVETTE,
    railCorvette: RAIL_CORVETTE,
    gunship: GUNSHIP,
    railGunship: RAIL_GUNSHIP,
    lanceCorvette: LANCE_CORVETTE,
    lanceGunship: LANCE_GUNSHIP,
    beamGunship: BEAM_GUNSHIP,
    gunPlatform: GUN_PLATFORM,
    fractal: FRACTAL,
    dinky: DINKY,
    catamaran: CATAMARAN,
    beamCatamaran: BEAM_CATAMARAN,
    bareCore: BARE_CORE,
    torch: TORCH,
    laserFrigate: LASER_FRIGATE,
    kkv: KKV,
    torpedo: TORPEDO,
    shapedTorpedo: SHAPED_TORPEDO,
    torpedoBoat: TORPEDO_BOAT,
    broadside: BROADSIDE,
    scavenger: SCAVENGER,
    salvager: SALVAGER,
    replicator: REPLICATOR,
    tanker: TANKER,
    beamCarrier: BEAM_CARRIER,

    xWing: X_WING,
    aWing: A_WING,
    yWing: Y_WING,
    ghost: GHOST,
    quasar: QUASAR,
    tie: TIE,
    starDestroyer: STAR_DESTROYER,
} as const;

export type BlueprintName = keyof typeof BLUEPRINTS;

/** `blueprint` with a pad in place of each fighter bay, the same size and building the same fighters. */
export function baysToPads(blueprint: Blueprint): Blueprint {
    const swap = (placements: readonly Placement[]): Placement[] =>
        placements.map((p) => {
            if (!("kind" in p) || p.kind !== "fighterBay") return p;
            // A pad has no slots or catapult.
            const { slots: _, catapult: __, ...pad } = p;
            return { ...pad, kind: "pad", docked: (p.docked ?? 0) !== 0 };
        });
    return {
        ...blueprint,
        modules: swap(blueprint.modules),
        ...(blueprint.assemblies === undefined
            ? {}
            : {
                  assemblies: Object.fromEntries(
                      Object.entries(blueprint.assemblies).map(([k, a]) => [k, { ...a, modules: swap(a.modules) }]),
                  ),
              }),
    };
}
