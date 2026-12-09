import { useCallback, useRef, useState } from "react";

/**
 * Guards a submit action against double/triple clicks (UAT DEF-030).
 *
 * A ref flips synchronously, so a second click in the same tick is dropped
 * before React has re-rendered the disabled button. Each attempt carries one
 * Idempotency-Key; a failed attempt unlocks and mints a fresh key so a retry
 * is a new request. A successful attempt stays locked until `release()`.
 */
export function useSingleFlight() {
  const inFlight = useRef(false);
  const keyRef = useRef<string>(crypto.randomUUID());
  const [busy, setBusy] = useState(false);

  const release = useCallback(() => {
    inFlight.current = false;
    keyRef.current = crypto.randomUUID();
    setBusy(false);
  }, []);

  const run = useCallback(
    async <T,>(action: (idempotencyKey: string) => Promise<T>): Promise<T | undefined> => {
      if (inFlight.current) return undefined;
      inFlight.current = true;
      setBusy(true);
      try {
        return await action(keyRef.current);
      } catch (err) {
        release();
        throw err;
      }
    },
    [release],
  );

  return { run, busy, release };
}
