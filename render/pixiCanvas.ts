import {
    BitmapText,
    Container,
    Graphics,
    GraphicsContext,
    Particle,
    ParticleContainer,
    Matrix as PixiMatrix,
    Rectangle,
    Texture,
} from "pixi.js";

/**
 * The parts of a Canvas2D context that canvas2d.ts draws the battle with,
 * drawn into Pixi instead, so the same drawing code paints the Pixi scene in
 * its true order. Paths are worked out here, in canvas pixels and in doubles,
 * and handed to Pixi as polygons and polylines; everything is rebuilt each
 * frame between `begin` and `end`.
 *
 * Where Pixi has no equivalent it is approximated: a clip is cut geometrically
 * (a convex region, or the outside of one) or, for a rectangle on screen,
 * masked, and text is `BitmapText`.
 */

type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number };

interface SubPath {
    /** Corners in canvas pixels, x, y pairs. */
    readonly points: number[];
    closed: boolean;
}

/** Where drawing may go: inside one of `polys` (a union), or outside the one. */
export interface Clip {
    readonly inside: boolean;
    readonly polys: number[][];
}

/** A tile repeated, as `createPattern` makes one, laid by its transform in the frame it is filled in. */
class Pattern {
    m: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    constructor(readonly image: object) {}

    setTransform(m: Partial<Matrix> = {}): void {
        this.m = { a: m.a ?? 1, b: m.b ?? 0, c: m.c ?? 0, d: m.d ?? 1, e: m.e ?? 0, f: m.f ?? 0 };
    }
}

/** Steps a doubling of scale is cut into for kept drawing (`keep`): kept at one, it is placed at any scale within it. */
const KEEP_STEPS = 4;
/** Kept contexts beyond which they are all let go at the start of the next frame. */
const KEPT_MOST = 4000;

/** Canvas pixels a line is wide before its round caps are drawn round. */
const ROUND_CAP_PX = 4;
/** Canvas pixels an arc's chord spans at most. */
const ARC_CHORD_PX = 2.5;
/** Chords a whole circle has at fewest: a dot a pixel or two across is round enough as a hexagon. */
const ARC_LEAST_CHORDS = 6;
/** Font size glyphs are rasterised at, and scaled from. */
const GLYPH_PX = 32;

interface State {
    m: Matrix;
    fillStyle: string | Pattern;
    strokeStyle: string | Pattern;
    lineWidth: number;
    globalAlpha: number;
    globalCompositeOperation: string;
    lineCap: "butt" | "round" | "square";
    dash: number[];
    font: string;
    textAlign: string;
    textBaseline: string;
    clips: Clip[];
    /** How many masked containers deep drawing is. */
    masks: number;
}

/** Makes the display object `fillText` draws, so tests can do without fonts. */
export type TextMaker = () => BitmapText;

export class PixiCanvas {
    /** Everything drawn since `begin`, in order. */
    readonly root = new Container();
    /**
     * Where what hangs at deck height goes, as leaking vapour does, in canvas
     * pixels: under the thick modules rather than in `root` over them, where a
     * scene has somewhere to put it.
     */
    deck: Container | null = null;
    private state: State = PixiCanvas.fresh();
    private readonly saved: State[] = [];
    private path: SubPath[] = [];
    /** The last point added, in the frame it was given in, for `arcTo`. */
    private lastX = 0;
    private lastY = 0;

    private readonly targets: Container[] = [];
    private graphics: Graphics | null = null;
    private readonly graphicsPool: Graphics[] = [];
    private graphicsUsed = 0;
    private readonly maskPool: { box: Container; mask: Graphics }[] = [];
    private masksUsed = 0;
    /** Containers what is drawn is multiplied by a colour in, until the `restore` that ends each. */
    private readonly tintPool: Container[] = [];
    private tintsUsed = 0;
    private readonly textPool: BitmapText[] = [];
    private textsUsed = 0;
    private readonly particlePool: ParticleBatch[] = [];
    private particlesUsed = 0;
    private readonly textures = new WeakMap<object, Texture>();
    private measurer: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null | undefined;

    constructor(private readonly makeText: TextMaker = () => new BitmapText({ style: { fontSize: GLYPH_PX, fill: 0xffffff } })) {}

    private static fresh(): State {
        return {
            m: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
            fillStyle: "#000",
            strokeStyle: "#000",
            lineWidth: 1,
            globalAlpha: 1,
            globalCompositeOperation: "source-over",
            lineCap: "butt",
            dash: [],
            font: "10px sans-serif",
            textAlign: "start",
            textBaseline: "alphabetic",
            clips: [],
            masks: 0,
        };
    }

    /** Start a frame: what was drawn last frame is cleared, its objects kept for reuse. */
    begin(): void {
        this.root.removeChildren();
        this.deck?.removeChildren();
        for (let k = 0; k < this.graphicsUsed; k++) this.graphicsPool[k]!.clear();
        for (let k = 0; k < this.masksUsed; k++) {
            const { box, mask } = this.maskPool[k]!;
            box.removeChildren();
            mask.clear();
        }
        for (let k = 0; k < this.tintsUsed; k++) this.tintPool[k]!.removeChildren();
        this.tintsUsed = 0;
        for (let k = 0; k < this.particlesUsed; k++) this.particlePool[k]!.reset();
        this.graphicsUsed = 0;
        this.masksUsed = 0;
        this.particlesUsed = 0;
        this.keptUsed = 0;
        if (this.kept.size > KEPT_MOST) this.forgetKept();
        this.textsUsed = 0;
        this.state = PixiCanvas.fresh();
        this.saved.length = 0;
        this.targets.length = 0;
        this.targets.push(this.root);
        this.graphics = null;
        this.path = [];
    }

    // State.

    get fillStyle(): string | Pattern {
        return this.state.fillStyle;
    }
    set fillStyle(style: string | Pattern) {
        this.state.fillStyle = style;
    }
    get strokeStyle(): string | Pattern {
        return this.state.strokeStyle;
    }
    set strokeStyle(style: string | Pattern) {
        this.state.strokeStyle = style;
    }
    get lineWidth(): number {
        return this.state.lineWidth;
    }
    set lineWidth(width: number) {
        if (width > 0 && Number.isFinite(width)) this.state.lineWidth = width;
    }
    get globalAlpha(): number {
        return this.state.globalAlpha;
    }
    /**
     * What everything drawn is faded by, over its `globalAlpha`, which goes on
     * reading and setting its own: a ship ghosted whole (`ShipView.ghost`).
     */
    opacity = 1;
    /** The alpha a draw is made at. */
    private get alpha(): number {
        return this.state.globalAlpha * this.opacity;
    }
    set globalAlpha(alpha: number) {
        if (alpha >= 0 && alpha <= 1) this.state.globalAlpha = alpha;
    }
    get globalCompositeOperation(): string {
        return this.state.globalCompositeOperation;
    }
    set globalCompositeOperation(op: string) {
        if (op !== this.state.globalCompositeOperation) this.graphics = null;
        this.state.globalCompositeOperation = op;
    }
    get lineCap(): string {
        return this.state.lineCap;
    }
    set lineCap(cap: "butt" | "round" | "square") {
        this.state.lineCap = cap;
    }
    get font(): string {
        return this.state.font;
    }
    set font(font: string) {
        this.state.font = font;
    }
    get textAlign(): string {
        return this.state.textAlign;
    }
    set textAlign(align: string) {
        this.state.textAlign = align;
    }
    get textBaseline(): string {
        return this.state.textBaseline;
    }
    set textBaseline(baseline: string) {
        this.state.textBaseline = baseline;
    }

    setLineDash(dash: number[]): void {
        this.state.dash = dash.length % 2 === 0 ? [...dash] : [...dash, ...dash];
    }

    save(): void {
        this.saved.push({ ...this.state, m: { ...this.state.m }, clips: [...this.state.clips] });
    }

    /**
     * Multiply everything drawn from here until the `restore` matching the
     * `save` before this by `tint`, `0xrrggbb`, as a container's tint does:
     * what is lit by a battle's light, seen in it.
     */
    tinted(tint: number): void {
        let box = this.tintPool[this.tintsUsed];
        if (box === undefined) {
            box = new Container();
            this.tintPool.push(box);
        }
        this.tintsUsed++;
        box.tint = tint;
        this.target().addChild(box);
        this.targets.push(box);
        // Popped as a mask's box is.
        this.state.masks++;
        this.graphics = null;
    }

    restore(): void {
        const back = this.saved.pop();
        if (back === undefined) return;
        if (back.globalCompositeOperation !== this.state.globalCompositeOperation) this.graphics = null;
        while (this.state.masks > back.masks) {
            this.targets.pop();
            this.state.masks--;
            this.graphics = null;
        }
        this.state = back;
    }

    // Transform.

    translate(x: number, y: number): void {
        const m = this.state.m;
        m.e += m.a * x + m.c * y;
        m.f += m.b * x + m.d * y;
    }

    rotate(angle: number): void {
        const m = this.state.m;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const { a, b, c, d } = m;
        m.a = a * cos + c * sin;
        m.b = b * cos + d * sin;
        m.c = c * cos - a * sin;
        m.d = d * cos - b * sin;
    }

    scale(x: number, y: number): void {
        const m = this.state.m;
        m.a *= x;
        m.b *= x;
        m.c *= y;
        m.d *= y;
    }

    /** Multiply the current transform by this one, as Canvas2D's `transform`. */
    transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
        const m = this.state.m;
        const { a: ma, b: mb, c: mc, d: md } = m;
        m.e += ma * e + mc * f;
        m.f += mb * e + md * f;
        m.a = ma * a + mc * b;
        m.b = mb * a + md * b;
        m.c = ma * c + mc * d;
        m.d = mb * c + md * d;
    }

    setTransform(a: number | Matrix, b?: number, c?: number, d?: number, e?: number, f?: number): void {
        this.state.m =
            typeof a === "number" ? { a, b: b!, c: c!, d: d!, e: e!, f: f! } : { a: a.a, b: a.b, c: a.c, d: a.d, e: a.e, f: a.f };
    }

    getTransform(): Matrix {
        return { ...this.state.m };
    }

    // Paths.

    beginPath(): void {
        this.path = [];
    }

    moveTo(x: number, y: number): void {
        const m = this.state.m;
        this.path.push({ points: [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f], closed: false });
        this.lastX = x;
        this.lastY = y;
    }

    lineTo(x: number, y: number): void {
        const current = this.path[this.path.length - 1];
        if (current === undefined) return this.moveTo(x, y);
        const m = this.state.m;
        current.points.push(m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f);
        this.lastX = x;
        this.lastY = y;
    }

    closePath(): void {
        const current = this.path[this.path.length - 1];
        if (current === undefined) return;
        current.closed = true;
        // As a canvas does: the next segment starts where this one began.
        this.path.push({ points: [current.points[0]!, current.points[1]!], closed: false });
    }

    rect(x: number, y: number, w: number, h: number): void {
        this.moveTo(x, y);
        this.lineTo(x + w, y);
        this.lineTo(x + w, y + h);
        this.lineTo(x, y + h);
        this.closePath();
    }

    roundRect(x: number, y: number, w: number, h: number, radius: number): void {
        const r = Math.max(0, Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2));
        if (r === 0) return this.rect(x, y, w, h);
        this.moveTo(x + r, y);
        this.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
        this.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
        this.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
        this.arc(x + r, y + r, r, Math.PI, (3 * Math.PI) / 2);
        this.closePath();
    }

    arc(x: number, y: number, r: number, from: number, to: number, anticlockwise = false): void {
        this.ellipse(x, y, r, r, 0, from, to, anticlockwise);
    }

    ellipse(x: number, y: number, rx: number, ry: number, rotation: number, from: number, to: number, anticlockwise = false): void {
        const sweep = arcSweep(from, to, anticlockwise);
        const radius = Math.max(rx, ry) * this.scaleOf();
        const n = Math.min(
            256,
            Math.max(Math.abs(sweep) >= 2 * Math.PI - 1e-9 ? ARC_LEAST_CHORDS : 1, Math.ceil((Math.abs(sweep) * radius) / ARC_CHORD_PX)),
        );
        const cr = Math.cos(rotation);
        const sr = Math.sin(rotation);
        for (let k = 0; k <= n; k++) {
            const t = from + (sweep * k) / n;
            const ex = rx * Math.cos(t);
            const ey = ry * Math.sin(t);
            const px = x + ex * cr - ey * sr;
            const py = y + ex * sr + ey * cr;
            if (k === 0 && this.path.length === 0) this.moveTo(px, py);
            else this.lineTo(px, py);
        }
    }

    arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void {
        const x0 = this.lastX;
        const y0 = this.lastY;
        const ux = x0 - x1;
        const uy = y0 - y1;
        const vx = x2 - x1;
        const vy = y2 - y1;
        const lu = Math.hypot(ux, uy);
        const lv = Math.hypot(vx, vy);
        const cross = ux * vy - uy * vx;
        if (lu === 0 || lv === 0 || r === 0 || Math.abs(cross) < 1e-12) return this.lineTo(x1, y1);
        const angle = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv))));
        const along = r / Math.tan(angle / 2);
        const t1x = x1 + (ux / lu) * along;
        const t1y = y1 + (uy / lu) * along;
        const t2x = x1 + (vx / lv) * along;
        const t2y = y1 + (vy / lv) * along;
        const bx = ux / lu + vx / lv;
        const by = uy / lu + vy / lv;
        const lb = Math.hypot(bx, by);
        const reach = r / Math.sin(angle / 2);
        const cx = x1 + (bx / lb) * reach;
        const cy = y1 + (by / lb) * reach;
        this.lineTo(t1x, t1y);
        this.arc(cx, cy, r, Math.atan2(t1y - cy, t1x - cx), Math.atan2(t2y - cy, t2x - cx), cross > 0);
    }

    // Drawing.

    /** Always repeating, the only way canvas2d.ts asks for one. */
    createPattern(image: object): Pattern {
        return new Pattern(image);
    }

    fill(): void {
        this.fillPath(this.path, this.state.fillStyle);
    }

    stroke(): void {
        this.strokePath(this.path);
    }

    fillRect(x: number, y: number, w: number, h: number): void {
        const kept = this.path;
        this.path = [];
        this.rect(x, y, w, h);
        this.fill();
        this.path = kept;
    }

    strokeRect(x: number, y: number, w: number, h: number): void {
        const kept = this.path;
        this.path = [];
        this.rect(x, y, w, h);
        this.stroke();
        this.path = kept;
    }

    /** Nothing is painted under Pixi's own drawing, so there is nothing to clear. */
    clearRect(): void {}

    clip(rule: "nonzero" | "evenodd" = "nonzero"): void {
        const shapes = this.path.filter((sub) => sub.points.length >= 6).map((sub) => sub.points);
        if (shapes.length === 0) return;
        if (rule === "evenodd" && shapes.length === 2) {
            // The outside of the second shape, within the first: a hull mount's block cut out of the view.
            this.state.clips = [...this.state.clips, { inside: false, polys: [convexHullOrder(shapes[1]!)] }];
            return;
        }
        const box = shapes.length === 1 && this.state.clips.length === 0 && !this.recording ? screenRect(shapes[0]!) : null;
        if (box !== null) {
            // A box on screen, round a close-up or a strip's tile: masked, so sprites are cut too.
            const masked = this.nextMask();
            masked.mask.rect(box.x, box.y, box.width, box.height).fill(0xffffff);
            this.target().addChild(masked.mask, masked.box);
            masked.box.mask = masked.mask;
            this.targets.push(masked.box);
            this.state.masks++;
            this.graphics = null;
            return;
        }
        this.state.clips = [...this.state.clips, { inside: true, polys: shapes.map(convexHullOrder) }];
    }

    drawImage(image: object, ...args: number[]): void {
        let texture = this.textureOf(image);
        const whole = [0, 0, texture.width, texture.height];
        const [sx = 0, sy = 0, sw = 0, sh = 0, dx = 0, dy = 0, dw = 0, dh = 0] =
            args.length === 2
                ? [...whole, args[0]!, args[1]!, texture.width, texture.height]
                : args.length === 4
                  ? [...whole, ...args]
                  : args;
        // Nothing to draw, as a canvas draws nothing: Pixi would take a width or height of 0 as not
        // given and draw the texture at its own size, a zero-length bell as long as its shading's texture.
        if (!(dw !== 0 && dh !== 0 && Number.isFinite(dw) && Number.isFinite(dh))) return;
        if (sx !== 0 || sy !== 0 || sw !== texture.width || sh !== texture.height) {
            texture = new Texture({ source: texture.source, frame: new Rectangle(sx, sy, sw, sh) });
        }
        const m = this.state.m;
        const g = this.draw();
        g.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
        g.setFillStyle({ alpha: this.alpha });
        g.texture(texture, 0xffffff, dx, dy, dw, dh);
        g.resetTransform();
    }

    /**
     * A batch of particles, each `image` stretched and turned, drawn here in its
     * turn among the rest, added or laid over what is under it, under the
     * transform as it is now. Many particles are one draw, where as many
     * `drawImage`s would be as many quads in a Graphics rebuilt every frame.
     */
    /** A batch of particles drawing `image`, in order among the rest, or with what is at deck height if `onDeck`. */
    particles(image: object, additive: boolean, onDeck = false): ParticleBatch {
        let batch = this.particlePool[this.particlesUsed];
        if (batch === undefined) {
            batch = new ParticleBatch();
            this.particlePool.push(batch);
        }
        this.particlesUsed++;
        batch.start(this.textureOf(image), this.state.m, additive, this.alpha);
        // The deck is the battle's own, placed for its camera: a close-up's or a strip's box draws over the
        // battle with a camera of its own, so what it draws stays in its turn there, cut to the box.
        const deck = onDeck && this.state.masks === 0 ? this.deck : null;
        (deck ?? this.target()).addChild(batch.container);
        this.graphics = null;
        return batch;
    }

    measureText(text: string): { width: number } {
        if (this.measurer === undefined) {
            this.measurer = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(1, 1).getContext("2d") : null;
        }
        if (this.measurer === null) return { width: fontSize(this.state.font) * 0.6 * text.length };
        this.measurer.font = this.state.font;
        return this.measurer.measureText(text);
    }

    fillText(text: string, x: number, y: number): void {
        if (typeof this.state.fillStyle !== "string") return;
        const [rgb, alpha] = parseColour(this.state.fillStyle);
        let label = this.textPool[this.textsUsed];
        if (label === undefined) {
            label = this.makeText();
            this.textPool.push(label);
        }
        this.textsUsed++;
        label.text = text;
        label.style.fontFamily = fontFamily(this.state.font);
        label.tint = rgb;
        label.alpha = alpha * this.alpha;
        label.anchor.set(anchorX(this.state.textAlign), anchorY(this.state.textBaseline));
        const m = this.state.m;
        const size = fontSize(this.state.font) / GLYPH_PX;
        const sx = Math.hypot(m.a, m.b);
        const sy = (m.a * m.d - m.b * m.c) / (sx || 1);
        label.position.set(m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f);
        label.rotation = Math.atan2(m.b, m.a);
        label.scale.set(sx * size, sy * size);
        this.target().addChild(label);
        this.graphics = null;
    }

    /** Hand the frame over: everything drawn since `begin` is in `root`. */
    end(): void {
        this.graphics = null;
    }

    // Internals.

    /** How much the transform stretches a length, on average. */
    private scaleOf(): number {
        const m = this.state.m;
        return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    }

    private target(): Container {
        return this.targets[this.targets.length - 1]!;
    }

    private nextMask(): { box: Container; mask: Graphics } {
        let masked = this.maskPool[this.masksUsed];
        if (masked === undefined) {
            masked = { box: new Container(), mask: new Graphics() };
            this.maskPool.push(masked);
        }
        this.masksUsed++;
        return masked;
    }

    /** The Graphics to draw into now, a fresh one after text, a mask, or a change of blending. */
    /**
     * What `draw` paints, kept: the first time `key` is drawn at about this
     * scale, it is triangulated once, in its own frame, into a context Pixi
     * keeps; every time after, that context is only placed, at the transform
     * there is now. `key` must say everything `draw` draws from. It may not
     * draw text, change blending, or clip to a box on screen. `many` is for
     * what is drawn hundreds of times over: they all go to the GPU at once,
     * where Pixi would send any of more than a few corners on its own.
     */
    keep(key: string, draw: () => void, many = false): void {
        const st = this.state;
        const m = st.m;
        const det = m.a * m.d - m.b * m.c;
        if (st.clips.length > 0 || st.globalCompositeOperation !== "source-over" || this.recording || det === 0) return draw();
        // In quarter steps of scale, so line widths floored on screen and arcs cut by their size stay near enough.
        const scale = 2 ** (Math.round(Math.log2(Math.sqrt(Math.abs(det))) * KEEP_STEPS) / KEEP_STEPS);
        const flip = det < 0 ? -1 : 1;
        const at = `${key}@${scale}${flip < 0 ? "-" : ""}@${this.alpha}`;
        let context = this.kept.get(at);
        if (context === undefined) {
            context = this.record(draw, scale, flip);
            if (many) context.batchMode = "batch";
            this.kept.set(at, context);
        }
        let g = this.keptPool[this.keptUsed];
        if (g === undefined) this.keptPool.push((g = new Graphics()));
        this.keptUsed++;
        g.context = context;
        // Where it is now, from the frame it was kept in: the transform there is, undoing the kept scale.
        this.placed.set(m.a / scale, m.b / scale, m.c / (scale * flip), m.d / (scale * flip), m.e, m.f);
        g.setFromMatrix(this.placed);
        this.target().addChild(g);
        this.graphics = null;
    }

    private recording = false;
    private recordingInto: Graphics | null = null;
    private readonly kept = new Map<string, GraphicsContext>();
    private readonly keptPool: Graphics[] = [];
    private keptUsed = 0;
    private readonly placed = new PixiMatrix();

    /** `draw`'s shapes, in a frame scaled by `scale` (y by `flip`) with no turn or offset, kept out of the frame. */
    private record(draw: () => void, scale: number, flip: number): GraphicsContext {
        const into = new Graphics();
        this.recordingInto = into;
        const outer = this.graphics;
        const path = this.path;
        this.save();
        this.setTransform(scale, 0, 0, scale * flip, 0, 0);
        this.recording = true;
        this.graphics = into;
        this.path = [];
        try {
            draw();
        } finally {
            this.recording = false;
            this.restore();
            this.graphics = outer;
            this.path = path;
        }
        const context = into.context;
        into.destroy({ context: false });
        return context;
    }

    /** Let every kept context go, once there are too many, as after a long zoom: they are made again as needed. */
    private forgetKept(): void {
        const empty = new GraphicsContext();
        for (const g of this.keptPool) g.context = empty;
        for (const context of this.kept.values()) context.destroy();
        this.kept.clear();
    }

    private draw(): Graphics {
        if (this.graphics !== null) return this.graphics;
        // Kept drawing goes into the one it is kept in, whatever would start another.
        if (this.recording) return (this.graphics = this.recordingInto!);
        let g = this.graphicsPool[this.graphicsUsed];
        if (g === undefined) {
            g = new Graphics();
            this.graphicsPool.push(g);
        }
        this.graphicsUsed++;
        g.blendMode = this.state.globalCompositeOperation === "lighter" ? "add" : "normal";
        this.target().addChild(g);
        this.graphics = g;
        return g;
    }

    private fillPath(path: SubPath[], style: string | Pattern): void {
        if (style instanceof Pattern) return this.fillPattern(path, style);
        const [rgb, alpha] = parseColour(style);
        const a = alpha * this.alpha;
        if (a <= 0) return;
        for (const sub of path) {
            if (sub.points.length < 6) continue;
            for (const piece of clipPolygon(sub.points, this.state.clips)) {
                if (piece.length >= 6) this.draw().poly(piece, true).fill({ color: rgb, alpha: a });
            }
        }
    }

    /** The tile's pixels to the canvas's: the pattern's own transform, then the one it is filled under. */
    private fillPattern(path: SubPath[], pattern: Pattern): void {
        const a = this.alpha;
        if (a <= 0) return;
        const texture = this.textureOf(pattern.image);
        const s = this.state.m;
        const p = pattern.m;
        const matrix = new PixiMatrix(
            s.a * p.a + s.c * p.b,
            s.b * p.a + s.d * p.b,
            s.a * p.c + s.c * p.d,
            s.b * p.c + s.d * p.d,
            s.a * p.e + s.c * p.f + s.e,
            s.b * p.e + s.d * p.f + s.f,
        );
        for (const sub of path) {
            if (sub.points.length < 6) continue;
            for (const piece of clipPolygon(sub.points, this.state.clips)) {
                if (piece.length >= 6) this.draw().poly(piece, true).fill({ texture, matrix, alpha: a, textureSpace: "global" });
            }
        }
    }

    private textureOf(image: object): Texture {
        let texture = this.textures.get(image);
        if (texture === undefined) {
            texture = Texture.from(image as HTMLCanvasElement);
            this.textures.set(image, texture);
        }
        return texture;
    }

    private strokePath(path: SubPath[]): void {
        const style = this.state.strokeStyle;
        if (typeof style !== "string") return;
        const [rgb, alpha] = parseColour(style);
        let width = this.state.lineWidth * this.scaleOf();
        let a = alpha * this.alpha;
        // Thinner than a pixel, as a canvas shows it: a pixel wide and fainter.
        if (width < 1) {
            a *= width;
            width = 1;
        }
        if (a <= 0) return;
        const dash = this.state.dash.map((d) => d * this.scaleOf());
        // Pixi builds a round cap of 16 or more triangles; on a thin line it looks the same as a square one.
        const cap = this.state.lineCap === "round" && width < ROUND_CAP_PX ? "square" : this.state.lineCap;
        const stroke = { width, color: rgb, alpha: a, cap, join: "miter" } as const;
        // Every open piece, a dash or what a clip leaves, in one path stroked once: a long dashed line is
        // a hundred pieces, each a shape of Pixi's own if stroked apart.
        let open = false;
        for (const sub of path) {
            if (sub.points.length < 4) continue;
            const line = sub.closed ? [...sub.points, sub.points[0]!, sub.points[1]!] : sub.points;
            const pieces = dash.length > 0 && dash.some((d) => d > 0) ? dashed(line, dash) : [line];
            for (const piece of pieces) {
                for (const kept of clipPolyline(piece, this.state.clips)) {
                    if (kept.length < 4) continue;
                    const g = this.draw();
                    if (sub.closed && pieces.length === 1 && kept === piece) {
                        g.poly(kept.slice(0, -2), true).stroke(stroke);
                        continue;
                    }
                    open = true;
                    g.moveTo(kept[0]!, kept[1]!);
                    for (let k = 2; k < kept.length; k += 2) g.lineTo(kept[k]!, kept[k + 1]!);
                }
            }
        }
        if (open) this.draw().stroke(stroke);
    }
}

// Geometry, exported for its tests.

/** The signed sweep of a canvas arc from `from` to `to`. */
export function arcSweep(from: number, to: number, anticlockwise: boolean): number {
    const turn = 2 * Math.PI;
    if (!anticlockwise) {
        if (to - from >= turn) return turn;
        const sweep = (((to - from) % turn) + turn) % turn;
        return sweep;
    }
    if (from - to >= turn) return -turn;
    const sweep = (((from - to) % turn) + turn) % turn;
    return -sweep;
}

/** `points` as an axis-aligned box on screen, if it is one. */
export function screenRect(points: number[]): Rectangle | null {
    if (points.length !== 8 && points.length !== 10) return null;
    const xs = new Set<number>();
    const ys = new Set<number>();
    for (let k = 0; k < 8; k += 2) {
        xs.add(Math.round(points[k]! * 1e6) / 1e6);
        ys.add(Math.round(points[k + 1]! * 1e6) / 1e6);
    }
    if (xs.size !== 2 || ys.size !== 2) return null;
    const [xa, xb] = [...xs];
    const [ya, yb] = [...ys];
    return new Rectangle(Math.min(xa!, xb!), Math.min(ya!, yb!), Math.abs(xb! - xa!), Math.abs(yb! - ya!));
}

/** Canvas pixels within which two corners of a clip are one, so no edge is left too short to have a direction. */
const SAME_CORNER_PX = 1e-3;

/**
 * A convex polygon's corners, wound anticlockwise on screen (y down), so its
 * inside is on the left of each edge, and with corners that rounding has left
 * a hair apart merged: an edge that short points anywhere, and cutting along
 * it slices a wedge off at a random angle.
 */
export function convexHullOrder(points: number[]): number[] {
    const kept: number[] = [];
    for (let k = 0; k < points.length; k += 2) {
        const n = kept.length;
        if (n >= 2 && Math.hypot(points[k]! - kept[n - 2]!, points[k + 1]! - kept[n - 1]!) < SAME_CORNER_PX) continue;
        kept.push(points[k]!, points[k + 1]!);
    }
    while (kept.length >= 4 && Math.hypot(kept[0]! - kept[kept.length - 2]!, kept[1]! - kept[kept.length - 1]!) < SAME_CORNER_PX) {
        kept.length -= 2;
    }
    let area = 0;
    for (let k = 0; k < kept.length; k += 2) {
        const j = (k + 2) % kept.length;
        area += kept[k]! * kept[j + 1]! - kept[j]! * kept[k + 1]!;
    }
    if (area >= 0) return kept;
    const out: number[] = [];
    for (let k = kept.length - 2; k >= 0; k -= 2) out.push(kept[k]!, kept[k + 1]!);
    return out;
}

/**
 * The part of polygon `points` on one side of the line `nx·x + ny·y = c`:
 * where it is at least `c` if `above`, at most if not.
 */
export function clipHalfPlane(points: number[], nx: number, ny: number, c: number, above: boolean): number[] | null {
    const out: number[] = [];
    const n = points.length / 2;
    const side = (k: number): number => (nx * points[2 * k]! + ny * points[2 * k + 1]! - c) * (above ? 1 : -1);
    for (let k = 0; k < n; k++) {
        const j = (k + 1) % n;
        const sk = side(k);
        const sj = side(j);
        if (sk >= 0) out.push(points[2 * k]!, points[2 * k + 1]!);
        if (sk >= 0 !== sj >= 0) {
            const t = sk / (sk - sj);
            out.push(
                points[2 * k]! + (points[2 * j]! - points[2 * k]!) * t,
                points[2 * k + 1]! + (points[2 * j + 1]! - points[2 * k + 1]!) * t,
            );
        }
    }
    return out.length >= 6 ? out : null;
}

/** Polygon `points` cut to convex polygon `clip`, wound as `convexHullOrder` leaves it. */
export function clipToConvex(points: number[], clip: number[]): number[] | null {
    let out: number[] | null = points;
    for (let k = 0; k < clip.length && out !== null; k += 2) {
        const j = (k + 2) % clip.length;
        const ex = clip[j]! - clip[k]!;
        const ey = clip[j + 1]! - clip[k + 1]!;
        // Inside is to the left of each edge: where the cross product is positive.
        out = clipHalfPlane(out, -ey, ex, -ey * clip[k]! + ex * clip[k + 1]!, true);
    }
    return out;
}

/** A filled polygon's pieces within every clip. The outside of a shape is not cut from a fill. */
export function clipPolygon(points: number[], clips: readonly Clip[]): number[][] {
    let pieces = [points];
    for (const clip of clips) {
        if (!clip.inside) continue;
        const next: number[][] = [];
        for (const piece of pieces) {
            for (const poly of clip.polys) {
                const cut = clipToConvex(piece, poly);
                if (cut !== null) next.push(cut);
            }
        }
        pieces = next;
    }
    return pieces;
}

/** The parameters along segment p→q where it is inside convex `clip`, or null if it never is. */
function segmentInside(px: number, py: number, qx: number, qy: number, clip: number[]): [number, number] | null {
    let enter = 0;
    let leave = 1;
    const dx = qx - px;
    const dy = qy - py;
    for (let k = 0; k < clip.length; k += 2) {
        const j = (k + 2) % clip.length;
        const nx = -(clip[j + 1]! - clip[k + 1]!);
        const ny = clip[j]! - clip[k]!;
        // Inside where n·(x - corner) >= 0.
        const start = nx * (px - clip[k]!) + ny * (py - clip[k + 1]!);
        const rate = nx * dx + ny * dy;
        if (rate === 0) {
            if (start < 0) return null;
            continue;
        }
        const t = -start / rate;
        if (rate > 0) enter = Math.max(enter, t);
        else leave = Math.min(leave, t);
        if (enter > leave) return null;
    }
    return [enter, leave];
}

/** The parts of a polyline within every clip, or outside it for an outside one. */
export function clipPolyline(points: number[], clips: readonly Clip[]): number[][] {
    let pieces = [points];
    for (const clip of clips) {
        const next: number[][] = [];
        for (const piece of pieces) {
            for (const poly of clip.inside ? clip.polys : [clip.polys[0]!]) {
                let run: number[] = [];
                const flush = (): void => {
                    if (run.length >= 4) next.push(run);
                    run = [];
                };
                for (let k = 0; k + 3 < piece.length; k += 2) {
                    const [px, py, qx, qy] = [piece[k]!, piece[k + 1]!, piece[k + 2]!, piece[k + 3]!];
                    const at = (t: number): [number, number] => [px + (qx - px) * t, py + (qy - py) * t];
                    const inside = segmentInside(px, py, qx, qy, poly);
                    const kept: [number, number][] = [];
                    if (clip.inside) {
                        if (inside !== null && inside[1] > inside[0]) kept.push(inside);
                    } else if (inside === null || inside[1] <= inside[0]) kept.push([0, 1]);
                    else {
                        if (inside[0] > 0) kept.push([0, inside[0]]);
                        if (inside[1] < 1) kept.push([inside[1], 1]);
                    }
                    for (const [from, to] of kept) {
                        // A piece that carries on from the last segment's end joins its run.
                        if (from > 0 || run.length === 0) {
                            flush();
                            run.push(...at(from));
                        }
                        run.push(...at(to));
                        if (to < 1) flush();
                    }
                    if (kept.length === 0) flush();
                }
                flush();
            }
        }
        pieces = next;
    }
    return pieces;
}

/** A polyline cut into the dashes of `pattern`, in the same units. */
export function dashed(points: number[], pattern: readonly number[]): number[][] {
    const out: number[][] = [];
    let index = 0;
    let left = pattern[0]!;
    let on = true;
    let run: number[] = [points[0]!, points[1]!];
    for (let k = 0; k + 3 < points.length; k += 2) {
        let [px, py] = [points[k]!, points[k + 1]!];
        const [qx, qy] = [points[k + 2]!, points[k + 3]!];
        let length = Math.hypot(qx - px, qy - py);
        while (length > left) {
            const t = left / length;
            px += (qx - px) * t;
            py += (qy - py) * t;
            length -= left;
            if (on) {
                run.push(px, py);
                out.push(run);
            }
            run = [px, py];
            on = !on;
            index = (index + 1) % pattern.length;
            left = pattern[index]!;
        }
        left -= length;
        if (on) run.push(qx, qy);
    }
    if (on && run.length >= 4) out.push(run);
    return out;
}

const colours = new Map<string, [number, number]>();

/** A CSS colour as an RGB number and an alpha: `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` or `rgba()`. */
export function parseColour(colour: string): [number, number] {
    let parsed = colours.get(colour);
    if (parsed !== undefined) return parsed;
    const text = colour.trim();
    if (text.startsWith("#")) {
        let hex = text.slice(1);
        if (hex.length === 3 || hex.length === 4) hex = [...hex].map((h) => h + h).join("");
        const rgb = Number.parseInt(hex.slice(0, 6), 16);
        const alpha = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
        parsed = [Number.isNaN(rgb) ? 0 : rgb, alpha];
    } else {
        const parts =
            /rgba?\(([^)]*)\)/
                .exec(text)?.[1]
                ?.split(/[\s,/]+/)
                .filter((p) => p.length > 0) ?? [];
        const channel = (k: number): number => Math.max(0, Math.min(255, Math.round(Number(parts[k] ?? 0))));
        const alpha = parts.length > 3 ? Number(parts[3]) : 1;
        parsed = [(channel(0) << 16) | (channel(1) << 8) | channel(2), Number.isNaN(alpha) ? 1 : alpha];
    }
    colours.set(colour, parsed);
    return parsed;
}

export function fontSize(font: string): number {
    return Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
}

export function fontFamily(font: string): string {
    return /px\s+(.+)$/.exec(font)?.[1] ?? "sans-serif";
}

export function anchorX(align: string): number {
    return align === "center" ? 0.5 : align === "right" || align === "end" ? 1 : 0;
}

export function anchorY(baseline: string): number {
    return baseline === "middle"
        ? 0.5
        : baseline === "bottom" || baseline === "ideographic"
          ? 1
          : baseline === "top" || baseline === "hanging"
            ? 0
            : 0.8;
}

/** The least a particle is drawn across or along, canvas pixels. */
export const LEAST_PARTICLE_PX = 1;

/**
 * Particles of one texture, in one draw: each placed in the frame the batch
 * was started under, and drawn in canvas pixels.
 */
export class ParticleBatch {
    readonly container = new ParticleContainer({
        dynamicProperties: { position: true, rotation: true, vertex: true, color: true, uvs: false },
    });
    private readonly pool: Particle[] = [];
    private used = 0;
    private texture: Texture = Texture.EMPTY;
    private m: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    private scale = 1;
    private alpha = 1;

    start(texture: Texture, m: Matrix, additive: boolean, alpha: number): void {
        this.texture = texture;
        // One texture for every particle the container draws, whatever each
        // particle holds: a pooled batch otherwise keeps the one it first drew.
        this.container.texture = texture;
        this.m = { ...m };
        this.scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
        this.alpha = alpha;
        this.container.blendMode = additive ? "add" : "normal";
    }

    /**
     * One particle at `(x, y)`, its image `length` along `(dirX, dirY)` and
     * `width` across, all in the frame the batch was started under.
     */
    add(x: number, y: number, dirX: number, dirY: number, length: number, width: number, tint: number, alpha: number): void {
        const m = this.m;
        let p = this.pool[this.used];
        if (p === undefined) {
            p = new Particle({ texture: this.texture, anchorX: 0.5, anchorY: 0.5 });
            this.pool.push(p);
        }
        this.used++;
        p.texture = this.texture;
        p.x = m.a * x + m.c * y + m.e;
        p.y = m.b * x + m.d * y + m.f;
        p.rotation = Math.atan2(m.b * dirX + m.d * dirY, m.a * dirX + m.c * dirY);
        // Below a pixel either way, drawn a pixel and as much fainter, so it fades rather than drops out or shimmers.
        let lengthPx = length * this.scale;
        let widthPx = width * this.scale;
        let fade = 1;
        if (lengthPx < LEAST_PARTICLE_PX) {
            fade *= lengthPx / LEAST_PARTICLE_PX;
            lengthPx = LEAST_PARTICLE_PX;
        }
        if (widthPx < LEAST_PARTICLE_PX) {
            fade *= widthPx / LEAST_PARTICLE_PX;
            widthPx = LEAST_PARTICLE_PX;
        }
        p.scaleX = lengthPx / this.texture.width;
        p.scaleY = widthPx / this.texture.height;
        p.tint = tint;
        p.alpha = alpha * this.alpha * fade;
    }

    /** Hand what was added this frame to the container, which draws only those. */
    end(): void {
        const children = this.container.particleChildren;
        children.length = 0;
        for (let k = 0; k < this.used; k++) children.push(this.pool[k]!);
        this.container.update();
    }

    reset(): void {
        this.used = 0;
        this.container.particleChildren.length = 0;
        this.container.update();
    }
}
