let active = false;
export async function withCardLock(operation) {
  if (active) throw new Error('已有蓝牙操作正在进行');
  active = true;
  try { return await operation(); }
  finally { active = false; }
}
