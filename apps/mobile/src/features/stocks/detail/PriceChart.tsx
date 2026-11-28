import * as Haptics from 'expo-haptics';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View, type GestureResponderEvent } from 'react-native';
import Svg, { ClipPath, Defs, G, Line, LinearGradient, Path, Rect, Stop, Text as SvgText, Circle } from 'react-native-svg';

import type { ChartPoint } from '@/lib/api';
import { useT, intlTag } from '@/lib/i18n';
import { colors, fonts } from '@/theme';

import { bollinger, ema, rsi, sma, type ChartSettings } from './chartSettings';

type Props = {
  points: ChartPoint[];
  width: number;
  height: number;
  settings: ChartSettings;
  /** Previous close, drawn as a dashed line. */
  baseline?: number | null;
  /** Index under the finger, or null when nobody is touching the chart. */
  active: number | null;
  onScrub: (index: number | null) => void;
  /** True while any finger is on the chart, so the screen can switch off swipe-back and scrolling. */
  onTouching?: (touching: boolean) => void;
};

const AXIS_H = 20;
const RSI_H = 70;
const EDGE = 26;
const TZ = 'America/New_York';

const fmtPrice = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : v.toFixed(2));

/** Axis label format that fits how much time is on screen. */
function axisTime(unix: number, spanSeconds: number) {
  const d = new Date(unix * 1000);
  if (spanSeconds <= 2 * 86_400) return d.toLocaleString(intlTag(), { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
  if (spanSeconds <= 90 * 86_400) return d.toLocaleString(intlTag(), { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' });
  return d.toLocaleString(intlTag(), { timeZone: TZ, month: 'short', year: 'numeric' });
}

const tagTime = (unix: number, spanSeconds: number) =>
  new Date(unix * 1000).toLocaleString(intlTag(), {
    timeZone: TZ,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(spanSeconds <= 14 * 86_400 && { hour: 'numeric', minute: '2-digit' }),
  });

type Candle = { i: number; o: number; h: number; l: number; c: number };

/**
 * Price chart you can work: drag to read a value, pinch to zoom, two fingers to pan, and hold a
 * finger at either edge while zoomed in to scroll through history. Candles, indicators and the grid
 * come from `settings`.
 */
export function PriceChart({ points, width, height, settings, baseline, active, onScrub, onTouching }: Props) {
  const t = useT();
  const n = points.length;
  const [win, setWin] = useState({ a: 0, b: Math.max(n - 1, 1) });
  const winRef = useRef(win);
  useLayoutEffect(() => {
    winRef.current = win;
  });
  const mode = useRef<'idle' | 'scrub' | 'pinch'>('idle');
  const pinch = useRef<{ d0: number; span0: number; anchor: number } | null>(null);
  const lastIndex = useRef<number | null>(null);
  const fingerX = useRef(0);
  const edgeTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  // A new series (another range) starts fully zoomed out.
  const [winFor, setWinFor] = useState(points);
  if (points !== winFor) {
    setWinFor(points);
    setWin({ a: 0, b: Math.max(n - 1, 1) });
  }

  const plotW = width - 8;
  const minSpan = Math.min(6, Math.max(n - 1, 1));
  const maxSpan = Math.max(n - 1, 1);
  const clampWin = (a: number, span: number) => {
    const s = Math.min(Math.max(span, minSpan), maxSpan);
    const start = Math.min(Math.max(a, 0), maxSpan - s);
    return { a: start, b: start + s };
  };
  const zoomed = win.b - win.a < maxSpan - 0.5;

  const values = useMemo(() => points.map((p) => p.v), [points]);
  const ind = useMemo(
    () => ({
      sma: settings.sma ? sma(values, 20) : null,
      ema: settings.ema ? ema(values, 50) : null,
      bb: settings.bollinger ? bollinger(values, 20) : null,
      rsi: settings.rsi ? rsi(values, 14) : null,
    }),
    [values, settings.sma, settings.ema, settings.bollinger, settings.rsi],
  );

  const span = win.b - win.a;
  const i0 = Math.max(0, Math.floor(win.a) - 1);
  const i1 = Math.min(n - 1, Math.ceil(win.b) + 1);
  const x = (i: number) => ((i - win.a) / span) * plotW;

  const geo = useMemo(() => {
    const vis: number[] = [];
    for (let i = Math.max(0, Math.floor(win.a)); i <= Math.min(n - 1, Math.ceil(win.b)); i++) vis.push(values[i]!);
    if (settings.bollinger && ind.bb) {
      for (let i = Math.max(0, Math.floor(win.a)); i <= Math.min(n - 1, Math.ceil(win.b)); i++) {
        const b = ind.bb[i];
        if (b) vis.push(b.hi, b.lo);
      }
    }
    if (baseline != null && settings.previousClose) vis.push(baseline);
    let lo = Math.min(...vis);
    let hi = Math.max(...vis);
    const padV = (hi - lo || hi * 0.01 || 1) * 0.1;
    lo -= padV;
    hi += padV;
    const pad = 4;
    const y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (height - pad * 2);
    return { lo, hi, y };
  }, [values, win.a, win.b, n, settings.bollinger, settings.previousClose, ind.bb, baseline, height]);
  const { y } = geo;

  // Candles are built from consecutive readings; wide buckets when zoomed out, narrow when zoomed in.
  const candles = useMemo(() => {
    if (settings.type !== 'candles') return null;
    const bucket = Math.max(1, Math.ceil(9 / (plotW / span)));
    const out: Candle[] = [];
    for (let s = Math.floor(i0 / bucket) * bucket; s <= i1; s += bucket) {
      const slice = values.slice(s, Math.min(s + bucket + 1, n));
      if (slice.length < 2) continue;
      out.push({ i: s + Math.floor(bucket / 2), o: slice[0]!, h: Math.max(...slice), l: Math.min(...slice), c: slice.at(-1)! });
    }
    return { bucket, list: out };
  }, [settings.type, values, i0, i1, n, plotW, span]);

  const tone = values.at(-1)! >= values[0]! ? colors.up : colors.down;
  const priceH = height;
  const totalH = priceH + (settings.rsi ? RSI_H + 6 : 0) + AXIS_H;

  const linePath = (arr: (number | null)[], fy: (v: number) => number) => {
    let d = '';
    let pen = false;
    for (let i = i0; i <= i1; i++) {
      const v = arr[i];
      if (v == null) {
        pen = false;
        continue;
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${fy(v).toFixed(1)} `;
      pen = true;
    }
    return d;
  };

  const main = useMemo(() => {
    const d = linePath(values, y);
    const first = Math.max(i0, 0);
    return { line: d, area: `${d} L${x(i1).toFixed(1)} ${priceH} L${x(first).toFixed(1)} ${priceH} Z` };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values, win.a, win.b, y, priceH, plotW]);

  // ----------------------------------------------------------------- gestures
  const indexAt = (px: number) => {
    const w = winRef.current;
    const i = Math.round(w.a + (Math.min(Math.max(px, 0), plotW) / plotW) * (w.b - w.a));
    return Math.min(Math.max(i, 0), n - 1);
  };

  const scrubTo = (px: number) => {
    fingerX.current = px;
    const i = indexAt(px);
    if (i !== lastIndex.current) {
      lastIndex.current = i;
      Haptics.selectionAsync();
      onScrub(i);
    }
  };

  const stopEdge = () => {
    if (edgeTimer.current) clearInterval(edgeTimer.current);
    edgeTimer.current = null;
  };

  // Holding a finger near an edge while zoomed in scrolls the chart that way.
  const startEdge = () => {
    if (edgeTimer.current) return;
    edgeTimer.current = setInterval(() => {
      const w = winRef.current;
      const s = w.b - w.a;
      if (s >= maxSpan - 0.5) return;
      const px = fingerX.current;
      const dir = px < EDGE ? -1 : px > plotW - EDGE ? 1 : 0;
      if (!dir) return;
      const depth = dir < 0 ? (EDGE - px) / EDGE : (px - (plotW - EDGE)) / EDGE;
      const step = s * 0.012 * (0.4 + Math.min(depth, 1) * 1.6);
      const next = clampWin(w.a + dir * step, s);
      if (next.a === w.a) return;
      winRef.current = next;
      setWin(next);
      scrubTo(px);
    }, 16);
  };

  useEffect(() => stopEdge, []);

  const touchesOf = (e: GestureResponderEvent) => e.nativeEvent.touches;

  const onGrant = (e: GestureResponderEvent) => {
    onTouching?.(true);
    const t = touchesOf(e);
    if (t.length >= 2) {
      mode.current = 'pinch';
      pinch.current = null;
      onScrub(null);
    } else {
      mode.current = 'scrub';
      scrubTo(t[0]!.pageX);
      startEdge();
    }
  };

  const onMove = (e: GestureResponderEvent) => {
    const t = touchesOf(e);
    if (t.length >= 2) {
      if (mode.current !== 'pinch') {
        mode.current = 'pinch';
        pinch.current = null;
        stopEdge();
        lastIndex.current = null;
        onScrub(null);
      }
      const [p, q] = [t[0]!, t[1]!];
      const d = Math.hypot(p.pageX - q.pageX, p.pageY - q.pageY) || 1;
      const cx = (p.pageX + q.pageX) / 2;
      const w = winRef.current;
      if (!pinch.current) {
        pinch.current = { d0: d, span0: w.b - w.a, anchor: w.a + (cx / plotW) * (w.b - w.a) };
        return;
      }
      const { d0, span0, anchor } = pinch.current;
      const s = Math.min(Math.max(span0 * (d0 / d), minSpan), maxSpan);
      const next = clampWin(anchor - (cx / plotW) * s, s);
      winRef.current = next;
      setWin(next);
    } else if (mode.current === 'scrub') {
      scrubTo(t[0]!.pageX);
    }
  };

  const onEnd = () => {
    stopEdge();
    mode.current = 'idle';
    pinch.current = null;
    lastIndex.current = null;
    onScrub(null);
    onTouching?.(false);
  };

  // ----------------------------------------------------------------- axes
  const yTicks = [0.14, 0.38, 0.62, 0.86].map((f) => geo.hi - f * (geo.hi - geo.lo));
  const base = values[Math.round(win.a)] ?? values[0]!;
  const yLabel = (v: number) =>
    settings.percent ? `${v >= base ? '+' : ''}${(((v - base) / base) * 100).toFixed(1)}%` : fmtPrice(v);
  const secSpan = Math.max(1, (points[Math.min(n - 1, Math.ceil(win.b))]!.t - points[Math.max(0, Math.floor(win.a))]!.t) || 1);
  const xTicks = [0.12, 0.37, 0.62, 0.87].map((f) => {
    const i = Math.min(n - 1, Math.max(0, Math.round(win.a + f * span)));
    return { px: f * plotW, label: axisTime(points[i]!.t, secSpan) };
  });

  const ai = active;
  const activeCandle = candles && ai != null ? candles.list.find((c) => Math.abs(c.i - ai) <= candles.bucket / 2 + 0.5) ?? null : null;
  const readout = activeCandle ?? candles?.list.at(-1) ?? null;

  const rsiTop = priceH + 6;
  const ry = (v: number) => rsiTop + (1 - v / 100) * RSI_H;
  const rsiNow = ind.rsi ? (ai != null ? ind.rsi[ai] : ind.rsi.at(-1)) : null;

  return (
    <View style={{ width, height: totalH }}>
      <View
        style={{ width, height: totalH }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={onGrant}
        onResponderMove={onMove}
        onResponderRelease={onEnd}
        onResponderTerminate={onEnd}
      >
        <Svg width={width} height={totalH}>
          <Defs>
            <LinearGradient id="area" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={tone} stopOpacity={0.3} />
              <Stop offset="1" stopColor={tone} stopOpacity={0} />
            </LinearGradient>
            <ClipPath id="plot">
              <Rect x={0} y={0} width={plotW} height={totalH} />
            </ClipPath>
          </Defs>

          {settings.grid &&
            yTicks.map((v) => (
              <Line key={v} x1={0} x2={plotW} y1={y(v)} y2={y(v)} stroke="rgba(255,255,255,0.07)" strokeDasharray="2 5" strokeWidth={1} />
            ))}
          {settings.grid &&
            xTicks.map((t) => <Line key={t.px} x1={t.px} x2={t.px} y1={0} y2={priceH} stroke="rgba(255,255,255,0.05)" strokeWidth={1} />)}

          <G clipPath="url(#plot)">
            {baseline != null && settings.previousClose && (
              <Line x1={0} x2={plotW} y1={y(baseline)} y2={y(baseline)} stroke="rgba(255,255,255,0.3)" strokeDasharray="3 5" strokeWidth={1} />
            )}

            {ind.bb && (
              <>
                <Path d={linePath(ind.bb.map((b) => b?.hi ?? null), y)} stroke="rgba(124,196,255,0.7)" strokeWidth={1} fill="none" />
                <Path d={linePath(ind.bb.map((b) => b?.lo ?? null), y)} stroke="rgba(124,196,255,0.7)" strokeWidth={1} fill="none" />
                <Path d={linePath(ind.bb.map((b) => b?.mid ?? null), y)} stroke="rgba(124,196,255,0.35)" strokeWidth={1} strokeDasharray="3 4" fill="none" />
              </>
            )}

            {settings.type === 'area' && <Path d={main.area} fill="url(#area)" />}
            {settings.type !== 'candles' && (
              <Path d={main.line} stroke={tone} strokeWidth={2.2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
            )}

            {candles?.list.map((c) => {
              const up = c.c >= c.o;
              const col = up ? colors.up : colors.down;
              const cw = Math.max(2, Math.min(14, (plotW / span) * candles.bucket * 0.62));
              const cx = x(c.i);
              const top = y(Math.max(c.o, c.c));
              const bot = y(Math.min(c.o, c.c));
              return (
                <G key={c.i}>
                  <Line x1={cx} x2={cx} y1={y(c.h)} y2={y(c.l)} stroke={col} strokeWidth={1.2} />
                  <Rect x={cx - cw / 2} y={top} width={cw} height={Math.max(1.5, bot - top)} rx={1} fill={col} />
                </G>
              );
            })}

            {ind.sma && <Path d={linePath(ind.sma, y)} stroke="#FFC857" strokeWidth={1.6} fill="none" />}
            {ind.ema && <Path d={linePath(ind.ema, y)} stroke="#B58CFF" strokeWidth={1.6} fill="none" />}

            {ai != null && (
              <>
                <Line x1={x(ai)} x2={x(ai)} y1={0} y2={totalH - AXIS_H} stroke="rgba(255,255,255,0.45)" strokeWidth={1} strokeDasharray="3 3" />
                <Line x1={0} x2={plotW} y1={y(values[ai]!)} y2={y(values[ai]!)} stroke="rgba(255,255,255,0.25)" strokeWidth={1} strokeDasharray="3 3" />
                <Circle cx={x(ai)} cy={y(values[ai]!)} r={5.5} fill={tone} stroke={colors.bg} strokeWidth={2.5} />
              </>
            )}
          </G>

          {/* price axis, drawn over the chart on the right like Google Finance */}
          {yTicks.map((v) => (
            <SvgText key={v} x={plotW - 2} y={y(v) - 4} fontSize={10.5} fontFamily={fonts.medium} fill="rgba(255,255,255,0.42)" textAnchor="end">
              {yLabel(v)}
            </SvgText>
          ))}

          {/* time axis */}
          {xTicks.map((t) => (
            <SvgText key={t.px} x={t.px} y={priceH + (settings.rsi ? RSI_H + 6 : 0) + 14} fontSize={10.5} fontFamily={fonts.medium} fill="rgba(255,255,255,0.42)" textAnchor="middle">
              {t.label}
            </SvgText>
          ))}

          {ind.rsi && (
            <G>
              <Rect x={0} y={rsiTop} width={plotW} height={RSI_H} fill="rgba(255,255,255,0.03)" rx={6} />
              <Line x1={0} x2={plotW} y1={ry(70)} y2={ry(70)} stroke="rgba(255,77,79,0.35)" strokeDasharray="3 4" strokeWidth={1} />
              <Line x1={0} x2={plotW} y1={ry(30)} y2={ry(30)} stroke="rgba(47,213,116,0.35)" strokeDasharray="3 4" strokeWidth={1} />
              <G clipPath="url(#plot)">
                <Path d={linePath(ind.rsi, ry)} stroke="#B58CFF" strokeWidth={1.6} fill="none" />
                {ai != null && <Line x1={x(ai)} x2={x(ai)} y1={rsiTop} y2={rsiTop + RSI_H} stroke="rgba(255,255,255,0.3)" strokeWidth={1} />}
              </G>
              <SvgText x={6} y={rsiTop + 12} fontSize={10.5} fontFamily={fonts.semibold} fill="rgba(255,255,255,0.55)">
                {`${t('stocks.chartSettings.rsi')}${rsiNow != null ? `  ${rsiNow.toFixed(0)}` : ''}`}
              </SvgText>
            </G>
          )}

          {/* value and time tags while a finger is down */}
          {ai != null && (
            <>
              <Rect x={plotW - 58} y={Math.min(Math.max(y(values[ai]!) - 10, 0), priceH - 20)} width={62} height={20} rx={6} fill="#2B2A28" />
              <SvgText
                x={plotW - 27}
                y={Math.min(Math.max(y(values[ai]!) - 10, 0), priceH - 20) + 14}
                fontSize={11.5}
                fontFamily={fonts.bold}
                fill="#FFFFFF"
                textAnchor="middle"
              >
                {settings.percent ? yLabel(values[ai]!) : fmtPrice(values[ai]!)}
              </SvgText>
              {(() => {
                const label = tagTime(points[ai]!.t, secSpan);
                const w = label.length * 6.4 + 16;
                const cx = Math.min(Math.max(x(ai), w / 2), plotW - w / 2);
                const ty = priceH + (settings.rsi ? RSI_H + 6 : 0) + 1;
                return (
                  <>
                    <Rect x={cx - w / 2} y={ty} width={w} height={AXIS_H - 2} rx={6} fill="#2B2A28" />
                    <SvgText x={cx} y={ty + 13} fontSize={11} fontFamily={fonts.bold} fill="#FFFFFF" textAnchor="middle">
                      {label}
                    </SvgText>
                  </>
                );
              })()}
            </>
          )}
        </Svg>
      </View>

      {settings.type === 'candles' && readout && (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 20, flexDirection: 'row', gap: 10 }}>
          {(
            [
              [t('stocks.chart.o'), readout.o],
              [t('stocks.chart.h'), readout.h],
              [t('stocks.chart.l'), readout.l],
              [t('stocks.chart.c'), readout.c],
            ] as const
          ).map(([k, v]) => (
            <Text key={k} style={{ fontFamily: fonts.semibold, fontSize: 11.5, color: 'rgba(255,255,255,0.6)' }}>
              {k} <Text style={{ color: readout.c >= readout.o ? colors.up : colors.down }}>{fmtPrice(v)}</Text>
            </Text>
          ))}
        </View>
      )}

      {zoomed && (
        <Pressable
          onPress={() => {
            Haptics.selectionAsync();
            setWin({ a: 0, b: maxSpan });
          }}
          style={{ position: 'absolute', top: 0, right: 20, height: 26, paddingHorizontal: 11, borderRadius: 13, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' }}
        >
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: colors.fg }}>{t('stocks.chart.resetZoom')}</Text>
        </Pressable>
      )}
    </View>
  );
}
