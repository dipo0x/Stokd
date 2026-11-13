// Browser globals the Mobile Wallet Protocol client expects. Import before anything that loads it.
import 'react-native-url-polyfill/auto';

import { getRandomValues, randomUUID } from 'expo-crypto';

const g = globalThis as { crypto?: Partial<Crypto> };
g.crypto ??= {};
g.crypto.getRandomValues ??= getRandomValues as Crypto['getRandomValues'];
g.crypto.randomUUID ??= randomUUID as Crypto['randomUUID'];
