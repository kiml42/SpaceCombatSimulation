import { faceNearest, shellOf, type ModuleSpec, type ModuleStats, type RefitPlan } from "../sim/index.js";

/**
 * A refit shown done, as the ship's robots would do it: each module taken
 * down or built is a job, a robot doing one at a time, as many at once as the
 * ship has robots (one if it has none), everything taken down before anything
 * is built. A module going up is walls rising from a face, then its fittings
 * going in, bare metal until they are; one coming down goes the other way.
 */

/** The share of a job spent on fittings, the rest on walls. */
const FITTING_SHARE = 0.3;

export interface RefitJob {
    readonly spec: ModuleSpec;
    /** Taken down, rather than built. */
    readonly down: boolean;
    /** When a robot starts and finishes it, in the schedule's own units. */
    readonly start: number;
    readonly end: number;
}

export interface RefitSchedule {
    /** What stays as it is throughout. */
    readonly kept: readonly ModuleSpec[];
    readonly jobs: readonly RefitJob[];
    /** When the last job is done, in the same units. */
    readonly length: number;
}

/** How much work a module is: its area, so a big plate takes longer than a small gun. */
function work(spec: ModuleSpec): number {
    return Math.max(spec.length * spec.width, 1e-3);
}

/**
 * The refit `plan` to layout `now` as `robots` robots would do it: each job
 * to the first robot free, those taken down first.
 */
export function refitSchedule(now: readonly ModuleSpec[], plan: RefitPlan, robots: number): RefitSchedule {
    const built = new Set(plan.built);
    const kept = now.filter((_, k) => !built.has(k));
    const free = Array.from({ length: Math.max(1, Math.floor(robots)) }, () => 0);
    const jobs: RefitJob[] = [];
    const queue = [...plan.takenDown.map((spec) => ({ spec, down: true })), ...plan.built.map((k) => ({ spec: now[k]!, down: false }))];
    // Building waits on everything coming down, as the ship clears room first.
    let downDone = 0;
    for (const { spec, down } of queue) {
        let r = 0;
        for (let k = 1; k < free.length; k++) if (free[k]! < free[r]!) r = k;
        const start = down ? free[r]! : Math.max(free[r]!, downDone);
        const end = start + work(spec);
        free[r] = end;
        if (down) downDone = Math.max(downDone, end);
        jobs.push({ spec, down, start, end });
    }
    return { kept, jobs, length: jobs.reduce((most, job) => Math.max(most, job.end), 0) };
}

/** Stats enough for `shellOf`, which only scales them: the shell is compiled afresh as the structure it is. */
const NO_STATS = { structureMass: 0, hitPoints: 0 } as ModuleStats;

/** `spec` with only `share` of its walls up, from its face nearest the ship's middle, laid out where it is. */
function shell(spec: ModuleSpec, share: number): ModuleSpec {
    const part = shellOf(spec, NO_STATS, faceNearest(spec, -spec.x, -spec.y), Math.max(0.02, share)).spec;
    return { ...part, x: spec.x + part.x, y: spec.y + part.y };
}

/**
 * The ship at `t` of `schedule`'s units: what is up, as a layout, and how far
 * each of its modules' fittings are in, 1 for all, by its place in that layout.
 */
export function refitLayout(schedule: RefitSchedule, t: number): { modules: ModuleSpec[]; fitted: number[] } {
    const modules: ModuleSpec[] = [...schedule.kept];
    const fitted: number[] = schedule.kept.map(() => 1);
    for (const job of schedule.jobs) {
        const p = t <= job.start ? 0 : t >= job.end ? 1 : (t - job.start) / (job.end - job.start);
        // How much of it is there, from nothing to whole: walls, then fittings.
        const there = job.down ? 1 - p : p;
        if (there <= 0) continue;
        const walls = 1 - FITTING_SHARE;
        if (there < walls) {
            modules.push(shell(job.spec, there / walls));
            fitted.push(0);
        } else {
            modules.push(job.spec);
            fitted.push(there >= 1 ? 1 : (there - walls) / FITTING_SHARE);
        }
    }
    return { modules, fitted };
}
