import { describe, expect, it } from "vitest";
import { Bodies } from "../sim/bodies.js";
import { Collisions, Contacts, OUTLET_A, RESTITUTION, ROCK_DAMPING, Stab, findContacts, resolveContacts } from "../sim/collision.js";
import { bodySpec, compileBlueprint, hullMountGeometry, rockModule, type ShipDesign } from "../sim/index.js";
import { OWN_LAYERS, WEAPONS_LAYER, type HullDesigns } from "../sim/hull.js";
import { CORVETTE, DINKY, RAIL_CORVETTE, SALVAGER } from "../scenarios/blueprints.js";
import { ram } from "../scenarios/ram.js";

/**
 * Hulls meeting each other.
 *
 * The geometry half asks what the shot tests already ask — did these two
 * really meet, or only their bounding circles — and the physics half is the
 * invariants: momentum and angular momentum are conserved across an impulse,
 * and two hulls that met are coming apart afterwards.
 */

const corvette: ShipDesign = compileBlueprint(CORVETTE);
const dinky: ShipDesign = compileBlueprint(DINKY);

/** How far the corvette's hull reaches behind its centre of mass (`stern`) and ahead of it (`nose`). */
function extent(design: ShipDesign): { stern: number; nose: number } {
    let stern = 0;
    let nose = 0;
    for (const m of design.modules) {
        const s = bodySpec(m.spec);
        const c = Math.cos(m.angle);
        const n = Math.sin(m.angle);
        for (const [u, v] of [
            [1, 1],
            [1, -1],
            [-1, 1],
            [-1, -1],
        ] as const) {
            const x = m.x + ((u * s.length) / 2) * c - ((v * s.width) / 2) * n;
            if (-x > stern) stern = -x;
            if (x > nose) nose = x;
        }
    }
    return { stern, nose };
}

/**
 * The corvette is 16 m across, inside a bounding circle of about 17 m, and
 * about 31.5 m long. So two of them nose to tail are clear at its length apart
 * and overlapping at anything less, and two abeam at 20 m have circles that
 * overlap by a good margin with four metres of vacuum between the hulls.
 */
const NOSE_TO_TAIL = extent(corvette).stern + extent(corvette).nose;
/** How far the corvette's stern is behind its centre. */
const TAIL = extent(corvette).stern;

interface Ship {
    design: ShipDesign;
    x: number;
    y: number;
    angle?: number;
    vx?: number;
    vy?: number;
    spin?: number;
    /** Immovable, like a test fixture's battery. */
    fixed?: boolean;
}

function world(...ships: Ship[]): { bodies: Bodies; hulls: HullDesigns; contacts: Contacts } {
    const bodies = new Bodies();
    const designs: ShipDesign[] = [];
    for (const ship of ships) {
        bodies.create({
            x: ship.x,
            y: ship.y,
            angle: ship.angle ?? 0,
            vx: ship.vx ?? 0,
            vy: ship.vy ?? 0,
            angularVel: ship.spin ?? 0,
            mass: ship.fixed === true ? 0 : ship.design.mass,
            inertia: ship.fixed === true ? 0 : ship.design.inertia,
            radius: ship.design.radius,
        });
        designs.push(ship.design);
    }
    const hulls: HullDesigns = { designOf: (body) => designs[body] ?? null };
    return { bodies, hulls, contacts: new Contacts() };
}

/** Total linear momentum, which an impulse between two bodies cannot change. */
function momentum(bodies: Bodies): { x: number; y: number } {
    let x = 0;
    let y = 0;
    for (let i = 0; i < bodies.highWater; i++) {
        if (bodies.alive[i] === 0) continue;
        x += bodies.mass[i]! * bodies.vx[i]!;
        y += bodies.mass[i]! * bodies.vy[i]!;
    }
    return { x, y };
}

/** Total angular momentum about the origin, spin included. */
function angularMomentum(bodies: Bodies): number {
    let total = 0;
    for (let i = 0; i < bodies.highWater; i++) {
        if (bodies.alive[i] === 0) continue;
        total += bodies.mass[i]! * (bodies.x[i]! * bodies.vy[i]! - bodies.y[i]! * bodies.vx[i]!);
        total += bodies.inertia[i]! * bodies.angularVel[i]!;
    }
    return total;
}

describe("finding contacts", () => {
    it("finds nothing between hulls that are clear of each other", () => {
        const w = world({ design: corvette, x: 0, y: 0 }, { design: corvette, x: 400, y: 0 });
        findContacts(w.bodies, w.hulls, w.contacts);
        expect(w.contacts.count).toBe(0);
    });

    it("finds nothing when only the bounding circles meet", () => {
        // The point of testing the hull rather than the circle. A corvette's circle
        // reaches its bow, so two of them abeam overlap as circles while their
        // hulls are four metres of vacuum apart.
        const abeam = 20;
        expect(abeam).toBeLessThan(corvette.radius * 2);
        const w = world({ design: corvette, x: 0, y: 0 }, { design: corvette, x: 0, y: abeam });

        findContacts(w.bodies, w.hulls, w.contacts);
        expect(w.contacts.count).toBe(0);
    });

    it("finds one contact where two hulls really do overlap", () => {
        // Half a metre of overlap, nose to tail: the shallow meeting a real
        // collision is, rather than one hull buried in another.
        const w = world({ design: corvette, x: 0, y: 0 }, { design: corvette, x: NOSE_TO_TAIL - 0.5, y: 0 });
        findContacts(w.bodies, w.hulls, w.contacts);

        expect(w.contacts.count).toBe(1);
        expect(w.contacts.a[0]).toBe(0);
        expect(w.contacts.b[0]).toBe(1);
        expect(w.contacts.depth[0]).toBeGreaterThan(0);
        // Pushed apart along the line they are overlapping on, from a towards b.
        expect(w.contacts.nx[0]).toBeCloseTo(1, 9);
        expect(w.contacts.ny[0]).toBeCloseTo(0, 9);
        // And it names what met, for a damage model to spend the hit on.
        expect(w.contacts.moduleA[0]).toBeGreaterThanOrEqual(0);
        expect(w.contacts.moduleB[0]).toBeGreaterThanOrEqual(0);
    });

    it("ignores a body with no hull, which is a mass rather than a shape", () => {
        const bodies = new Bodies();
        bodies.create({ x: 0, y: 0, mass: 1, inertia: 1, radius: 50 });
        bodies.create({ x: 1, y: 0, mass: 1, inertia: 1, radius: 50 });
        const contacts = new Contacts();
        findContacts(bodies, { designOf: () => null }, contacts);
        expect(contacts.count).toBe(0);
    });

    it("keeps the pairs in body order, so resolution is reproducible", () => {
        const w = world(
            { design: corvette, x: 0, y: 0 },
            { design: corvette, x: NOSE_TO_TAIL - 0.5, y: 0 },
            { design: corvette, x: (NOSE_TO_TAIL - 0.5) * 2, y: 0 },
        );
        findContacts(w.bodies, w.hulls, w.contacts);
        expect(w.contacts.count).toBeGreaterThan(1);
        for (let k = 0; k < w.contacts.count; k++) {
            expect(w.contacts.a[k]!).toBeLessThan(w.contacts.b[k]!);
            if (k > 0) {
                const previous = w.contacts.a[k - 1]! * 1e6 + w.contacts.b[k - 1]!;
                expect(previous).toBeLessThan(w.contacts.a[k]! * 1e6 + w.contacts.b[k]!);
            }
        }
    });
});

describe("resolving a collision", () => {
    it("conserves momentum and angular momentum", () => {
        // The invariant that catches a sign error in the arms or the spin terms:
        // the two impulses are equal and opposite at one point, so neither total
        // can move.
        // A fighter crashing into a corvette's flank, both already turning.
        const w = world({ design: corvette, x: 0, y: 0, vx: 120, spin: 0.2 }, { design: dinky, x: 7.3, y: 4.5, vx: -40, spin: -0.1 });
        const p = momentum(w.bodies);
        const l = angularMomentum(w.bodies);

        findContacts(w.bodies, w.hulls, w.contacts);
        expect(w.contacts.count).toBe(1);
        resolveContacts(w.bodies, w.contacts);

        const after = momentum(w.bodies);
        expect(after.x).toBeCloseTo(p.x, 6);
        expect(after.y).toBeCloseTo(p.y, 6);
        expect(angularMomentum(w.bodies)).toBeCloseTo(l, 6);
    });

    it("leaves two hulls coming apart rather than closing", () => {
        const w = world({ design: corvette, x: 0, y: 0, vx: 200 }, { design: corvette, x: NOSE_TO_TAIL - 0.5, y: 0, vx: -200 });
        findContacts(w.bodies, w.hulls, w.contacts);
        resolveContacts(w.bodies, w.contacts);

        // Both reversed, and the closing speed is now an opening one.
        expect(w.bodies.vx[0]!).toBeLessThan(0);
        expect(w.bodies.vx[1]!).toBeGreaterThan(0);
    });

    it("gives back only what it is told to, so a ram is not a bounce", () => {
        // Stern to stern, square on: the bow is two barrels, which meet off-centre.
        const w = world({ design: corvette, x: 0, y: 0, angle: Math.PI, vx: 100 }, { design: corvette, x: 2 * TAIL - 0.5, y: 0, vx: -100 });
        findContacts(w.bodies, w.hulls, w.contacts);
        resolveContacts(w.bodies, w.contacts);

        const opening = w.bodies.vx[1]! - w.bodies.vx[0]!;
        // Equal masses meeting head on: the separation speed is the closing speed
        // times the restitution, and most of the energy is gone.
        expect(opening).toBeCloseTo(200 * RESTITUTION, 6);
    });

    it("turns an off-centre hit into a spin", () => {
        // Struck well off the centre line: the arm from the centre of mass is what
        // makes a glancing blow tumble a ship rather than only shove it.
        const w = world({ design: corvette, x: 0, y: 0, vx: 150 }, { design: dinky, x: 7.3, y: 4.5, vx: -150 });
        findContacts(w.bodies, w.hulls, w.contacts);
        expect(w.contacts.count).toBe(1);
        resolveContacts(w.bodies, w.contacts);

        expect(w.bodies.angularVel[0]).not.toBe(0);
        expect(w.bodies.angularVel[1]).not.toBe(0);
    });

    it("bounces off something immovable without moving it", () => {
        const w = world({ design: corvette, x: 0, y: 0, vx: 150 }, { design: corvette, x: NOSE_TO_TAIL - 0.5, y: 0, fixed: true });
        findContacts(w.bodies, w.hulls, w.contacts);
        resolveContacts(w.bodies, w.contacts);

        expect(w.bodies.vx[0]!).toBeLessThan(0);
        expect(w.bodies.vx[1]!).toBe(0);
        expect(w.bodies.x[1]!).toBe(NOSE_TO_TAIL - 0.5);
    });

    it("pushes two hulls out of each other", () => {
        const gap = NOSE_TO_TAIL - 1;
        const w = world({ design: corvette, x: 0, y: 0 }, { design: corvette, x: gap, y: 0 });
        findContacts(w.bodies, w.hulls, w.contacts);
        expect(w.contacts.depth[0]!).toBeGreaterThan(0);

        // Closing, so the contact is live rather than one they are leaving.
        w.bodies.vx[0] = 10;
        w.bodies.vx[1] = -10;
        resolveContacts(w.bodies, w.contacts);
        expect(w.bodies.x[1]! - w.bodies.x[0]!).toBeGreaterThan(gap);
    });

    it("leaves alone two hulls that are already separating", () => {
        // They met last step and are on their way out: hitting them again would
        // add energy the collision never had.
        const w = world({ design: corvette, x: 0, y: 0, vx: -50 }, { design: corvette, x: NOSE_TO_TAIL - 0.5, y: 0, vx: 50 });
        const collisions = new Collisions();
        collisions.step(w.bodies, w.hulls);
        expect(collisions.contacts.count).toBe(1);
        expect(w.bodies.vx[0]).toBe(-50);
        expect(w.bodies.vx[1]).toBe(50);
    });
});

describe("what gives", () => {
    const DT = 1 / 60;
    // A wedge of rock 20 m square, its near face at x = -10.
    const rock = compileBlueprint({ name: "Rock", modules: [rockModule([-10, -10, 10, -10, 10, 10, -10, 10], 0.3, 0.3)] });

    it("lets rock give: a slow hull sinks into it, pushed back only as hard as it is closing", () => {
        // The corvette's nose 5 cm into the rock's face, closing at 2 m/s.
        const w = world({ design: corvette, x: -27.05, y: 0, vx: 2 }, { design: rock, x: 0, y: 0, fixed: true });
        findContacts(w.bodies, w.hulls, w.contacts);
        expect(w.contacts.count).toBeGreaterThan(0);
        const x = w.bodies.x[0]!;
        resolveContacts(w.bodies, w.contacts, w.hulls, DT);
        // Still closing, slowed by the damper's push over a step, and left in.
        expect(w.bodies.vx[0]!).toBeGreaterThan(0);
        expect(w.bodies.vx[0]!).toBeCloseTo(2 - (ROCK_DAMPING * 2 * DT) / corvette.mass, 6);
        expect(w.bodies.x[0]!).toBe(x);
    });

    it("lets a claw stab in: square on, it slows the ship over its depth and stops it sliding across", () => {
        const salvager = compileBlueprint(SALVAGER);
        const jaws = salvager.modules.find((m) => m.spec.kind === "claw")!;
        const tip = jaws.x + jaws.spec.length / 2;
        // Its jaws 5 cm into the rock's face, closing at 2 m/s and sliding across at 0.5.
        const w = world({ design: salvager, x: 0, y: 0, vx: 2, vy: 0.5 }, { design: rock, x: tip + 10 - 0.05, y: 0, fixed: true });
        findContacts(w.bodies, w.hulls, w.contacts);
        const k = [...Array(w.contacts.count).keys()].find((n) => salvager.modules[w.contacts.moduleA[n]!]?.spec.kind === "claw");
        expect(k).toBeDefined();
        resolveContacts(w.bodies, w.contacts, w.hulls, DT);
        expect(w.contacts.stab[k!]).toBe(Stab.A);
        // Far gentler than meeting it hard, which would turn it round in the step.
        expect(w.contacts.impulse[k!]!).toBeLessThan(0.1 * (1 + RESTITUTION) * 2 * salvager.mass);
        expect(w.bodies.vx[0]!).toBeGreaterThan(0);
        // Across, the jaws are held: what was sliding there is stopped, the ship turning about them.
        const across = w.bodies.vy[0]! + w.bodies.angularVel[0]! * (w.contacts.x[k!]! - w.bodies.x[0]!);
        expect(Math.abs(across)).toBeLessThan(1e-9);
    });
});

describe("a hull crossing another in a step", () => {
    const DT = 1 / 60;

    /** A Dinky flown across a still corvette at `speed`, its contacts each step; whether it ends up back on its own side. */
    const flyAcross = (speed: number): { met: number; bounced: boolean } => {
        const w = world({ design: corvette, x: 0, y: 0 }, { design: dinky, x: 0.5, y: -60, angle: Math.PI / 2, vy: speed });
        const collisions = new Collisions();
        let met = 0;
        for (let step = 0; step < 120; step++) {
            for (let i = 0; i < 2; i++) {
                w.bodies.x[i]! += w.bodies.vx[i]! * DT;
                w.bodies.y[i]! += w.bodies.vy[i]! * DT;
            }
            collisions.step(w.bodies, w.hulls, DT);
            met += collisions.contacts.count;
        }
        return { met, bounced: w.bodies.y[1]! < 0 };
    };

    it("meets it, however fast, rather than passing through", () => {
        // At 2 km/s the Dinky moves 33 m a step, twice the corvette's beam, so it is never inside it at a step's end.
        for (const speed of [100, 600, 2000]) {
            const { met, bounced } = flyAcross(speed);
            expect(met).toBeGreaterThan(0);
            expect(bounced).toBe(true);
        }
    });

    it("is met where it first touched, and taken back there", () => {
        // Its nose 3 m into the corvette's side at the step's end, having come 10 m in it: square
        // on to an engine's flank, clear of its corner, which the Dinky's rounded gun cap would meet first.
        const w = world({ design: corvette, x: 0, y: 0 }, { design: dinky, x: 1, y: -8, angle: Math.PI / 2, vy: 600 });
        findContacts(w.bodies, w.hulls, w.contacts, DT);
        expect(w.contacts.count).toBe(1);
        // The normal runs from the corvette towards where the Dinky came from.
        expect(w.contacts.ny[0]!).toBeLessThan(-0.9);
        expect(w.contacts.rewindY[0]!).toBeGreaterThan(0);
        const before = momentum(w.bodies);
        resolveContacts(w.bodies, w.contacts, w.hulls, DT);
        expect(w.bodies.vy[1]!).toBeLessThan(0);
        expect(momentum(w.bodies).y).toBeCloseTo(before.y, 6);
    });
});

describe("a battle of nothing but collisions", () => {
    it("trades momentum between hulls without creating any", () => {
        // The `ram` scenario has no wells and no pilot, so nothing but the contact
        // solver can change a velocity. Whatever it does to four ships over three
        // thousand steps, the total has to come out where it went in.
        const run = ram();
        const before = momentum(run.world.bodies);

        for (let i = 0; i < 3000; i++) run.step();

        // Plus what the world stopped tracking: scrap too small to be worth
        // keeping is not created, and it takes its momentum with it, so the books
        // balance only when that is counted back in. So is wreckage still flying,
        // and what of it flew out of time.
        const after = momentum(run.world.bodies);
        const p = run.projectiles;
        for (let i = 0; i < p.highWater; i++) {
            if (p.alive[i] === 0) continue;
            after.x += p.mass[i]! * p.vx[i]!;
            after.y += p.mass[i]! * p.vy[i]!;
        }
        expect(run.totalContacts).toBeGreaterThan(0);
        expect(after.x + run.ships.discardedPx + p.expiredPx).toBeCloseTo(before.x, 6);
        expect(after.y + run.ships.discardedPy + p.expiredPy).toBeCloseTo(before.y, 6);
    });

    it("connects every attacker", () => {
        const run = ram();
        const met = new Set<number>();
        for (let i = 0; i < 3000; i++) {
            run.step();
            const contacts = run.collisions.contacts;
            for (let k = 0; k < contacts.count; k++) {
                met.add(contacts.a[k]!);
                met.add(contacts.b[k]!);
            }
        }
        // Bodies 1 to 3 are the three attackers, all aimed at the anvil. What
        // each of them ends up meeting is no longer only the anvil: the first
        // strike breaks pieces off it, and they are in the way of the next.
        expect(met.has(1)).toBe(true);
        expect(met.has(2)).toBe(true);
        expect(met.has(3)).toBe(true);
    });

    it("leaves the hulls tumbling rather than shaking", () => {
        // A contact solver that fights itself shows up as spin that keeps
        // growing, so what this pins is that the spin *settles*: the whole scene
        // is ballistic once the last hulls have met, and a second run of the same
        // length after that must not have found any more of it anywhere.
        //
        // The bound alongside it is loose on purpose. It is on what a fragment
        // carries away rather than on what a hull does, and the smallest pieces
        // the ram breaks off are a third of a metre across with almost no inertia
        // at all — a knock that barely moves a hull sends one of those round
        // several times a second, and that is the solver being right.
        const run = ram();
        const worst = (): number => {
            const bodies = run.world.bodies;
            let spin = 0;
            for (let i = 0; i < bodies.highWater; i++) {
                if (bodies.alive[i] === 0) continue;
                expect(Number.isFinite(bodies.x[i]!)).toBe(true);
                expect(Math.abs(bodies.angularVel[i]!)).toBeLessThan(100);
                expect(Math.hypot(bodies.vx[i]!, bodies.vy[i]!)).toBeLessThan(200);
                spin = Math.max(spin, Math.abs(bodies.angularVel[i]!));
            }
            return spin;
        };
        for (let i = 0; i < 3000; i++) run.step();
        const settled = worst();
        for (let i = 0; i < 3000; i++) run.step();
        expect(worst()).toBeLessThanOrEqual(settled);
    });
});

describe("a turret's dome", () => {
    /** One module alone, its body's whole design, standing at the body's origin. */
    const lone = (kind: string, length: number, width: number): ShipDesign =>
        ({
            modules: [{ x: 0, y: 0, angle: 0, spec: { kind, length, width }, weaponsLayer: kind === "turret" }],
            radius: Math.hypot(length, width) / 2,
        }) as unknown as ShipDesign;
    const turret = lone("turret", 4, 4);
    const plate = lone("structure", 1, 1);
    /** The turret at the origin, and a plate at `x`, `y`, flying above the deck if `aloft`. */
    const meet = (x: number, y: number, aloft: boolean): Contacts => {
        const w = world({ design: turret, x: 0, y: 0 }, { design: plate, x, y });
        findContacts(w.bodies, { ...w.hulls, layersOf: (body) => (body === 1 && aloft ? WEAPONS_LAYER : OWN_LAYERS) }, w.contacts);
        return w.contacts;
    };

    it("is a circle above the deck, so what flies past its block's corner misses it", () => {
        // Over the corner: the block reaches it, the dome 2 m round does not.
        expect(meet(2.2, 2.2, false).count).toBe(1);
        expect(meet(2.2, 2.2, true).count).toBe(0);
    });

    it("meets what reaches into its circle, pushing it straight out from the middle", () => {
        const contacts = meet(2.3, 0, true);
        expect(contacts.count).toBe(1);
        expect(contacts.depth[0]).toBeCloseTo(0.2, 9);
        expect(contacts.nx[0]).toBeCloseTo(1, 9);
        expect(contacts.ny[0]).toBeCloseTo(0, 9);
        // On the plate's near face, where the dome meets it.
        expect(contacts.x[0]).toBeCloseTo(1.8, 9);
    });
});

describe("a hull mount's barrels and lenses", () => {
    /** A hull weapon alone at the body's origin, facing along x, with one mount on it. */
    const mount = (kind: "hullGun" | "hullBeam", barrels: number, traverse?: number): ShipDesign =>
        ({
            modules: [
                {
                    x: 0,
                    y: 0,
                    angle: 0,
                    spec: {
                        kind,
                        length: 10,
                        width: 4,
                        barrels,
                        body: true,
                        ...(kind === "hullGun" ? { barrelCalibres: 10 } : {}),
                        ...(traverse === undefined ? {} : { traverse }),
                    },
                    weaponsLayer: false,
                },
            ],
            turrets: [{ module: 0 }],
            radius: 6,
        }) as unknown as ShipDesign;
    const plate = {
        modules: [{ x: 0, y: 0, angle: 0, spec: { kind: "structure", length: 0.1, width: 0.1 }, weaponsLayer: false }],
        turrets: [],
        radius: 0.1,
    } as unknown as ShipDesign;
    /** Whether a plate at `x`, `y` meets the mount, trained `bearing` off its rest if given. */
    const meets = (design: ShipDesign, x: number, y: number, bearing?: number): boolean => {
        const w = world({ design, x: 0, y: 0 }, { design: plate, x, y });
        findContacts(w.bodies, { ...w.hulls, mountBearing: () => bearing ?? NaN }, w.contacts);
        return w.contacts.count > 0;
    };

    it("meets a gun's barrel where it is, and not the rest of the opening it swings in", () => {
        const gun = mount("hullGun", 1);
        const g = hullMountGeometry(gun.modules[0]!.spec);
        const mid = g.pivot + g.barrelLength / 2;
        expect(meets(gun, mid, 0)).toBe(true);
        expect(meets(gun, mid, 1.5)).toBe(false);
        // The block is still all there.
        expect(meets(gun, g.pivot - 0.1, 1.9)).toBe(true);
    });

    it("meets a gun's barrels where they point now", () => {
        const gun = mount("hullGun", 1);
        const g = hullMountGeometry(gun.modules[0]!.spec);
        const turn = 0.4;
        const along = g.barrelLength * 0.9;
        const tx = g.pivot + Math.cos(turn) * along;
        const ty = Math.sin(turn) * along;
        expect(meets(gun, tx, ty, turn)).toBe(true);
        expect(meets(gun, tx, ty)).toBe(false);
        expect(meets(gun, g.pivot + along, 0, turn)).toBe(false);
    });

    it("says which contacts are on a barrel, which nothing welds to, and which on the block", () => {
        const gun = mount("hullGun", 1);
        const g = hullMountGeometry(gun.modules[0]!.spec);
        const outlet = (x: number, y: number): number => {
            const w = world({ design: gun, x: 0, y: 0 }, { design: plate, x, y });
            findContacts(w.bodies, w.hulls, w.contacts);
            expect(w.contacts.count).toBe(1);
            return w.contacts.outlet[0]!;
        };
        expect(outlet(g.pivot + g.barrelLength / 2, 0)).toBe(OUTLET_A);
        expect(outlet(g.pivot - 0.1, 1.9)).toBe(0);
    });

    it("meets each of several barrels, and not the gaps between them", () => {
        const gun = mount("hullGun", 2);
        const g = hullMountGeometry(gun.modules[0]!.spec);
        const mid = g.pivot + g.barrelLength / 2;
        expect(meets(gun, mid, g.outletSpacing / 2)).toBe(true);
        expect(meets(gun, mid, -g.outletSpacing / 2)).toBe(true);
        expect(meets(gun, mid, 0)).toBe(false);
    });

    it("meets a pillbox's cap out of its block's face, as block, and the block all there", () => {
        const pillbox = mount("hullGun", 1, 0.5);
        const g = hullMountGeometry(pillbox.modules[0]!.spec);
        expect(g.cap).toBeGreaterThan(0);
        // Beside the barrel, inside the cap: met, and as block rather than barrel.
        const x = g.pivot + g.cap * 0.3;
        const y = 1.6;
        expect(y).toBeGreaterThan(g.outletWidth / 2 + 0.1);
        const w = world({ design: pillbox, x: 0, y: 0 }, { design: plate, x, y });
        findContacts(w.bodies, w.hulls, w.contacts);
        expect(w.contacts.count).toBe(1);
        expect(w.contacts.outlet[0]).toBe(0);
        // The same place beside a fixed gun's barrel is open.
        expect(meets(mount("hullGun", 1), x, y)).toBe(false);
        // Its block keeps its corners.
        expect(meets(pillbox, g.pivot - 0.1, 1.9)).toBe(true);
    });

    it("meets a platform out ahead of the block, beside its barrel", () => {
        const platform = mount("hullGun", 1, Math.PI);
        const g = hullMountGeometry(platform.modules[0]!.spec);
        expect(g.platform).toBeGreaterThan(0);
        // At the platform's side, between the block and its turret.
        const x = g.pivot + g.standoff * 0.5;
        expect(meets(platform, x, 1.9, 0)).toBe(true);
        expect(meets(platform, x, 2.3, 0)).toBe(false);
        // And round its front, beside the barrel.
        expect(meets(platform, g.trains + g.platform * 0.5, g.platform * 0.7, 0)).toBe(true);
    });

    it("meets a beam's lens on its disc and stalk, and not beside them", () => {
        const beam = mount("hullBeam", 1);
        const g = hullMountGeometry(beam.modules[0]!.spec);
        expect(meets(beam, g.trains, 0)).toBe(true);
        expect(meets(beam, (g.pivot + g.trains) / 2, 0)).toBe(true);
        expect(meets(beam, g.pivot + 0.2, 1.9)).toBe(false);
    });
});

describe("a hull deep in rock", () => {
    /** A rail 6 m long and 1 m across, pointing along x. */
    const rail = {
        modules: [{ x: 0, y: 0, angle: 0, spec: { kind: "structure", length: 6, width: 1 }, weaponsLayer: false }],
        radius: Math.hypot(6, 1) / 2,
        mass: 1000,
        inertia: 1000,
    } as unknown as ShipDesign;

    it("is pushed out of a wedge it is wholly inside by the nearer face, not across itself", () => {
        // A wedge 20 m square, the rail 3 m in from its near face at x = -10.
        const rock = compileBlueprint({ name: "Rock", modules: [rockModule([-10, -10, 10, -10, 10, 10, -10, 10], 0.3, 0.3)] });
        const w = world({ design: rock, x: 0, y: 0, fixed: true }, { design: rail, x: -4, y: 0 });
        findContacts(w.bodies, w.hulls, w.contacts);
        expect(w.contacts.count).toBe(1);
        // Out by the near face: its 6 m back plus the 3 m in front of it, not its own metre across.
        expect(w.contacts.depth[0]).toBeCloseTo(9, 9);
        expect(w.contacts.nx[0]).toBeCloseTo(-1, 9);
    });

    it("is pushed back out of rock it dives into along a seam, not into the wedge beside it", () => {
        // Two wedges meeting along x = 0, the rock's face at y = 10, and the rail
        // diving down the seam, its tip 6 m in.
        const rock = compileBlueprint({
            name: "Rock",
            modules: [rockModule([-10, -10, 0, -10, 0, 10, -10, 10], 0.3, 0.3), rockModule([0, -10, 10, -10, 10, 10, 0, 10], 0.3, 0.3)],
        });
        const w = world({ design: rock, x: 0, y: 0, fixed: true }, { design: rail, x: 0, y: 7, angle: Math.PI / 2 });
        findContacts(w.bodies, w.hulls, w.contacts);
        expect(w.contacts.count).toBe(1);
        // Back up out of the face, rather than half a metre across into the other wedge.
        expect(w.contacts.depth[0]).toBeCloseTo(6, 6);
        expect(w.contacts.nx[0]).toBeCloseTo(0, 6);
        expect(w.contacts.ny[0]).toBeCloseTo(1, 6);
    });
});

describe("a part with no thickness", () => {
    it("is not swept, so a fast pass over a barrel of no calibre ends", () => {
        // Swept in strides of half the thinner part: for a barrel of no length, never ending.
        const noBarrel = compileBlueprint({
            ...RAIL_CORVETTE,
            modules: RAIL_CORVETTE.modules.map((m) => ("kind" in m && m.kind === "railGun" ? { ...m, barrelCalibres: 0 } : m)),
        });
        const plate = compileBlueprint({ name: "Plate", modules: [{ kind: "core", x: 0, y: 0, length: 2, width: 2 }] });
        let found = 0;
        for (let x = 8; x <= 26; x += 1) {
            for (let y = -3; y <= 3; y += 1) {
                const w = world({ design: noBarrel, x: 0, y: 0 }, { design: plate, x, y, vy: -300 });
                findContacts(w.bodies, w.hulls, w.contacts, 1 / 60);
                found += w.contacts.count;
            }
        }
        expect(found).toBeGreaterThan(0);
    });
});
