// Session storage for Supabase Auth with a "Remember me" choice.
//
// Remember me on:  the session is kept in localStorage and survives closing the browser.
// Remember me off: the session is kept in sessionStorage and ends when the tab closes.
// The choice itself is a non-sensitive flag in localStorage, so a magic link that opens
// in a new tab still honours it.

export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const REMEMBER_KEY = 'tp.rememberMe';

export type AuthStorage = KeyValueStore & {
  setRemember(remember: boolean): void;
  getRemember(): boolean;
};

export function createAuthStorage(local: KeyValueStore, session: KeyValueStore): AuthStorage {
  const getRemember = () => local.getItem(REMEMBER_KEY) !== 'false';

  return {
    getRemember,
    setRemember(remember: boolean) {
      local.setItem(REMEMBER_KEY, String(remember));
    },
    getItem(key: string) {
      return session.getItem(key) ?? local.getItem(key);
    },
    setItem(key: string, value: string) {
      if (getRemember()) {
        local.setItem(key, value);
        session.removeItem(key);
      } else {
        session.setItem(key, value);
        local.removeItem(key);
      }
    },
    removeItem(key: string) {
      local.removeItem(key);
      session.removeItem(key);
    },
  };
}

/** In-memory store, used where no browser storage exists (e.g. during static export). */
export function createMemoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}
