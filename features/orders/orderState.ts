import { useMemo } from "react";
import { useSampled } from "~/features/battle/useSampled";
import type { BattleView, Verb } from "~/host/battleView";
import { teamName, type Sides } from "~/render/teams";
import { bubbleOf } from "~/render/backdrop";
import { viewOf } from "~/render/picking";
import { Income } from "~/render/income";
import { blueprintOf, type OrderView, type ShipDesign, type ShipView, type Snapshot } from "~/sim/index";

/** What the order controls show, read off the battle: plain data, so it can be compared as text. */
export interface OrderState {
    /** The side the ships told take orders for, or null when none can be told. */
    readonly side: number | null;
    /** The ships orders go to, which everything here but an asteroid picked is about (`BattleView.told`). */
    readonly told: readonly number[];
    readonly armed: Verb | null;
    /** What the ship told, if it is one alone, has been told, each order described, or null. */
    readonly queue: {
        readonly ship: number;
        readonly orders: readonly string[];
        /** Its cores are out, so nothing carries the orders out. */
        readonly held: boolean;
        /** It has robots of its own that may mend them. */
        readonly mendable: boolean;
    } | null;
    /** What the ships told are built to, and whether all have robots to rebuild themselves. */
    readonly designs: readonly string[];
    /** Whether those are one design, not only one name. */
    readonly oneDesign: boolean;
    readonly hasRobots: boolean;
    /** The approach speed they share, as the hold speed's placeholder. */
    readonly speed: string;
    /** What is left in an asteroid picked out alone, or in the one a ship picked out alone is mining, or null. */
    readonly asteroid: string | null;
    /** Whether that asteroid is the one the picked ship is mining, rather than itself picked. */
    readonly mining: boolean;
    /** An FTL probe's circle to be told to stay in or out of, or in its bubble, only in; null with none. */
    readonly probe: "here" | "bubble" | null;
}

export const NO_ORDERS: OrderState = {
    side: null,
    told: [],
    armed: null,
    queue: null,
    designs: [],
    oneDesign: false,
    hasRobots: false,
    speed: "doctrine",
    asteroid: null,
    mining: false,
    probe: null,
};

/** An order as the queue lists it, given to the ship on body `own`: what, against whom, and how far off and how fast where told. */
export function describe(order: OrderView, shown: Snapshot, sides?: Sides, own?: number): string {
    if (order.kind === "approachProbe") return "approach FTL probe";
    if (order.kind === "fleeProbe") return "flee FTL probe";
    // A piece of wreckage is part of the ship once it is in its claw.
    if (order.kind === "scavenge" && own !== undefined && order.target === own) return "scavenge wreck in its claw";
    // Making for somewhere doctrine has not chosen yet.
    let named =
        order.kind === "flee"
            ? "every enemy"
            : order.kind === "recover"
              ? "companion"
              : order.kind === "dock" || order.kind === "scavenge" || order.kind === "deliver"
                ? "nearest"
                : "gone";
    for (let i = 0; i < shown.shipCount; i++) {
        const target = shown.ships[i]!;
        if (target.body === order.target)
            named =
                target.probe === true
                    ? "FTL probe"
                    : target.rock !== undefined
                      ? "asteroid"
                      : target.team < 0
                        ? "marker"
                        : `${teamName(target.team, sides)} ${target.name ?? target.serial}`;
    }
    const distance = order.distance === undefined ? "" : ` · ${order.distance} m`;
    const speed = order.speed === undefined ? "" : ` · ${order.speed} m/s`;
    return `${order.kind} ${named}${distance}${speed}`;
}

/** A mass in tonnes, to three figures or so. */
function tonnes(kg: number): string {
    const t = kg / 1000;
    return `${t >= 100 ? Math.round(t).toLocaleString("en-GB") : t.toPrecision(3)} t`;
}

/** How fast each asteroid's rock is going, as income is measured: its mass falling rather than a hold's rising. */
const rockTaken = new Income();

/** A wait, in seconds, minutes, hours or days, roughly. */
function roughly(seconds: number): string {
    if (seconds < 120) return `${Math.round(seconds)} s`;
    if (seconds < 120 * 60) return `${Math.round(seconds / 60)} min`;
    if (seconds < 48 * 3600) return `${Math.round(seconds / 3600)} h`;
    return `${Math.round(seconds / 86400)} days`;
}

/** What is left in an asteroid, and how soon it is mined out at the rate it is going, if it is going. */
function asteroidText(body: number, time: number, rock: { rock: number; ore: number; ice: number }): string {
    const left = `rock ${tonnes(rock.rock)} · ore ${tonnes(rock.ore)} · ice ${tonnes(rock.ice)}`;
    const perMinute = rockTaken.note(body, time, -rock.rock);
    return perMinute > 0 ? `${left} · mined out in ~${roughly((rock.rock / perMinute) * 60)}` : left;
}

const builtTo = (ship: ShipView): ShipDesign => ship.blueprint ?? ship.currentStructure;

const texts = new WeakMap<ShipDesign, string>();
/** A design's blueprint as text, to compare it by: a design redesigned in a battle keeps its name. */
function written(design: ShipDesign): string {
    let text = texts.get(design);
    if (text === undefined) texts.set(design, (text = JSON.stringify(blueprintOf(design) ?? design.name)));
    return text;
}

export function orderState(view: BattleView, shown: Snapshot): OrderState {
    const told = [...view.told];
    const ships = told.map((i) => viewOf(shown, i)).filter((ship) => ship !== null);
    const one = told.length === 1 ? ships[0] : undefined;
    const mined = one?.doing === "scavenge" ? shown.ships.slice(0, shown.shipCount).find((ship) => ship.body === one.doingTo) : undefined;
    const lookedAt = view.picked.length === 1 ? viewOf(shown, view.picked[0]) : null;
    const asteroid = lookedAt?.rock !== undefined ? lookedAt : mined?.rock !== undefined ? mined : undefined;
    const speeds = ships.map((ship) => ship.doctrine?.approach.approachSpeed);
    return {
        side: view.orderSide(shown),
        told,
        armed: view.armed,
        queue:
            one?.ship === undefined
                ? null
                : {
                      ship: one.ship,
                      orders: (one.orders ?? []).map((order) => describe(order, shown, view.sides, one.body)),
                      held: !one.hasControl,
                      mendable: (one.bayRobots ?? []).some((n) => n > 0),
                  },
        designs: ships.map((ship) => builtTo(ship).name),
        oneDesign: ships.length > 0 && ships.every((ship) => written(builtTo(ship)) === written(builtTo(ships[0]!))),
        hasRobots: ships.length > 0 && ships.every((ship) => (ship.bayRobots ?? []).some((n) => n > 0)),
        speed: speeds.length > 0 && speeds.every((v) => v !== undefined && v === speeds[0]) ? String(speeds[0]) : "doctrine",
        asteroid: asteroid?.rock === undefined ? null : asteroidText(asteroid.body, shown.time, asteroid.rock),
        mining: asteroid !== undefined && asteroid !== lookedAt,
        probe: shown.probe !== null ? "here" : bubbleOf(shown) !== null ? "bubble" : null,
    };
}

/** The order state, read `SAMPLE_HZ` times a second, a new object only when it has changed. */
export function useOrderState(view: BattleView | null, shown: () => Snapshot | null): OrderState {
    const text = useSampled(() => {
        const at = shown();
        return view === null || at === null ? "" : JSON.stringify(orderState(view, at));
    });
    return useMemo(() => (text === "" ? NO_ORDERS : (JSON.parse(text) as OrderState)), [text]);
}
