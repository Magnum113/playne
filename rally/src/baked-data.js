// Vite makes each packed table a lazy JS module for the site, inlining
// it into the single-file build only. Decode locally so connect-src never
// needs to permit data URLs. Missing optional data leaves the GLB usable.
function decode(text) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text);
  const bytes = atob(text);
  const result = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) result[i] = bytes.charCodeAt(i);
  return result;
}

export async function readTable(load) {
  if (!load || typeof DecompressionStream !== 'function') return;
  const { default: url } = await load();
  const comma = url.indexOf(';base64,');
  if (comma < 0) return;
  const raw = decode(url.slice(comma + 8));
  const body = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
  const bytes = await new Response(body).arrayBuffer();
  const length = new DataView(bytes).getUint32(0, true);
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, length)));
  return { index, values: new Uint8Array(bytes, 4 + length) };
}
