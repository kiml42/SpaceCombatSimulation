/**
 * A WebM file of one video track from frames already encoded: the least of
 * the format a player needs, with sizes written out, so it plays and seeks.
 */

export interface EncodedFrame {
    readonly data: Uint8Array;
    /** When it shows, microseconds from the start. */
    readonly timestamp: number;
    readonly key: boolean;
}

/** An element: its id's bytes, then its size as eight bytes, then its body. */
function element(id: number, body: readonly Uint8Array[]): Uint8Array[] {
    const size = body.reduce((sum, part) => sum + part.length, 0);
    const head = new Uint8Array(idBytes(id).length + 8);
    head.set(idBytes(id));
    const at = idBytes(id).length;
    head[at] = 0x01;
    for (let i = 7, n = size; i >= 1; i--, n = Math.floor(n / 256)) head[at + i] = n % 256;
    return [head, ...body];
}

function idBytes(id: number): Uint8Array {
    const bytes: number[] = [];
    for (let n = id; n > 0; n = Math.floor(n / 256)) bytes.unshift(n % 256);
    return new Uint8Array(bytes);
}

function uint(id: number, value: number): Uint8Array[] {
    const bytes: number[] = [];
    for (let n = value; n > 0 || bytes.length === 0; n = Math.floor(n / 256)) bytes.unshift(n % 256);
    return element(id, [new Uint8Array(bytes)]);
}

function float(id: number, value: number): Uint8Array[] {
    const body = new Uint8Array(8);
    new DataView(body.buffer).setFloat64(0, value);
    return element(id, [body]);
}

function text(id: number, value: string): Uint8Array[] {
    return element(id, [new TextEncoder().encode(value)]);
}

/** A frame as a SimpleBlock on track 1, `relative` ms after its cluster's start. */
function simpleBlock(frame: EncodedFrame, relative: number): Uint8Array[] {
    const head = new Uint8Array(4);
    head[0] = 0x81;
    new DataView(head.buffer).setInt16(1, relative);
    head[3] = frame.key ? 0x80 : 0;
    return element(0xa3, [head, frame.data]);
}

/** `frames`, in order and starting with a key frame, as a WebM file; `codec` its Matroska id, as "V_VP8". */
export function webm(frames: readonly EncodedFrame[], width: number, height: number, codec: string, durationMs: number): Blob {
    const clusters: Uint8Array[] = [];
    let start = 0;
    let blocks: Uint8Array[] = [];
    const close = (): void => {
        if (blocks.length > 0) clusters.push(...element(0x1f43b675, [...uint(0xe7, start), ...blocks]));
        blocks = [];
    };
    for (const frame of frames) {
        const ms = Math.round(frame.timestamp / 1000);
        // A cluster from each key frame, so each holds well under the 32 s a block's offset reaches.
        if (frame.key || blocks.length === 0) {
            close();
            start = ms;
        }
        blocks.push(...simpleBlock(frame, ms - start));
    }
    close();
    const header = element(0x1a45dfa3, [
        ...uint(0x4286, 1),
        ...uint(0x42f7, 1),
        ...uint(0x42f2, 4),
        ...uint(0x42f3, 8),
        ...text(0x4282, "webm"),
        ...uint(0x4287, 2),
        ...uint(0x4285, 2),
    ]);
    const info = element(0x1549a966, [
        ...uint(0x2ad7b1, 1_000_000),
        ...text(0x4d80, "SCS2D"),
        ...text(0x5741, "SCS2D"),
        ...float(0x4489, durationMs),
    ]);
    const video = element(0xe0, [...uint(0xb0, width), ...uint(0xba, height)]);
    const tracks = element(
        0x1654ae6b,
        element(0xae, [...uint(0xd7, 1), ...uint(0x73c5, 1), ...uint(0x83, 1), ...text(0x86, codec), ...video]),
    );
    const segment = element(0x18538067, [...info, ...tracks, ...clusters]);
    return new Blob([...header, ...segment] as BlobPart[], { type: "video/webm" });
}
