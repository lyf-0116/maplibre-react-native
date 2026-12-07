import {
  TrackPath,
  TrackReplayPlayer,
  type LngLat,
  type TrackPoint,
} from "@maplibre/maplibre-react-native";
import { useEffect, useRef, useState } from "react";

import type { ReplayTrack } from "./tracks";

export interface TrackReplayController {
  track: ReplayTrack;
  selectTrack: (trackId: string) => void;
  progress: number;
  playing: boolean;
  scrubbing: boolean;
  path: TrackPath;
  head: TrackPoint;
  traveledCoordinates: LngLat[];
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  restart: () => void;
  reset: () => void;
  beginScrub: () => void;
  seek: (progress: number) => void;
  endScrub: () => void;
}

/**
 * Drives a historical track replay from a single progress value.
 *
 * The frame loop is mounted once and cancelled on unmount; controls never
 * create additional loops. Both the travelled line and the moving dot are
 * derived from {@link TrackPath} at the same progress, so they can never
 * diverge. Selecting another track resets the same clock and progress, while
 * the screen keys the map overlays by track id so the previous track's features
 * are removed with their sources.
 */
export function useTrackReplay(
  tracks: readonly ReplayTrack[],
  initialTrackId: string,
  durationMs: number,
  onEnded?: () => void,
): TrackReplayController {
  const [trackId, setTrackId] = useState(initialTrackId);
  const track =
    tracks.find((candidate) => candidate.id === trackId) ?? tracks[0]!;

  // eslint-disable-next-line react-hooks/refs
  const player = useRef<TrackReplayPlayer>(
    new TrackReplayPlayer({ durationMs }),
  ).current;

  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);

  useEffect(() => {
    let frameId = 0;

    const frame = (nowMs: number) => {
      const reachedEnd = player.tick(nowMs);
      setProgress(player.progress);
      setPlaying(player.playing);
      setScrubbing(player.scrubbing);
      if (reachedEnd) {
        onEnded?.();
      }
      frameId = requestAnimationFrame(frame);
    };

    frameId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [player, onEnded]);

  function selectTrack(nextTrackId: string) {
    if (nextTrackId === trackId) {
      return;
    }
    player.reset();
    setTrackId(nextTrackId);
    setProgress(0);
    setPlaying(false);
    setScrubbing(false);
  }

  function play() {
    player.play();
    setProgress(player.progress);
    setPlaying(player.playing);
  }

  function pause() {
    player.pause();
    setPlaying(player.playing);
  }

  function togglePlay() {
    player.toggle();
    setProgress(player.progress);
    setPlaying(player.playing);
  }

  function restart() {
    player.restart();
    setProgress(player.progress);
    setPlaying(player.playing);
  }

  function reset() {
    player.reset();
    setProgress(0);
    setPlaying(false);
    setScrubbing(false);
  }

  function beginScrub() {
    player.beginScrub();
    setScrubbing(true);
  }

  function seek(nextProgress: number) {
    player.seek(nextProgress);
    setProgress(player.progress);
  }

  function endScrub() {
    player.endScrub();
    setScrubbing(false);
    setPlaying(player.playing);
  }

  const path = new TrackPath(track.coordinates);
  const head = path.getPointAtProgress(progress);
  const traveledCoordinates = path.getTraveledCoordinates(progress);

  return {
    track,
    selectTrack,
    progress,
    playing,
    scrubbing,
    path,
    head,
    traveledCoordinates,
    play,
    pause,
    togglePlay,
    restart,
    reset,
    beginScrub,
    seek,
    endScrub,
  };
}
