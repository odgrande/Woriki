import { lazy, type ComponentType } from 'react';

const FLAG = 'woriki-reloaded-for-update';

/** True for "this file is gone": the browser has an older version of the site open. */
export const isChunkError = (e: unknown) =>
  /dynamically imported module|Importing a module script failed|error loading dynamically imported|ChunkLoadError|Loading chunk/i.test(String((e as Error)?.message ?? e));

/**
 * A page loaded on demand. After we publish an update, a tab opened before it
 * asks for files that no longer exist; instead of a blank page it reloads
 * once to get the new version.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy<T>(() => load().then<{ default: T }, { default: T }>(
    (m) => { try { sessionStorage.removeItem(FLAG); } catch { /* private mode */ } return m; },
    (e) => {
      let reloaded = false;
      try { reloaded = sessionStorage.getItem(FLAG) === '1'; } catch { /* private mode */ }
      if (isChunkError(e) && !reloaded) {
        try { sessionStorage.setItem(FLAG, '1'); } catch { /* private mode */ }
        window.location.reload();
        return new Promise<{ default: T }>(() => {}); // the reload takes over
      }
      throw e;
    },
  ));
}
