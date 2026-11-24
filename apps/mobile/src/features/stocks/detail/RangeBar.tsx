import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { Icon, type IconName } from "@/components/Icon";
import { colors, fonts } from "@/theme";
import { GlassSurface } from '@/components/Glass';

type Item<T extends string> = { id: T; label: string; live?: boolean };

type Props<T extends string> = {
  items: Item<T>[];
  value: T;
  onChange: (v: T) => void;
  /** Tools to the right of the divider. */
  tools: {
    icon: IconName;
    label: string;
    onPress: () => void;
    on?: boolean;
    color?: string;
  }[];
};

/**
 * Time ranges as plain text, with one soft pill that slides to whichever is selected, then a divider
 * and icon tools for the chart. Nothing has a background except the selection.
 */
export function RangeBar<T extends string>({
  items,
  value,
  onChange,
  tools,
}: Props<T>) {
  const [boxes, setBoxes] = useState<Record<string, { x: number; w: number }>>(
    {},
  );
  const x = useSharedValue(0);
  const w = useSharedValue(0);
  const placed = useRef(false);

  const box = boxes[value];
  useEffect(() => {
    if (!box) return;
    if (!placed.current) {
      // First placement jumps; after that it glides.
      x.value = box.x;
      w.value = box.w;
      placed.current = true;
      return;
    }
    x.value = withSpring(box.x, { damping: 20, stiffness: 260, mass: 0.7 });
    w.value = withSpring(box.w, { damping: 20, stiffness: 260, mass: 0.7 });
  }, [box, x, w]);

  const pill = useAnimatedStyle(() => ({
    width: w.value,
    transform: [{ translateX: x.value }],
  }));

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <GlassSurface style={styles.ranges}>
          <Animated.View pointerEvents="none" style={[styles.pill, pill]} />
          {items.map((it) => {
            const on = it.id === value;
            return (
              <Pressable
                key={it.id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onLayout={(e) => {
                  const { x: lx, width } = e.nativeEvent.layout;
                  setBoxes((b) =>
                    b[it.id]?.x === lx && b[it.id]?.w === width
                      ? b
                      : { ...b, [it.id]: { x: lx, w: width } },
                  );
                }}
                onPress={() => {
                  Haptics.selectionAsync();
                  onChange(it.id);
                }}
                style={({ pressed }) => [
                  styles.tab,
                  pressed && { opacity: 0.6 },
                ]}
              >
                {it.live && <LiveDot />}
                <Text style={[styles.tabText, on && styles.tabTextOn]}>
                  {it.label}
                </Text>
              </Pressable>
            );
          })}
        </GlassSurface>
      </View>
      {tools.length > 0 && (
        <View style={styles.tools}>
          {tools.map((t) => (
            <Pressable
              key={t.label}
              accessibilityRole="button"
              accessibilityLabel={t.label}
              hitSlop={4}
              onPress={() => {
                Haptics.selectionAsync();
                t.onPress();
              }}
              style={({ pressed }) => [
                styles.tool,
                t.on && styles.toolOn,
                pressed && { opacity: 0.6 },
              ]}
            >
              <Icon
                name={t.icon}
                size={19}
                color={t.color ?? (t.on ? colors.fg : colors.mute)}
                strokeWidth={1.9}
              />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

/** A small dot that breathes, to say this range is moving. */
function LiveDot() {
  const o = useSharedValue(1);
  useEffect(() => {
    o.value = withRepeat(
      withSequence(
        withTiming(0.35, { duration: 900 }),
        withTiming(1, { duration: 900 }),
      ),
      -1,
    );
  }, [o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[styles.dot, style]} />;
}

const styles = StyleSheet.create({
  wrap: { marginTop: 10, gap: 10 },
  row: { flexDirection: "row", alignItems: "center" },
  // The ranges sit on a glass track; the selected one is a brighter lens that slides along it.
  ranges: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    padding: 3,
    borderRadius: 20,
  },
  pill: {
    position: "absolute",
    left: 0,
    top: 3,
    bottom: 3,
    borderRadius: 17,
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  // Equal segments, label centred, so the sliding pill always fills one whole slot.
  tab: {
    flex: 1,
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  tabText: { fontFamily: fonts.bold, fontSize: 13.5, letterSpacing: 0.2, color: colors.mute },
  tabTextOn: { color: "#FFFFFF" },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.up },
  tools: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 14,
  },
  tool: {
    width: 42,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  toolOn: { backgroundColor: "rgba(255,255,255,0.1)" },
});
