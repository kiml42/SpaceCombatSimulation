import {
    BufferAttribute,
    BufferGeometry,
    CircleGeometry,
    ColorManagement,
    DepthTexture,
    Group,
    HalfFloatType,
    LinearSRGBColorSpace,
    LineBasicMaterial,
    LineSegments,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    NearestFilter,
    type Object3D,
    OrthographicCamera,
    PerspectiveCamera,
    PlaneGeometry,
    RingGeometry,
    Scene,
    ShaderMaterial,
    type Texture,
    UnsignedByteType,
    UnsignedIntType,
    Vector2,
    Vector3,
    WebGLRenderer,
    WebGLRenderTarget,
    type Camera as ThreeCamera,
} from "three";
import type { Snapshot } from "../../sim/index.js";
import { BACKGROUND, BEYOND, bubbleOf, bubbleSegments, GRID, gridColour, gridSegments, Segments, WELL, wellSegments } from "../backdrop.js";
import type { Camera } from "../camera.js";
import type { Light } from "../light.js";
import { seenLights } from "../canvas2d.js";
import type { LayerView, Projection } from "../layerView.js";
import { PROBE_WHITE, probeSegments } from "../probe.js";
import { Batch, BatchMeshes, EFFECT_STRIDE, pixelsToMetres, ThreeCanvas, type Box } from "./threeCanvas.js";
import { TONE_MAP_GLSL } from "../toneMap.js";
import { barrelLift, DECK_TOP, layerHeight, liftOf, moduleLift, moduleTop, surfaceAt, Ships3D, type DeckBox } from "./ships3d.js";
import type { ViewAngle } from "./viewAngle.js";
import { VolumeMesh } from "./volumes.js";

// Colours as they are given, as Pixi and a Canvas2D take them: no conversion to linear and back.
ColorManagement.enabled = false;

/** Corners round the edge of a bubble. */
const FIELD_CORNERS = 720;
/** How far out the white beyond a bubble is painted, as a multiple of its radius: past what the eye sees to. */
const BEYOND_REACH = 1000;

/**
 * The battle drawn in 3D with three.js: the backdrop and the ships as solid
 * models (`Ships3D`) are three.js's own, seen in perspective from the angle
 * `angle` gives each frame, and canvas2d.ts draws only what is over them into
 * `ThreeCanvas`, flat on the deck's top. Everything is placed in metres from
 * the camera's point, y up.
 */
export function threeView(canvas: HTMLCanvasElement, angle: () => ViewAngle): LayerView {
    let renderer: WebGLRenderer | null = null;
    let failed = false;
    try {
        renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
        renderer.outputColorSpace = LinearSRGBColorSpace;
        renderer.autoClear = false;
        renderer.setPixelRatio(1);
        renderer.setClearColor(BACKGROUND, 1);
    } catch {
        failed = true;
    }
    /** Straight down, for what is drawn on the screen rather than the deck. */
    const camera = new OrthographicCamera(-1, 1, 1, -1, -1000, 1000);
    const eye = new PerspectiveCamera();
    /** For working out where a point on the canvas is, apart from the one drawn with. */
    const asking = new PerspectiveCamera();
    const context = new ThreeCanvas();
    /** The battle as this frame draws it. */
    let drawing: Snapshot | null = null;
    const ships = renderer !== null ? new Ships3D(renderer) : null;
    context.solid3d = {
        along: (x0, y0, x1, y1, height) => context.along(x0, y0, x1, y1, height),
        on: (height) => context.on(height),
        flat: () => context.flat(),
        flame: (...args) => context.flame(...args),
        puff: (...args) => context.puff(...args),
        volumesHere: () => context.volumesHere(),
        soften: (depth) => context.soften(depth),
        moduleTop,
        moduleLift,
        shipLift: liftOf,
        surfaceTop: (x, y) => (drawing === null ? null : surfaceAt(drawing, x, y)) ?? DECK_TOP,
        barrelLift,
        layerHeight,
    };
    const screen = new Group();
    screen.matrixAutoUpdate = false;
    const screenMeshes = new BatchMeshes();
    const root = new Group();
    const deck = new Group();
    for (const group of [root, deck]) group.matrixAutoUpdate = false;
    const rootMeshes = new BatchMeshes(
        (material) => fadeBehind(material, behind),
        (material) => ships?.lightFlat(material),
    );
    const deckMeshes = new BatchMeshes();
    const segments = new Segments();
    // Without float targets, light over full is cut off channel by channel.
    const toneMapped = new ToneMapped(renderer?.extensions.has("EXT_color_buffer_float") === true);
    const volumes = new VolumeMesh();
    /** The way the eye looks. */
    const forward = new Vector3();
    const behind = { depth: { value: toneMapped.depth }, size: { value: new Vector2(1, 1) }, near: { value: 1 }, far: { value: 2 } };
    const grid = lineLayer(GRID);
    /** The space in the circle of an FTL probe the battle left with. */
    const field = new Mesh(
        new CircleGeometry(1, FIELD_CORNERS),
        new MeshBasicMaterial({ color: BACKGROUND, depthTest: false, depthWrite: false }),
    );
    /** All past its edge, over everything but the ships standing in front: no plume, beam or glow goes out there. */
    const beyond = new Mesh(
        new RingGeometry(1, BEYOND_REACH, FIELD_CORNERS),
        new MeshBasicMaterial({ color: BEYOND, transparent: true, depthWrite: false }),
    );
    const wells = lineLayer(WELL);
    const circle = lineLayer(PROBE_WHITE);
    let size = { width: 0, height: 0 };
    let scale = 1;

    const scissor = (box: Box | null, r: WebGLRenderer): void => {
        if (box === null) {
            r.setScissorTest(false);
            return;
        }
        r.setScissorTest(true);
        r.setScissor(box.x, size.height - box.y - box.height, box.width, box.height);
    };

    const draw = (object: Object3D, eye: ThreeCamera = camera): void => {
        renderer!.render(object, eye);
    };

    return {
        get ready() {
            return renderer !== null;
        },
        get failed() {
            return failed;
        },
        canvas,
        started: Promise.resolve(!failed),
        begin(snapshot: Snapshot, view: Camera, widthPx: number, heightPx: number, light?: Light) {
            if (renderer === null || ships === null) return null;
            drawing = snapshot;
            // Others may size the canvas itself, which leaves the renderer's viewport as it was.
            if (size.width !== widthPx || size.height !== heightPx || canvas.width !== widthPx || canvas.height !== heightPx) {
                renderer.setSize(widthPx, heightPx, false);
            }
            size = { width: widthPx, height: heightPx };
            scale = view.scale;
            camera.left = -widthPx / 2 / scale;
            camera.right = widthPx / 2 / scale;
            camera.top = heightPx / 2 / scale;
            camera.bottom = -heightPx / 2 / scale;
            camera.updateProjectionMatrix();
            look(eye, angle(), widthPx / 2 / scale, heightPx / 2 / scale);
            // What of the deck is in view, metres from the camera's point: tilted, more than the 2D view's box.
            const seen = deckSeen(deckProjection(eye, widthPx, heightPx), widthPx, heightPx, Math.max(widthPx, heightPx) / scale);
            segments.clear();
            // The grid over all of it, laid as the 2D view's would be over a view that size.
            const middle = { ...view, x: view.x + (seen.minX + seen.maxX) / 2, y: view.y + (seen.minY + seen.maxY) / 2 };
            const [acrossPx, downPx] = [(seen.maxX - seen.minX) * scale, (seen.maxY - seen.minY) * scale];
            const bubble = bubbleOf(snapshot);
            // The field is what is cleared to, so white goes on past the horizon.
            renderer.setClearColor(bubble !== null ? BEYOND : BACKGROUND, 1);
            field.visible = bubble !== null;
            if (bubble !== null) {
                field.position.set(bubble.x - view.x, bubble.y - view.y, 0);
                field.scale.set(bubble.radius, bubble.radius, 1);
                beyond.position.set(bubble.x - view.x, bubble.y - view.y, DECK_TOP);
                beyond.scale.copy(field.scale);
                bubbleSegments(segments, bubble, middle, Math.hypot(acrossPx, downPx));
            } else gridSegments(segments, middle, acrossPx, downPx);
            for (let k = 0; k < segments.count * 4; k += 2) {
                segments.data[k] = segments.data[k]! + middle.x - view.x;
                segments.data[k + 1] = segments.data[k + 1]! + middle.y - view.y;
            }
            grid.set(segments);
            grid.colour(gridColour(view));
            segments.clear();
            wellSegments(segments, snapshot, view);
            wells.set(segments);
            segments.clear();
            if (snapshot.probe !== null) probeSegments(segments, snapshot.probe, view);
            circle.set(segments);
            ships.update(snapshot, view, seen, light);
            context.begin();
            return context as unknown as CanvasRenderingContext2D;
        },
        end() {
            context.end();
            if (renderer === null || ships === null) return;
            const toMetres = pixelsToMetres(new Matrix4(), size.width, size.height, scale);
            for (const group of [root, deck, screen]) {
                group.clear();
                // What is drawn flat lies on the deck's top, where what is drawn on a hull belongs.
                group.matrix.copy(
                    group === screen
                        ? toMetres
                        : group === deck
                          ? pixelsToMetres(new Matrix4(), size.width, size.height, scale, DECK_TOP + ABOVE_DECK)
                          : new Matrix4(),
                );
                group.matrixWorldNeedsUpdate = true;
            }
            rootMeshes.begin();
            deckMeshes.begin();
            screenMeshes.begin();
            eye.updateMatrixWorld();
            context.batches.forEach((batch, k) => {
                if (batch.screen) screenMeshes.add(batch, screen, k, scissor);
                else {
                    standUp(batch, context.effects, eye, size.width, size.height, scale);
                    rootMeshes.add(batch, root, k, noScissor);
                }
            });
            volumes.add(
                context.volumes,
                root,
                Math.min(context.volumesAt, context.batches.length) - 0.5,
                eye,
                eye.getWorldDirection(forward),
                toneMapped.depth,
                size.width,
                size.height,
                scale,
            );
            behind.size.value.set(size.width, size.height);
            behind.near.value = eye.near;
            behind.far.value = eye.far;
            // A scissor is a box on the screen, which is no longer the same box on a tilted deck.
            context.deckBatches.forEach((batch, k) => deckMeshes.add(batch, deck, k, noScissor));
            ships.shed(seenLights, size.width, size.height, scale);
            renderer.setRenderTarget(toneMapped.frame(size.width, size.height));
            renderer.clear(true, true, true);
            if (field.visible) draw(field, eye);
            draw(grid.lines, eye);
            draw(wells.lines, eye);
            draw(deck, eye);
            renderer.render(ships.scene, eye);
            draw(circle.lines, eye);
            draw(root, eye);
            if (field.visible) draw(beyond, eye);
            draw(screen);
            renderer.setRenderTarget(null);
            toneMapped.draw(renderer);
        },
        projection(view: Camera, widthPx: number, heightPx: number) {
            if (ships === null) return null;
            return deckProjection(look(asking, angle(), widthPx / 2 / view.scale, heightPx / 2 / view.scale), widthPx, heightPx);
        },
        dispose() {
            ships?.dispose();
            field.geometry.dispose();
            field.material.dispose();
            beyond.geometry.dispose();
            beyond.material.dispose();
            volumes.dispose();
            toneMapped.dispose();
            renderer?.dispose();
            // dispose() keeps the WebGL context until the canvas is collected; browsers cap how many stay live.
            renderer?.forceContextLoss();
            renderer = null;
        },
    };
}

/**
 * The frame drawn into half floats, so light added over light can pass full,
 * and put on the screen through `toneMap` (render/toneMap.ts).
 */
class ToneMapped {
    /** How far off what has been drawn into the frame is, once a pass is done: what is drawn after can be hidden by it. */
    readonly depth = new DepthTexture(1, 1, UnsignedIntType);
    private readonly target: WebGLRenderTarget;
    private readonly material = new ShaderMaterial({
        uniforms: { frame: { value: null as Texture | null } },
        vertexShader: `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = vec4(position.xy, 0.0, 1.0);
            }
        `,
        fragmentShader: `
            varying vec2 vUv;
            uniform sampler2D frame;
            ${TONE_MAP_GLSL}
            void main() {
                vec4 colour = texture2D(frame, vUv);
                gl_FragColor = vec4(toneMap(colour.rgb), min(colour.a, 1.0));
            }
        `,
        depthTest: false,
        depthWrite: false,
    });
    private readonly scene = new Scene();
    private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

    constructor(float: boolean) {
        this.target = new WebGLRenderTarget(1, 1, {
            type: float ? HalfFloatType : UnsignedByteType,
            samples: 4,
            depthTexture: this.depth,
            minFilter: NearestFilter,
            magFilter: NearestFilter,
        });
        this.material.uniforms.frame!.value = this.target.texture;
        this.scene.add(new Mesh(new PlaneGeometry(2, 2), this.material));
    }

    /** The target to draw a `width` by `height` frame into. */
    frame(width: number, height: number): WebGLRenderTarget {
        if (this.target.width !== width || this.target.height !== height) this.target.setSize(width, height);
        return this.target;
    }

    draw(renderer: WebGLRenderer): void {
        renderer.setScissorTest(false);
        renderer.render(this.scene, this.camera);
    }

    dispose(): void {
        this.depth.dispose();
        this.target.dispose();
        this.material.dispose();
    }
}

/**
 * The camera for the 3D view, `halfW` by `halfH` metres either side of the
 * middle of the deck: swung round the point the 2D camera is on, `tilt` from
 * straight down, far enough off that at no tilt the deck fills the view as
 * the 2D view's does.
 */
export function look(eye: PerspectiveCamera, at: ViewAngle, halfW: number, halfH: number): PerspectiveCamera {
    const fov = (Math.max(5, Math.min(120, at.fov)) * Math.PI) / 180;
    const tilt = (at.tilt * Math.PI) / 180;
    const turn = (at.turn * Math.PI) / 180;
    const distance = halfH / Math.tan(fov / 2);
    eye.fov = (fov * 180) / Math.PI;
    eye.aspect = halfW / halfH;
    eye.near = distance * 0.02;
    eye.far = distance * 20;
    eye.updateProjectionMatrix();
    eye.position.set(
        distance * Math.sin(tilt) * Math.sin(turn),
        -distance * Math.sin(tilt) * Math.cos(turn),
        DECK_TOP + distance * Math.cos(tilt),
    );
    // Up the screen is away from the eye, so at no tilt north is up, as in 2D.
    eye.up.set(-Math.sin(turn), Math.cos(turn), 0);
    eye.lookAt(0, 0, DECK_TOP);
    eye.updateMatrixWorld();
    return eye;
}

/**
 * Where on the deck's top a point `px`, `py` canvas pixels from the middle of
 * a `widthPx` by `heightPx` view is, metres from the camera's point, and back:
 * what a click on the 3D view lands on. A point above the horizon is taken as
 * far off along it.
 */
export function deckProjection(eye: PerspectiveCamera, widthPx: number, heightPx: number): Projection {
    const ray = new Vector3();
    const point = new Vector3();
    return {
        toWorld(px, py) {
            ray.set(px / (widthPx / 2), -py / (heightPx / 2), 0.5)
                .unproject(eye)
                .sub(eye.position)
                .normalize();
            const t = ray.z < -1e-3 ? (DECK_TOP - eye.position.z) / ray.z : eye.far;
            return { x: eye.position.x + ray.x * t, y: eye.position.y + ray.y * t };
        },
        toCanvas(x, y) {
            point.set(x, y, DECK_TOP).applyMatrix4(eye.matrixWorldInverse);
            if (point.z > -eye.near) {
                // Behind the eye, where projecting it would mirror it onto the view: off the edge it is towards instead.
                const { x: right, y: up } = point;
                const out = 2 / Math.max((2 * Math.abs(right)) / widthPx, (2 * Math.abs(up)) / heightPx, 1e-9);
                return { px: right * out, py: -up * out };
            }
            point.applyMatrix4(eye.projectionMatrix);
            return { px: (point.x * widthPx) / 2, py: (-point.y * heightPx) / 2 };
        },
    };
}

const noScissor = (): void => {};

/** What says how far off the models are, for what is hidden by them. */
interface Behind {
    readonly depth: { value: Texture };
    readonly size: { value: Vector2 };
    readonly near: { value: number };
    readonly far: { value: number };
}

/** Have `material` fade out as it goes behind the models, over its vertices' `soft` metres. */
function fadeBehind(material: MeshBasicMaterial, behind: Behind): void {
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, { fadeDepth: behind.depth, fadeSize: behind.size, fadeNear: behind.near, fadeFar: behind.far });
        shader.vertexShader = shader.vertexShader
            .replace("#include <common>", "#include <common>\nattribute float soft;\nvarying float vSoft;")
            .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSoft = soft;");
        shader.fragmentShader = shader.fragmentShader
            .replace(
                "#include <common>",
                `#include <common>
uniform sampler2D fadeDepth;
uniform vec2 fadeSize;
uniform float fadeNear;
uniform float fadeFar;
varying float vSoft;
float fadeAway(float d) { return fadeNear * fadeFar / (fadeFar - d * (fadeFar - fadeNear)); }`,
            )
            .replace(
                "#include <opaque_fragment>",
                `float ahead = fadeAway(gl_FragCoord.z) - fadeAway(texture2D(fadeDepth, gl_FragCoord.xy / fadeSize).r);
diffuseColor.a *= clamp(1.0 - ahead / max(vSoft, 1e-3), 0.0, 1.0);
#include <opaque_fragment>`,
            );
    };
}

/** How far above the deck's top what is drawn at deck height lies, metres: clear of the thin hull's fills, which stand a little proud of it. */
const ABOVE_DECK = 0.1;

/**
 * `batch`'s corners, canvas pixels, as metres from the camera's point in 3D:
 * on the deck's top, flat at a height of its own, or, for an effect, along its axis at its height and
 * turned about that axis to face `eye`, or about its middle, where its axis
 * has no length, to face it square on.
 */
function standUp(batch: Batch, effects: readonly number[], eye: ThreeCamera, widthPx: number, heightPx: number, scale: number): void {
    const pos = batch.pos;
    const fx = batch.fx;
    const e = eye.matrixWorld.elements;
    // The camera's right, up and where it is.
    const [rx, ry, rz, ux, uy, uz, ex, ey, ez] = [e[0]!, e[1]!, e[2]!, e[4]!, e[5]!, e[6]!, e[12]!, e[13]!, e[14]!];
    const x = (px: number): number => (px - widthPx / 2) / scale;
    const y = (py: number): number => -(py - heightPx / 2) / scale;
    let last = -1;
    // The effect's foot, along, across on the deck and across as it stands.
    let ox = 0;
    let oy = 0;
    let oz = 0;
    let ax = 0;
    let ay = 0;
    let nx = 0;
    let ny = 0;
    let wx = 0;
    let wy = 0;
    let wz = 0;
    let point = false;
    for (let v = 0; v < batch.count; v++) {
        const px = x(pos[3 * v]!);
        const py = y(pos[3 * v + 1]!);
        const f = fx[v]!;
        if (batch.soft) batch.depths[v] = f < 0 ? 0 : effects[EFFECT_STRIDE * f + 6]!;
        if (f >= 0 && effects[EFFECT_STRIDE * f + 5] === 1) {
            pos[3 * v] = px;
            pos[3 * v + 1] = py;
            pos[3 * v + 2] = effects[EFFECT_STRIDE * f + 4]!;
            continue;
        }
        if (f < 0) {
            pos[3 * v] = px;
            pos[3 * v + 1] = py;
            pos[3 * v + 2] = DECK_TOP;
            continue;
        }
        if (f !== last) {
            last = f;
            ox = x(effects[EFFECT_STRIDE * f]!);
            oy = y(effects[EFFECT_STRIDE * f + 1]!);
            oz = effects[EFFECT_STRIDE * f + 4]!;
            const dx = x(effects[EFFECT_STRIDE * f + 2]!) - ox;
            const dy = y(effects[EFFECT_STRIDE * f + 3]!) - oy;
            const l = Math.hypot(dx, dy);
            point = !(l > 1e-9);
            if (!point) {
                ax = dx / l;
                ay = dy / l;
                nx = -ay;
                ny = ax;
                // Across the axis and across the way to the eye: the way it stands to face it.
                const vx = ex - ox;
                const vy = ey - oy;
                const vz = ez - oz;
                wx = ay * vz;
                wy = -ax * vz;
                wz = ax * vy - ay * vx;
                const wl = Math.hypot(wx, wy, wz);
                if (wl < 1e-9) [wx, wy, wz] = [nx, ny, 0];
                else {
                    const flip = wx * nx + wy * ny < 0 ? -1 : 1;
                    wx = (flip * wx) / wl;
                    wy = (flip * wy) / wl;
                    wz = (flip * wz) / wl;
                }
            }
        }
        const dx = px - ox;
        const dy = py - oy;
        if (point) {
            pos[3 * v] = ox + dx * rx + dy * ux;
            pos[3 * v + 1] = oy + dx * ry + dy * uy;
            pos[3 * v + 2] = oz + dx * rz + dy * uz;
        } else {
            const along = dx * ax + dy * ay;
            const across = dx * nx + dy * ny;
            pos[3 * v] = ox + ax * along + wx * across;
            pos[3 * v + 1] = oy + ay * along + wy * across;
            pos[3 * v + 2] = oz + wz * across;
        }
    }
}

/** The box on the deck the corners of the view land in, metres from the camera's point, out to `most` either way. */
function deckSeen(projection: Projection, widthPx: number, heightPx: number, most: number): DeckBox {
    const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    for (const [px, py] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
    ] as const) {
        const at = projection.toWorld((px * widthPx) / 2, (py * heightPx) / 2);
        const x = Math.max(-most, Math.min(most, at.x));
        const y = Math.max(-most, Math.min(most, at.y));
        box.minX = Math.min(box.minX, x);
        box.maxX = Math.max(box.maxX, x);
        box.minY = Math.min(box.minY, y);
        box.maxY = Math.max(box.maxY, y);
    }
    return box;
}

/** Lines a pixel wide, as Pixi's `pixelLine` strokes are: what WebGL draws a line as. */
function lineLayer(colour: string): { lines: LineSegments; set(segments: Segments): void; colour(as: string): void } {
    const geometry = new BufferGeometry();
    const material = new LineBasicMaterial({ color: colour, depthTest: false, depthWrite: false });
    const lines = new LineSegments(geometry, material);
    lines.frustumCulled = false;
    let room = 0;
    return {
        lines,
        colour: (as) => void material.color.set(as),
        set(segments) {
            const n = segments.count;
            if (n > room) {
                room = Math.max(64, n * 2);
                geometry.setAttribute("position", new BufferAttribute(new Float32Array(room * 6), 3));
            }
            const position = geometry.getAttribute("position") as BufferAttribute | undefined;
            if (position === undefined) return;
            const out = position.array as Float32Array;
            const data = segments.data;
            for (let i = 0; i < n; i++) {
                out[6 * i] = data[4 * i]!;
                out[6 * i + 1] = data[4 * i + 1]!;
                out[6 * i + 2] = 0;
                out[6 * i + 3] = data[4 * i + 2]!;
                out[6 * i + 4] = data[4 * i + 3]!;
                out[6 * i + 5] = 0;
            }
            position.needsUpdate = true;
            geometry.setDrawRange(0, 2 * n);
        },
    };
}
