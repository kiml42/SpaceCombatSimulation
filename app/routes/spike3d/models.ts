import {
    BoxGeometry,
    CylinderGeometry,
    DoubleSide,
    EdgesGeometry,
    Group,
    LineBasicMaterial,
    LineSegments,
    Mesh,
    MeshStandardMaterial,
    SphereGeometry,
    type BufferGeometry,
    type Material,
    type Plane,
} from "three";
import type { ShipModuleKind } from "~/sim/index";
import { engineRows, isPlate, reachOf, throatShare, type Instance } from "./model";

/** SPIKE: how each block is drawn: a box in its kind's colour, with bells, barrels and domes where it has them. */

const COLOURS: Partial<Record<ShipModuleKind, string>> = {
    structure: "#6f8296",
    core: "#e0574f",
    tank: "#d9a441",
    hold: "#8d6fc7",
    battery: "#4fb3a5",
    generator: "#58b957",
    robotBay: "#b98a5e",
    engine: "#4d7fc4",
    turret: "#c98f3c",
    beamTurret: "#5fc46a",
    hullGun: "#b0722c",
    railGun: "#7b86d9",
    hullBeam: "#46a854",
    claw: "#8b919a",
};
export const colourOf = (part: Instance["part"]): string => (isPlate(part) ? "#5a6c80" : (COLOURS[part.kind] ?? "#888888"));

/** How much of a turret's height is the base it stands on, under its dome. */
export const TURRET_BASE = 0.35;

export interface Model {
    readonly group: Group;
    /** Faint, for what is seen through; `cut` for what a slice takes off. */
    show(look: { ghost: boolean; planes: Plane[] }): void;
    dispose(): void;
}

export function modelOf(instance: Instance): Model {
    const { part } = instance;
    const [length, width, height] = part.size;
    const group = new Group();
    const materials: Material[] = [];
    const geometries: BufferGeometry[] = [];
    const paint = new MeshStandardMaterial({ color: colourOf(part), roughness: 0.75, metalness: 0.1, side: DoubleSide });
    const metal = new MeshStandardMaterial({ color: "#454b54", roughness: 0.6, metalness: 0.3, side: DoubleSide });
    const lines = new LineBasicMaterial({ color: "#0b0f16", transparent: true, opacity: 0.8 });
    materials.push(paint, metal, lines);
    const add = (geometry: BufferGeometry, material: MeshStandardMaterial, x: number, y: number, z: number, along = false): void => {
        geometries.push(geometry);
        // Three's cylinders stand along Y; ours lie the way the part faces.
        if (along) geometry.rotateZ(-Math.PI / 2);
        geometry.translate(x, y, z);
        group.add(new Mesh(geometry, material));
    };
    const box = (l: number, w: number, h: number, x: number, z: number): void => {
        add(new BoxGeometry(l, w, h), paint, x, 0, z);
        const edges = new EdgesGeometry(new BoxGeometry(l, w, h).translate(x, 0, z));
        geometries.push(edges);
        group.add(new LineSegments(edges, lines));
    };
    const front = length / 2;
    const reach = reachOf(part);
    const outlets = part.settings.barrels ?? 1;
    if (part.kind === "turret" || part.kind === "beamTurret") {
        const base = height * TURRET_BASE;
        box(length, width, base, 0, -height / 2 + base / 2);
        const radius = Math.min(length, width) * 0.42;
        const dome = new SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);
        dome.scale(radius, radius, height - base);
        add(dome, paint, 0, 0, -height / 2 + base);
        const bore = Math.min(radius / (outlets * 1.6), height * 0.16);
        for (let i = 0; i < outlets; i++)
            add(
                new CylinderGeometry(bore * 0.6, bore * 0.7, length * 0.75, 10),
                metal,
                length * 0.375,
                (i - (outlets - 1) / 2) * bore * 2.2,
                -height / 2 + base + height * 0.22,
                true,
            );
    } else {
        box(length, width, height, 0, 0);
        if (part.kind === "engine" && reach > 1e-3) {
            const { across, up } = engineRows(part);
            const w = width / across;
            const h = height / up;
            const throat = throatShare(part);
            for (let i = 0; i < across; i++)
                for (let j = 0; j < up; j++) {
                    const bell = new CylinderGeometry(0.5, 0.5 * throat, reach, 20, 1, true).rotateZ(-Math.PI / 2);
                    bell.scale(1, w, h);
                    add(bell, metal, front + reach / 2, (i - (across - 1) / 2) * w, (j - (up - 1) / 2) * h);
                }
        } else if (reach > 1e-3) {
            const bore = Math.min(width / (outlets * 4), height / 8);
            for (let i = 0; i < outlets; i++)
                add(new CylinderGeometry(bore, bore, reach, 14), metal, front + reach / 2, (i - (outlets - 1) / 2) * bore * 2.6, 0, true);
        }
    }
    group.position.copy(instance.pos);
    group.quaternion.copy(instance.turn);
    return {
        group,
        show({ ghost, planes }) {
            for (const material of [paint, metal]) {
                material.transparent = ghost;
                material.opacity = ghost ? 0.09 : 1;
                material.depthWrite = !ghost;
                material.clippingPlanes = planes;
                material.needsUpdate = true;
            }
            lines.color.set(ghost ? "#8fa2b8" : "#0b0f16");
            lines.opacity = ghost ? 0.3 : 0.8;
            lines.clippingPlanes = planes;
            lines.needsUpdate = true;
        },
        dispose() {
            for (const thing of [...materials, ...geometries]) thing.dispose();
        },
    };
}
