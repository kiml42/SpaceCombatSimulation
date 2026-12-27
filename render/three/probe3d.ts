import {
    BufferAttribute,
    BufferGeometry,
    CylinderGeometry,
    DoubleSide,
    Group,
    Mesh,
    MeshBasicMaterial,
    type MeshLambertMaterial,
    SphereGeometry,
    Vector3,
} from "three";
import { PROBE_RADIUS } from "../../sim/index.js";
import { BAR_WIDTH, PROBE_WHITE, probeScale, probeTurn } from "../probe.js";

/** How high the sphere's top is, and so each pyramid's base, m from the plane between the layers. */
const SPHERE = 2.8;
/** How tall each pyramid is, m. */
const TALL = 8;

/** An FTL probe (render/probe.ts) as a solid model, its bars and sphere of `grey`. */
export class Probe3D {
    readonly group = new Group();
    private readonly top = new Group();
    private readonly bottom = new Group();
    private readonly glowing = new MeshBasicMaterial({ color: PROBE_WHITE, side: DoubleSide });
    private readonly shapes: BufferGeometry[] = [];

    constructor(private readonly grey: MeshLambertMaterial) {
        this.fill(this.top);
        // The same, the other way up.
        const under = new Group();
        this.fill(under);
        under.rotation.x = Math.PI;
        this.bottom.add(under);
        const ball = this.solid(new SphereGeometry(SPHERE, 32, 16));
        this.group.add(this.top, this.bottom, ball);
        this.group.visible = false;
    }

    /** Put it `x`, `y` metres from the camera's point, as it is at `time`. */
    place(x: number, y: number, time: number, metresToPx: number): void {
        this.group.visible = true;
        this.group.position.set(x, y, 0);
        this.group.scale.setScalar(probeScale(metresToPx));
        const turn = probeTurn(time);
        this.top.rotation.z = turn;
        this.bottom.rotation.z = -turn;
    }

    /** One pyramid, standing point up on the sphere. */
    private fill(into: Group): void {
        const reach = PROBE_RADIUS - BAR_WIDTH / 2;
        const corners = [0, 1, 2, 3].map(
            (k) => new Vector3(reach * Math.cos((k * Math.PI) / 2), reach * Math.sin((k * Math.PI) / 2), SPHERE + BAR_WIDTH / 2),
        );
        const point = new Vector3(0, 0, SPHERE + TALL);
        const faces: number[] = [];
        const face = (...at: Vector3[]): void => at.forEach((v) => faces.push(v.x, v.y, v.z));
        for (let k = 0; k < 4; k++) {
            const next = corners[(k + 1) % 4]!;
            face(corners[k]!, next, point);
            into.add(this.bar(corners[k]!, next), this.bar(corners[k]!, point), this.joint(corners[k]!));
        }
        face(corners[0]!, corners[2]!, corners[1]!);
        face(corners[0]!, corners[3]!, corners[2]!);
        into.add(this.joint(point));
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new BufferAttribute(new Float32Array(faces), 3));
        this.shapes.push(geometry);
        into.add(new Mesh(geometry, this.glowing));
    }

    private bar(from: Vector3, to: Vector3): Mesh {
        const along = to.clone().sub(from);
        const mesh = this.solid(new CylinderGeometry(BAR_WIDTH / 2, BAR_WIDTH / 2, along.length(), 8));
        mesh.position.copy(from).add(to).multiplyScalar(0.5);
        mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), along.normalize());
        return mesh;
    }

    private joint(at: Vector3): Mesh {
        const mesh = this.solid(new SphereGeometry(BAR_WIDTH / 2, 8, 6));
        mesh.position.copy(at);
        return mesh;
    }

    private solid(geometry: BufferGeometry): Mesh {
        this.shapes.push(geometry);
        const mesh = new Mesh(geometry, this.grey);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        return mesh;
    }

    dispose(): void {
        for (const shape of this.shapes) shape.dispose();
        this.glowing.dispose();
    }
}
