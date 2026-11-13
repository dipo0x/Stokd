import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Ambient, topGlows } from '@/components/Ambient';
import { Avatar, isAvatarId } from '@/features/avatars/Avatar';
import { ApiError, cachedUser, fetchMe, type User } from '@/lib/api';
import { countryByCode } from '@/lib/countries';
import { signOut } from '@/lib/wallet';
import { colors, fonts, tracking } from '@/theme';

const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

// Placeholder until the "04 Home" screen is built: shows the signed-in account.
export default function Home() {
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    cachedUser().then((u) => u && setUser(u));
    fetchMe()
      .then(setUser)
      .catch((err) => {
        // Session gone or never finished: back to onboarding, which knows where to resume.
        if (err instanceof ApiError && (err.status === 401 || err.code === 'no_profile')) router.replace('/');
      });
  }, []);

  const leave = async () => {
    await signOut();
    router.replace('/');
  };

  return (
    <View style={styles.root}>
      <Ambient glows={topGlows} />
      {user?.handle && (
        <View style={styles.account}>
          {isAvatarId(user.avatar) && <Avatar id={user.avatar} size={96} />}
          <Text style={styles.handle}>@{user.handle}</Text>
          <Text style={styles.meta}>
            {[countryByCode(user.country)?.name, short(user.address)].filter(Boolean).join('  ·  ')}
          </Text>
        </View>
      )}
      <Pressable accessibilityRole="button" hitSlop={10} onPress={leave} style={styles.signOut}>
        <Text style={styles.signOutText}>Sign out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg, gap: 40 },
  account: { alignItems: 'center', gap: 12 },
  handle: {
    fontFamily: fonts.extrabold,
    fontSize: 30,
    letterSpacing: tracking(-3, 30),
    color: colors.fg,
    marginTop: 6,
  },
  meta: { fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  signOut: { paddingVertical: 8 },
  signOutText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.faint },
});
