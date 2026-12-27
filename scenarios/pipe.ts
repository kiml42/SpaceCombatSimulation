/** `bytes` once through a compressor or decompressor. */
export async function pipe(bytes: Uint8Array, through: CompressionStream | DecompressionStream): Promise<Uint8Array> {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(through);
    return new Uint8Array(await new Response(stream).arrayBuffer());
}
