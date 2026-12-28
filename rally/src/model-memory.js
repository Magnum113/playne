// A high and low detail road mesh share their vertex attributes. Both can
// release their GPU data only when the last car using the model disappears.
// Keep the decoded Blender data in the loader cache for the next preview.
const live = new WeakMap();

export function retainModel(key) {
  let group = live.get(key);
  if (!group) {
    group = { users: 0, assets: new Set() };
    live.set(key, group);
  }
  group.users++;
  let active = true;
  return {
    add(asset) {
      group.assets.add(asset);
    },
    release() {
      if (!active) return;
      active = false;
      if (--group.users !== 0) return;
      live.delete(key);
      for (const asset of group.assets) asset.dispose();
      group.assets.clear();
    },
  };
}
