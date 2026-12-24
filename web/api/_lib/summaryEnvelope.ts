// A shared public store is not an identity boundary. Authenticate compressed
// bytes before decompression with a dedicated, Production-only signing key.
const encoder = new TextEncoder();
const maxRaw = 4 * 1024 * 1024;
export const MAX_SNAPSHOT_BYTES = 192 * 1024;
const tagBytes = 32;

function signingKey() {
    const secret = process.env.MAPAE_SUMMARY_SIGNING_KEY;
    if (!secret || secret.length < 32) throw new Error("summary signing unavailable");
    return crypto.subtle.importKey("raw", encoder.encode(secret), {name: "HMAC", hash: "SHA-256"}, false, ["sign", "verify"]);
}

export async function encodeSnapshot(data: unknown) {
    const raw = encoder.encode(JSON.stringify(data));
    if (raw.byteLength > maxRaw) throw new Error("summary too large");
    const stream = new Response(raw).body!.pipeThrough(new CompressionStream("gzip"));
    const bytes = await new Response(stream).arrayBuffer();
    if (bytes.byteLength + tagBytes > MAX_SNAPSHOT_BYTES) throw new Error("summary exceeds transfer budget");
    const tag = await crypto.subtle.sign("HMAC", await signingKey(), bytes);
    return new Blob([tag, bytes], {type: "application/octet-stream"});
}

export async function decodeSnapshot(response: Response) {
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_SNAPSHOT_BYTES || bytes.byteLength <= tagBytes) throw new Error("invalid snapshot size");
    const data = bytes.slice(tagBytes);
    if (!await crypto.subtle.verify("HMAC", await signingKey(), bytes.slice(0, tagBytes), data)) {
        throw new Error("invalid snapshot");
    }
    const stream = new Response(data).body!.pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).json();
}
