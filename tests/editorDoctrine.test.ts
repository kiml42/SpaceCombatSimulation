import { describe, expect, it } from "vitest";
import {
    compileBlueprint,
    DEFAULT_DOCTRINE,
    defaultTargeting,
    serialiseBlueprint,
    APPROACH_FIELDS,
    holdBand,
    MOUNT_TARGETING_FIELDS,
    SHIP_TARGETING_FIELDS,
    type Doctrine,
} from "../sim/index.js";
import { DINKY } from "../scenarios/blueprints.js";
import {
    fieldRange,
    withinRange,
    kindName,
    mountChanges,
    mountDefault,
    mountSummary,
    shipChanges,
    shipSummary,
    withMountField,
    withShipField,
    chosenOption,
    describedValue,
    shownNumber,
    storedNumber,
    MOUNT_SECTIONS,
    sectionEntries,
    SHIP_SECTIONS,
    type DoctrineContext,
    type DoctrineEntry,
    type DoctrineValues,
} from "../editor/doctrine.js";

/**
 * Doctrine as the editor offers it.
 *
 * The property worth testing is not that a number can be typed — it is that
 * *not* typing one leaves the blueprint saying nothing, since that is what
 * lets the whole feature be ignored. So most of what follows is about what
 * comes back out of an edit rather than what goes into it.
 */

describe("which numbers the panel offers", () => {
    const fields = (entries: readonly DoctrineEntry[]): string[] => entries.map((e) => `${e.half}.${e.field}`).sort();

    it("asks a weapon every field a gun reads, once each", () => {
        // A mount steers nothing, so the urge to stay with a consort is not its
        // business — offering it would be the panel inviting a number that
        // changes nothing about the ship.
        expect(fields(sectionEntries(MOUNT_SECTIONS))).toEqual(MOUNT_TARGETING_FIELDS.map((f) => `mount.${f}`).sort());
    });

    it("asks a ship every field a hull reads, once each, and nothing about where a shot lands", () => {
        expect(fields(sectionEntries(SHIP_SECTIONS))).toEqual(
            [...SHIP_TARGETING_FIELDS.map((f) => `targeting.${f}`), ...APPROACH_FIELDS.map((f) => `approach.${f}`)].sort(),
        );
        // A ship chooses a ship; only a mount chooses a part of one, and only a
        // mount is drawn to what its ship is fighting.
        const offered = sectionEntries(SHIP_SECTIONS).map((e) => e.field);
        for (const field of ["coreWeight", "engineWeight", "gunWeight", "structureWeight", "focusWeight", "fireRange"]) {
            expect(offered).not.toContain(field);
        }
    });

    it("keeps what goes together together: escorting and ramming have sections of their own", () => {
        const section = (title: string) => SHIP_SECTIONS.find((s) => s.title === title)!;
        expect(sectionEntries([section("Escorting")]).map((e) => e.field)).toEqual([
            "escortWeight",
            "escortMinRadii",
            "escortCrowding",
            "escortRadii",
            "escort",
            "escortInner",
            "guardRange",
        ]);
        expect(sectionEntries([section("Ramming")]).map((e) => e.field)).toEqual([
            "ramArmed",
            "ramRadii",
            "ramMass",
            "ramCommit",
            "ramSelectiveFuel",
        ]);
    });

    it("gives every offered number a label and a step", () => {
        for (const row of [...sectionEntries(MOUNT_SECTIONS), ...sectionEntries(SHIP_SECTIONS)]) {
            expect(row.label.length).toBeGreaterThan(0);
            expect(row.hint.length).toBeGreaterThan(0);
            expect(row.step).toBeGreaterThan(0);
        }
    });
});

describe("what the panel shows of a ship’s doctrine", () => {
    const ship: DoctrineContext = {
        mass: 200_000,
        radius: 30,
        reach: 2000,
        accelFore: 4,
        accelAft: 2,
        brakeHolding: 2,
        brakeTurned: 5,
        guns: 4,
    };
    const values = (approach: Partial<Doctrine["approach"]>, targeting: Partial<Doctrine["targeting"]> = {}): DoctrineValues => ({
        targeting: { ...DEFAULT_DOCTRINE.targeting, ...targeting },
        approach: { ...DEFAULT_DOCTRINE.approach, ...approach },
    });
    const row = (field: string): DoctrineEntry => sectionEntries(SHIP_SECTIONS).find((e) => e.field === field)!;
    const shown = (field: string, v: DoctrineValues): boolean => row(field).shown?.(v) ?? true;

    it("hides what a setting above it has made mean nothing", () => {
        // Not escorting at all: how close, how far and who to escort are moot.
        for (const field of ["escortMinRadii", "escortCrowding", "escortRadii", "escort", "escortInner", "guardRange"]) {
            expect(shown(field, values({}, { escortWeight: 0 }))).toBe(false);
            expect(shown(field, values({}, { escortWeight: 50 }))).toBe(true);
        }
        // Whether it rams at all is the dropdown that opens the section, so it is always there.
        expect(shown("ramArmed", values({ ramRadii: 0 }))).toBe(true);
        expect(shown("ramRadii", values({ ramRadii: 0 }))).toBe(false);
        expect(shown("ramRadii", values({ ramRadii: 2 }))).toBe(true);
        expect(shown("ramRadii", values({ ramRadii: 2, ramArmed: -1 }))).toBe(false);
        expect(shown("hideRange", values({ fleeArmed: -1 }))).toBe(false);
        expect(shown("hideRange", values({ fleeArmed: 0 }))).toBe(true);
        expect(shown("separationRadii", values({ separation: 0 }))).toBe(false);
        expect(shown("preferredMass", values({}, { massWeight: 0 }))).toBe(false);
        expect(shown("escortWeight", values({}, { escortWeight: 0 }))).toBe(true);
    });

    it("says what a relative number comes to for this ship", () => {
        const v = values({ standoff: 0.5, escortMinRadii: 1, ramRadii: 2, ramArmed: 0.5 }, { preferredMass: 4 });
        const said = (field: string): string => row(field).absolute!(v, ship)!;
        expect(said("preferredMass")).toBe("≈ 800 t");
        // The standoff is 3,000 m off a target twice its radius, so the cap is what holds it.
        expect(said("standoffRadii")).toBe(
            "against a target of ≈ 800 t: nearer a smaller one, and at most 50% of its reach against a bigger one",
        );
        const band = holdBand(v.approach, ship.reach, 60);
        expect(said("tolerance")).toBe(
            `holds ${Math.round(band.min - 60).toLocaleString("en-GB")} m–${Math.round(band.max - 60).toLocaleString("en-GB")} m from its skin`,
        );
        expect(said("escortMinRadii")).toBe("friends of 30 m radius or more");
        expect(said("ramRadii")).toBe("measured against a target of ≈ 800 t");
        expect(said("ramArmed")).toBe("with 2 of 4 guns working, or fewer");
        expect(said("accelerate")).toBe(`≈ ${(DEFAULT_DOCTRINE.approach.accelerate * 4).toFixed(2)} m/s² ahead`);
    });

    it("says how hard it brakes both ways when it turns to burn, and one way when it does not", () => {
        const brake = (approach: Partial<Doctrine["approach"]>): string => row("brake").absolute!(values(approach), ship)!;
        expect(brake({ brake: 0.5, burnWeight: 2 })).toBe("keeps 50% in hand: ≈ 1.00 m/s² with its guns on, ≈ 2.50 turned onto its mains");
        expect(brake({ brake: 0.5, burnWeight: 0 })).toBe("keeps 50% in hand: ≈ 1.00 m/s² with its guns on");
        expect(brake({ brake: 1, burnWeight: 0 })).toBe("≈ 2.00 m/s² with its guns on");
        expect(brake({ brake: 0.999, burnWeight: 0 })).toBe("≈ 2.00 m/s² with its guns on");
    });

    it("says its pushes as percentages of its thrust, and how soon it is up to speed", () => {
        expect(shownNumber(0.8, row("brake").scale!(values({}), ship))).toBe("80");
        expect(shownNumber(1, row("accelerate").scale!(values({}), ship))).toBe("100");
        const closing = row("approachSpeed").absolute!(values({ approachSpeed: 60, accelerate: 1 }), ship);
        expect(closing).toBe(`up to speed in ≈ ${Math.round(60 / ship.accelFore)} s`);
        expect(row("approachSpeed").absolute!(values({ approachSpeed: 0 }), ship)).toBeNull();
        expect(row("approachSpeed").absolute!(values({ approachSpeed: 1, accelerate: 1 }), { ...ship, accelFore: 30 })).toBe(
            "up to speed in under a second",
        );
    });

    it("says how far a gun fires", () => {
        const fire = sectionEntries(MOUNT_SECTIONS).find((e) => e.field === "fireRange")!;
        expect(fire.absolute!(values({}), { ...ship, fireRange: 1234 })).toBe("fires within 1,234 m of the size it wants");
    });
});

describe("what a box shows when it is empty", () => {
    it("is the archetype, which differs by archetype", () => {
        expect(mountDefault("hullGun", "focusWeight")).toBe(defaultTargeting("hullGun").focusWeight);
        // The point of the table: a hull gun is aimed by its ship and a beam
        // turret is not, so the two do not start from the same place.
        expect(mountDefault("hullGun", "focusWeight")).toBeGreaterThan(mountDefault("beamTurret", "focusWeight"));
        expect(mountDefault("beamTurret", "preferredMass")).toBeLessThan(mountDefault("turret", "preferredMass"));
    });
});

describe("stating a number and taking it back", () => {
    it("leaves nothing behind when the last statement goes", () => {
        const one = withMountField(undefined, "focusWeight", 0);
        expect(one).toEqual({ focusWeight: 0 });
        const two = withMountField(one, "preferredMass", 0.5);
        expect(withMountField(two, "focusWeight", null)).toEqual({ preferredMass: 0.5 });
        // Emptying the last box gives no block at all rather than an empty one,
        // so a mount set back to its archetype reads like one that never had an
        // opinion — and a file written from it carries no `targeting` key.
        expect(withMountField(one, "focusWeight", null)).toBeUndefined();
    });

    it("drops a ship doctrine that has become the default exactly", () => {
        const held = withShipField(undefined, "approach", "standoff", 0.9);
        expect(held?.approach.standoff).toBe(0.9);
        // Everything it did not say is still the default, so the one statement is
        // the whole of what the ship is claiming.
        expect(held?.targeting).toEqual(DEFAULT_DOCTRINE.targeting);
        expect(withShipField(held, "approach", "standoff", null)).toBeUndefined();
    });

    it("writes only what was stated into the file", () => {
        const doctrine = withShipField(undefined, "targeting", "preferredMass", 4) as Doctrine;
        const file = serialiseBlueprint({ ...DINKY, doctrine });
        expect(file["doctrine"]).toEqual({ targeting: { preferredMass: 4 } });
    });
});

describe("the line the section shows while it is shut", () => {
    it("says the archetype when nothing has been touched", () => {
        expect(mountSummary("hullGun", undefined)).toBe("hull gun default");
        expect(mountSummary("beamTurret", undefined)).toBe("beam turret default");
        expect(shipSummary(undefined)).toBe("default");
        expect(kindName("hullBeam")).toBe("hull beam");
    });

    it("counts only what actually differs from the archetype", () => {
        // A box typed back to what the archetype already does is not a change,
        // however it got there — otherwise the summary would claim an edit that
        // the simulation cannot see.
        const same = { focusWeight: defaultTargeting("turret").focusWeight };
        expect(mountChanges("turret", same)).toBe(0);
        expect(mountSummary("turret", same)).toBe("turret default");
        expect(mountSummary("turret", { focusWeight: 0 })).toBe("turret, 1 change");
        expect(mountSummary("turret", { focusWeight: 0, preferredMass: 9 })).toBe("turret, 2 changes");
    });

    it("ignores a ship field no ship reads", () => {
        // The same block on a mount is one change and on a hull is none, because
        // a hull's aim weight is read by nothing.
        const aiming = withShipField(undefined, "targeting", "engineWeight", 150);
        expect(shipChanges(aiming)).toBe(0);
        expect(mountChanges("hullGun", { engineWeight: 150 })).toBe(1);
    });
});

describe("what the shipped fleet says now", () => {
    it("keeps the Dinky shooting at engines, from its gun rather than its hull", () => {
        // The preference for engines is the gun's, not the ship's: §3's mission
        // kill, since a fighter that cannot destroy a capital can still strand one.
        expect((DINKY.doctrine ?? DEFAULT_DOCTRINE).targeting.engineWeight).toBe(DEFAULT_DOCTRINE.targeting.engineWeight);
        const design = compileBlueprint(DINKY);
        expect(design.turrets[0]!.targeting.engineWeight).toBeGreaterThan(defaultTargeting("hullGun").engineWeight);
        expect(design.turrets[0]!.targeting.engineWeight).toBeGreaterThan(design.turrets[0]!.targeting.gunWeight);
    });
});

describe("a band's least and most", () => {
    const held =
        (values: Record<string, number[]>) =>
        (field: string): number[] =>
            values[field] ?? [];

    it("keep each box from passing the other", () => {
        const band = held({ tangentialMin: [30], tangentialMax: [80] });
        expect(fieldRange("tangentialMin", band)).toEqual({ min: 0, max: 80 });
        expect(fieldRange("tangentialMax", band)).toEqual({ min: 30, max: undefined });
        expect(withinRange(120, fieldRange("tangentialMin", band))).toBe(80);
        expect(withinRange(10, fieldRange("tangentialMax", band))).toBe(30);
        expect(withinRange(50, fieldRange("tangentialMin", band))).toBe(50);
    });

    it("hold every ship's band at once, and leave a field with no partner alone", () => {
        const fleet = held({ tangentialMin: [10, 40], tangentialMax: [60, 90] });
        expect(fieldRange("tangentialMin", fleet).max).toBe(60);
        expect(fieldRange("tangentialMax", fleet).min).toBe(40);
        expect(fieldRange("standoff", fleet)).toEqual({ min: undefined, max: undefined });
        expect(fieldRange("proximityWeight", fleet)).toEqual({ min: undefined, max: undefined });
    });
});

describe("the ship panel's choices, checkboxes and units", () => {
    const ship: DoctrineContext = {
        mass: 200_000,
        radius: 30,
        reach: 2000,
        accelFore: 4,
        accelAft: 2,
        brakeHolding: 2,
        brakeTurned: 5,
        guns: 4,
    };
    const values = (approach: Partial<Doctrine["approach"]>, targeting: Partial<Doctrine["targeting"]> = {}): DoctrineValues => ({
        targeting: { ...DEFAULT_DOCTRINE.targeting, ...targeting },
        approach: { ...DEFAULT_DOCTRINE.approach, ...approach },
    });
    const row = (field: string): DoctrineEntry => sectionEntries(SHIP_SECTIONS).find((e) => e.field === field)!;
    const option = (field: string, v: DoctrineValues): string => row(field).options![chosenOption(row(field), v)]!.label;
    const choose = (field: string, label: string, v: DoctrineValues): Readonly<Record<string, number>> =>
        row(field)
            .options!.find((o) => o.label === label)!
            .sets(v);

    it("says whether it rams, and never rams by closing nowhere", () => {
        expect(option("ramArmed", values({ ramRadii: 0 }))).toBe("Never");
        expect(option("ramArmed", values({ ramRadii: 5, ramArmed: -1 }))).toBe("Never");
        expect(option("ramArmed", values({ ramRadii: 5, ramArmed: 0 }))).toBe("When disarmed");
        expect(option("ramArmed", values({ ramRadii: 5, ramArmed: 0.4 }))).toBe("Partly disarmed");
        expect(option("ramArmed", values({ ramRadii: 5, ramArmed: 1 }))).toBe("Always");
        expect(choose("ramArmed", "Never", values({ ramRadii: 5 }))).toEqual({ ramRadii: 0 });
        // From never, a ram needs somewhere to start from; one it has keeps its own.
        expect(choose("ramArmed", "Always", values({ ramRadii: 0 }))).toEqual({ ramArmed: 1, ramRadii: 5 });
        expect(choose("ramArmed", "When disarmed", values({ ramRadii: 12 }))).toEqual({ ramArmed: 0 });
    });

    it("says whether it ever withdraws", () => {
        expect(option("fleeArmed", values({ fleeArmed: -1 }))).toBe("Never");
        expect(option("fleeArmed", values({ fleeArmed: 0 }))).toBe("When disarmed");
        expect(option("fleeArmed", values({ fleeArmed: 0.25 }))).toBe("Partly disarmed");
        expect(choose("fleeArmed", "Never", values({ fleeArmed: 0.25 }))).toEqual({ fleeArmed: -1 });
    });

    it("shows evasion as a checkbox and leaves the engine-allocation knobs to evolution", () => {
        expect(row("evasionHold").toggle?.on).toBe(DEFAULT_DOCTRINE.approach.evasionHold);
        for (const field of ["offAxisCost", "acrossCost", "usefulArm", "ramCommit", "ramSelectiveFuel"])
            expect(row(field).evolutionOnly).toBe(true);
    });

    it("shows shares as percentages, and distances in metres where the ship is known", () => {
        const refuel = row("refuelBelow").scale!(values({}), null)!;
        expect(shownNumber(0.4, refuel)).toBe("40");
        expect(storedNumber(40, refuel)).toBe(0.4);
        // A gap of 0.5 of both radii beside its own size is 30 m; unknown ship, as stored.
        const clearance = row("separationRadii").scale!;
        expect(shownNumber(0.5, clearance(values({}), ship))).toBe("30");
        expect(clearance(values({}), null)).toBeNull();
        // Ramming something of its own mass, its own radius: 2 radii off is 60 m.
        expect(shownNumber(2, row("ramRadii").scale!(values({}, { preferredMass: 1, ramMass: 0 }), ship))).toBe("60");
        expect(describedValue(row("refuelBelow"), values({}), null, 0.4)).toBe("40%");
        expect(describedValue(row("ramArmed"), values({ ramRadii: 5, ramArmed: 1 }), null, 1)).toBe("always");
    });

    it("says how a ship refuels, or that it cannot", () => {
        const note = SHIP_SECTIONS.find((section) => section.title === "Refuelling, rearming and repair")!.note!;
        expect(note({ ...ship, fighter: true, lands: true })).toMatch(/lands on a friend's pad/);
        expect(note({ ...ship, fighter: true, lands: false })).toMatch(/needs landing gear/);
        expect(note({ ...ship, fighter: false, ports: 1 })).toMatch(/docks at a friend's port/);
        expect(note({ ...ship, fighter: false, ports: 0, claws: 0 })).toMatch(/takes a docking port/);
        expect(note(null)).toBeNull();
    });
});

describe("the distance a ship holds at", () => {
    const ship: DoctrineContext = {
        mass: 200_000,
        radius: 30,
        reach: 2000,
        accelFore: 4,
        accelAft: 2,
        brakeHolding: 2,
        brakeTurned: 5,
        guns: 4,
    };
    // Four times its mass is twice its radius: 60 m.
    const values = (approach: Partial<Doctrine["approach"]>): DoctrineValues => ({
        targeting: { ...DEFAULT_DOCTRINE.targeting, preferredMass: 4 },
        approach: { ...DEFAULT_DOCTRINE.approach, ...approach },
    });
    const derived = (approach: Partial<Doctrine["approach"]>, on: DoctrineContext | null = ship) =>
        sectionEntries(SHIP_SECTIONS).find((e) => e.field === "standoffRadii")!.derived!(values(approach), on);
    const shown = (field: string, on: DoctrineContext | null): boolean =>
        sectionEntries(SHIP_SECTIONS)
            .find((e) => e.field === field)!
            .shown?.(values({}), on) ?? true;

    it("is the nearer of its standoff and its range cap, from the target's skin", () => {
        expect(derived({ standoffRadii: 50, standoff: 0.5 })!.value).toBe(1000);
        expect(derived({ standoffRadii: 5, standoff: 0.5 })!.value).toBe(300);
    });

    it("sets the standoff, and the cap to the same share of its reach", () => {
        expect(derived({ standoffRadii: 5, standoff: 0.5 })!.sets(420)).toEqual({ standoffRadii: 7, standoff: 0.21 });
        expect(derived({ standoffRadii: 5, standoff: 0.5 })!.sets(1500)).toEqual({ standoffRadii: 25, standoff: 0.75 });
    });

    it("says when it holds beyond its guns' reach", () => {
        const absolute = sectionEntries(SHIP_SECTIONS).find((e) => e.field === "standoffRadii")!.absolute!;
        expect(absolute(values({ standoffRadii: 50, standoff: 1.2 }), ship)).toMatch(/beyond its guns' reach of 2,000 m$/);
    });

    it("is two numbers as stored where the ship is not known, or has no guns", () => {
        expect(derived({}, null)).toBeNull();
        expect(derived({}, { ...ship, reach: 0 })).toBeNull();
        expect(shown("standoff", null)).toBe(true);
        expect(shown("standoff", ship)).toBe(false);
    });

    it("leaves how soft a band's edges are to evolution", () => {
        expect(sectionEntries(SHIP_SECTIONS).find((e) => e.field === "bandFade")!.evolutionOnly).toBe(true);
        expect(DEFAULT_DOCTRINE.approach.bandFade).toBeGreaterThan(0);
    });
});

describe("which way round a ship fights", () => {
    const values = (approach: Partial<Doctrine["approach"]>): DoctrineValues => ({
        targeting: DEFAULT_DOCTRINE.targeting,
        approach: { ...DEFAULT_DOCTRINE.approach, ...approach },
    });
    const row = (field: string): DoctrineEntry => sectionEntries(SHIP_SECTIONS).find((e) => e.field === field)!;

    it("leaves what a half turn costs to evolution", () => {
        expect(row("turnBias").evolutionOnly).toBe(true);
    });

    it("turns to burn never, or when it pays", () => {
        const burn = row("burnWeight");
        expect(burn.options![chosenOption(burn, values({ burnWeight: 0 }))]!.label).toBe("Never");
        expect(burn.options![chosenOption(burn, values({ burnWeight: 2 }))]!.label).toBe("When it pays");
        expect(burn.options![1]!.sets(values({ burnWeight: 0 }))).toEqual({ burnWeight: DEFAULT_DOCTRINE.approach.burnWeight });
        // Off and on again keeps the threshold it had.
        const off = burn.options![0]!.sets(values({ burnWeight: 1, rangeHold: 4 }));
        expect(off).toEqual({ burnWeight: -1 });
        expect(burn.options![chosenOption(burn, values(off))]!.label).toBe("Never");
        expect(burn.options![1]!.sets(values(off))).toEqual({ burnWeight: 1 });
        expect(row("rangeHold").shown!(values({ burnWeight: 0 }), null)).toBe(false);
    });

    it("says how much sooner turning must make the change, from the two weights together", () => {
        const scale = row("rangeHold").scale!(values({ burnWeight: 2 }), null);
        expect(shownNumber(1, scale)).toBe("50");
        expect(storedNumber(25, scale)).toBe(0.5);
        // On Never, against the weight turning it back on would bring.
        expect(shownNumber(4, row("rangeHold").scale!(values({ burnWeight: -1 }), null))).toBe("400");
        expect(shownNumber(1, row("rangeHold").scale!(values({ burnWeight: 0 }), null))).toBe("50");
    });
});

describe("how a ship escorts", () => {
    // Its own radius 30 m, and its guns reach 2,000 m.
    const ship: DoctrineContext = {
        mass: 1000,
        radius: 30,
        reach: 2000,
        accelFore: 2,
        accelAft: 2,
        brakeHolding: 2,
        brakeTurned: 5,
        guns: 1,
    };
    const values = (approach: Partial<Doctrine["approach"]>, escortWeight = 50): DoctrineValues => ({
        targeting: { ...DEFAULT_DOCTRINE.targeting, escortWeight },
        approach: { ...DEFAULT_DOCTRINE.approach, ...approach },
    });
    const row = (field: string): DoctrineEntry => sectionEntries(SHIP_SECTIONS).find((e) => e.field === field)!;

    it("escorts never, or with how keen it is", () => {
        const escort = row("escortWeight");
        expect(escort.options![chosenOption(escort, values({}, 0))]!.label).toBe("Never");
        const yes = escort.options![chosenOption(escort, values({}, 20))]!;
        expect(yes.box).toBe(true);
        expect(describedValue(escort, values({}, 20), ship, 20)).toBe("yes, how keen 20");
        expect(yes.sets(values({}, 0)).escortWeight).toBeGreaterThan(0);
        // A ship that already escorts keeps how keen it is.
        expect(yes.sets(values({}, 120))).toEqual({ escortWeight: 120 });
    });

    it("keeps within the nearer of its range and cap, off the skin of a charge its own size", () => {
        const derived = (approach: Partial<Doctrine["approach"]>, on: DoctrineContext = ship) =>
            row("escortRadii").derived!(values(approach), on)!;
        expect(derived({ escortRadii: 8, escort: 0.15 }).value).toBe(240);
        expect(derived({ escortRadii: 8, escort: 0.1 }).value).toBe(200);
        // The inside edge keeps its 120 m: half of 240, two fifths of 300.
        expect(derived({}).sets(300)).toEqual({ escortRadii: 10, escort: 0.15, escortInner: 0.4 });
        expect(derived({}, { ...ship, reach: 0 }).sets(300)).toEqual({ escortRadii: 10, escortInner: 0.4 });
        expect(derived({ escortInner: 0 }).sets(300)).toEqual({ escortRadii: 10, escort: 0.15 });
        expect(derived({}).sets(100).escortInner).toBe(1);
        expect(row("escort").shown!(values({}), ship)).toBe(false);
        expect(row("escort").shown!(values({}), null)).toBe(true);
    });

    it("says its inside edge and when it screens in metres, and the smallest it covers as a share of its size", () => {
        const v = values({ escortRadii: 8, escort: 0.15, escortInner: 0.5, guardRange: 1, escortMinRadii: 1 });
        expect(shownNumber(0.5, row("escortInner").scale!(v, ship))).toBe("120");
        expect(shownNumber(1, row("guardRange").scale!(v, ship))).toBe("2000");
        expect(shownNumber(1, row("escortMinRadii").scale!(v, ship))).toBe("100");
        expect(row("escortCrowding").evolutionOnly).toBe(true);
        // It screens that far beyond its station, which is 240 m off a charge its own size, and its own 30 m.
        expect(row("guardRange").absolute!(v, ship)).toBe("an enemy within ≈ 2,270 m of its charge's skin");
        expect(fieldRange("escortInner", () => []).max).toBe(1);
    });
});
