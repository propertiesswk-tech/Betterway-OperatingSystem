import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { Brand } from '@/theme';

interface Animated3dAppIconProps {
  size?: number;
  glow?: boolean;
  style?: ViewStyle;
}

/**
 * 60fps Native-Driver Animated 3D Betterway OS App Icon for Android.
 * Sovereign DIFC Midnight Navy, Emerald halo, and Champagne Gold specular sweep.
 */
export function Animated3dAppIcon({ size = 84, glow = true, style }: Animated3dAppIconProps) {
  const [floatVal] = useState(() => new Animated.Value(0));
  const [sheenVal] = useState(() => new Animated.Value(0));
  const [haloVal] = useState(() => new Animated.Value(0));
  const [pressScale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatVal, {
          toValue: 1,
          duration: 2800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(floatVal, {
          toValue: 0,
          duration: 2800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );

    const sheenLoop = Animated.loop(
      Animated.sequence([
        Animated.delay(1400),
        Animated.timing(sheenVal, {
          toValue: 1,
          duration: 1250,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(sheenVal, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
        Animated.delay(2200),
      ]),
    );

    const haloLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(haloVal, {
          toValue: 1,
          duration: 2200,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(haloVal, {
          toValue: 0,
          duration: 2200,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );

    floatLoop.start();
    sheenLoop.start();
    haloLoop.start();
    return () => {
      floatLoop.stop();
      sheenLoop.stop();
      haloLoop.stop();
    };
  }, [floatVal, sheenVal, haloVal]);

  const radius = Math.round(size * 0.24);
  const translateY = floatVal.interpolate({ inputRange: [0, 1], outputRange: [2, -4] });
  const rotateY = floatVal.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-6deg', '0deg', '6deg'] });
  const rotateX = floatVal.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['5deg', '-2deg', '5deg'] });
  const sheenX = sheenVal.interpolate({ inputRange: [0, 1], outputRange: [-size * 1.4, size * 1.5] });
  const haloOpacity = haloVal.interpolate({ inputRange: [0, 1], outputRange: [0.32, 0.62] });
  const haloScale = haloVal.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1.07] });

  const onPressIn = () => {
    Animated.spring(pressScale, { toValue: 0.94, useNativeDriver: true, speed: 32, bounciness: 6 }).start();
  };
  const onPressOut = () => {
    Animated.spring(pressScale, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 10 }).start();
  };

  return (
    <Pressable onPressIn={onPressIn} onPressOut={onPressOut} style={[styles.wrap, { width: size, height: size }, style]}>
      {glow ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.halo,
            {
              width: size * 1.18,
              height: size * 1.18,
              borderRadius: radius + 12,
              opacity: haloOpacity,
              transform: [{ scale: haloScale }],
            },
          ]}
        />
      ) : null}

      <Animated.View
        style={[
          styles.tileShadow,
          {
            width: size,
            height: size,
            borderRadius: radius,
            transform: [
              { perspective: 800 },
              { translateY },
              { rotateX },
              { rotateY },
              { scale: pressScale },
            ],
          },
        ]}>
        <View style={[styles.tileClip, { width: size, height: size, borderRadius: radius }]}>
          <Image
            source={require('@/../assets/icon.png')}
            style={{ width: size, height: size }}
            contentFit="cover"
            accessibilityLabel="Betterway Mortgages OS"
          />

          <Animated.View
            pointerEvents="none"
            style={[
              styles.sheenWrap,
              {
                width: size * 0.55,
                height: size * 1.7,
                transform: [{ translateX: sheenX }, { rotate: '24deg' }],
              },
            ]}>
            <LinearGradient
              colors={['rgba(255,255,255,0)', 'rgba(215,177,88,0.34)', 'rgba(255,255,255,0)']}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>

          <View pointerEvents="none" style={[styles.rim, { borderRadius: radius }]} />
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
    backgroundColor: 'rgba(14, 105, 84, 0.34)',
    shadowColor: Brand.gold,
    shadowOpacity: 0.65,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  tileShadow: {
    shadowColor: Brand.navy,
    shadowOpacity: 0.55,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 14,
  },
  tileClip: {
    overflow: 'hidden',
    backgroundColor: Brand.navy,
  },
  sheenWrap: {
    position: 'absolute',
    top: -24,
  },
  rim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderWidth: 1,
    borderColor: 'rgba(215, 177, 88, 0.36)',
  },
});
