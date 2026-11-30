// Only App.onShow accepts the platform launch payload. Page query parameters
// must not be interpreted as file paths or as permission to send over BLE.
export function imageMaterials(options) {
  if (Number(options?.scene) !== 1173 || !Array.isArray(options.forwardMaterials)) return null;
  const files = [], seen = new Set();
  let skipped = 0;
  for (const material of options.forwardMaterials) {
    if (!/^image\//i.test(material?.type || '') || typeof material.path !== 'string' ||
        !material.path || seen.has(material.path) || files.length >= 9) { skipped++; continue; }
    seen.add(material.path);
    files.push({path:material.path,name:String(material.name || '').slice(0,120),size:Number(material.size) || 0});
  }
  return {files,skipped};
}

export function createMaterialInbox() {
  const pending = [], listeners = new Set();
  return {
    receive(options) {
      const batch = imageMaterials(options);
      if (!batch) return false;
      pending.push(batch);
      for (const listener of listeners) listener();
      return true;
    },
    hasPending: () => pending.length > 0,
    take: () => pending.shift(),
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}

export const materialInbox = createMaterialInbox();
