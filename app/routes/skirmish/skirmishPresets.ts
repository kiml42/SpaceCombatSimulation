import { TORPEDO_BOAT } from "~/scenarios/blueprints";
import { DEFAULT_SKIRMISH_SETTINGS, type SkirmishSettings } from "~/scenarios/skirmish";
import type { ShipModuleKind } from "~/sim/index";
import { techFor } from "~/skirmish/techTree";

/** An enemy to begin against, and how many ships a side. The budget then follows the enemy's cost. */
export interface EnemyPreset {
    readonly name: string;
    readonly hint: string;
    /** The enemy, as the setup screen's list names it (`FleetChoices`). */
    readonly enemy: string;
    readonly maxShips: number;
    /** The player's starting modules; the choice under Starting modules is kept where not given. */
    readonly tech?: readonly ShipModuleKind[];
}

export const ENEMY_PRESETS: readonly EnemyPreset[] = [
    { name: "One small ship", hint: "Against a corvette, one ship a side", enemy: "ship:Stock/Corvette", maxShips: 1 },
    { name: "One big ship", hint: "Against a gunship, one ship a side", enemy: "ship:Stock/Gunship", maxShips: 1 },
    { name: "Small ships", hint: "Against a pair of Dinkies, with room for the fleets to grow", enemy: "fleet:Dinky Pair", maxShips: 5 },
    {
        name: "Bare core",
        hint: "Against an unarmed core, on its tiny budget: round 1 is won without a fight, then the enemy evolves from nothing",
        enemy: "ship:Stock/Bare Core",
        maxShips: 3,
    },
    {
        name: "Torpedo boat",
        hint: "Against a torpedo boat and its KKVs, one ship a side, with only the modules to build one",
        enemy: "ship:Stock/Torpedo Boat",
        maxShips: 1,
        tech: techFor(TORPEDO_BOAT),
    },
];

/** Where and how the rounds are fought, and how the enemy is bred: every setting but the enemy preset's. */
export interface BattlefieldPreset {
    readonly name: string;
    /** Where a skirmish fought on it is, as its name reads: "Small ships in an asteroid field". */
    readonly place: string;
    readonly hint: string;
    readonly changes: Partial<SkirmishSettings>;
}

export const BATTLEFIELD_PRESETS: readonly BattlefieldPreset[] = [
    { name: "Open space", place: "open space", hint: "No asteroids, ever", changes: {} },
    {
        name: "Asteroid field",
        place: "an asteroid field",
        hint: "Rocks in nearly every round, sometimes a big one",
        changes: { map: { majors: 1, minors: 10 }, mapSpread: { majors: 1, minors: 10 } },
    },
    {
        name: "Small universe",
        place: "a small universe",
        hint: "Only small rocks, 800 m apart, 400 s to win and 20 s quiet",
        changes: { gap: 800, timeCap: 400, quietTime: 20, map: { minors: 8 }, mapSpread: { minors: 4 } },
    },
    {
        name: "Radiation field",
        place: "a radiation field",
        hint: "The enemy mutates fast, and every round is drawn far from the last",
        changes: {
            breeding: { magnitude: 0.3, structural: 0.9, geometry: 0.8, thrusters: 0.8 },
            gapSpread: 1000,
            closingSpread: 30,
            crossingSpread: 30,
            map: { minors: 4 },
            mapSpread: {
                majors: 1,
                majorSize: 150,
                minors: 8,
                minorSize: 40,
                eccentricity: 0.3,
                surfaceGravity: 0.4,
                metal: 0.15,
                fuel: 0.1,
            },
        },
    },
];

export function withEnemyPreset(settings: SkirmishSettings, preset: EnemyPreset): SkirmishSettings {
    return { ...settings, maxShips: preset.maxShips };
}

/** The battlefield's settings, every other at its default, but the enemy preset's and the ships offered kept. */
export function withBattlefield(settings: SkirmishSettings, preset: BattlefieldPreset): SkirmishSettings {
    return {
        ...DEFAULT_SKIRMISH_SETTINGS,
        ...preset.changes,
        maxShips: settings.maxShips,
        radius: settings.radius,
        stockShips: settings.stockShips,
    };
}
