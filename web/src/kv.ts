/** A tiny store on the phone, so today's diary and unsent entries survive a restart. */
let ready: Promise<IDBDatabase | null> | null = null
function open() {
  ready ??= new Promise((ok) => {
    try {
      const r = indexedDB.open('snacktrack', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('kv')
      r.onsuccess = () => ok(r.result)
      r.onerror = () => ok(null)
    } catch {
      ok(null)
    }
  })
  return ready
}
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const db = await open()
  if (!db) return undefined
  return new Promise((ok) => {
    try {
      const tx = db.transaction('kv', mode)
      const r = f(tx.objectStore('kv'))
      tx.oncomplete = () => ok(r.result)
      tx.onerror = tx.onabort = () => ok(undefined)
    } catch {
      ok(undefined)
    }
  })
}
export const kv = {
  get: <T>(key: string) => run<T>('readonly', (s) => s.get(key)),
  set: (key: string, v: unknown) => run('readwrite', (s) => s.put(v, key)),
  del: (key: string) => run('readwrite', (s) => s.delete(key)),
  clear: () => run('readwrite', (s) => s.clear()),
}
