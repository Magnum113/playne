// Position/size, appearance and velocity occupy one contiguous GPU buffer.
// Depth stays double precision so transparency uses the same order as the
// uncompressed simulation, including coincident particles.
export const stride = 11;

export class SprayBuffer {
  constructor(capacity = 8192) {
    this.length = 0;
    this.keys = new Uint32Array(capacity);
    this.depth = new Float64Array(capacity);
    this.values = new Float32Array(capacity * stride);
  }

  grow() {
    const n = Math.max(1, this.length * 2);
    const depth = new Float64Array(n),
      values = new Float32Array(n * stride);
    depth.set(this.depth);
    values.set(this.values);
    this.depth = depth;
    this.values = values;
    this.keys = new Uint32Array(n);
  }

  add(distance, p, size, alpha, angle, seed, kind, vx, vy, vz) {
    if (this.length === this.keys.length) this.grow();
    const i = this.length++;
    this.depth[i] = distance;
    const a = this.values,
      offset = i * stride;
    a[offset] = p.x;
    a[offset + 1] = p.y;
    a[offset + 2] = p.z;
    a[offset + 3] = size;
    a[offset + 4] = alpha;
    a[offset + 5] = angle;
    a[offset + 6] = seed;
    a[offset + 7] = kind;
    a[offset + 8] = vx;
    a[offset + 9] = vy;
    a[offset + 10] = vz;
  }

  order() {
    const { length, depth } = this;
    const keys = this.keys.subarray(0, length);
    // Sort coarse distances natively. Low bits are the original emission
    // order. Refine within a bin using the exact squared distances.
    if (length <= 65536) {
      for (let i = 0; i < length; i++) {
        const bin = Math.floor((65535 * 128) / (128 + depth[i]));
        keys[i] = (bin << 16) | i;
      }
      keys.sort();
      let budget = 2 * length;
      for (let i = 0; i < length; i++) {
        const index = keys[i] & 65535;
        let j = i;
        while (j && depth[keys[j - 1]] < depth[index] && budget > 0) {
          keys[j] = keys[j - 1];
          j--;
          budget--;
        }
        keys[j] = index;
        if (!budget) break;
      }
      if (budget) return keys;
    }
    // Pathological clusters must not turn the refinement into O(n²).
    for (let i = 0; i < length; i++) keys[i] = i;
    return keys.sort((a, b) => depth[b] - depth[a]);
  }

  write(target) {
    const order = this.order();
    const count = Math.min(order.length, Math.floor(target.length / stride));
    const first = order.length - count;
    for (let i = 0; i < count; i++) {
      const src = order[first + i] * stride,
        dst = i * stride;
      for (let k = 0; k < stride; k++) target[dst + k] = this.values[src + k];
    }
    return count;
  }
}
