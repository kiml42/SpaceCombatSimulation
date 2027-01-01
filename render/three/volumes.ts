import {
    BackSide,
    BoxGeometry,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    Mesh,
    type Object3D,
    ShaderMaterial,
    type Texture,
    Vector2,
    Vector3,
} from "three";

/**
 * Flames and vapour as shapes that fill space: a flame is a cone, a puff of
 * vapour an ellipsoid, and each pixel shows as much of one as the eye looks
 * through there, as far as the first solid thing in the way (`depth`, the
 * models as drawn so far). So each is hidden by what is in front of it, hides
 * what is behind, and fades into a hull it meets rather than being cut off along a line.
 */

/** Numbers each volume takes, in vec4s: see `Volumes.push`. */
const STRIDE = 20;
/** Samples along the eye's line through a flame. */
const FLAME_SAMPLES = 6;
/** As render/sprites.ts has a flame: how far its hot core reaches, and how wide it is, as shares of the flame's. */
const CORE_REACH = 0.55;
const CORE_WIDTH = 0.45;
/** How much thicker the gas in a bell is at its throat than at its exit, and how soon looking into it is looking at nothing else. */
const BELL_THICK = 3;
const BELL_FILL = 3;

/** Which half of a flame is burning: that above its axis, that below, or both. */
export type FlameHalf = -1 | 0 | 1;

/** What stands in space this frame, canvas pixels across the deck and metres up. */
export class Volumes {
    count = 0;
    data = new Float32Array(STRIDE * 256);

    clear(): void {
        this.count = 0;
    }

    /** From (`x0`, `y0`) along to (`x1`, `y1`), `height` up, `across` and `up` either side of that; a flame's root first. */
    private push(
        flame: boolean,
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        height: number,
        across: number,
        alpha: number,
        colour: readonly [number, number, number],
    ): number {
        if (STRIDE * (this.count + 1) > this.data.length) {
            const grown = new Float32Array(this.data.length * 2);
            grown.set(this.data);
            this.data = grown;
        }
        const o = STRIDE * this.count++;
        const d = this.data;
        d[o] = x0;
        d[o + 1] = y0;
        d[o + 2] = height;
        d[o + 3] = flame ? 1 : 0;
        d[o + 4] = x1;
        d[o + 5] = y1;
        d[o + 6] = across;
        d[o + 7] = alpha;
        d[o + 8] = colour[0];
        d[o + 9] = colour[1];
        d[o + 10] = colour[2];
        d[o + 11] = 0;
        return o;
    }

    /**
     * A flame from its root to its tip, `half` wide either side at its root,
     * `alpha` opaque there through its middle, its edge `edge` and its hot core
     * `core` in colour. `cut` is how far down it each third across it reaches
     * before it lands on something, as a share of its length: 1 or more where it does not.
     *
     * With `throat`, it is the gas filling a burning bell instead, from its throat
     * to its exit, `half` wide at the exit and that share of it at the throat,
     * where it is hottest and thickest.
     */
    flame(
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        height: number,
        half: number,
        alpha: number,
        edge: readonly [number, number, number],
        core: readonly [number, number, number],
        cut: readonly [number, number, number],
        side: FlameHalf,
        throat = 0,
    ): void {
        const o = this.push(true, x0, y0, x1, y1, height, half, alpha, edge);
        this.data[o + 11] = side;
        this.data.set(core, o + 12);
        this.data.set(cut, o + 16);
        this.data[o + 19] = throat;
    }

    /** A puff `radius` round its middle, but reaching from (`x0`, `y0`) to (`x1`, `y1`) the way it is going, `alpha` opaque through its middle. */
    puff(
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        height: number,
        radius: number,
        alpha: number,
        colour: readonly [number, number, number],
    ): void {
        this.push(false, x0, y0, x1, y1, height, radius, alpha, colour);
    }
}

/** Draws a frame's `Volumes` in one call, the furthest from the eye first. */
export class VolumeMesh {
    private readonly geometry = new InstancedBufferGeometry();
    private readonly uniforms = {
        depth: { value: null as Texture | null },
        size: { value: new Vector2(1, 1) },
        near: { value: 1 },
        far: { value: 2 },
        forward: { value: new Vector3() },
    };
    private readonly material = new ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        // The far side, so one is seen with the eye inside its box too.
        side: BackSide,
    });
    private readonly mesh = new Mesh(this.geometry, this.material);
    private attributes: InstancedBufferAttribute[] = [];
    private readonly order: number[] = [];
    private readonly away: number[] = [];

    constructor() {
        const box = new BoxGeometry(2, 2, 2);
        this.geometry.setAttribute("position", box.getAttribute("position"));
        this.geometry.setIndex(box.getIndex());
        this.mesh.frustumCulled = false;
        this.mesh.matrixAutoUpdate = false;
    }

    /**
     * Put `volumes`, given in canvas pixels on a canvas `widthPx` by `heightPx`
     * at `scale`, under `parent`, drawn `order`th, seen by `eye` at (`x`, `y`, `z`)
     * looking along `forward`, hidden by what `depth` holds.
     */
    add(
        volumes: Volumes,
        parent: Object3D,
        order: number,
        eye: { readonly position: Vector3; readonly near: number; readonly far: number },
        forward: Vector3,
        depth: Texture,
        widthPx: number,
        heightPx: number,
        scale: number,
    ): void {
        const n = volumes.count;
        if (n === 0) return;
        const from = volumes.data;
        const x = (px: number): number => (px - widthPx / 2) / scale;
        const y = (py: number): number => -(py - heightPx / 2) / scale;
        this.order.length = 0;
        this.away.length = 0;
        for (let k = 0; k < n; k++) {
            const o = STRIDE * k;
            const dx = x((from[o]! + from[o + 4]!) / 2) - eye.position.x;
            const dy = y((from[o + 1]! + from[o + 5]!) / 2) - eye.position.y;
            const dz = from[o + 2]! - eye.position.z;
            this.order.push(k);
            this.away.push(dx * forward.x + dy * forward.y + dz * forward.z);
        }
        this.order.sort((p, q) => this.away[q]! - this.away[p]! || p - q);
        if ((this.attributes[0]?.count ?? 0) < n) this.grow(n);
        this.attributes.forEach((attribute, a) => {
            const to = attribute.array as Float32Array;
            for (let k = 0; k < n; k++) {
                const o = STRIDE * this.order[k]! + 4 * a;
                for (let i = 0; i < 4; i++) to[4 * k + i] = from[o + i]!;
                if (a > 1) continue;
                // The two that hold where it is, and how wide.
                to[4 * k] = x(from[o]!);
                to[4 * k + 1] = y(from[o + 1]!);
                if (a === 1) to[4 * k + 2] = from[o + 2]! / scale;
            }
            attribute.clearUpdateRanges();
            attribute.addUpdateRange(0, 4 * n);
            attribute.needsUpdate = true;
        });
        this.geometry.instanceCount = n;
        this.uniforms.depth.value = depth;
        this.uniforms.size.value.set(widthPx, heightPx);
        this.uniforms.near.value = eye.near;
        this.uniforms.far.value = eye.far;
        this.uniforms.forward.value.copy(forward);
        this.mesh.renderOrder = order;
        parent.add(this.mesh);
    }

    private grow(n: number): void {
        const room = Math.max(256, n * 2);
        // A geometry's buffers keep the size they were first given.
        this.geometry.dispose();
        this.attributes = ["vA", "vB", "vC", "vD", "vE"].map((name) => {
            const attribute = new InstancedBufferAttribute(new Float32Array(4 * room), 4);
            this.geometry.setAttribute(name, attribute);
            return attribute;
        });
    }

    dispose(): void {
        this.geometry.dispose();
        this.material.dispose();
    }
}

const VERTEX = /* glsl */ `
attribute vec4 vA;
attribute vec4 vB;
attribute vec4 vC;
attribute vec4 vD;
attribute vec4 vE;
varying vec3 vAt;
flat varying vec4 fRoot;
flat varying vec4 fAxis;
flat varying vec4 fColour;
flat varying vec4 fCore;
flat varying vec4 fCut;

void main()
{
    // Metres from the camera's point already: the box round it, from root to tip.
    vec2 run = vB.xy - vA.xy;
    float len = max(length(run), 1e-5);
    vec2 along = run / len;
    vec2 aside = vec2(-along.y, along.x);
    float half_ = vB.z;
    vec3 mid = vec3((vA.xy + vB.xy) * 0.5, vA.z);
    vAt = mid + vec3(along, 0.0) * position.x * len * 0.5 + vec3(aside, 0.0) * position.y * half_ + vec3(0.0, 0.0, position.z * half_);
    fRoot = vA;
    fAxis = vec4(along, len, half_);
    fColour = vec4(vC.rgb, vB.w);
    fCore = vec4(vD.rgb, vC.w);
    fCut = vE;
    gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D depth;
uniform vec2 size;
uniform float near;
uniform float far;
uniform vec3 forward;
varying vec3 vAt;
flat varying vec4 fRoot;
flat varying vec4 fAxis;
flat varying vec4 fColour;
flat varying vec4 fCore;
flat varying vec4 fCut;

// Keep to where at + t * by is over nothing and under one.
void within(float at, float by, inout float t0, inout float t1)
{
    if (abs(by) < 1e-7) {
        if (at < 0.0 || at > 1.0) t1 = t0 - 1.0;
        return;
    }
    float a = -at / by;
    float b = (1.0 - at) / by;
    t0 = max(t0, min(a, b));
    t1 = min(t1, max(a, b));
}

void main()
{
    vec3 way = normalize(vAt - cameraPosition);
    // How far off the first solid thing is, along this line.
    float d = texture2D(depth, gl_FragCoord.xy / size).r;
    float solid = d >= 1.0 ? 1e9 : near * far / (far - d * (far - near)) / dot(way, forward);

    // From the middle of its box, so nothing is measured from the eye, far off.
    float start = dot(vAt - cameraPosition, way);
    vec3 from = vAt - fRoot.xyz;
    float len = fAxis.z;
    float half_ = fAxis.w;
    vec3 along = vec3(fAxis.xy, 0.0);
    vec3 aside = vec3(-fAxis.y, fAxis.x, 0.0);
    // In shares of its length from the root, and of its half-width across and up.
    vec3 o = vec3(dot(from, along) / len, dot(from, aside) / half_, from.z / half_);
    vec3 v = vec3(dot(way, along) / len, dot(way, aside) / half_, way.z / half_);
    float t0 = -start;
    float t1 = min(0.0, solid - start);

    if (fRoot.w < 0.5) {
        // An ellipsoid, thinning evenly from its middle: what of it is looked through is a cubic.
        o.x = o.x * 2.0 - 1.0;
        v.x *= 2.0;
        float speed = length(v);
        vec3 u = v / speed;
        float b = dot(o, u);
        float room = 1.0 - dot(o, o) + b * b;
        if (room <= 0.0) discard;
        float h = sqrt(room);
        float s0 = clamp(t0 * speed + b, -h, h);
        float s1 = clamp(t1 * speed + b, -h, h);
        float through = (room * (s1 - s0) - (s1 * s1 * s1 - s0 * s0 * s0) / 3.0) * 0.75;
        if (through <= 0.0) discard;
        gl_FragColor = vec4(fColour.rgb, fColour.w * through);
        return;
    }

    within(o.x, v.x, t0, t1);
    // Half of it, above its axis or below.
    if (fCore.w > 0.5) within(o.z, v.z, t0, t1);
    else if (fCore.w < -0.5) within(-o.z, -v.z, t0, t1);
    // Inside a cone: as wide as 1 at the root and nothing at the tip, or, for a bell, its throat's width and then 1.
    bool bell = fCut.w > 0.0;
    float wide = bell ? fCut.w : 1.0;
    float widens = bell ? 1.0 - fCut.w : -1.0;
    float w0 = wide + widens * o.x;
    float w1 = widens * v.x;
    float a = dot(v.yz, v.yz) - w1 * w1;
    float b = dot(o.yz, v.yz) - w0 * w1;
    float c = dot(o.yz, o.yz) - w0 * w0;
    float disc = b * b - a * c;
    if (abs(a) < 1e-9) {
        if (b > 0.0) t1 = min(t1, -c / (2.0 * b));
        else if (b < 0.0) t0 = max(t0, -c / (2.0 * b));
    } else if (a > 0.0) {
        if (disc <= 0.0) discard;
        float root = sqrt(disc);
        t0 = max(t0, (-b - root) / a);
        t1 = min(t1, (-b + root) / a);
    } else if (disc > 0.0) {
        // Looking nearly along it: inside from one side of the cone on, or up to it.
        float root = sqrt(disc);
        if (w1 < 0.0) t1 = min(t1, (-b + root) / a);
        else t0 = max(t0, (-b - root) / a);
    }
    if (t1 <= t0) discard;

    float each = (t1 - t0) / ${FLAME_SAMPLES.toFixed(1)};
    float through = 0.0;
    float heat = 0.0;
    for (int k = 0; k < ${FLAME_SAMPLES}; k++) {
        vec3 p = o + v * (t0 + (float(k) + 0.5) * each);
        float left = max(wide + widens * p.x, 1e-3);
        // Each third across is stopped where it lands.
        float third = p.y < -1.0 / 3.0 ? fCut.x : p.y > 1.0 / 3.0 ? fCut.z : fCut.y;
        if (p.x > third) continue;
        float w = length(p.yz) / left;
        if (bell) {
            // Thickest and hottest at the throat, and as hot as the flame's own core at the exit.
            float deep = (1.0 - p.x) * (1.0 - p.x);
            float thick = (1.0 + ${BELL_THICK.toFixed(1)} * deep) * each / (2.0 * half_);
            through += thick;
            heat += thick * max(deep, max(0.0, 1.0 - w * w));
            continue;
        }
        // As shares of the way through its root, so it thins to nothing at its tip, and is solid seen along it.
        through += each / (2.0 * half_);
        heat += each / (2.0 * half_) * max(0.0, 1.0 - p.x / ${CORE_REACH.toFixed(2)}) * max(0.0, 1.0 - w * w / ${(CORE_WIDTH * CORE_WIDTH).toFixed(4)});
    }
    if (through <= 0.0) discard;
    if (bell) {
        gl_FragColor = vec4(mix(fColour.rgb, fCore.rgb, min(1.0, heat / through)), fColour.w * (1.0 - exp(-${BELL_FILL.toFixed(1)} * through)));
        return;
    }
    // Its core fills under half the way through, so its share there is brought up to all.
    float hot = min(1.0, heat / through / ${CORE_WIDTH.toFixed(2)} * 1.5);
    gl_FragColor = vec4(mix(fColour.rgb, fCore.rgb, hot), fColour.w * min(through, 1.0));
}
`;
