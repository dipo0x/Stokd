import { useEffect, useState } from 'react';

/**
 * The current time, refreshed every `everyMs`. Reading the clock while rendering gives a different
 * answer on every render; this keeps renders pure and still moves on with time.
 */
export function useNow(everyMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
