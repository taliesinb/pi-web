// Some happy-dom / Node combinations do not expose a global `localStorage`
// (and `sessionStorage`), which the Lit component tests rely on for their
// `afterEach` cleanup and for storage-backed preferences. Provide a minimal
// in-memory implementation when the environment is missing one, so DOM tests
// behave as the testing guide documents.

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length(): number {
      return store.size;
    },
    clear(): void {
      store.clear();
    },
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    key(index: number): string | null {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
  };
}

if (typeof globalThis.localStorage === "undefined") {
  Object.defineProperty(globalThis, "localStorage", { value: createMemoryStorage(), configurable: true, writable: true });
}
if (typeof globalThis.sessionStorage === "undefined") {
  Object.defineProperty(globalThis, "sessionStorage", { value: createMemoryStorage(), configurable: true, writable: true });
}
