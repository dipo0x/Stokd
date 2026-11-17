import { useCallback, useEffect, useState } from 'react';

import { fetchConfig, type AppConfig } from '@/lib/api';
import { squadUsdcBalance } from '@/lib/squadChain';
import { walletAddress } from '@/lib/wallet';

/** The squads' chain settings plus the signed-in wallet's address and USDC there. */
export function useSquadWallet() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [c, a] = await Promise.all([fetchConfig(), walletAddress()]);
      setCfg(c);
      setAddress(a);
      setBalance(await squadUsdcBalance(c, a));
    } catch {
      // Stays null; the screen shows "—" and the action reports its own error.
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { cfg, address, balance, refresh };
}
