import { useCallback, useEffect, useState } from 'react';

import { fetchConfig, type AppConfig } from '@/lib/api';
import { squadUsdcBalance } from '@/lib/squadChain';
import { accountAddress } from '@/lib/wallet';

type SquadWallet = { cfg: AppConfig; address: string; balance: bigint | null };

/**
 * Null when the config or address can't be had; a balance that fails to load is null. Either way
 * the screen shows "—" and the action reports its own error.
 */
async function load(): Promise<SquadWallet | null> {
  try {
    const [cfg, address] = await Promise.all([fetchConfig(), accountAddress()]);
    return { cfg, address, balance: await squadUsdcBalance(cfg, address).catch(() => null) };
  } catch {
    return null;
  }
}

/** A failed balance read keeps the last one seen. */
const merge = (prev: SquadWallet | null, next: SquadWallet): SquadWallet => ({ ...next, balance: next.balance ?? prev?.balance ?? null });

/** The squads' chain settings plus the signed-in wallet's address and USDC there. */
export function useSquadWallet() {
  const [wallet, setWallet] = useState<SquadWallet | null>(null);

  const refresh = useCallback(async () => {
    const next = await load();
    if (next) setWallet((prev) => merge(prev, next));
  }, []);

  useEffect(() => {
    let live = true;
    load().then((next) => {
      if (live && next) setWallet((prev) => merge(prev, next));
    });
    return () => {
      live = false;
    };
  }, []);

  return { cfg: wallet?.cfg ?? null, address: wallet?.address ?? null, balance: wallet?.balance ?? null, refresh };
}
