// Movement: the popup, the tabs, the toast, a nudge towards what is missing, and a sign of life. Nothing moves when the phone is set to reduce motion.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Platform, Pressable, useWindowDimensions, View } from 'react-native';

const useNativeDriver = Platform.OS !== 'web';
let isStill = false;
AccessibilityInfo.isReduceMotionEnabled().then((isOn) => { isStill = isOn; }).catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', (isOn) => { isStill = isOn; });

const move = (value, toValue, duration, easing = Easing.out(Easing.cubic)) => (
  Animated.timing(value, { toValue, duration: isStill ? 0 : duration, easing, useNativeDriver }));

/** Slides its content up from below over a darkening screen. `children` gets close(after): slide away, then call `after`. */
export function Sheet({ onClose, children }) {
  const { height } = useWindowDimensions();
  const [progress] = useState(() => new Animated.Value(0));
  const isClosing = useRef(false);
  useEffect(() => {
    if (isStill) progress.setValue(1);
    else Animated.spring(progress, { toValue: 1, damping: 19, stiffness: 170, mass: 1, useNativeDriver }).start();
  }, [progress]);
  const close = (after = onClose) => {
    if (isClosing.current) return;
    isClosing.current = true;
    move(progress, 0, 200, Easing.in(Easing.cubic)).start(() => after());
  };
  return (
    <View style={{ flex: 1 }}>
      <Animated.View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#000000', opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 0.6], extrapolate: 'clamp' }) }} />
      <Animated.View style={{ flex: 1, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [height, 0], extrapolateRight: 'clamp' }) }] }}>
        {children(close)}
      </Animated.View>
    </View>
  );
}

/** Something big to press: sinks under the finger and springs back. */
export function PressTile({ disabled, onPress, children, ...props }) {
  const [scale] = useState(() => new Animated.Value(1));
  const sink = (toValue) => {
    if (!isStill) Animated.spring(scale, { toValue, speed: 40, bounciness: toValue === 1 ? 12 : 0, useNativeDriver }).start();
  };
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled) }} {...props}
      disabled={disabled} onPress={onPress} onPressIn={() => sink(0.95)} onPressOut={() => sink(1)}
    >
      <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>
    </Pressable>
  );
}

/** Swells twice
 shortly after it appears, to catch the eye. */
export function Nudge({ isOn, children }) {
  const [scale] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!isOn || isStill) return undefined;
    const pulse = Animated.sequence([move(scale, 1.035, 170), move(scale, 1, 230)]);
    const both = Animated.sequence([Animated.delay(550), pulse, Animated.delay(90), Animated.sequence([move(scale, 1.035, 170), move(scale, 1, 230)])]);
    both.start();
    return () => { both.stop(); scale.setValue(1); };
  }, [isOn, scale]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}

// A sideways drag must be clearly sideways, so that scrolling down never changes the tab.
const SWIPE_START = 12;
const SWIPE_FAR = 50;
const SWIPE_FAST = 0.3;

/** The page of a tab: comes in from the side where its tab is. A swipe calls onSwipe(1) for the next tab, onSwipe(-1) for the one before. */
export function TabPage({ index, count, onSwipe, children }) {
  const [progress] = useState(() => new Animated.Value(1));
  const [drag] = useState(() => new Animated.Value(0));
  const latest = useRef(null);
  latest.current = { index, count, onSwipe };
  const [pan] = useState(() => {
    const has = (by) => latest.current.index + by >= 0 && latest.current.index + by < latest.current.count;
    const settle = () => move(drag, 0, 180).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy, numberActiveTouches }) => numberActiveTouches === 1 && Math.abs(dx) > SWIPE_START && Math.abs(dx) > Math.abs(dy) * 2,
      onPanResponderTerminationRequest: () => false,
      // Only one page exists at a time, so it follows the finger part of the way, and hardly where there is no tab.
      onPanResponderMove: (_, { dx }) => { if (!isStill) drag.setValue(dx * (has(dx < 0 ? 1 : -1) ? 0.4 : 0.1)); },
      onPanResponderRelease: (_, { dx, vx }) => {
        const by = dx < 0 ? 1 : -1;
        // Flicked back at the end: the user changed their mind.
        const isBack = Math.abs(vx) > SWIPE_FAST && Math.sign(vx) !== Math.sign(dx);
        const isFar = Math.abs(dx) > SWIPE_FAR || Math.abs(vx) > SWIPE_FAST;
        settle();
        if (isFar && !isBack && has(by)) latest.current.onSwipe(by);
      },
      onPanResponderTerminate: settle,
    });
  });
  const last = useRef(index);
  const side = useRef(1);
  if (last.current !== index) {
    side.current = index > last.current ? 1 : -1;
    last.current = index;
    // Before the first frame of the new page, so that it never flashes in place.
    progress.setValue(isStill ? 1 : 0);
    drag.setValue(0);
  }
  useEffect(() => { move(progress, 1, 240).start(); }, [index, progress]);
  return (
    <View {...pan.panHandlers} style={{ flex: 1, overflow: 'hidden' }}>
      <Animated.View style={{ flex: 1, opacity: progress, transform: [{ translateX: drag }, { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [36 * side.current, 0] }) }] }}>
        {children}
      </Animated.View>
    </View>
  );
}

/** The line above the picked tab. Slides from tab to tab. */
export function TabLine({ index, count, color }) {
  const [width, setWidth] = useState(0);
  const [at] = useState(() => new Animated.Value(index));
  useEffect(() => { move(at, index, 240).start(); }, [index, at]);
  const step = width / count;
  return (
    <View pointerEvents="none" onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3 }}>
      {width > 0 && <Animated.View style={{ width: step, height: 3, backgroundColor: color, transform: [{ translateX: Animated.multiply(at, step) }] }} />}
    </View>
  );
}

/** Floats over the page, so that nothing below it jumps. `children` is null when there is nothing to say. */
export function Floating({ bottom, children }) {
  const [progress] = useState(() => new Animated.Value(0));
  const [last, setLast] = useState(children);
  // Keeps the old words while they fade out.
  if (children && children !== last) setLast(children);
  const isShown = Boolean(children);
  useEffect(() => {
    const animation = move(progress, isShown ? 1 : 0, isShown ? 200 : 160);
    animation.start(({ finished }) => { if (finished && !isShown) setLast(null); });
    return () => animation.stop();
  }, [isShown, progress]);
  if (!last) return null;
  return (
    <Animated.View
      pointerEvents={isShown ? 'box-none' : 'none'}
      style={{ position: 'absolute', left: 0, right: 0, bottom, alignItems: 'center', paddingHorizontal: 16, opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }] }}
    >
      {children ?? last}
    </Animated.View>
  );
}

/** A dot with a ring that keeps spreading: something is running. */
export function Live({ color, size = 9 }) {
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (isStill) return undefined;
    const loop = Animated.loop(Animated.timing(progress, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver }));
    loop.start();
    return () => loop.stop();
  }, [progress]);
  const round = { position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color };
  return (
    <View accessible={false} style={{ width: size * 2.4, height: size * 2.4, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[round, { opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }), transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 2.4] }) }] }]} />
      <View style={round} />
    </View>
  );
}
