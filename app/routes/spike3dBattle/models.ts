import { BufferAttribute, BufferGeometry } from "three";
import { build } from "~/render/three/ships3d";
import type { ShipDesign, ShipView } from "~/sim/index";
import type { Battle3, Ship3 } from "~/spike3d/battle3";

/** SPIKE: a ship's model, from the 3D view's own, with each module moved onto the mid-plane and made as deep as the spike flies it. */

interface Template {
    readonly position: Float32Array;
    readonly normal: Float32Array;
    readonly colour: Float32Array;
    /** Each module's first vertex, and one more for the end. */
    readonly from: Int32Array;
}

const templates = new WeakMap<ShipDesign, Map<number, Template>>();

/** The thin hull's middle and the least a thick module is deep, as the 3D view draws them: undone here. */
const HULL_MIDDLE = -1.5;
const THIN = 3;
const THICK_LEAST = 6;

function template(design: ShipDesign, team: number): Template {
    let sides = templates.get(design);
    if (sides === undefined) templates.set(design, (sides = new Map()));
    const kept = sides.get(team);
    if (kept !== undefined) return kept;
    const n = design.modules.length;
    const parts: BufferGeometry[] = [];
    const from = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) {
        const drawn = design.modules.map((_, k) => k === i);
        const view = { currentStructure: design, team, serial: 1, body: 0, drawn } as unknown as ShipView;
        const { model, worn, patterned } = build(view);
        for (const extra of [...worn.values(), ...patterned.map((p) => p.geometry)]) extra.dispose();
        const m = design.modules[i]!;
        const domed = m.spec.kind === "turret" || m.spec.kind === "beamTurret";
        const thick = !design.fighter && m.weaponsLayer && !domed;
        const middle = design.fighter || thick ? 0 : HULL_MIDDLE;
        const depth = thick ? Math.max(m.stats.thickness, THICK_LEAST) : Math.min(m.stats.thickness, THIN);
        const deeper = depth > 0 ? m.stats.thickness / depth : 1;
        const at = model.getAttribute("position").array as Float32Array;
        for (let k = 2; k < at.length; k += 3) at[k] = (at[k]! - middle) * deeper;
        parts.push(model);
        from[i + 1] = from[i]! + at.length / 3;
    }
    const total = from[n]!;
    const made = {
        position: new Float32Array(total * 3),
        normal: new Float32Array(total * 3),
        colour: new Float32Array(total * 3),
        from,
    };
    parts.forEach((part, i) => {
        made.position.set(part.getAttribute("position").array, from[i]! * 3);
        made.normal.set(part.getAttribute("normal").array, from[i]! * 3);
        made.colour.set(part.getAttribute("color").array, from[i]! * 3);
        part.dispose();
    });
    sides.set(team, made);
    return made;
}

/** One ship's model, its colours its own so damage can darken them. */
export function modelOf(ship: Ship3): BufferGeometry {
    const t = template(ship.of.design, ship.team);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(t.position, 3));
    geometry.setAttribute("normal", new BufferAttribute(t.normal, 3));
    geometry.setAttribute("color", new BufferAttribute(t.colour.slice(), 3));
    geometry.computeBoundingSphere();
    return geometry;
}

/** Scorch each module by how much it has taken; a ship out of the fight goes grey. */
export function scorch(geometry: BufferGeometry, battle: Battle3, ship: Ship3): void {
    const t = template(ship.of.design, ship.team);
    const colour = geometry.getAttribute("color");
    const to = colour.array as Float32Array;
    for (let i = 0; i < ship.of.design.modules.length; i++) {
        const left = battle.integrity(ship, i);
        const shade = left <= 0 ? 0.12 : 0.35 + 0.65 * left;
        for (let k = t.from[i]! * 3; k < t.from[i + 1]! * 3; k += 3) {
            const [r, g, b] = [t.colour[k]!, t.colour[k + 1]!, t.colour[k + 2]!];
            const grey = (r + g + b) / 3;
            const keep = ship.alive ? 1 : 0.15;
            to[k] = (grey + (r - grey) * keep) * shade * (ship.alive ? 1 : 0.6);
            to[k + 1] = (grey + (g - grey) * keep) * shade * (ship.alive ? 1 : 0.6);
            to[k + 2] = (grey + (b - grey) * keep) * shade * (ship.alive ? 1 : 0.6);
        }
    }
    colour.needsUpdate = true;
}
