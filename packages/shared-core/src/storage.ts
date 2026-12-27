/**
 * The one way this arcade reaches localStorage. With site data blocked, browsers throw from
 * the `localStorage` accessor itself, so even naming it has to happen inside the `try`. Here
 * a refused read is null and a refused write does nothing: a match never depends on either.
 */
export type SafeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function attempt<T>(use: (storage: Storage) => T): T | null {
  try {
    return use(window.localStorage);
  } catch {
    return null;
  }
}

export const safeStorage: SafeStorage = {
  getItem: (key) => attempt((storage) => storage.getItem(key)),
  setItem: (key, value) => void attempt((storage) => storage.setItem(key, value)),
  removeItem: (key) => void attempt((storage) => storage.removeItem(key)),
};
