import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  Layer,
  Map,
  type ViewStateChangeEvent,
} from "@maplibre/maplibre-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type NativeSyntheticEvent,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

import { ProgressSlider } from "./ProgressSlider";
import {
  REPLAY_DURATION_MS,
  REPLAY_TRACKS,
  formatClock,
  getTrackBounds,
  type ReplayTrack,
} from "./tracks";
import { useTrackReplay } from "./useTrackReplay";

import { MapSafeAreaView } from "@/components/MapSafeAreaView";
import { MAPLIBRE_DEMO_STYLE } from "@/constants/MAPLIBRE_DEMO_STYLE";

const FOLLOW_PUSH_INTERVAL_MS = 200;
const FOLLOW_PUSH_DURATION_MS = 240;
const CAMERA_GUARD_WINDOW_MS = 900;

const CAMERA_PADDING = {
  top: 88,
  right: 28,
  bottom: 220,
  left: 28,
} as const;

type RegionEvent = NativeSyntheticEvent<ViewStateChangeEvent>;

function PlayGlyph({ color }: { color: string }) {
  return <Text style={[styles.playGlyph, { color }]}>▶</Text>;
}

function PauseGlyph({ color }: { color: string }) {
  return (
    <View style={styles.pauseGlyph}>
      <View style={[styles.pauseBar, { backgroundColor: color }]} />
      <View style={[styles.pauseBar, { backgroundColor: color }]} />
    </View>
  );
}

function FollowGlyph({ active, color }: { active: boolean; color: string }) {
  return (
    <View
      style={[
        styles.followGlyphOuter,
        { borderColor: active ? "#ffffff" : color },
      ]}
    >
      <View
        style={[
          styles.followGlyphInner,
          { backgroundColor: active ? "#ffffff" : color },
        ]}
      />
    </View>
  );
}

export function TrackReplayScreen() {
  const [follow, setFollow] = useState(false);

  const handleReplayEnded = useCallback(() => {
    setFollow(false);
  }, []);

  const {
    track,
    selectTrack,
    progress,
    playing,
    scrubbing,
    head,
    traveledCoordinates,
    togglePlay,
    restart,
    reset,
    beginScrub,
    seek,
    endScrub,
  } = useTrackReplay(
    REPLAY_TRACKS,
    REPLAY_TRACKS[0]!.id,
    REPLAY_DURATION_MS,
    handleReplayEnded,
  );

  const cameraRef = useRef<CameraRef>(null);

  const cameraCommandPendingRef = useRef(false);
  const cameraGuardExpiresAtRef = useRef(0);
  const userGestureActiveRef = useRef(false);
  const gestureStartZoomRef = useRef<number | null>(null);
  const lastFollowPushAtRef = useRef(0);
  const wasPlayingRef = useRef(false);

  const initialBounds = useMemo(
    () => getTrackBounds(REPLAY_TRACKS[0]!.coordinates),
    [],
  );

  const routeFeature = useMemo<GeoJSON.Feature<GeoJSON.LineString>>(
    () => ({
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: track.coordinates },
    }),
    [track],
  );

  const endpointsFeature = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { role: "start" },
          geometry: { type: "Point", coordinates: track.coordinates[0]! },
        },
        {
          type: "Feature",
          properties: { role: "end" },
          geometry: {
            type: "Point",
            coordinates: track.coordinates[track.coordinates.length - 1]!,
          },
        },
      ],
    }),
    [track],
  );

  const progressFeature = useMemo<GeoJSON.Feature<GeoJSON.LineString> | null>(
    () =>
      traveledCoordinates.length >= 2
        ? {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: traveledCoordinates,
            },
          }
        : null,
    [traveledCoordinates],
  );

  const headFeature = useMemo<GeoJSON.Feature<GeoJSON.Point>>(
    () => ({
      type: "Feature",
      properties: {},
      geometry: { type: "Point", coordinates: head.coordinates },
    }),
    [head],
  );

  const armCameraGuard = useCallback(() => {
    cameraCommandPendingRef.current = true;
    cameraGuardExpiresAtRef.current = Date.now() + CAMERA_GUARD_WINDOW_MS;
  }, []);

  const runCameraCommand = useCallback(
    (command: () => void) => {
      armCameraGuard();
      command();
    },
    [armCameraGuard],
  );

  const pushFollowCamera = useCallback(
    (
      coordinates: [number, number],
      duration: number,
      easing: "linear" | "ease",
    ) => {
      runCameraCommand(() => {
        cameraRef.current?.easeTo({
          center: coordinates,
          padding: CAMERA_PADDING,
          duration,
          easing,
        });
      });
    },
    [runCameraCommand],
  );

  useEffect(() => {
    const bounds = getTrackBounds(track.coordinates);
    const timer = setTimeout(() => {
      runCameraCommand(() => {
        cameraRef.current?.fitBounds(bounds, {
          padding: { top: 96, right: 40, bottom: 240, left: 40 },
          duration: 500,
          easing: "ease",
        });
      });
    }, 0);

    return () => clearTimeout(timer);
  }, [track, runCameraCommand]);

  useEffect(() => {
    if (!follow || !playing) {
      return;
    }

    const now =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now - lastFollowPushAtRef.current < FOLLOW_PUSH_INTERVAL_MS) {
      return;
    }
    lastFollowPushAtRef.current = now;

    if (userGestureActiveRef.current) {
      return;
    }

    pushFollowCamera(head.coordinates, FOLLOW_PUSH_DURATION_MS, "linear");
  }, [follow, playing, progress, head, pushFollowCamera]);

  useEffect(() => {
    if (playing) {
      wasPlayingRef.current = true;
      return;
    }

    if (!wasPlayingRef.current) {
      return;
    }
    wasPlayingRef.current = false;

    if (progress < 1 && follow) {
      pushFollowCamera(head.coordinates, 220, "ease");
    }
  }, [playing, progress, head, follow, pushFollowCamera]);

  const handleRegionWillChange = useCallback((event: RegionEvent) => {
    const now = Date.now();

    if (cameraCommandPendingRef.current) {
      if (now <= cameraGuardExpiresAtRef.current) {
        cameraCommandPendingRef.current = false;
        return;
      }
      cameraCommandPendingRef.current = false;
    }

    if (event.nativeEvent.userInteraction) {
      userGestureActiveRef.current = true;
      gestureStartZoomRef.current = event.nativeEvent.zoom;
    }
  }, []);

  const handleRegionIsChanging = useCallback(
    (event: RegionEvent) => {
      if (!userGestureActiveRef.current) {
        return;
      }

      const viewState = event.nativeEvent;
      const startZoom = gestureStartZoomRef.current ?? viewState.zoom;
      const isPinchZoom = Math.abs(viewState.zoom - startZoom) > 0.08;

      if (!isPinchZoom && follow) {
        setFollow(false);
      }
    },
    [follow],
  );

  const handleRegionDidChange = useCallback(() => {
    userGestureActiveRef.current = false;
    gestureStartZoomRef.current = null;
  }, []);

  const handlePrimaryPress = useCallback(() => {
    if (playing) {
      togglePlay();
      return;
    }

    if (progress >= 1) {
      restart();
    } else {
      togglePlay();
    }

    setFollow(true);
    const target = progress >= 1 ? track.coordinates[0]! : head.coordinates;
    lastFollowPushAtRef.current =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    pushFollowCamera(target, 450, "ease");
  }, [playing, progress, togglePlay, restart, track, head, pushFollowCamera]);

  const handleResetPress = useCallback(() => {
    reset();
    setFollow(false);
    runCameraCommand(() => {
      cameraRef.current?.fitBounds(getTrackBounds(track.coordinates), {
        padding: { top: 96, right: 40, bottom: 240, left: 40 },
        duration: 400,
        easing: "ease",
      });
    });
  }, [reset, track, runCameraCommand]);

  const handleTrackSelect = (nextTrack: ReplayTrack) => {
    if (nextTrack.id === track.id) {
      return;
    }
    selectTrack(nextTrack.id);
    setFollow(false);
  };

  const handleFollowToggle = useCallback(() => {
    if (follow) {
      setFollow(false);
      return;
    }
    setFollow(true);
    lastFollowPushAtRef.current =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    pushFollowCamera(head.coordinates, 400, "ease");
  }, [follow, head, pushFollowCamera]);

  const statusText = playing
    ? "回放中"
    : progress >= 1
      ? "已播完 · 点播放重新开始"
      : progress > 0
        ? scrubbing
          ? "拖动进度"
          : "已暂停"
        : "就绪";

  return (
    <MapSafeAreaView>
      <View style={styles.screen}>
        <Map
          mapStyle={MAPLIBRE_DEMO_STYLE}
          onRegionWillChange={handleRegionWillChange}
          onRegionIsChanging={handleRegionIsChanging}
          onRegionDidChange={handleRegionDidChange}
        >
          <Camera
            ref={cameraRef}
            initialViewState={{ bounds: initialBounds }}
          />

          <GeoJSONSource
            key={`${track.id}-route`}
            id="replay-route-source"
            data={routeFeature}
          >
            <Layer
              id="replay-route-line"
              type="line"
              layout={{ "line-cap": "round", "line-join": "round" }}
              paint={{
                "line-color": "#8b98ad",
                "line-width": 4,
                "line-opacity": 0.55,
              }}
            />
          </GeoJSONSource>

          <GeoJSONSource
            key={`${track.id}-endpoints`}
            id="replay-endpoints-source"
            data={endpointsFeature}
          >
            <Layer
              id="replay-start-marker"
              type="circle"
              filter={["==", ["get", "role"], "start"]}
              afterId="replay-route-line"
              paint={{
                "circle-radius": 7,
                "circle-color": "#ffffff",
                "circle-stroke-width": 3,
                "circle-stroke-color": "#16a34a",
              }}
            />
            <Layer
              id="replay-end-marker"
              type="circle"
              filter={["==", ["get", "role"], "end"]}
              afterId="replay-start-marker"
              paint={{
                "circle-radius": 7,
                "circle-color": "#ffffff",
                "circle-stroke-width": 3,
                "circle-stroke-color": "#dc2626",
              }}
            />
          </GeoJSONSource>

          {progressFeature ? (
            <GeoJSONSource
              key={`${track.id}-progress`}
              id="replay-progress-source"
              data={progressFeature}
            >
              <Layer
                id="replay-progress-casing"
                type="line"
                afterId="replay-end-marker"
                layout={{ "line-cap": "round", "line-join": "round" }}
                paint={{
                  "line-color": "#ffffff",
                  "line-width": 9,
                  "line-opacity": 0.95,
                }}
              />
              <Layer
                id="replay-progress-line"
                type="line"
                afterId="replay-progress-casing"
                layout={{ "line-cap": "round", "line-join": "round" }}
                paint={{
                  "line-color": track.color,
                  "line-width": 5,
                }}
              />
            </GeoJSONSource>
          ) : null}

          <GeoJSONSource
            key={`${track.id}-head`}
            id="replay-head-source"
            data={headFeature}
          >
            <Layer
              id="replay-head-halo"
              type="circle"
              afterId="replay-progress-line"
              paint={{
                "circle-radius": 16,
                "circle-color": track.color,
                "circle-opacity": 0.22,
              }}
            />
            <Layer
              id="replay-head-ring"
              type="circle"
              afterId="replay-head-halo"
              paint={{
                "circle-radius": 9,
                "circle-color": "#ffffff",
              }}
            />
            <Layer
              id="replay-head-dot"
              type="circle"
              afterId="replay-head-ring"
              paint={{
                "circle-radius": 5.5,
                "circle-color": track.color,
              }}
            />
          </GeoJSONSource>
        </Map>

        <View style={styles.trackSwitcher} pointerEvents="box-none">
          {REPLAY_TRACKS.map((option) => {
            const active = option.id === track.id;
            return (
              <TouchableOpacity
                key={option.id}
                testID={`track-replay-track-${option.id}`}
                style={[
                  styles.trackChip,
                  active && {
                    backgroundColor: option.color,
                    borderColor: option.color,
                  },
                ]}
                onPress={() => handleTrackSelect(option)}
                activeOpacity={0.85}
              >
                <View
                  style={[
                    styles.trackChipDot,
                    { backgroundColor: active ? "#ffffff" : option.color },
                  ]}
                />
                <View style={styles.trackChipText}>
                  <Text
                    style={[
                      styles.trackChipName,
                      active && styles.trackChipNameActive,
                    ]}
                    numberOfLines={1}
                  >
                    {option.name}
                  </Text>
                  <Text
                    style={[
                      styles.trackChipDescription,
                      active && styles.trackChipDescriptionActive,
                    ]}
                    numberOfLines={1}
                  >
                    {option.description}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.controlPanel}>
          <View style={styles.timeRow}>
            <Text style={styles.timeText}>
              {formatClock(progress * track.durationMs)}
            </Text>
            <Text style={[styles.statusText, { color: track.color }]}>
              {statusText}
            </Text>
            <Text style={styles.timeText}>{formatClock(track.durationMs)}</Text>
          </View>

          <ProgressSlider
            value={progress}
            accentColor={track.color}
            onScrubStart={beginScrub}
            onChange={seek}
            onScrubEnd={endScrub}
          />

          <View style={styles.controlsRow}>
            <TouchableOpacity
              testID="track-replay-reset"
              style={styles.secondaryButton}
              onPress={handleResetPress}
              activeOpacity={0.7}
            >
              <Text style={styles.secondaryButtonText}>回到起点</Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="track-replay-play-pause"
              style={[styles.primaryButton, { backgroundColor: track.color }]}
              onPress={handlePrimaryPress}
              activeOpacity={0.85}
            >
              {playing ? (
                <PauseGlyph color="#ffffff" />
              ) : progress >= 1 ? (
                <Text style={styles.replayButtonText}>重播</Text>
              ) : (
                <PlayGlyph color="#ffffff" />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID="track-replay-follow"
              style={[
                styles.followButton,
                follow && {
                  backgroundColor: track.color,
                  borderColor: track.color,
                },
              ]}
              onPress={handleFollowToggle}
              activeOpacity={0.85}
            >
              <FollowGlyph active={follow} color={track.color} />
              <Text
                style={[
                  styles.followButtonText,
                  follow && styles.followButtonTextActive,
                ]}
              >
                {follow ? "跟随中" : "自由视角"}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.hintText}>
            拖动地图可自由查看别处，点「跟随中」让镜头回到圆点；双指缩放不会打断跟随
          </Text>
        </View>
      </View>
    </MapSafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#eef2f7",
  },
  trackSwitcher: {
    position: "absolute",
    top: 12,
    left: 12,
    right: 12,
    flexDirection: "row",
    gap: 8,
  },
  trackChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.96)",
    borderWidth: 1,
    borderColor: "#d7dde8",
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  trackChipDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  trackChipText: {
    flex: 1,
  },
  trackChipName: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0f172a",
  },
  trackChipNameActive: {
    color: "#ffffff",
  },
  trackChipDescription: {
    fontSize: 11,
    color: "#64748b",
    marginTop: 1,
  },
  trackChipDescriptionActive: {
    color: "rgba(255,255,255,0.85)",
  },
  controlPanel: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 12,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.98)",
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 8,
  },
  timeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  timeText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#475569",
    fontVariant: ["tabular-nums"],
  },
  statusText: {
    fontSize: 12,
    fontWeight: "700",
    flex: 1,
    textAlign: "center",
    paddingHorizontal: 8,
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 6,
  },
  secondaryButton: {
    minWidth: 84,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#334155",
  },
  primaryButton: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  replayButtonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "800",
  },
  playGlyph: {
    fontSize: 22,
    marginLeft: 3,
  },
  pauseGlyph: {
    flexDirection: "row",
    gap: 5,
  },
  pauseBar: {
    width: 5,
    height: 20,
    borderRadius: 2,
  },
  followButton: {
    minWidth: 96,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    backgroundColor: "#ffffff",
    gap: 6,
  },
  followButtonText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#334155",
  },
  followButtonTextActive: {
    color: "#ffffff",
  },
  followGlyphOuter: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  followGlyphInner: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  hintText: {
    marginTop: 8,
    fontSize: 11,
    lineHeight: 15,
    color: "#94a3b8",
    textAlign: "center",
  },
});
