/* eslint-disable react-hooks/refs -- PanResponder is created once and reads the measured track width inside gesture callbacks. */
import { useRef } from "react";
import {
  PanResponder,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";

interface ProgressSliderProps {
  value: number;
  accentColor: string;
  disabled?: boolean;
  onScrubStart: () => void;
  onChange: (value: number) => void;
  onScrubEnd: () => void;
}

const TRACK_HEIGHT = 6;
const THUMB_SIZE = 20;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function ProgressSlider({
  value,
  accentColor,
  disabled = false,
  onScrubStart,
  onChange,
  onScrubEnd,
}: ProgressSliderProps) {
  const trackWidthRef = useRef(0);

  // PanResponder is created once; its handlers only read the measured width
  // ref and call the stable playback controls captured from the first render.

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !disabled,
      onMoveShouldSetPanResponder: () => !disabled,
      onPanResponderGrant: (event: GestureResponderEvent) => {
        onScrubStart();
        const width = trackWidthRef.current || 1;
        onChange(clamp01(event.nativeEvent.locationX / width));
      },
      onPanResponderMove: (event: GestureResponderEvent) => {
        const width = trackWidthRef.current || 1;
        onChange(clamp01(event.nativeEvent.locationX / width));
      },
      onPanResponderRelease: () => {
        onScrubEnd();
      },
      onPanResponderTerminate: () => {
        onScrubEnd();
      },
    }),
  ).current;

  const handleLayout = (event: LayoutChangeEvent) => {
    trackWidthRef.current = event.nativeEvent.layout.width;
  };

  const clampedValue = clamp01(value);

  return (
    <View
      style={[styles.touchArea, disabled && styles.disabled]}
      onLayout={handleLayout}
      {...panResponder.panHandlers}
      accessibilityRole="adjustable"
      accessibilityLabel="轨迹进度"
      accessibilityValue={{
        min: 0,
        max: 100,
        now: Math.round(clampedValue * 100),
      }}
    >
      <View style={styles.track}>
        <View
          pointerEvents="none"
          style={[
            styles.fill,
            {
              width: `${clampedValue * 100}%`,
              backgroundColor: accentColor,
            },
          ]}
        />
        <View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              left: `${clampedValue * 100}%`,
              borderColor: accentColor,
            },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  touchArea: {
    height: 32,
    justifyContent: "center",
  },
  disabled: {
    opacity: 0.5,
  },
  track: {
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    backgroundColor: "#d7dde8",
  },
  fill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: TRACK_HEIGHT / 2,
  },
  thumb: {
    position: "absolute",
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    backgroundColor: "#ffffff",
    borderWidth: 3,
    marginLeft: -THUMB_SIZE / 2,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.25,
    shadowRadius: 2,
    elevation: 3,
  },
});
