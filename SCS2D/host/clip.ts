import { webm, type EncodedFrame } from "./webm.js";

/**
 * A few seconds of the battle view as a video to save: one frame taken each
 * time the view is drawn, each stamped `1 / CLIP_FPS` s after the last, so the
 * clip plays at its own rate however fast or slow the view drew it. Encoded by
 * the browser's `VideoEncoder` as VP8, and written out as WebM.
 */

/** Frames a second the clip plays at; the view advances the battle by one frame's worth each frame while recording. */
export const CLIP_FPS = 30;
/** A key frame this often, frames: where a player can seek to. */
const KEY_EVERY = CLIP_FPS;
const CODEC = "vp8";
/** Bits a second for each pixel a frame: enough for fine lines and sparks. */
const BITS_PER_PIXEL = 4;

/** Whether this browser can record one. */
export function canRecordClips(): boolean {
    return typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined";
}

export class ClipRecorder {
    private readonly canvas = document.createElement("canvas");
    private readonly ctx: CanvasRenderingContext2D;
    private readonly encoder: VideoEncoder;
    private readonly frames: EncodedFrame[] = [];
    private taken = 0;
    private failed: unknown = null;
    private resolve!: (clip: Blob) => void;
    private reject!: (error: unknown) => void;
    /** The clip, once stopped. */
    readonly done: Promise<Blob>;

    constructor(width: number, height: number) {
        // Even, as the encoder's colour planes are half size.
        this.canvas.width = Math.max(2, width - (width % 2));
        this.canvas.height = Math.max(2, height - (height % 2));
        const ctx = this.canvas.getContext("2d");
        if (ctx === null) throw new Error("no 2d context");
        this.ctx = ctx;
        this.done = new Promise((resolve, reject) => {
            this.resolve = resolve;
            this.reject = reject;
        });
        this.encoder = new VideoEncoder({
            output: (chunk) => {
                const data = new Uint8Array(chunk.byteLength);
                chunk.copyTo(data);
                this.frames.push({ data, timestamp: chunk.timestamp, key: chunk.type === "key" });
            },
            error: (error) => (this.failed = error),
        });
        this.encoder.configure({
            codec: CODEC,
            width: this.canvas.width,
            height: this.canvas.height,
            bitrate: this.canvas.width * this.canvas.height * BITS_PER_PIXEL,
            framerate: CLIP_FPS,
        });
    }

    /** How many frames it has taken. */
    get length(): number {
        return this.taken;
    }

    /** Take the next frame from `layers`, bottom first, each drawn over the whole clip on `background`. */
    frame(layers: readonly HTMLCanvasElement[], background: string): void {
        if (this.encoder.state !== "configured") return;
        const { width, height } = this.canvas;
        this.ctx.fillStyle = background;
        this.ctx.fillRect(0, 0, width, height);
        for (const layer of layers) if (layer.width > 0 && layer.height > 0) this.ctx.drawImage(layer, 0, 0, width, height);
        const frame = new VideoFrame(this.canvas, { timestamp: (this.taken * 1e6) / CLIP_FPS, duration: 1e6 / CLIP_FPS });
        this.encoder.encode(frame, { keyFrame: this.taken % KEY_EVERY === 0 });
        frame.close();
        this.taken++;
    }

    /** Finish: what was taken, encoded and written out, as `done`. */
    stop(): void {
        if (this.encoder.state !== "configured") return;
        const { width, height } = this.canvas;
        const durationMs = (this.taken * 1000) / CLIP_FPS;
        this.encoder
            .flush()
            .then(() => {
                this.encoder.close();
                if (this.failed !== null) throw this.failed;
                this.resolve(webm(this.frames, width, height, "V_VP8", durationMs));
            })
            .catch((error: unknown) => this.reject(error));
    }
}

/** Hand the player a clip to save as `name`. */
export function saveClip(blob: Blob, name: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    // Let go once the download has had it.
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
