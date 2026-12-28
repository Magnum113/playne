// Optional Blender/meshoptimizer data. Unsupported decompression, an older
// asset directory or a failed fetch leaves the source GLB usable.
export async function readTable(url) {
  if (!url || typeof DecompressionStream !== 'function') return;
  const res = await fetch(url);
  if (!res.ok) return;
  const body = res.body.pipeThrough(new DecompressionStream('gzip'));
  const bytes = await new Response(body).arrayBuffer();
  const length = new DataView(bytes).getUint32(0, true);
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, length)));
  return { index, values: new Uint8Array(bytes, 4 + length) };
}
