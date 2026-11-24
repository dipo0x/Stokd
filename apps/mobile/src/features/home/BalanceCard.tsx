import * as Haptics from "expo-haptics";
import { useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
} from "react-native";
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Stop,
} from "react-native-svg";

import { Icon } from "@/components/Icon";
import { localMoney } from "@/lib/currency";
import { useT } from "@/lib/i18n";
import { colors, fonts, tracking } from "@/theme";

import { pctLabel } from "./Change";
import { Liquid } from "@/components/Liquid";

type Props = {
  /** Total already formatted, split so the cents can be dimmer: "$1,234" and "56". */
  whole: string;
  cents: string;
  /** One grey line at the foot of the card: "$20.00 to invest · $5.00 in stocks". Only once there are stocks; otherwise it repeats the total. */
  subline: string | null;
  hidden: boolean;
  onToggleHidden: () => void;
  dayChange: number | null;
  dayChangePct: number | null;
  pnl: number | null;
  pnlPct: number | null;
  /** Portfolio value over the last day, oldest first. */
  series: number[];
  /** Indexes in `series` where money came in. */
  marks?: number[];
  onDeposit: () => void;
  onReceive: () => void;
};

const H_FULL = 92;
const H_FLAT = 40;
const MASK = "••••••";
const PAD = 20;
const INSET = 20;
// Room above and below the line so it never touches the card's edges.
const Y_PAD = 14;
const TIP_W = 92;

const signed = (n: number) =>
  `${n > 0 ? "+" : n < 0 ? "−" : ""}${localMoney(Math.abs(n))}`;

/**
 * Net worth in a lit card: label and eye, the number, today's change, a 24h line you can scrub (with the value in a
 * bubble over your finger), and the cash/stock split at the foot. Under the card: Add money and Receive, two calm equal pills.
 */
export function BalanceCard({
  whole,
  cents,
  subline,
  hidden,
  onToggleHidden,
  dayChange,
  dayChangePct,
  pnl,
  pnlPct,
  series,
  marks = [],
  onDeposit,
  onReceive,
}: Props) {
  const t = useT();
  const { width } = useWindowDimensions();
  const w = width - PAD * 2 - INSET * 2;
  const [at, setAt] = useState<number | null>(null);

  const geo = useMemo(() => {
    if (series.length < 2) return null;
    const lo = Math.min(...series);
    const hi = Math.max(...series);
    // Nothing moved: no line at all, so a flat day never reads as a green one.
    if (hi === lo) return null;
    const H = H_FULL;
    const span = hi - lo;
    const y = (v: number) => Y_PAD + (1 - (v - lo) / span) * (H - Y_PAD * 2);
    const pts = series.map(
      (v, i) => [(i / (series.length - 1)) * w, y(v)] as const,
    );
    const line = pts
      .map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`)
      .join(" ");
    const area = `${line} L${w} ${H} L0 ${H} Z`;
    const up = series[series.length - 1]! >= series[0]!;
    return {
      pts,
      line,
      area,
      H,
      open: y(series[0]!),
      tone: up ? colors.up : colors.down,
    };
  }, [series, w]);

  const scrub = (e: GestureResponderEvent) => {
    if (!geo) return;
    const i = Math.min(
      series.length - 1,
      Math.max(
        0,
        Math.round((e.nativeEvent.locationX / w) * (series.length - 1)),
      ),
    );
    if (i !== at) Haptics.selectionAsync();
    setAt(i);
  };

  const H = geo?.H ?? H_FLAT;
  const point = at !== null && geo ? geo.pts[at]! : null;
  const shown = at !== null ? series[at]! : null;
  const shownText = shown !== null ? localMoney(shown) : null;
  const shownWhole = shownText ? shownText.replace(/\.\d+$/, "") : whole;
  const shownCents = shownText
    ? (shownText.match(/\.(\d+)$/)?.[1] ?? cents)
    : cents;

  const dayKnown = dayChange != null || dayChangePct != null;
  const dayUp = (dayChange ?? dayChangePct ?? 0) >= 0;
  const pnlKnown = pnl != null || pnlPct != null;
  const pnlUp = (pnl ?? pnlPct ?? 0) >= 0;
  const allTimeParts = [...t("home.balance.allTime").split("{value}"), ""];

  return (
    <View style={styles.root}>
      <View style={styles.card}>
        <View style={styles.labelRow}>
          <Text style={styles.label}>{t("home.balance.label")}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              hidden ? t("home.balance.show") : t("home.balance.hide")
            }
            hitSlop={12}
            onPress={onToggleHidden}
            style={({ pressed }) => pressed && { opacity: 0.6 }}
          >
            <Icon
              name="eye"
              size={17}
              color={hidden ? colors.goldSoft : colors.mute}
              strokeWidth={1.8}
            />
          </Pressable>
          {shownText ? (
            <Text style={styles.earlier}>{t("home.balance.earlier")}</Text>
          ) : null}
        </View>

        {hidden ? (
          <Text style={styles.amount}>{MASK}</Text>
        ) : (
          <Text
            style={styles.amount}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.5}
            accessibilityLabel={t("home.balance.total", {
              amount: `${whole}.${cents}`,
            })}
          >
            {shownWhole}
            <Text style={styles.cents}>.{shownCents}</Text>
          </Text>
        )}

        <View style={styles.changeRow}>
          {dayKnown ? (
            <Text style={styles.change} numberOfLines={1}>
              {hidden ? "••••" : dayChange != null ? signed(dayChange) : ""}
              {dayChangePct != null && !hidden ? (
                <Text
                  style={{ color: dayUp ? colors.up : colors.down }}
                >{`  ${pctLabel(dayChangePct)}`}</Text>
              ) : null}
              {pnlKnown && !hidden ? (
                <Text style={styles.allTime}>
                  {"   ·   "}
                  {allTimeParts[0]}
                  <Text style={{ color: pnlUp ? colors.up : colors.down }}>
                    {[
                      pnl != null ? signed(pnl) : null,
                      pnlPct != null ? pctLabel(pnlPct) : null,
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  </Text>
                  {allTimeParts[1]}
                </Text>
              ) : null}
            </Text>
          ) : (
            <Text style={styles.change}>{t("home.balance.noChange")}</Text>
          )}
          {geo ? <Text style={styles.range}>24H</Text> : null}
        </View>

        {geo ? (
          <View
            style={[styles.chart, { height: H }]}
            onStartShouldSetResponder={() => !!geo}
            onMoveShouldSetResponder={() => !!geo}
            onResponderGrant={scrub}
            onResponderMove={scrub}
            onResponderRelease={() => setAt(null)}
            onResponderTerminate={() => setAt(null)}
          >
            <Svg width={w} height={H}>
              <Defs>
                <LinearGradient id="balFill" x1="0" y1="0" x2="0" y2="1">
                  <Stop
                    offset="0"
                    stopColor={geo?.tone ?? colors.mute}
                    stopOpacity={0.14}
                  />
                  <Stop
                    offset="1"
                    stopColor={geo?.tone ?? colors.mute}
                    stopOpacity={0}
                  />
                </LinearGradient>
              </Defs>
              {geo ? (
                <>
                  <Line
                    x1={0}
                    y1={geo.open}
                    x2={w}
                    y2={geo.open}
                    stroke="rgba(255,255,255,0.12)"
                    strokeWidth={1}
                    strokeDasharray="3 5"
                  />
                  <Path d={geo.area} fill="url(#balFill)" />
                  <Path
                    d={geo.line}
                    stroke={geo.tone}
                    strokeWidth={1.8}
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {marks.map((m) => {
                    const p = geo.pts[m];
                    return p ? (
                      <Circle
                        key={m}
                        cx={p[0]}
                        cy={p[1]}
                        r={3}
                        fill={colors.card}
                        stroke={colors.goldSoft}
                        strokeWidth={1.5}
                      />
                    ) : null;
                  })}
                  {point ? (
                    <>
                      <Line
                        x1={point[0]}
                        y1={0}
                        x2={point[0]}
                        y2={H}
                        stroke="rgba(255,255,255,0.3)"
                        strokeWidth={1}
                      />
                      <Circle
                        cx={point[0]}
                        cy={point[1]}
                        r={6}
                        fill={geo.tone}
                        opacity={0.3}
                      />
                      <Circle cx={point[0]} cy={point[1]} r={3.5} fill="#fff" />
                    </>
                  ) : (
                    <Circle
                      cx={geo.pts[geo.pts.length - 1]![0] - 3}
                      cy={geo.pts[geo.pts.length - 1]![1]}
                      r={3}
                      fill={geo.tone}
                    />
                  )}
                </>
              ) : (
                <Line
                  x1={0}
                  y1={H / 2}
                  x2={w}
                  y2={H / 2}
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth={1.2}
                  strokeDasharray="2 7"
                  strokeLinecap="round"
                />
              )}
            </Svg>
            {point && shownText && !hidden ? (
              <View
                pointerEvents="none"
                style={[
                  styles.tip,
                  {
                    left: Math.min(
                      w - TIP_W,
                      Math.max(0, point[0] - TIP_W / 2),
                    ),
                  },
                ]}
              >
                <Text
                  style={styles.tipText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {shownText}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {subline ? (
          <Text
            style={styles.subline}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
          >
            {hidden ? t("home.balance.toInvest", { amount: "••••" }) : subline}
          </Text>
        ) : null}
      </View>

      <View style={styles.actions}>
        <Liquid
          variant="solid"
          gradient={["#F2F0EB", "#F2F0EB"]}
          accessibilityLabel={t("home.balance.addMoney")}
          onPress={onDeposit}
          style={styles.action}
        >
          <Icon name="plus" size={19} color={colors.ink} strokeWidth={1.7} />
          <Text
            style={[styles.actionText, { color: colors.ink }]}
            numberOfLines={1}
          >
            {t("home.balance.addMoney")}
          </Text>
        </Liquid>
        <Liquid
          accessibilityLabel={t("home.balance.receive")}
          onPress={onReceive}
          style={styles.action}
        >
          <Icon name="qr" size={18} color={colors.fg} strokeWidth={1.5} />
          <Text style={styles.actionText} numberOfLines={1}>
            {t("home.balance.receive")}
          </Text>
        </Liquid>
      </View>
    </View>
  );
}

const EDGE = "rgba(255,255,255,0.1)";

const styles = StyleSheet.create({
  root: { marginTop: 18 },
  card: {
    marginHorizontal: PAD,
    paddingHorizontal: INSET,
    paddingTop: 18,
    paddingBottom: 16,
    borderRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: EDGE,
    overflow: "hidden",
    backgroundColor: "#161513",
    // A warm light from the top right, the brand's champagne instead of a flat card.
    backgroundImage:
      "radial-gradient(80% 70% at 100% 0%, rgba(217,208,174,0.20), rgba(217,208,174,0) 70%), radial-gradient(70% 60% at 0% 0%, rgba(118,96,120,0.22), rgba(118,96,120,0) 70%), linear-gradient(180deg, rgba(255,255,255,0.04), rgba(255,255,255,0) 60%)",
  },
  labelRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { fontFamily: fonts.medium, fontSize: 15, color: colors.body },
  earlier: {
    marginLeft: "auto",
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.goldSoft,
  },
  amount: {
    marginTop: 6,
    fontFamily: fonts.semibold,
    fontSize: 42,
    lineHeight: 50,
    letterSpacing: tracking(-2, 42),
    color: "#FFFFFF",
    fontVariant: ["tabular-nums"],
  },
  cents: {
    fontFamily: fonts.medium,
    fontSize: 22,
    letterSpacing: tracking(-1.5, 22),
    color: "rgba(255,255,255,0.4)",
    fontVariant: ["tabular-nums"],
  },
  changeRow: {
    marginTop: 4,
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
  },
  change: {
    flexShrink: 1,
    fontFamily: fonts.medium,
    fontSize: 14.5,
    color: colors.body,
    fontVariant: ["tabular-nums"],
  },
  allTime: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  range: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    letterSpacing: tracking(8, 10.5),
    color: colors.mute,
  },

  chart: { marginTop: 18 },
  tip: {
    position: "absolute",
    top: -14,
    width: TIP_W,
    height: 26,
    paddingHorizontal: 8,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(30,29,27,0.92)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
  },
  tipText: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.fg,
    fontVariant: ["tabular-nums"],
  },
  subline: {
    marginTop: 14,
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.mute,
    fontVariant: ["tabular-nums"],
  },

  actions: {
    marginTop: 20,
    marginHorizontal: PAD,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  action: {
    flex: 1,
    height: 56,
    borderRadius: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 12,
  },
  actionText: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    letterSpacing: tracking(-1, 16),
    color: colors.fg,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
});
