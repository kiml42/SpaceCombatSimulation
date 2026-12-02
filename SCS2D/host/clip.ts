/**
 * A few seconds of the battle view as a video to save: every layer of it drawn
 * into one canvas as each frame is drawn, and that canvas recorded by the
 * browser's `MediaRecorder` as WebM.
 */

/** Frames a second the clip is recorded at, at most. */
const CLIP_FPS = 30;

/** Whether this browser can record one. */
export function canRecordClips(): boolean {
    return (
        typeof MediaRecorder !== "undefined" &&
        typeof HTMLCanvasElement !== "undefined" &&
        typeof HTMLCanvasElement.prototype.captureStream === "function"
    );
}

/** The best WebM this browser records. */
function clipType(): string {
    for (const type of ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]) {
        if (MediaRecorder.isTypeSupported(type)) return type;
    }
    return "";
}

export class ClipRecorder {
    private readonly canvas = document.createElement("canvas");
    private readonly ctx: CanvasRenderingContext2D;
    private readonly recorder: MediaRecorder;
    private readonly chunks: Blob[] = [];
    /** The clip, once stopped. */
    readonly done: Promise<Blob>;

    constructor(width: number, height: number, background: string) {
        this.canvas.width = width;
        this.canvas.height = height;
        const ctx = this.canvas.getContext("2d");
        if (ctx === null) throw new Error("no 2d context");
        this.ctx = ctx;
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, width, height);
        const type = clipType();
        this.recorder = new MediaRecorder(this.canvas.captureStream(CLIP_FPS), type === "" ? {} : { mimeType: type });
        this.recorder.addEventListener("dataavailable", (event) => {
            if (event.data.size > 0) this.chunks.push(event.data);
        });
        this.done = new Promise((resolve) => {
            this.recorder.addEventListener("stop", () => resolve(new Blob(this.chunks, { type: type || "video/webm" })));
        });
        this.recorder.start();
    }

    /** Take a frame: `layers`, bottom first, each drawn over the whole clip, just after the view has drawn them. */
    frame(layers: readonly HTMLCanvasElement[], background: string): void {
        const { width, height } = this.canvas;
        this.ctx.fillStyle = background;
        this.ctx.fillRect(0, 0, width, height);
        for (const layer of layers) if (layer.width > 0 && layer.height > 0) this.ctx.drawImage(layer, 0, 0, width, height);
    }

    stop(): void {
        if (this.recorder.state !== "inactive") this.recorder.stop();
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
