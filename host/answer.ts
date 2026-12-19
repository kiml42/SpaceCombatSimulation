import { parseFleet, serialiseFleet, type Budget, type Fleet, type ShipModuleKind, type Yard } from "../sim/index.js";
import { EnemySearch, JobRunner, type AnswerJob, type Drill, type JobResult, type Standing, type Ticket } from "../evolution/answer.js";
import type { SkirmishSettings } from "../scenarios/skirmish.js";
import {
    ChangeCredit,
    ChangeImpact,
    RoundMeasure,
    tuneDoctrine,
    type Credit,
    type ImpactProgress,
    type RoundReport,
} from "../evolution/tune.js";

/**
 * The skirmish enemy's search, run off the page: in a worker where there is
 * one, at full speed, and otherwise in slices on the page's own clock. With
 * cores to spare, the worker deals each generation's matches out to job
 * workers, one a core, and the search comes out the same as fought in one.
 */

export interface AnswerInput {
    player: Fleet;
    enemy: Fleet;
    /** The next round's seed, which the answer must win on. */
    won: number;
    seed: number;
    /** What the skirmish is played under. */
    settings: SkirmishSettings;
    /** The skirmish's starting budget, and the cards the enemy holds, which move it. */
    budget: Budget;
    cards: readonly string[];
    /** What builds the player's fleet before the battle, its cards and all. */
    playerYard?: Yard;
    /** The module kinds the enemy may build with; every kind where null or not given. */
    tech?: readonly ShipModuleKind[] | null;
    /**
     * Breed the player's fleet instead, its doctrine and load-out alone, against
     * the enemy as it is, until it wins on `won` (`tuneDoctrine`); `cards` are
     * then the player's, and `enemyYard` builds the enemy.
     */
    tune?: boolean;
    enemyYard?: Yard;
}

export interface AnswerProgress {
    generation: number;
    /** When the player's fleet is tuned: which way each number went in the versions that did better, so far. */
    credit?: Credit;
    /**
     * Whether this only says how far the generation being fought has come, in
     * `fought`, between the reports that a generation is done or led.
     */
    partial?: boolean;
    /** Of the generation being fought, the matches and drills back, of how many. */
    fought: { readonly done: number; readonly of: number };
    /**
     * Whether `best` is only leading the generation still being fought, rather
     * than the best of one finished: shown, but not kept.
     */
    leading: boolean;
    wins: number;
    /** Whether the best won on the next round's seed. */
    onRound: boolean;
    /** The enemy's upgrade cards, by id. */
    cards: readonly string[];
    seeds: number;
    best: Fleet;
    found: Fleet | null;
}

/** What crosses to and from the worker: fleets as files. */
interface Wire {
    generation: number;
    partial?: boolean;
    credit?: Credit;
    fought: { readonly done: number; readonly of: number };
    leading: boolean;
    wins: number;
    onRound: boolean;
    cards: readonly string[];
    seeds: number;
    best: unknown;
    found: unknown;
}

/** What a worker sends instead when something it ran threw: the search stops, rather than wait for ever on a piece that never comes back. */
export interface Failure {
    readonly failed: string;
}

/** What went wrong, as a line a person can read and report. */
export function failureOf(error: unknown): Failure {
    return { failed: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
}

/** Battle steps of work between looks. */
const SLICE = 2000;
/** How long a generation runs, ms, before the enemy leading it is shown. */
const LEAD_AFTER = 5000;
/** The least time between reports of how far a generation has come, ms. */
const PARTIAL_EVERY = 500;
/**
 * The least time between reports the page takes in, ms. A search whose every
 * match is over at once, as against a side with nothing to fight with, can
 * finish hundreds of generations a second, and each costs the page a write
 * of the skirmish and its history: taken as they come, they starve it.
 */
const TAKE_EVERY = 250;

/**
 * Run a search, telling `progress` after every generation, whenever a new
 * enemy leads one that has run long, and once more when it is found. Returns
 * a way to stop it. `worker` starts `answerWorker.ts`, however the page
 * bundles it; without one, or if it will not start, the search runs on the
 * page's own clock.
 */
export function startAnswer(
    input: AnswerInput,
    progress: (now: AnswerProgress) => void,
    worker?: () => Worker,
    jobWorker?: () => Worker,
    /** Told why, once, if the search throws; it has stopped by then. */
    failed: (why: string) => void = (why) => console.error(`The search stopped: ${why}`),
): () => void {
    // A partial report carries no fleet: its best is the last one sent, or the fleet bred from before any.
    let best = input.tune === true ? input.player : input.enemy;
    const deliver = (wire: Wire | Failure): void => {
        if ("failed" in wire) return failed(wire.failed);
        if (wire.best !== null) best = parseFleet(wire.best);
        progress({
            generation: wire.generation,
            ...(wire.partial === true ? { partial: true } : {}),
            ...(wire.credit === undefined ? {} : { credit: wire.credit }),
            fought: wire.fought,
            leading: wire.leading,
            wins: wire.wins,
            onRound: wire.onRound,
            cards: wire.cards,
            seeds: wire.seeds,
            best,
            found: wire.found === null ? null : parseFleet(wire.found),
        });
    };
    // The latest generation done, and the latest word of how the next is going, waiting to be taken in.
    let generation: Wire | null = null;
    let minor: Wire | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let taken = 0;
    const take = (): void => {
        timer = null;
        taken = performance.now();
        const [done, going] = [generation, minor];
        generation = minor = null;
        if (done !== null) deliver(done);
        // Only if it is about the generation after the one just taken in.
        if (going !== null && (done === null || going.generation >= done.generation)) deliver(going);
    };
    const cancel = (): void => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        generation = minor = null;
    };
    /** The answer, or a failure, at once; otherwise the latest of each kind, a few times a second at most. */
    const received = (wire: Wire | Failure): void => {
        if ("failed" in wire || wire.found !== null) {
            cancel();
            return deliver(wire);
        }
        if (wire.partial === true || wire.leading) minor = wire;
        else {
            generation = wire;
            minor = null;
        }
        timer ??= setTimeout(take, Math.max(0, taken + TAKE_EVERY - performance.now()));
    };
    const message = {
        player: serialiseFleet(input.player),
        enemy: serialiseFleet(input.enemy),
        won: input.won,
        seed: input.seed,
        settings: input.settings,
        budget: input.budget,
        cards: input.cards,
        ...(input.playerYard === undefined ? {} : { playerYard: input.playerYard }),
        ...(input.tech === undefined || input.tech === null ? {} : { tech: [...input.tech] }),
        ...(input.tune === true ? { tune: true } : {}),
        ...(input.enemyYard === undefined ? {} : { enemyYard: input.enemyYard }),
    };
    try {
        if (worker === undefined) throw new Error("no worker");
        const started = worker();
        const helpers = jobWorkers(jobWorker);
        const stop = (): void => {
            started.terminate();
            for (const { helper } of helpers) helper.terminate();
            cancel();
        };
        started.onmessage = (event: MessageEvent<Wire | Failure>) => {
            if ("failed" in event.data) stop();
            received(event.data);
        };
        started.onerror = (event) => {
            stop();
            failed(event.message || "the search's worker failed");
        };
        // A job worker that fails never answers for the match it holds, and the generation would wait for it for ever.
        helpers.forEach(({ helper }, i) => {
            helper.onerror = (event) => {
                stop();
                failed(`job worker ${i + 1} of ${helpers.length} failed: ${event.message || "it stopped without saying why"}`);
            };
        });
        const ports = helpers.map(({ port }) => port);
        started.postMessage({ ...message, ports }, ports);
        return stop;
    } catch {
        // No worker to be had: the same search, a slice between frames.
        let stopped = false;
        let run: () => boolean;
        const tick = (): void => {
            if (stopped) return;
            try {
                run ??= searchLoop(message, (wire) => received(wire));
                if (run()) window.setTimeout(tick, 0);
            } catch (error) {
                stopped = true;
                received(failureOf(error));
            }
        };
        window.setTimeout(tick, 0);
        return () => {
            stopped = true;
            cancel();
        };
    }
}

/** The most job workers a search starts, whatever the machine has. */
const MOST_HELPERS = 16;

/**
 * A job worker a core, bar the one the page and the search's own worker
 * share, each joined to the search by a channel of its own; none on a machine
 * with too few cores to gain, or where one will not start.
 */
function jobWorkers(start: (() => Worker) | undefined): { helper: Worker; port: MessagePort }[] {
    const cores = typeof navigator === "undefined" ? 1 : (navigator.hardwareConcurrency ?? 1);
    const count = Math.min(MOST_HELPERS, cores - 1);
    if (start === undefined || count < 2) return [];
    const helpers: { helper: Worker; port: MessagePort }[] = [];
    try {
        for (let i = 0; i < count; i++) {
            const helper = start();
            const channel = new MessageChannel();
            helper.postMessage({ port: channel.port1 }, [channel.port1]);
            helpers.push({ helper, port: channel.port2 });
        }
    } catch {
        for (const { helper } of helpers) helper.terminate();
        return [];
    }
    return helpers;
}

/** What the page sends the search's worker. */
export interface SearchInput {
    player: unknown;
    enemy: unknown;
    won: number;
    seed: number;
    settings: SkirmishSettings;
    budget: Budget;
    cards: readonly string[];
    playerYard?: Yard;
    /** The module kinds the enemy may build with; every kind where null or not given. */
    tech?: readonly ShipModuleKind[] | null;
    tune?: boolean;
    enemyYard?: Yard;
}

/** The search, and, when it tunes the player's fleet, the credit it keeps of which changes did better. */
function searchOf(input: SearchInput): { search: EnemySearch; credit: ChangeCredit | null } {
    if (input.tune === true) {
        const search = tuneDoctrine(
            parseFleet(input.player),
            parseFleet(input.enemy),
            input.won,
            input.settings,
            input.budget,
            input.enemyYard,
            input.cards,
        );
        const credit = new ChangeCredit();
        search.watch = (standings) => credit.record(standings);
        return { search, credit };
    }
    const search = new EnemySearch(
        parseFleet(input.player),
        parseFleet(input.enemy),
        input.won,
        input.seed,
        input.settings,
        input.budget,
        input.cards,
        input.playerYard,
        input.tech ?? null,
    );
    return { search, credit: null };
}

/**
 * One slice of the search at a time, as the worker and the fallback both run
 * it: each call does a slice and says whether there is more to do.
 */
export function searchLoop(input: SearchInput, post: (wire: Wire) => void): () => boolean {
    const { search, credit } = searchOf(input);
    const look = reporter(search, post, credit);
    return () => {
        search.advance(SLICE);
        return look();
    };
}

/** What a job worker is sent: what every job is fought against, once, and then a job at a time. */
export type JobMessage =
    | { readonly setup: { readonly player: unknown; readonly wonSeed: number; readonly settings: SkirmishSettings } }
    | { readonly job: WireJob };
type WireJob =
    | { readonly kind: "round"; readonly enemy: unknown }
    | { readonly kind: "match"; readonly enemy: unknown; readonly seed: number }
    | { readonly kind: "drill"; readonly enemy: unknown; readonly drill: Drill };

/** What a job worker answers: that it is set up, a job's result, or why a job threw. */
export type JobReply = { readonly ready: true } | { readonly result: JobResult };

/** Something to send a job worker messages and hear its results: a `MessagePort`, or a stand-in. */
export interface JobPort {
    postMessage(message: JobMessage): void;
    onmessage: ((event: { data: JobReply | Failure }) => void) | null;
}

/**
 * The search with its pieces fought by job workers, a piece each at a time,
 * reporting as `searchLoop` does whenever one comes back. Returns a way to
 * stop it; it stops by itself once there is an answer.
 *
 * A job worker gets pieces only once it has said it is set up: one that
 * never does, as a worker started from an empty script never does, is left
 * out rather than waited on. While none has, the search fights pieces here.
 */
export function searchPool(input: SearchInput, post: (wire: Wire | Failure) => void, ports: readonly JobPort[]): () => void {
    const { search, credit } = searchOf(input);
    const look = reporter(search, post, credit);
    const { player, wonSeed, settings } = search.setup;
    const free: JobPort[] = [];
    const out = new Map<JobPort, Ticket>();
    let ready = 0;
    let stopped = false;
    const fail = (error: unknown): void => {
        if (!stopped) post(failureOf(error));
        stopped = true;
    };
    const pump = (): void => {
        if (stopped) return;
        while (free.length > 0) {
            const ticket = search.take();
            if (ticket === null) break;
            const port = free.pop()!;
            out.set(port, ticket);
            port.postMessage({ job: { ...ticket.job, enemy: serialiseFleet(ticket.job.enemy) } as WireJob });
        }
        if (!look()) stopped = true;
    };
    // The piece being fought here, a slice at a time, while no job worker is ready.
    let here: { ticket: Ticket; runner: JobRunner } | null = null;
    const fightHere = (): void => {
        if (stopped) return;
        try {
            if (here === null) {
                const ticket = ready > 0 ? null : search.take();
                if (ticket === null) return;
                here = { ticket, runner: new JobRunner(ticket.job, player, settings, wonSeed) };
            }
            here.runner.advance(SLICE);
            const { ticket, runner } = here;
            if (runner.result !== null) {
                here = null;
                search.give(ticket, runner.result);
                pump();
            }
            setTimeout(fightHere, 0);
        } catch (error) {
            fail(error);
        }
    };
    for (const port of ports) {
        port.onmessage = (event) => {
            if (stopped) return;
            const data = event.data;
            if ("failed" in data) {
                // A piece that threw never comes back: say so, rather than wait for it.
                post(data);
                stopped = true;
                return;
            }
            if ("ready" in data) {
                ready++;
                free.push(port);
            } else {
                const ticket = out.get(port);
                out.delete(port);
                free.push(port);
                try {
                    if (ticket !== undefined) search.give(ticket, data.result);
                } catch (error) {
                    return fail(error);
                }
            }
            try {
                pump();
            } catch (error) {
                fail(error);
            }
        };
        port.postMessage({ setup: { player: serialiseFleet(player), wonSeed, settings } });
    }
    pump();
    if (ready === 0) setTimeout(fightHere, 0);
    return () => {
        stopped = true;
    };
}

/** A job worker's side: what to answer each message with, if anything. */
export function jobHandler(): (message: JobMessage) => JobReply | null {
    let setup: { player: Fleet; wonSeed: number; settings: SkirmishSettings } | null = null;
    return (message) => {
        if ("setup" in message) {
            setup = { ...message.setup, player: parseFleet(message.setup.player) };
            return { ready: true };
        }
        if (setup === null) return null;
        const job = { ...message.job, enemy: parseFleet(message.job.enemy) } as AnswerJob;
        return { result: new JobRunner(job, setup.player, setup.settings, setup.wonSeed).finish() };
    };
}

/**
 * Report the search as it goes: after every generation, whenever a new enemy
 * leads one that has run long, and once more when it is found. Each call
 * looks, and says whether there is more to do.
 */
function reporter(search: EnemySearch, post: (wire: Wire) => void, credit: ChangeCredit | null = null): () => boolean {
    let seen = 0;
    let started = performance.now();
    let led: Standing | null = null;
    let told = -1;
    let toldAt = 0;
    return () => {
        const now = search.progress;
        const done = now.found !== null;
        const fought = search.fought;
        if (now.generation !== seen || done) {
            seen = now.generation;
            started = performance.now();
            led = null;
            post({
                generation: now.generation,
                ...(credit === null ? {} : { credit: credit.credit }),
                fought,
                leading: false,
                wins: now.best.wins,
                onRound: now.best.onRound,
                cards: now.cards,
                seeds: now.seeds,
                best: serialiseFleet(now.best.enemy),
                found: now.found === null ? null : serialiseFleet(now.found),
            });
        } else if (performance.now() - started >= LEAD_AFTER) {
            const leader = search.leader;
            if (leader !== null && leader !== led) {
                led = leader;
                post({
                    generation: now.generation + 1,
                    fought,
                    leading: true,
                    wins: leader.wins,
                    onRound: leader.onRound,
                    cards: now.cards,
                    seeds: now.seeds,
                    best: serialiseFleet(leader.enemy),
                    found: null,
                });
            }
        }
        if (!done && fought.done !== told && performance.now() - toldAt >= PARTIAL_EVERY) {
            told = fought.done;
            toldAt = performance.now();
            post({
                generation: now.generation,
                partial: true,
                fought,
                leading: false,
                wins: now.best.wins,
                onRound: now.best.onRound,
                cards: now.cards,
                seeds: now.seeds,
                best: null,
                found: null,
            });
        }
        return !done;
    };
}

/** What to measure once the doctrine search ends: the round fought by the fleet it started from, and by what it offers. */
export interface MeasureInput {
    player: Fleet;
    offer: Fleet;
    enemy: Fleet;
    seed: number;
    settings: SkirmishSettings;
    yards?: readonly [Yard, Yard];
}

/** As the worker is sent it: fleets as files. */
export interface MeasureMessage {
    measure: { player: unknown; offer: unknown; enemy: unknown; seed: number; settings: SkirmishSettings; yards?: readonly [Yard, Yard] };
}

/** Both rounds a slice at a time, as the worker and the fallback run them; each call says whether there is more. */
export function measureLoop(
    { measure: input }: MeasureMessage,
    post: (reports: readonly [RoundReport, RoundReport]) => void,
): () => boolean {
    const enemy = parseFleet(input.enemy);
    const rounds = [input.player, input.offer].map(
        (fleet) => new RoundMeasure(parseFleet(fleet), enemy, input.seed, input.settings, input.yards),
    );
    return () => {
        const running = rounds.find((round) => round.report === null);
        if (running !== undefined) {
            running.advance(SLICE);
            return true;
        }
        post([rounds[0]!.report!, rounds[1]!.report!]);
        return false;
    };
}

/**
 * Fight the round with the fleet the doctrine search started from and with
 * what it offers, the player's fleet first as the round sets it, and tell
 * `done` how each went. Returns a way to stop it.
 */
export function startMeasure(
    input: MeasureInput,
    done: (reports: readonly [RoundReport, RoundReport]) => void,
    worker?: () => Worker,
    failed: (why: string) => void = (why) => console.error(`Measuring the round stopped: ${why}`),
): () => void {
    const message: MeasureMessage = {
        measure: {
            player: serialiseFleet(input.player),
            offer: serialiseFleet(input.offer),
            enemy: serialiseFleet(input.enemy),
            seed: input.seed,
            settings: input.settings,
            ...(input.yards === undefined ? {} : { yards: input.yards }),
        },
    };
    try {
        if (worker === undefined) throw new Error("no worker");
        const started = worker();
        started.onmessage = (event: MessageEvent<readonly [RoundReport, RoundReport] | Failure>) => {
            started.terminate();
            if ("failed" in event.data) failed(event.data.failed);
            else done(event.data);
        };
        started.onerror = (event) => {
            started.terminate();
            failed(event.message || "the measuring worker failed");
        };
        started.postMessage(message);
        return () => started.terminate();
    } catch {
        let stopped = false;
        let run: (() => boolean) | null = null;
        const tick = (): void => {
            if (stopped) return;
            try {
                run ??= measureLoop(message, done);
                if (run()) window.setTimeout(tick, 0);
            } catch (error) {
                stopped = true;
                failed(failureOf(error).failed);
            }
        };
        window.setTimeout(tick, 0);
        return () => {
            stopped = true;
        };
    }
}

/** What to rank once the round has been fought with both: the offer's changes, by key, and the two rounds. */
export interface RankInput extends MeasureInput {
    keys: readonly string[];
    withOffer: RoundReport;
    withFrom: RoundReport;
}

/** As the worker is sent it: fleets as files. */
export interface RankMessage {
    rank: MeasureMessage["measure"] & { keys: readonly string[]; withOffer: RoundReport; withFrom: RoundReport };
}

/** The ranking a slice at a time, reporting after each round fought; each call says whether there is more. */
export function rankLoop({ rank: input }: RankMessage, post: (progress: ImpactProgress) => void): () => boolean {
    const impact = new ChangeImpact(
        parseFleet(input.player),
        parseFleet(input.offer),
        parseFleet(input.enemy),
        input.seed,
        input.settings,
        input.yards,
        input.keys,
        input.withOffer,
        input.withFrom,
    );
    let told = -1;
    return () => {
        impact.advance(SLICE);
        const now = impact.progress;
        if (now.rounds !== told || now.done) {
            told = now.rounds;
            post(now);
        }
        return !now.done;
    };
}

/**
 * Find which of the offer's changes matter to the round, by fighting it
 * without groups of them, telling `progress` after each round. Returns a way
 * to stop it.
 */
export function startRank(
    input: RankInput,
    progress: (now: ImpactProgress) => void,
    worker?: () => Worker,
    failed: (why: string) => void = (why) => console.error(`Ranking the changes stopped: ${why}`),
): () => void {
    const message: RankMessage = {
        rank: {
            player: serialiseFleet(input.player),
            offer: serialiseFleet(input.offer),
            enemy: serialiseFleet(input.enemy),
            seed: input.seed,
            settings: input.settings,
            ...(input.yards === undefined ? {} : { yards: input.yards }),
            keys: [...input.keys],
            withOffer: input.withOffer,
            withFrom: input.withFrom,
        },
    };
    try {
        if (worker === undefined) throw new Error("no worker");
        const started = worker();
        started.onmessage = (event: MessageEvent<ImpactProgress | Failure>) => {
            if ("failed" in event.data) {
                started.terminate();
                failed(event.data.failed);
                return;
            }
            if (event.data.done) started.terminate();
            progress(event.data);
        };
        started.onerror = (event) => {
            started.terminate();
            failed(event.message || "the ranking worker failed");
        };
        started.postMessage(message);
        return () => started.terminate();
    } catch {
        let stopped = false;
        let run: (() => boolean) | null = null;
        const tick = (): void => {
            if (stopped) return;
            try {
                run ??= rankLoop(message, progress);
                if (run()) window.setTimeout(tick, 0);
            } catch (error) {
                stopped = true;
                failed(failureOf(error).failed);
            }
        };
        window.setTimeout(tick, 0);
        return () => {
            stopped = true;
        };
    }
}
