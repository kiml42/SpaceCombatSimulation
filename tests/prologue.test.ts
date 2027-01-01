import { describe, expect, it } from "vitest";
import { cloneBattle } from "../scenarios/clone.js";
import { circlingOf, isStuck, type Circling } from "../campaign/handling.js";
import {
    circlingNews,
    crashNews,
    hintsDue,
    isNews,
    lossOf,
    playScene,
    shipIn,
    spentOn,
    wasSkipped,
    type ScenePlay,
    type Script,
} from "../campaign/scene.js";
import {
    blueprintOf,
    type Blueprint,
    capture,
    DAMAGE_ENERGY_PER_KG,
    isCompanionCore,
    Snapshot,
    subDesign,
    type ModuleSpec,
    type ShipModuleKind,
    type ShipView,
} from "../sim/index.js";
import { learntBy } from "../campaign/experience.js";
import { give, type Command } from "../scenarios/commands.js";
import {
    CLAW_DERELICT,
    GUN_DERELICT,
    LEAPT_FROM,
    PLAYER,
    PROLOGUE,
    prologue,
    PROLOGUE_STEPS,
    READS_ON,
    REDESIGN,
} from "../scenarios/prologue.js";

/** Seconds each step may take, about a third over what it does; the raiders', over the slowest of a dozen seeds. */
const LIMITS: Record<string, number> = {
    waking: 1,
    greeting: 1,
    generator: 3,
    battery: 10,
    fuel: 1,
    metal: 1,
    looking_round: 2,
    control: 1,
    first_engine: 25,
    setting_off_again: 12,
    first_move: 1,
    setting_off: 6,
    spinning: 3,
    second_engine: 15,
    both_engines: 8,
    own_design: 62,
    redesigning: 62,
    closing_in: 1,
    spotting_claw: 5,
    taking_claw: 90,
    bringing_claw: 60,
    fitting_claw: 75,
    grabbing_wreck: 70,
    claiming_loose_gun: 40,
    claiming_gun_derelict: 40,
    guns_wasted: 5,
    guns_destroyed: 5,
    outlasting_raider: 190,
    taking_wrecks_gun: 330,
    taking_raiders_gun: 450,
    learning_raiders_gun: 80,
    still_unarmed: 425,
    company: 1,
    stripping_on: 115,
    building_gun: 40,
    fighting_back: 55,
    winning: 1,
    building_big_gun: 105,
    mending: 35,
    more_raiders: 330,
    beating_both: 1,
    scavenging: 160,
    leaving: 160,
    stowaways: 60,
    bubble: 3,
};

const stepAt = (name: string): number => PROLOGUE_STEPS.findIndex((step) => step.name === name);
const STRIPPING = stepAt("claiming_gun_derelict");

/** Play until step `to` begins, or a step takes longer than it may: that step's name, or null if none did. */
function overran(run: ScenePlay, to: number): string | null {
    while (run.playing < to) {
        const { name } = PROLOGUE_STEPS[run.playing]!;
        const from = run.finished.at(-1) ?? 0;
        const at = run.playing;
        while (run.playing === at && (run.ran - from) * run.dt < LIMITS[name]!) run.step();
        if (run.playing === at) return `${name} is not done in ${LIMITS[name]} s`;
    }
    return null;
}

/** Play until step `to` begins, each before it finished in time. */
const playTo = (run: ScenePlay, to: number): void => expect(overran(run, to)).toBeNull();

const seenIn = (run: ScenePlay): ShipView | undefined =>
    shipIn(capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells, undefined, run.probe), PLAYER);

describe("the prologue", () => {
    it("plays itself from a bare core, beating the raiders, to the FTL probe's bubble", { timeout: 120_000 }, () => {
        // The last raiders beat the scripted ship on about one seed in eight, and which changes with anything that moves: it has three goes.
        const won = [1, 2, 3].some((seed) => {
            const run = prologue(seed);
            playTo(run, stepAt("more_raiders"));
            expect(run.ships.currentStructure(PLAYER).modules.filter((m) => m.spec.kind === "hullGun")).toHaveLength(2);
            if (overran(run, PROLOGUE_STEPS.length) !== null) return false;
            expect(run.lost).toBeNull();
            expect(run.probe.along).toBe(true);
            // The gunship was left behind, and nothing in there does it any harm.
            for (let i = 0; i < 60 * 60; i++) run.step();
            const player = seenIn(run)!;
            expect(lossOf(player)).toBeNull();
            expect(player.hasControl).toBe(true);
            expect(run.ships.alive.some((alive, i) => alive === 1 && run.ships.team[i] === 1 && run.ships.hasControl(i))).toBe(false);
            return true;
        });
        expect(won).toBe(true);
    });

    it.each([true, false])("goes with the probe only if the player's ship is inside its circle: %s", (inside) => {
        // With nobody to fight, and from the step it is called in.
        const steps = PROLOGUE_STEPS.map(({ arrives: _, ...step }) => step);
        const run = playScene({ ...PROLOGUE, steps }, 1, READS_ON);
        run.playing = stepAt("scavenging");
        run.begin();
        const warned = (words: string): boolean => {
            const seen = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells, undefined, run.probe);
            return hintsDue(PROLOGUE, steps[run.playing], shipIn(seen, PLAYER)!, seen, 1).some((line) => line.includes(words));
        };
        const { bodies } = run.world;
        const b = bodies.indexOf(run.ships.body(PLAYER));
        expect(warned("too close")).toBe(false);
        while (run.playing < stepAt("leaving")) run.step();
        expect(run.probe.here).toBe(true);
        if (inside) {
            bodies.x[b] = run.probe.middle.x + 80;
            bodies.y[b] = run.probe.middle.y;
        }
        const near = run.probe.leavesAt - 60 * 20;
        while (run.world.tick < near) run.step();
        expect(warned("not all inside")).toBe(!inside);
        while (run.playing === stepAt("leaving")) run.step();
        expect(run.lost).toBeNull();
        expect(run.probe.along).toBe(inside);
        // Left behind, it is still there to be seen.
        expect(seenIn(run)).toBeDefined();
        const seen = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells, undefined, run.probe);
        const gone = PROLOGUE.mishaps!.find(({ name }) => name === "probe")!;
        expect(gone.when(shipIn(seen, PLAYER)!, seen)).toBe(!inside);
        if (!inside) {
            // With no gunship to beat, another probe comes at once.
            expect(run.playing).toBe(stepAt("left_behind"));
            while (!run.probe.here) run.step();
            expect(run.playing).toBe(stepAt("gunship_beaten"));
            // Missed as well, it is followed by another.
            while (!run.probe.coming) run.step();
            for (let i = 0; i < 60; i++) run.step();
            const then = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells, undefined, run.probe);
            expect(steps[run.playing]!.remarks!(shipIn(then, PLAYER)!, then, spentOn(run))).toContain("gone without us too");
            while (!run.probe.here) run.step();
            expect(run.playing).toBe(stepAt("gunship_beaten"));
            bodies.x[b] = run.probe.middle.x + 80;
            bodies.y[b] = run.probe.middle.y;
            while (run.probe.here) run.step();
            expect(run.probe.along).toBe(true);
        }
        for (let i = 0; i < 60 * 10; i++) run.step();
        expect(run.playing).toBe(steps.length);
        expect(run.lost).toBeNull();
    });

    it("counts a raider with no guns as beaten only once it is out of control, or going away for good", () => {
        const run = playScene(PROLOGUE, 1, READS_ON);
        run.playing = stepAt("stripping_on");
        run.begin();
        run.playing = stepAt("fighting_back");
        run.step();
        const raider = run.ships.alive.length - 1;
        const { bodies } = run.world;
        const at = (ship: number): number => bodies.indexOf(run.ships.body(ship));
        const { modules, cores } = run.ships.currentStructure(raider);
        const wreck = (m: number): void => run.ships.damage.absorb(at(raider), m, modules[m]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        const isBeaten = (): boolean => {
            const seen = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells, undefined, run.probe);
            const { goal } = PROLOGUE_STEPS[stepAt("fighting_back")]!;
            return typeof goal === "function" && goal(shipIn(seen, PLAYER)!, seen, 1);
        };
        expect(isBeaten()).toBe(false);
        wreck(modules.findIndex((m) => m.spec.kind === "hullGun"));
        expect(run.ships.isDisarmed(raider)).toBe(true);
        bodies.x[at(raider)] = bodies.x[at(PLAYER)]! + 2500;
        for (const [vx, gone] of [
            [-20, false],
            [20, true],
        ] as const) {
            bodies.vx[at(raider)] = bodies.vx[at(PLAYER)]! + vx;
            expect(isBeaten()).toBe(gone);
        }
        bodies.x[at(raider)] = bodies.x[at(PLAYER)]! + 300;
        expect(isBeaten()).toBe(false);
        // Nor can the player, out of control for good, be left waiting on it.
        const copy = cloneBattle(run);
        const own = copy.world.bodies.indexOf(copy.ships.body(PLAYER));
        const mine = copy.ships.currentStructure(PLAYER);
        for (let i = 0; i < 60 * 70 && copy.lost === null; i++) {
            // Knocked out rather than destroyed, which would be a loss of its own.
            const { damage } = copy.ships;
            for (const core of mine.cores) damage.absorb(own, core, damage.capacityLeft(own, core) - 0.2 * damage.capacityOf(own, core));
            copy.world.bodies.x[copy.world.bodies.indexOf(copy.ships.body(raider))] = copy.world.bodies.x[own]! + 300;
            copy.step();
        }
        expect(copy.lost).toBe("ship");
        for (const core of cores) wreck(core);
        expect(isBeaten()).toBe(true);
    });

    it("holds the gun derelict still, and strips one of its guns first", { timeout: 60_000 }, () => {
        const run = prologue(31);
        playTo(run, stepAt("grabbing_wreck"));
        const body = (ship: number): number => run.world.bodies.indexOf(run.ships.body(ship));
        expect(body(PLAYER)).not.toBe(body(GUN_DERELICT));
        // Nothing is said of its guns until the claw has hold.
        playTo(run, STRIPPING);
        const kinds = (): string[] => run.ships.currentStructure(PLAYER).modules.map((m) => m.spec.kind);
        const limit = run.ran + LIMITS["claiming_gun_derelict"]! * 60;
        expect(body(PLAYER)).toBe(body(GUN_DERELICT));
        const parts = kinds().length;
        while (kinds().filter((kind) => kind === "hullGun").length > 1 && run.ran < limit) run.step();
        // Down to its walls, with nothing else gone yet.
        expect(kinds()).toHaveLength(parts);
        expect(Math.abs(run.world.bodies.angularVel[body(PLAYER)]!)).toBeLessThan(0.05);

        // It is not done, nor is the kind learnt, until the walls are down too.
        const learnt = (): ShipModuleKind[] => learntBy({ takenApart: run.ships.takenApart[PLAYER]! });
        expect(run.playing).toBe(STRIPPING);
        expect(learnt()).not.toContain("hullGun");
        playTo(run, STRIPPING + 1);
        expect(learnt()).toEqual(expect.arrayContaining(["engine", "claw", "hullGun"]));
    });

    it("asks for the wreck to be grabbed again if it is let go of, until a gun is learnt", () => {
        const run = prologue(31);
        playTo(run, STRIPPING);
        const remark = (): string | undefined => {
            const seen = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells);
            return PROLOGUE_STEPS[STRIPPING]!.remarks!(shipIn(seen, PLAYER)!, seen, spentOn(run));
        };
        expect(remark()).toBeUndefined();
        give(run, { kind: "stop", ships: [PLAYER] });
        for (let i = 0; i < 60; i++) run.step();
        expect(remark()).toContain("lost hold");
        expect(run.playing).toBe(STRIPPING);
    });

    it.each(["redesigning", "fitting_claw", "learning_raiders_gun", "building_gun", "building_big_gun"])(
        "waits in %s for the player to build",
        (name) => {
            const run = playScene(PROLOGUE, 1, READS_ON);
            playTo(run, stepAt("first_move"));
            run.playing = stepAt(name);
            run.world.bodies.angularVel[run.world.bodies.indexOf(run.ships.body(PLAYER))] = 0;
            const from = run.playing;
            for (let i = 0; i < 60; i++) run.step();
            expect(run.playing).toBe(from);
        },
    );

    it("goes nowhere when told to with no engine, then spins as soon as it has one, and can be stopped however long it is left to", () => {
        const run = playScene(PROLOGUE, 1, READS_ON);
        playTo(run, stepAt("first_move"));
        const { bodies } = run.world;
        const b = bodies.indexOf(run.ships.body(PLAYER));
        for (let i = 0; i < 60 * 20; i++) run.step();
        expect(run.playing).toBe(stepAt("first_move"));
        give(run, { kind: "order", ships: [PLAYER], order: { kind: "waypoint", target: CLAW_DERELICT }, append: false });
        for (let i = 0; i < 6; i++) run.step();
        playTo(run, stepAt("first_engine"));
        expect([bodies.vx[b], bodies.vy[b], bodies.angularVel[b]]).toEqual([0, 0, 0]);
        // Right round once, or about that, before anything is said of it.
        let turned = 0;
        while (run.playing < stepAt("spinning") && turned < 20) {
            run.step();
            turned += bodies.angularVel[b]! * run.dt;
        }
        expect(turned / (2 * Math.PI)).toBeCloseTo(1, 0);
        const one = bodies.angularVel[b]!;
        playTo(run, stepAt("both_engines"));
        const both = bodies.angularVel[b]!;
        expect(both).toBeGreaterThan(one);
        playTo(run, stepAt("redesigning"));
        const two = bodies.angularVel[b]!;
        expect(two).toBeGreaterThan(both + 0.5);
        for (let i = 0; i < 60 * 120; i++) run.step();
        expect(run.playing).toBe(stepAt("redesigning"));
        // Its engines are the player's to command, so are never cut for them, and it keeps by the wreck.
        const left = bodies.angularVel[b]!;
        expect(left).toBeGreaterThan(two * 3);
        const wreck = bodies.indexOf(run.ships.body(CLAW_DERELICT));
        expect(Math.hypot(bodies.x[wreck]! - bodies.x[b]!, bodies.y[wreck]! - bodies.y[b]!)).toBeLessThan(100);
        // Nor does it knock off the claw the player is to be sent for.
        expect(run.ships.currentStructure(CLAW_DERELICT).modules.some(({ spec }) => spec.kind === "claw")).toBe(true);
        // Nor is anything said of a design the player has not touched.
        const seen = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells);
        expect(PROLOGUE_STEPS[run.playing]!.remarks!(shipIn(seen, PLAYER)!, seen, 60)).toBeUndefined();
        // As fast as it gets, and the player's engines in the right places still stop it, whatever its doctrine.
        const { doctrine: _, ...plain } = REDESIGN;
        give(run, { kind: "remodel", ships: [PLAYER], blueprint: plain });
        for (let i = 0; i < 60 * 65 && run.playing === stepAt("redesigning"); i++) run.step();
        expect(run.playing).toBe(stepAt("closing_in"));
        for (let i = 0; i < 12; i++) run.step();
        // Only then is it told to resist spinning, for the claw's sake.
        expect(run.ships.ownDoctrines[PLAYER]!.approach.spinResist).toBe(1);
        expect(run.ships.currentStructure(PLAYER).engines).toHaveLength(4);
    });

    it.each(["first_move", "setting_off", "first_engine", "setting_off_again", "second_engine", "both_engines"])(
        "gives up on the companion's engines for a design the player sends in %s",
        { timeout: 30_000 },
        (during) => {
            const run = playScene(PROLOGUE, 1, READS_ON);
            give(run, { kind: "skipIntroduction" });
            run.step();
            expect(run.playing).toBe(stepAt("first_move"));
            expect(run.finished[stepAt("waking")]).toBe(run.ran);
            if (during !== "first_move") {
                give(run, { kind: "order", ships: [PLAYER], order: { kind: "waypoint", target: CLAW_DERELICT }, append: false });
                playTo(run, stepAt(during));
                for (let i = 0; i < 30; i++) run.step();
            }
            expect(run.playing).toBe(stepAt(during));
            give(run, { kind: "remodel", ships: [PLAYER], blueprint: REDESIGN });
            for (let i = 0; i < 12; i++) run.step();
            expect(run.playing).toBe(stepAt("own_design"));
            playTo(run, stepAt("closing_in"));
            expect(run.playing).toBe(stepAt("closing_in"));
            expect(wasSkipped(run, stepAt("redesigning"))).toBe(true);
            expect(run.ships.currentStructure(PLAYER).engines).toHaveLength(4);
        },
    );

    it("skips nothing once the introduction is over", () => {
        const run = playScene(PROLOGUE, 1, READS_ON);
        run.playing = stepAt("closing_in");
        run.begin();
        give(run, { kind: "skipIntroduction" });
        run.step();
        expect(run.playing).toBe(stepAt("closing_in"));
    });

    /** The words of `taking_claw`, in order, for a ship redesigned as `design`, and as `better` once told to work on it. */
    const toldTaking = (design: Blueprint, better?: Blueprint): string[] => {
        const hold: Command = { kind: "order", ships: [PLAYER], order: { kind: "waypoint", target: CLAW_DERELICT }, append: false };
        const run = playScene(PROLOGUE, 1, {
            ...READS_ON,
            first_move: () => [hold],
            redesigning: () => [{ kind: "remodel", ships: [PLAYER], blueprint: design }],
        });
        playTo(run, stepAt("spotting_claw"));
        const taking = stepAt("taking_claw");
        while (run.playing < taking) run.step();
        const step = PROLOGUE_STEPS[taking]!;
        const seen = new Snapshot();
        const said: string[] = [];
        const until = run.ran + 60 * 150;
        while (run.playing === taking && run.ran < until) {
            run.step();
            if (run.ran % 6 > 0) continue;
            capture(seen, run.world, run.ships, run.projectiles, run.beams, run.wells);
            const player = shipIn(seen, PLAYER)!;
            for (const line of [...hintsDue(PROLOGUE, step, player, seen, spentOn(run)), step.remarks!(player, seen, spentOn(run))]) {
                if (line === undefined || said.includes(line)) continue;
                said.push(line);
                if (line.includes("not settling") && better !== undefined)
                    give(run, { kind: "remodel", ships: [PLAYER], blueprint: better });
            }
        }
        expect(run.playing).toBe(taking + 1);
        return said.map((line) => line.split(/[.!]/)[0]!);
    };

    it("jumps for the claw without another word from a ship that is steady, or soon is", () => {
        for (const design of [LEAPT_FROM, REDESIGN]) expect(toldTaking(design)).toEqual(["Jumping", "Made it"]);
    });

    it("suggests more work on a ship that does not settle, and jumps once that has steadied it", () => {
        const astern = { ...REDESIGN, name: "Astern Only", modules: REDESIGN.modules.slice(0, 3) };
        expect(toldTaking(astern, LEAPT_FROM)).toEqual(["We're not settling", "Jumping", "Made it"]);
    });

    it.each([CLAW_DERELICT, GUN_DERELICT])(
        "builds a redesign ordered while the companion waits at the edge to jump, then sent to %i",
        (to) => {
            const hold: Command = { kind: "order", ships: [PLAYER], order: { kind: "waypoint", target: CLAW_DERELICT }, append: false };
            const run = playScene(PROLOGUE, 1, { ...READS_ON, first_move: () => [hold], redesigning: () => [] });
            playTo(run, stepAt("redesigning"));
            // From here, it ends up almost still enough, and so stays waiting.
            for (let i = 0; i < 60 * 5; i++) run.step();
            const { doctrine: _, ...plain } = REDESIGN;
            give(run, { kind: "remodel", ships: [PLAYER], blueprint: plain });
            const companion = () => run.ships.robots.on(run.world.bodies.indexOf(run.ships.body(PLAYER)))!.find((robot) => robot.companion);
            const taking = stepAt("taking_claw");
            for (let i = 0; i < 60 * 80 && !(run.playing === taking && spentOn(run) > 12 && companion()!.bound >= 0); i++) run.step();
            expect(companion()!.bound).toBe(CLAW_DERELICT);
            give(run, { kind: "remodel", ships: [PLAYER], blueprint: LEAPT_FROM });
            give(run, { ...hold, order: { kind: "waypoint", target: to } });
            for (let i = 0; i < 60 * 40; i++) run.step();
            expect(run.ships.isRefitting(PLAYER)).toBe(false);
            expect(run.ships.currentStructure(PLAYER).engines).toHaveLength(6);
        },
    );

    it("coasts while the companion jumps back, rather than move out from under it", () => {
        const hold: Command = { kind: "order", ships: [PLAYER], order: { kind: "waypoint", target: CLAW_DERELICT }, append: false };
        // Begun here, the ship was once a little over 1 m/s off what it wanted, and its companion missed it.
        const run = playScene(PROLOGUE, 3, { ...READS_ON, first_move: () => [hold] });
        playTo(run, stepAt("redesigning"));
        for (let i = 0; i < 1308; i++) run.step();
        const { doctrine: _, ...plain } = LEAPT_FROM;
        const lopsided = { ...plain.modules[1]!, y: -1.25, id: 100 } as ModuleSpec;
        const modules = [...plain.modules.slice(0, 2), lopsided, ...plain.modules.slice(2)];
        give(run, { kind: "remodel", ships: [PLAYER], blueprint: { ...plain, modules } });
        const home = stepAt("fitting_claw");
        for (let i = 0; i < 60 * 150 && run.playing < home; i++) {
            run.step();
            expect(run.ships.leapers.some(({ adrift }) => adrift)).toBe(false);
        }
        expect(run.playing).toBe(home);
    });

    it.each([5, 18])("never goes on from the claw without claws learnt, rammed at %i m/s", (speed) => {
        const run = prologue(31);
        const taking = stepAt("taking_claw");
        playTo(run, taking);
        const { bodies } = run.world;
        const at = (ship: number): number => bodies.indexOf(run.ships.body(ship));
        const [us, wreck] = [at(PLAYER), at(CLAW_DERELICT)];
        const claw = run.ships.currentStructure(CLAW_DERELICT).modules.find((m) => m.spec.kind === "claw")!;
        const [cos, sin] = [Math.cos(bodies.angle[wreck]!), Math.sin(bodies.angle[wreck]!)];
        bodies.x[us] = bodies.x[wreck]! + cos * (claw.spec.x + 25);
        bodies.y[us] = bodies.y[wreck]! + sin * (claw.spec.x + 25);
        bodies.vx[us] = bodies.vx[wreck]! - cos * speed;
        bodies.vy[us] = bodies.vy[wreck]! - sin * speed;
        const { hints } = PROLOGUE_STEPS[taking]!;
        const seen = new Snapshot();
        let told = false;
        const until = run.ran + 60 * 100;
        while (run.playing === taking && !told && run.lost === null && run.ran < until) {
            run.step();
            if (run.ran % 30 > 0) continue;
            capture(seen, run.world, run.ships, run.projectiles, run.beams, run.wells);
            told = hints!.some(({ when, says }) => says.includes("knocked the claw clean off") && when(shipIn(seen, PLAYER)!, seen, 60));
        }
        const learnt = learntBy({ takenApart: run.ships.takenApart[PLAYER]! }).includes("claw");
        expect([run.playing > taking, learnt, told]).toEqual(speed === 18 ? [false, false, true] : [true, true, false]);
    });

    it("rings the guns wherever they are", () => {
        const run = prologue(31);
        playTo(run, stepAt("first_move"));
        const { shows } = PROLOGUE_STEPS[STRIPPING]!;
        const seen = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells);
        expect(shows!(seen)).toEqual([GUN_DERELICT]);
        seen.shipCount--;
        expect(shows!(seen)).toEqual([]);
    });

    /** Destroy every gun on ship `ship`, down to nothing to take apart. */
    const smashGuns = (run: ScenePlay, ship: number): void => {
        const b = run.world.bodies.indexOf(run.ships.body(ship));
        run.ships.hullDesign[b]!.modules.forEach(({ spec }, m) => {
            if (spec.kind === "hullGun") run.ships.damage.absorb(b, m, 1e15);
        });
    };
    const raidersIn = (run: ScenePlay): number => {
        const { alive, team } = run.ships;
        return alive.filter((_, i) => i > GUN_DERELICT && team[i] === 1 && run.ships.hasControl(i)).length;
    };
    /** The steps `run` has been through from `from` on, but for those it left out. */
    const wentThrough = (run: ScenePlay, from: string): string[] =>
        PROLOGUE_STEPS.slice(0, run.playing)
            .filter((_, i) => i >= stepAt(from) && !wasSkipped(run, i))
            .map(({ name }) => name);

    it("circles a gun knocked off whole, says so, and learns from it by itself", { timeout: 60_000 }, () => {
        const run = prologue(9);
        playTo(run, stepAt("grabbing_wreck"));
        give(run, { kind: "stop", ships: [PLAYER] });
        const { remarks, shows } = PROLOGUE_STEPS[run.playing]!;
        const look = (): Snapshot => capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells);
        const remark = (seen: Snapshot): string | undefined => remarks!(shipIn(seen, PLAYER)!, seen, spentOn(run));
        expect(remark(look())).toBeUndefined();
        // What the gun ahead hangs by.
        const b = run.world.bodies.indexOf(run.ships.body(GUN_DERELICT));
        const holds = run.ships.hullDesign[b]!.modules.findIndex(({ spec }) => spec.kind === "structure");
        run.ships.damage.absorb(b, holds, 1e12);
        for (let i = 0; i < 60; i++) run.step();
        const seen = look();
        const gun = run.ships.alive.length - 1;
        expect(shows!(seen)).toEqual([GUN_DERELICT, gun]);
        expect(remark(seen)).toContain("I've circled it");
        give(run, { kind: "order", ships: [PLAYER], order: { kind: "scavenge", target: gun }, append: false });
        // So light a thing takes some catching.
        for (let i = 0; i < 60 * 150 && run.playing === stepAt("grabbing_wreck"); i++) run.step();
        playTo(run, stepAt("building_gun"));
        expect(wentThrough(run, "grabbing_wreck")).toEqual(["grabbing_wreck", "claiming_loose_gun", "company"]);
        expect(raidersIn(run)).toBe(1);
        // Had it been too battered, the one still on the wreck would have been next.
        const after = look();
        const spoilt = { ...shipIn(after, PLAYER)!, takenApart: { hullGun: { parts: 1, sound: 0.2 } } };
        expect(PROLOGUE_STEPS[stepAt("claiming_loose_gun")]!.remarks!(spoilt, after, 1)).toContain("There's another");
    });

    it.each([1, 2])("has a player who got no gun outlast a raider low on fuel, and take its gun: seed %i", { timeout: 60_000 }, (seed) => {
        const run = prologue(seed);
        playTo(run, STRIPPING);
        smashGuns(run, PLAYER);
        playTo(run, stepAt("outlasting_raider"));
        for (let i = 0; i < 60; i++) run.step();
        // The raider's gun is no reason to stop telling the player that they can go back.
        const seen = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells);
        expect(PROLOGUE.mishaps!.find(({ when }) => when(shipIn(seen, PLAYER)!, seen))?.name).toBe("guns");
        playTo(run, stepAt("building_gun") + 1);
        expect(run.lost).toBeNull();
        expect(run.ships.currentStructure(PLAYER).modules.some(({ spec }) => spec.kind === "hullGun")).toBe(true);
        expect(wentThrough(run, "claiming_gun_derelict")).toEqual([
            "claiming_gun_derelict",
            "guns_wasted",
            "outlasting_raider",
            "taking_raiders_gun",
            "learning_raiders_gun",
        ]);
        // That raider is beaten already, so the story goes on to the next two.
        expect(PROLOGUE_STEPS[run.playing]!.name).toBe("building_big_gun");
    });

    it.each([true, false])(
        "does not say that a raider knocked out early, its gun left %s, is out of fuel",
        { timeout: 60_000 },
        (isLeft) => {
            const run = prologue(1);
            playTo(run, STRIPPING);
            smashGuns(run, PLAYER);
            playTo(run, stepAt("outlasting_raider"));
            for (let i = 0; i < 60; i++) run.step();
            const i = run.ships.alive.length - 1;
            if (!isLeft) smashGuns(run, i);
            const b = run.world.bodies.indexOf(run.ships.body(i));
            run.ships.damage.absorb(
                b,
                run.ships.hullDesign[b]!.modules.findIndex(({ spec }) => spec.kind === "core"),
                1e15,
            );
            for (let i = 0; i < 30; i++) run.step();
            expect(PROLOGUE_STEPS[run.playing]!.name).toBe(isLeft ? "taking_wrecks_gun" : "still_unarmed");
            expect(wentThrough(run, "outlasting_raider")).toEqual(["outlasting_raider"]);
        },
    );

    it("sends the last two raiders after a player with no gun at all, and the FTL probe if they live", { timeout: 60_000 }, () => {
        const run = prologue(1);
        playTo(run, STRIPPING);
        smashGuns(run, PLAYER);
        playTo(run, stepAt("taking_raiders_gun"));
        smashGuns(run, run.ships.alive.length - 1);
        playTo(run, stepAt("still_unarmed"));
        for (let i = 0; i < 60; i++) run.step();
        const { alive, team } = run.ships;
        expect(alive.filter((_, i) => i > GUN_DERELICT && team[i] === 1 && run.ships.hasControl(i))).toHaveLength(3);
        // Most who meet them are killed. One who is not has only so long to last, whatever they still have in them.
        const seen = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells);
        const { goal } = PROLOGUE_STEPS[run.playing]!;
        const isOver = (spent: number): boolean => (goal as Exclude<typeof goal, string>)(shipIn(seen, PLAYER)!, seen, spent);
        expect([60, 420].map(isOver)).toEqual([false, true]);
        for (const i of [alive.length - 2, alive.length - 1]) {
            const b = run.world.bodies.indexOf(run.ships.body(i));
            const core = run.ships.hullDesign[b]!.modules.findIndex(({ spec }) => spec.kind === "core");
            run.ships.damage.absorb(b, core, 1e15);
        }
        playTo(run, stepAt("scavenging"));
        expect(run.lost).toBeNull();
        expect(wentThrough(run, "taking_raiders_gun")).toEqual(["taking_raiders_gun", "still_unarmed"]);
        for (let i = 0; i < 60; i++) run.step();
        expect(run.probe.coming).toBe(true);
        // A gun learnt from what is left of them comes as news, having been given up on.
        const skipped = run.finished.map((_, i) => i).filter((i) => wasSkipped(run, i));
        expect(isNews(PROLOGUE, "hullGun", run.playing, skipped)).toBe(true);
        expect(isNews(PROLOGUE, "hullGun", run.playing, [...skipped, stepAt("still_unarmed")])).toBe(false);
        expect(isNews(PROLOGUE, "claw", run.playing, skipped)).toBe(false);
    });

    it("does not take work on a part of the player's own ship for a hold of the wreck", { timeout: 60_000 }, () => {
        const run = prologue(1);
        playTo(run, stepAt("grabbing_wreck"));
        // Out of reach of it, taking the claw and an engine or two back off.
        give(run, { kind: "stop", ships: [PLAYER] });
        give(run, { kind: "remodel", ships: [PLAYER], blueprint: REDESIGN });
        const isHalfDone = (): boolean => run.ships.currentStructure(PLAYER).modules.some(({ shell }) => shell !== undefined);
        for (let i = 0; i < 60 * 60 && !isHalfDone(); i++) run.step();
        expect(isHalfDone()).toBe(true);
        for (let i = 0; i < 6; i++) run.step();
        expect(PROLOGUE_STEPS[run.playing]!.name).toBe("grabbing_wreck");
    });

    it("has the page tell of going back once something has gone badly wrong, and nobody in it speak of that", () => {
        const run = prologue(31);
        playTo(run, stepAt("first_move"));
        const seen = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells);
        const player = shipIn(seen, PLAYER)!;
        const wrong = (ship: ShipView = player): string[] =>
            PROLOGUE.mishaps!.filter(({ when }) => when(ship, seen)).map(({ name }) => name);
        expect(wrong()).toEqual([]);
        expect(wrong({ ...player, leap: { at: "adrift", x: 0, y: 0 } as NonNullable<ShipView["leap"]> })).toEqual(["companion"]);
        seen.shipCount = 1;
        expect(wrong()).toEqual(["claw", "guns"]);
        const takenApart = { claw: { parts: 9, sound: 0 }, hullGun: { parts: 1, sound: 1 } };
        expect(wrong({ ...player, takenApart })).toEqual([]);
        const lines = PROLOGUE_STEPS.flatMap(({ says = [], hints = [] }) => [...says, ...hints.map((hint) => hint.says)]);
        expect(lines.filter((line) => /timeline|wind back/i.test(line))).toEqual([]);
    });

    it("is lost with the core, worn down or cut away, or with the companion", () => {
        const run = prologue(31);
        playTo(run, stepAt("second_engine"));
        const player = (): ShipView =>
            shipIn(capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells), PLAYER)!;
        const well = player();
        expect(lossOf(well)).toBeNull();
        expect(lossOf({ ...well, bayRobots: well.bayRobots!.map(() => 0) })).toBe("companion");
        expect(lossOf(undefined)).toBe("core");
        const core = well.currentStructure.modules.findIndex((m) => m.spec.kind === "core");
        expect(lossOf({ ...well, integrity: well.integrity.map((left, m) => (m === core ? 0 : left)) })).toBe("core");
        const rest = subDesign(
            well.currentStructure,
            well.currentStructure.modules.map((_, m) => m).filter((m) => m !== core),
        );
        // Neither is on what is left: the core is what is said.
        expect(lossOf({ ...well, currentStructure: rest, integrity: rest.modules.map(() => 1), bayRobots: [] })).toBe("core");
    });

    it("stays lost, though the companion patches up the core", () => {
        const run = prologue(31);
        playTo(run, stepAt("grabbing_wreck"));
        expect(run.lost).toBeNull();
        const b = run.world.bodies.indexOf(run.ships.body(PLAYER));
        const core = run.ships.currentStructure(PLAYER).modules.findIndex((m) => isCompanionCore(m.spec));
        run.ships.damage.absorb(b, core, run.ships.currentStructure(PLAYER).modules[core]!.stats.hitPoints * DAMAGE_ENERGY_PER_KG);
        // As though it came back to a core already destroyed, rather than being on it, and lost with it.
        run.ships.robots.on(b)!.find((robot) => robot.companion)!.stood = 0;
        for (let i = 0; i < 6; i++) run.step();
        expect(run.lost).toBe("core");
        for (let i = 0; i < 60 * 10; i++) run.step();
        const player = shipIn(capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells), PLAYER)!;
        // Patched, which is what makes this worth holding to.
        expect(lossOf(player)).not.toBe("core");
        expect(run.lost).toBe("core");
    });

    /** What the companion says of a first redesign with `engines`, until the step is over or `seconds` are. */
    const saidOf = (engines: readonly (readonly [x: number, y: number, angle: number])[], seconds: number, forgets = false) => {
        const redesigned: Script = {
            ...READS_ON,
            first_move: () => [{ kind: "order", ships: [PLAYER], order: { kind: "waypoint", target: CLAW_DERELICT }, append: false }],
            redesigning: (player) => {
                const from = blueprintOf(player.blueprint!)!;
                const placed = engines.map(([x, y, angle], k): ModuleSpec => {
                    return { kind: "engine", x, y, angle, length: 0.5, width: 0.5, nozzle: 0.5, id: 200 + k };
                });
                return [{ kind: "remodel", ships: [PLAYER], blueprint: { ...from, modules: [from.modules[0]!, ...placed] } }];
            },
        };
        const at = stepAt("redesigning");
        const run = playScene(PROLOGUE, 1, redesigned);
        while (run.playing < at) run.step();
        const { remarks, hints } = PROLOGUE_STEPS[at]!;
        const said: string[] = [];
        const say = (line: string | undefined): void => {
            if (line !== undefined && said.at(-1) !== line) said.push(line);
        };
        let hasForgotten = !forgets;
        while (run.playing === at && spentOn(run) < seconds) {
            // As a save from before it was kept has it.
            if (!hasForgotten && run.handling!.isChanged) {
                run.handling = null;
                hasForgotten = true;
            }
            for (let i = 0; i < 6; i++) run.step();
            if (run.playing !== at) break;
            const seen = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells);
            const player = shipIn(seen, PLAYER)!;
            for (const { when, says } of PROLOGUE.calls!) if (when(player, seen) && !said.includes(says[0]!)) say(says[0]);
            say(circlingNews(PROLOGUE, run) ?? remarks!(player, seen, spentOn(run), run.handling));
            const nudges = hints![0]!.when(player, seen, spentOn(run), run.handling);
            // Not while what was asked for is being built, or seems to be working.
            if (nudges) expect([player.refitting, run.handling!.verdict]).not.toEqual([true, "slower"]);
        }
        return { said: said.map((line) => line.split(/[.,]/)[0]), isDone: run.playing > at };
    };
    const TRYING = "Okay";
    const WORKING = "That seems to be working";

    it.each([
        ["no engines", [], ["We're definitely going to need some engines", TRYING, "It's stopped getting worse"]],
        ["one through the middle", [[-2.25, 0, Math.PI]], [TRYING, "It's stopped getting worse"]],
        [
            "more turning it the same way",
            [-1.75, -1.25, -0.75].map((y) => [-2.25, y, Math.PI]),
            [TRYING, "That doesn't seem to have helped"],
        ],
        ["one turning it the other way", [[-2.25, 1.75, Math.PI]], [TRYING, WORKING, "Oh"]],
    ] as const)("judges a redesign with %s by how the ship then moves, and waits for another", (_, engines, lines) => {
        expect(saidOf(engines as Parameters<typeof saidOf>[0], 70)).toEqual({ said: lines, isDone: false });
    });

    it("owns up to hitting a wreck, until there are enemies to worry about", () => {
        const run = playScene(PROLOGUE, 1, READS_ON);
        playTo(run, stepAt("first_move"));
        const { bodies } = run.world;
        const at = (ship: number): number => bodies.indexOf(run.ships.body(ship));
        expect(crashNews(PROLOGUE, run)).toEqual([]);
        bodies.x[at(PLAYER)] = bodies.x[at(CLAW_DERELICT)]! - 12;
        bodies.y[at(PLAYER)] = bodies.y[at(CLAW_DERELICT)]!;
        bodies.vx[at(PLAYER)] = 6;
        for (let i = 0; i < 60 * 3 && run.crashedAt === null; i++) run.step();
        expect(crashNews(PROLOGUE, run).join()).toContain("we hit the wreck");
        expect(crashNews(PROLOGUE, Object.assign(Object.create(run), { playing: stepAt("stripping_on") }))).toEqual([]);
        for (let i = 0; i < 60 * 6; i++) run.step();
        expect(crashNews(PROLOGUE, run)).toEqual([]);
    });

    /** One in the middle of each side, which turn it neither way. */
    const MIDDLES = [
        [-2.25, 0, Math.PI],
        [2.25, 0, 0],
        [0, 2.25, Math.PI / 2],
        [0, -2.25, -Math.PI / 2],
    ] as const;

    it("does not leave a ship turning round and round, too slowly to call spinning, without a word", () => {
        const { said, isDone } = saidOf([...MIDDLES, [-2.25, 1.25, Math.PI]], 220);
        expect(said).toEqual([TRYING, WORKING, "Oh", "Looks like we're spinning again", "We need engines that can turn us either way"]);
        expect(isDone).toBe(false);
    });

    it("says so in later steps too, but not while the companion is at work, nor once a raider is coming", () => {
        const toldAt = (step: string): string | undefined => {
            const run = prologue(1);
            playTo(run, stepAt(step));
            const { bodies } = run.world;
            for (let i = 0; i < 60 * 14; i++) {
                bodies.angularVel[bodies.indexOf(run.ships.body(PLAYER))] = 0.8;
                run.step();
            }
            return circlingNews(PROLOGUE, run);
        };
        expect(toldAt("taking_claw") ?? "").toContain("spinning again");
        // Building the claw.
        expect(toldAt("fitting_claw")).toBeUndefined();
        expect(toldAt("stripping_on")).toBeUndefined();
    });

    it("knows a spin by how far round it goes without going back, however slow", () => {
        const view = (angularVel: number): ShipView => ({ angularVel, aboard: [1] }) as unknown as ShipView;
        const turning = (speed: number, seconds: number): Circling | null => {
            let circling: Circling | null = null;
            for (let t = 0; t < seconds * 10; t++) circling = circlingOf(circling, view(speed), 0.1);
            return circling;
        };
        expect(isStuck(turning(0.01, 600))).toBe(false);
        expect(isStuck(turning(0.01, 640))).toBe(true);
        expect(isStuck(turning(5, 5))).toBe(false);
        expect(isStuck(turning(5, 11))).toBe(true);
        expect(isStuck(circlingOf(turning(0.01, 640), view(-0.01), 0.1))).toBe(false);
    });

    it("goes on from a redesign that can stop the ship and keep it stopped", () => {
        const pair = [-1.75, 1.75].map((y) => [-2.25, y, Math.PI] as const);
        expect(saidOf(pair, 75)).toEqual({ said: [TRYING, WORKING], isDone: true });
    });

    it("goes on from a save made while such a redesign was being built, with no record of how the ship handled", () => {
        const pair = [-1.75, 1.75].map((y) => [-2.25, y, Math.PI] as const);
        expect(saidOf(pair, 90, true).isDone).toBe(true);
    });

    it("warns of a spinning wreck the ship is sent after, and of none it is not", () => {
        const run = prologue(31);
        playTo(run, stepAt("grabbing_wreck"));
        const wreck = run.world.bodies.indexOf(run.ships.body(GUN_DERELICT));
        const warning = (): readonly string[] => {
            const seen = capture(new Snapshot(), run.world, run.ships, run.projectiles, run.beams, run.wells);
            return hintsDue(PROLOGUE, undefined, shipIn(seen, PLAYER)!, seen, 1);
        };
        for (let i = 0; i < 6; i++) run.step();
        expect(warning()).toEqual([]);
        run.world.bodies.angularVel[wreck] = -2.5;
        expect(warning().join()).toContain("spinning fast");
        give(run, { kind: "stop", ships: [PLAYER] });
        run.step();
        expect(warning()).toEqual([]);
    });

    it("plays on in a copy as it does in the original", { timeout: 30_000 }, () => {
        const run = prologue(31);
        playTo(run, stepAt("first_move"));
        const copy = cloneBattle(run);
        playTo(run, stepAt("redesigning"));
        expect(copy.playing).toBe(stepAt("first_move"));
        playTo(copy, stepAt("redesigning"));
        expect(copy.finished).toEqual(run.finished);
    });
});
