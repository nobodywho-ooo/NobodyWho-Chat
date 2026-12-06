import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  type FrameInfo,
  type SharedValue,
} from 'react-native-reanimated';
import { withAlpha } from 'helpers';
import { useStyled } from 'hooks';
import { Spacings } from 'style';

export interface GlowLevels {
  /** Overall loudness. */
  level: SharedValue<number>;
  /** Sub-250 Hz energy — the body of a vowel. */
  low: SharedValue<number>;
  /** Above 2 kHz — consonants and sibilance. */
  high: SharedValue<number>;
  /** Voice-activity envelope: 1 while sound is flowing, 0 in silence. */
  active: SharedValue<number>;
}

export type GlowEdge = 'top' | 'bottom';

const HEIGHT_RATIO = 0.5;

// The drawer's corner radius (RootDrawerNavigator) since the drawer doesn't clip what's drawn in it
const CORNER_RADIUS = Spacings.xxxl;

// Same delta clamp as the level smoothing — a hitch advances the drift, not jumps it
const MAX_DT_MS = 100;

// Drift tempo, in phase units per second: lazy in silence, livelier while sound
// is flowing, and quicker still on a loud syllable.
const IDLE_TEMPO = 1;
const AWAKE_TEMPO = 0.9;
const LOUD_TEMPO = 1.8;

// The sideways drift widens by this much while sound is flowing.
const AWAKE_DRIFT = 0.6;

// How far `active` alone lifts each blob's opacity toward its peak, so the whole
// glow brightens while someone is talking, not just on the loud syllables.
const AWAKE_GLOW = 0.6;

// Radial falloff (1 − t²)²: a soft shoulder rather than a cone, so overlapping
// blobs melt into each other without showing a rim.
const FALLOFF: ReadonlyArray<readonly [position: number, alpha: number]> = [
  [0, 1],
  [20, 0.92],
  [40, 0.71],
  [60, 0.41],
  [80, 0.13],
  [100, 0],
];

type Tone = 'body' | 'haze' | 'core';

/** x,y: centre, as fractions of the width and of the height in from the edge. */
/** rx,ry: radii, as fractions of the width and the height. */
/** rest,peak: opacity in silence, and with its band wide open. */
/** driftX,driftY: drift amplitude, as fractions of the width and the height. */
/** speed,offset: drift speed (radians per phase unit) and offset, so none move in step. */
/** lift: reach away from the edge at full drive, as a fraction of the height. */
/** swell: vertical swell at full drive (it widens by 40% of that). */
interface Blob {
  tone: Tone;
  x: number;
  y: number;
  rx: number;
  ry: number;
  rest: number;
  peak: number;
  driftX: number;
  driftY: number;
  speed: number;
  offset: number;
  band: 'level' | 'low' | 'high';
  lift: number;
  swell: number;
}

const BLOBS: ReadonlyArray<Blob> = [
  {
    tone: 'body',
    x: 0.5,
    y: -0.12,
    rx: 0.95,
    ry: 0.62,
    rest: 0.6,
    peak: 1,
    driftX: 0.04,
    driftY: 0.03,
    speed: 0.55,
    offset: 0,
    band: 'low',
    lift: 0.11,
    swell: 0.32,
  },
  {
    tone: 'core',
    x: 0.12,
    y: -0.05,
    rx: 0.5,
    ry: 0.55,
    rest: 0.3,
    peak: 1,
    driftX: 0.08,
    driftY: 0.05,
    speed: 0.43,
    offset: 1.7,
    band: 'level',
    lift: 0.2,
    swell: 0.26,
  },
  {
    tone: 'haze',
    x: 0.86,
    y: -0.08,
    rx: 0.48,
    ry: 0.48,
    rest: 0.55,
    peak: 1,
    driftX: 0.06,
    driftY: 0.04,
    speed: 0.5,
    offset: 3.9,
    band: 'high',
    lift: 0.14,
    swell: 0.3,
  },
  {
    tone: 'core',
    x: 0.5,
    y: -0.1,
    rx: 0.42,
    ry: 0.5,
    rest: 0,
    peak: 0.95,
    driftX: 0.12,
    driftY: 0.03,
    speed: 0.37,
    offset: 5.1,
    band: 'level',
    lift: 0.26,
    swell: 0.42,
  },
  {
    tone: 'haze',
    x: 0.32,
    y: 0.02,
    rx: 0.35,
    ry: 0.32,
    rest: 0.2,
    peak: 0.7,
    driftX: 0.15,
    driftY: 0.04,
    speed: 0.31,
    offset: 2.6,
    band: 'high',
    lift: 0.17,
    swell: 0.2,
  },
];

const radialGradient = (color: string) =>
  `radial-gradient(closest-side, ${FALLOFF.map(
    ([position, alpha]) => `${withAlpha(color, alpha)} ${position}%`,
  ).join(', ')})`;

interface GlowBlobProps {
  blob: Blob;
  gradient: string;
  width: number;
  height: number;
  phase: SharedValue<number>;
  levels: GlowLevels;
  motion: number; /** 1 normally, 0 with reduced motion: the blob then only brightens. */
  edge: GlowEdge;
}

const GlowBlob: React.FC<GlowBlobProps> = ({
  blob,
  gradient,
  width,
  height,
  phase,
  levels,
  motion,
  edge,
}) => {
  const { level, low, high, active } = levels;
  const away = edge === 'bottom' ? -1 : 1;

  const animatedStyle = useAnimatedStyle(() => {
    const drive =
      blob.band === 'low'
        ? low.value
        : blob.band === 'high'
          ? high.value
          : level.value;
    const t = phase.value * blob.speed + blob.offset;

    const driftX =
      blob.driftX * (1 + AWAKE_DRIFT * active.value) * width * Math.sin(t);
    const driftY = blob.driftY * height * Math.sin(t * 1.37 + 1.1);
    const breathe = 0.04 * Math.sin(t * 0.71 + 2.3);
    const swell = blob.swell * drive;

    return {
      opacity:
        blob.rest +
        (blob.peak - blob.rest) * Math.max(drive, AWAKE_GLOW * active.value),
      transform: [
        { translateX: motion * driftX },
        { translateY: motion * (driftY + away * blob.lift * height * drive) },
        { scaleX: 1 + motion * (breathe + 0.4 * swell) },
        { scaleY: 1 + motion * (breathe + swell) },
      ],
    };
  });

  const blobWidth = blob.rx * 2 * width;
  const blobHeight = blob.ry * 2 * height;

  return (
    <Animated.View
      style={[
        styles.blobContainer,
        {
          left: blob.x * width - blobWidth / 2,
          [edge]: blob.y * height - blobHeight / 2,
          width: blobWidth,
          height: blobHeight,
        },
        animatedStyle,
      ]}
    >
      <View
        style={[
          styles.fillContainer,
          { experimental_backgroundImage: gradient },
        ]}
      />
    </Animated.View>
  );
};

interface EdgeGlowProps {
  levels?: GlowLevels;
  edge?: GlowEdge;
  paused?: boolean;
  opacity?: SharedValue<number>;
  phase?: SharedValue<number>;
}

export const EdgeGlow: React.FC<EdgeGlowProps> = ({
  levels: levelsProp,
  edge = 'bottom',
  paused = false,
  opacity,
  phase: phaseProp,
}) => {
  const { colors } = useStyled();
  const windowSize = useWindowDimensions();
  const reducedMotion = useReducedMotion();

  const height = Math.round(windowSize.height * HEIGHT_RATIO);
  const [width, setWidth] = useState(windowSize.width);

  const gradients = useMemo<Record<Tone, string>>(
    () => ({
      body: radialGradient(colors.edgeGlowBody),
      haze: radialGradient(colors.edgeGlowHaze),
      core: radialGradient(colors.edgeGlowCore),
    }),
    [colors.edgeGlowBody, colors.edgeGlowHaze, colors.edgeGlowCore],
  );

  const restLevel = useSharedValue(0);
  const restLevels = useMemo<GlowLevels>(
    () => ({
      level: restLevel,
      low: restLevel,
      high: restLevel,
      active: restLevel,
    }),
    [restLevel],
  );
  const levels = levelsProp ?? restLevels;
  const { level, active } = levels;
  const ownPhase = useSharedValue(0);
  const phase = phaseProp ?? ownPhase;

  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      let dt = info.timeSincePreviousFrame ?? 0;
      if (dt > MAX_DT_MS) dt = MAX_DT_MS;
      const tempo =
        IDLE_TEMPO + AWAKE_TEMPO * active.value + LOUD_TEMPO * level.value;
      phase.value += (dt / 1000) * tempo;
    },
    [phase, active, level],
  );

  const frame = useFrameCallback(onFrame, false);

  useEffect(() => {
    frame.setActive(!paused && !reducedMotion);
    return () => frame.setActive(false);
  }, [frame, paused, reducedMotion]);

  const onLayout = useCallback(
    (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width),
    [],
  );

  const revealStyle = useAnimatedStyle(() => ({
    opacity: opacity ? opacity.value : 1,
  }));

  const isBottom = edge === 'bottom';
  const glowContainerStyle = isBottom
    ? styles.bottomGlowContainer
    : styles.topGlowContainer;
  const fieldContainerStyle = isBottom
    ? styles.bottomFieldContainer
    : styles.topFieldContainer;

  return (
    <Animated.View
      pointerEvents="none"
      style={[glowContainerStyle, { height }, revealStyle]}
    >
      <View style={fieldContainerStyle} onLayout={onLayout}>
        {BLOBS.map((blob, index) => (
          <GlowBlob
            key={index}
            blob={blob}
            gradient={gradients[blob.tone]}
            width={width}
            height={height}
            phase={phase}
            levels={levels}
            motion={reducedMotion ? 0 : 1}
            edge={edge}
          />
        ))}
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  bottomGlowContainer: {
    position: 'absolute',
    left: 0,
    right: -CORNER_RADIUS,
    bottom: 0,
    borderRadius: CORNER_RADIUS,
    overflow: 'hidden',
  },
  bottomFieldContainer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: CORNER_RADIUS,
  },
  topGlowContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    overflow: 'hidden',
  },
  topFieldContainer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  blobContainer: {
    position: 'absolute',
  },
  fillContainer: {
    flex: 1,
  },
});
