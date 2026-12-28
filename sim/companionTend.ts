import type { Bodies } from "./bodies.js";
import type { ShipDesign } from "./blueprint.js";
import {
    BETWEEN_STAGES,
    CompanionTask,
    nearestOn,
    recover,
    reframe,
    REST,
    RISING_TIME,
    ROOM_TO_STAND,
    SETTLES,
    straighten,
    walkTo,
    windUp,
    workAt,
} from "./companionBody.js";
import { fly } from "./companionJump.js";
import { atan2, cos, max, min, sin } from "./math.js";
import { blockIn, isCompanionCore } from "./modules.js";
import { footholdOf, middle, middleOf, RobotMode, type Robot } from "./robots.js";
import { firstStrip } from "./shipRebuild.js";
import { robotPlace } from "./shipRobotViews.js";
import type { Ships } from "./ships.js";
import type { World } from "./world.js";

/**
 * Every companion's body, moved on each step to where the rest of the
 * simulation has it going: walking, at work, winding up to leap, or in open space.
 */

/** Scratch: the one robot being placed, where a list of them is wanted. */
const LONE: Robot[] = [];
/** How far in from the near end of a part it cannot stand on it works, m. */
const WORKS_IN = 0.25;

/** Every companion's body, a step on, once where each is going is settled. */
export function tendBodies(ships: Ships, world: World): void {
    if (ships.robots.companions === 0) return;
    const bodies = world.bodies;
    for (let b = 0; b < bodies.highWater; b++) {
        const robots = ships.robots.on(b);
        const design = ships.hullDesign[b];
        if (robots === null || design === null || design === undefined || bodies.alive[b] === 0) continue;
        for (let r = 0; r < robots.length; r++) {
            const robot = robots[r]!;
            if (robot.body === null) continue;
            const pilot = ships.pilotAt(b, robot.bay);
            ships.placeOwner = pilot >= 0 ? pilot : ships.shipByBody[b]!;
            ships.placeHull = b;
            if (robot.away >= 0) walkAway(ships, bodies, robots, r, world.dt);
            else tendBody(ships, bodies, b, design, robots, r, world.dt);
        }
    }
    for (const { robot } of ships.stranded) {
        if (robot.body === null) continue;
        LONE[0] = robot;
        ships.placeOwner = robot.away;
        ships.placeHull = ships.alive[robot.away] === 1 ? bodies.indexOf(ships.bodyIds[robot.away]!) : -1;
        walkAway(ships, bodies, LONE, 0, world.dt);
    }
    for (const leaper of ships.leapers) {
        const { robot } = leaper;
        const body = robot.body;
        if (body === null) continue;
        body.folded = 0;
        LONE[0] = robot;
        ships.placeOwner = leaper.home;
        ships.placeHull = bodies.indexOf(ships.bodyIds[leaper.home]!);
        if (leaper.on >= 0) walkAway(ships, bodies, LONE, 0, world.dt);
        else {
            body.clock += world.dt;
            straighten(body, world.dt);
            // Skidding, its feet are seen to with its slide.
            if (leaper.over < 0) fly(ships, bodies, leaper, body, world.dt);
        }
    }
}

/** Robot `r` of `robots`, out on another hull than its own ship's: a rock, or a wreck. */
function walkAway(ships: Ships, bodies: Bodies, robots: readonly Robot[], r: number, dt: number): void {
    const robot = robots[r]!;
    const cb = ships.alive[robot.away] === 1 ? bodies.indexOf(ships.bodyIds[robot.away]!) : -1;
    if (cb < 0 || robot.awayDesign === null || robot.awayDesign.modules[robot.at] === undefined) return;
    robot.body!.folded = 0;
    tendBody(ships, bodies, cb, robot.awayDesign, robots, r, dt);
}

function tendBody(ships: Ships, bodies: Bodies, b: number, design: ShipDesign, robots: readonly Robot[], r: number, dt: number): void {
    const robot = robots[r]!;
    const body = robot.body!;
    body.clock += dt;
    reframe(bodies, body, b, design);
    const home = robot.mode === RobotMode.Berthed;
    if (robot.away < 0) body.folded = home ? min(1, body.folded + dt / RISING_TIME) : max(0, body.folded - dt / RISING_TIME);
    const module = design.modules[robot.at]!;
    let heading = robotPlace(ships, design, robots, r);
    let x = module.x + ships.robotDx;
    let y = module.y + ships.robotDy;
    // Waiting to leap, it is where it goes from that it has got to, and there is nothing there to work on.
    if (robot.mode === RobotMode.Working && robot.target >= 0 && robot.bound < 0 && robot.offX === 0 && robot.offY === 0) {
        const starting = robot.build >= 0 && robot.away < 0;
        const strip = starting ? firstStrip(ships, ships.placeOwner, design, robot.build, robot.at) : null;
        // What it is starting is not there yet: it works on the first of it, where that will be.
        const on = strip !== null ? robot.at : footholdOf(design, robot.at, ROOM_TO_STAND);
        if (strip !== null) {
            x = strip.x - design.centreOfMassX;
            y = strip.y - design.centreOfMassY;
        } else if (on >= 0) {
            middleOf(module);
            x = module.x + middle.x;
            y = module.y + middle.y;
        }
        // On something too small to stand on, it stands on what that is welded to, and works at the near end of it.
        let from = NaN;
        let room = 0;
        if (on >= 0) {
            const far = nearestOn(design.modules[on]!, x, y);
            if (far > 0) {
                from = atan2(y - REST.y, x - REST.x);
                const reach = min(1, WORKS_IN / far);
                x = REST.x + (x - REST.x) * reach;
                y = REST.y + (y - REST.y) * reach;
                if (min(blockIn(design.modules[on]!.spec).length, design.modules[on]!.spec.width) >= ROOM_TO_STAND) room = ROOM_TO_STAND;
            }
        }
        // Round a part too small to stand on it would only end up where it was.
        const block = blockIn(module.spec);
        const shuffles = strip === null && max(block.length, module.spec.width) >= ROOM_TO_STAND;
        const job = robot.at + design.modules.length * (robot.build + 1);
        if (body.job !== job) body.working = 0;
        body.job = job;
        workAt(body, design, x, y, from, room, shuffles, robot.strip ? CompanionTask.Cut : CompanionTask.Weld, dt);
        body.between = 0;
        return;
    }
    // Between one stage of a job and the next it has nothing to do for a step or two: it stays as it is.
    if (robot.path === null && !home && body.working > 0 && !body.edging && body.between < BETWEEN_STAGES) {
        body.between += dt;
        return;
    }
    straighten(body, dt);
    if (body.recovering > 0) {
        recover(body, design, x, y, dt);
        // It is where its body has eased itself to.
        robot.offX += body.x - x;
        robot.offY += body.y - y;
        return;
    }
    if (body.springs > 0) {
        windUp(body, design, x, y, dt);
        body.springs = 0;
        return;
    }
    body.winding = 0;
    // Out to the edge it leaps from, rather than back from where it came down.
    if (body.edging) heading = atan2(robot.offY, robot.offX);
    // Home, it turns to face ahead, and shuffles forward as it settles so its abdomen is on the pad too.
    if (home && robot.away < 0 && isCompanionCore(module.spec)) heading = module.angle;
    const ahead = SETTLES * body.folded;
    walkTo(body, design, x + ahead * cos(module.angle), y + ahead * sin(module.angle), heading, dt);
}
