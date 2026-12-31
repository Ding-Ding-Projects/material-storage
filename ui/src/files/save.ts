// A finished file from the worker, handed to the browser or to the phone.
export async function saved({ name, blob }: { name: string; blob: Blob }): Promise<void> {
  const phone = (globalThis as any).materialStoragePhone; if (phone?.save) { await phone.save(name, blob); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
