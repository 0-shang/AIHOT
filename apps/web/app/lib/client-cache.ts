interface CacheEntry {
  data: unknown;
  at: number;
}

const routeCache = new Map<string, CacheEntry>();
const MAX_ENTRIES = 40;
let forceRefresh = false;

/** Call before `revalidator.revalidate()` so pull/tap-to-refresh always fetches fresh data. */
export function markForceRefresh() {
  forceRefresh = true;
}

function cacheKey(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    return `${u.pathname}${u.search}`;
  } catch {
    return urlStr;
  }
}

/**
 * Stale-while-revalidate client route cache for instant tab switching.
 * Returns cached data immediately on repeat visits while refreshing in the background if > 25s old.
 */
export async function withClientCache<T>(
  requestUrl: string,
  serverLoader: () => Promise<T>,
  ttlMs = 300_000,
): Promise<T> {
  const key = cacheKey(requestUrl);

  if (forceRefresh) {
    forceRefresh = false;
    routeCache.delete(key);
  } else {
    const hit = routeCache.get(key);
    if (hit) {
      const age = Date.now() - hit.at;
      if (age < ttlMs) {
        if (age > 60_000) {
          void serverLoader()
            .then((fresh) => {
              routeCache.set(key, { data: fresh, at: Date.now() });
            })
            .catch(() => {});
        }
        return hit.data as T;
      }
    }
  }

  const data = await serverLoader();
  if (routeCache.size >= MAX_ENTRIES) {
    const oldest = routeCache.keys().next().value;
    if (oldest !== undefined) routeCache.delete(oldest);
  }
  routeCache.set(key, { data, at: Date.now() });
  return data;
}
