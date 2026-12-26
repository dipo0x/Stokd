/**
 * Guards for Withdraw against address poisoning, the scam that empties wallets one copy-paste at a time: someone
 * sends you a worthless transfer from an address that starts and ends like one you use, hoping you copy theirs from
 * your history next time. Wallets that show only the ends (0x12ab…9f3c) can't tell the two apart.
 *
 * This phone remembers the addresses it has withdrawn to. A new destination gets a "first time" note; one that
 * shares its first and last four characters with a remembered address, but differs in between, gets a hard stop.
 * The confirmation shows the whole address, in groups of four, so it can be checked character by character.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'stokd.withdrawTo';
const MAX = 50;

/** Characters compared at each end. Poisoners match 4 to 6; checking 4 catches all of them. */
const ENDS = 4;

export type AddressRisk = { kind: 'known' } | { kind: 'new' } | { kind: 'lookalike'; like: string };

/** The addresses this phone has withdrawn to, newest first, lowercased. */
export async function sentBefore(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((a): a is string => typeof a === 'string' && /^0x[0-9a-f]{40}$/.test(a)) : [];
  } catch {
    return [];
  }
}

/** Remembers a destination after a withdrawal went through. */
export async function rememberSent(address: string): Promise<void> {
  const a = address.toLowerCase();
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify([a, ...(await sentBefore()).filter((x) => x !== a)].slice(0, MAX)));
  } catch {
    // A convenience and a warning, never a reason to fail the withdrawal.
  }
}

/** How `dest` compares with the addresses withdrawn to before. */
export function addressRisk(dest: string, sent: string[]): AddressRisk {
  const d = dest.toLowerCase();
  if (sent.includes(d)) return { kind: 'known' };
  const head = d.slice(2, 2 + ENDS);
  const tail = d.slice(-ENDS);
  const like = sent.find((s) => s !== d && s.slice(2, 2 + ENDS) === head && s.slice(-ENDS) === tail);
  return like ? { kind: 'lookalike', like } : { kind: 'new' };
}

/** "0x12Ab 34cD …" : the whole address in groups of four, for checking by eye. */
export function grouped(address: string): string {
  const body = address.startsWith('0x') ? address.slice(2) : address;
  return `0x ${body.match(/.{1,4}/g)?.join(' ') ?? body}`;
}
