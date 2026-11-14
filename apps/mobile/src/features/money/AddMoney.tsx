import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { fonts, tracking } from '@/theme';

type Option = { icon: IconName; title: string; note: string; tag: string; route: '/add-money/receive' | '/add-money/bank' | '/add-money/card'; from: string; to: string; live: boolean };

const options: Option[] = [
  { icon: 'qr', title: 'Receive USDC', note: 'Send USDC on Base from any wallet or exchange', tag: 'Instant', route: '/add-money/receive', from: '#8B7CFF', to: '#4B33C9', live: true },
  { icon: 'bank', title: 'Bank transfer', note: 'Pay in naira and get USDC in about two minutes', tag: 'Coming soon', route: '/add-money/bank', from: '#34C77B', to: '#0E7A4B', live: false },
  { icon: 'card', title: 'Debit card', note: 'Top up with a card in your local currency', tag: 'Coming soon', route: '/add-money/card', from: '#FF9A4D', to: '#D4561A', live: false },
];

export function AddMoney() {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <ScreenHeader title="Add money" close />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: insets.bottom + 32 }} showsVerticalScrollIndicator={false}>
        <Text style={styles.lead}>Cash in your Stokd wallet is USDC on Base. Pick how to get some.</Text>
        {options.map((o) => (
          <Pressable
            key={o.title}
            accessibilityRole="button"
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push(o.route);
            }}
            style={({ pressed }) => [styles.card, { backgroundImage: `linear-gradient(135deg, ${o.from}, ${o.to})` }, pressed && { opacity: 0.9 }]}
          >
            <View style={styles.iconWrap}>
              <Icon name={o.icon} size={26} color="#FFFFFF" strokeWidth={1.9} />
            </View>
            <View style={styles.text}>
              <Text style={styles.title}>{o.title}</Text>
              <Text style={styles.note}>{o.note}</Text>
            </View>
            <View style={[styles.tag, o.live && styles.tagLive]}>
              <Text style={[styles.tagText, o.live && { color: '#2A1B8F' }]}>{o.tag}</Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B0A12' },
  lead: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 15 * 1.4, color: 'rgba(237,235,230,0.7)', marginBottom: 4 },
  card: { padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 26 },
  iconWrap: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)' },
  text: { flex: 1, gap: 3 },
  title: { fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-2.5, 20), color: '#FFFFFF' },
  note: { fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 13.5 * 1.3, color: 'rgba(255,255,255,0.85)' },
  tag: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.28)' },
  tagLive: { backgroundColor: '#FFFFFF' },
  tagText: { fontFamily: fonts.bold, fontSize: 11.5, color: '#FFFFFF' },
});
