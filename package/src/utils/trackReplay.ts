import type { LngLat } from "../types/LngLat";

const DEG_TO_RAD = Math.PI / 180;
const DEFAULT_EARTH_RADIUS_METERS = 6_371_008.8;

/**
 * A position sampled along a track at a normalized progress.
 */
export interface TrackPoint {
  /** Geographic position `[longitude, latitude]`. */
  coordinates: LngLat;
  /** Normalized progress in the `[0, 1]` range used for sampling. */
  progress: number;
  /** Distance travelled from the track start, in meters. */
  distance: number;
  /** Index of the segment this point lies on. The segment runs from
   * `coordinates[segmentIndex]` to `coordinates[segmentIndex + 1]`. */
  segmentIndex: number;
  /** Fraction along the active segment in the `[0, 1]` range. */
  segmentFraction: number;
}

/**
 * Options for {@link TrackPath}.
 */
export interface TrackPathOptions {
  /**
   * Mean Earth radius used by the haversine distance calculation, in meters.
   *
   * @defaultValue `6371008.8`
   */
  earthRadiusMeters?: number;
}

/**
 * Clamps a progress value into the valid `[0, 1]` range. `NaN` is treated as
 * the start of the track.
 */
export function clampTrackProgress(progress: number): number {
  if (Number.isNaN(progress)) {
    return 0;
  }
  return Math.min(1, Math.max(0, progress));
}

/**
 * Great-circle distance between two `[longitude, latitude]` positions in
 * meters, using the haversine formula.
 */
export function haversineDistanceMeters(
  start: LngLat,
  end: LngLat,
  earthRadiusMeters: number = DEFAULT_EARTH_RADIUS_METERS,
): number {
  const startLongitude = start[0];
  const startLatitude = start[1];
  const endLongitude = end[0];
  const endLatitude = end[1];

  const deltaLatitude = (endLatitude - startLatitude) * DEG_TO_RAD;
  const deltaLongitude = (endLongitude - startLongitude) * DEG_TO_RAD;
  const halfDeltaLatitude = Math.sin(deltaLatitude / 2);
  const halfDeltaLongitude = Math.sin(deltaLongitude / 2);
  const latitudeFactor =
    Math.cos(startLatitude * DEG_TO_RAD) * Math.cos(endLatitude * DEG_TO_RAD);
  const haversine =
    halfDeltaLatitude * halfDeltaLatitude +
    latitudeFactor * halfDeltaLongitude * halfDeltaLongitude;

  return 2 * earthRadiusMeters * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

/**
 * A track polyline parameterized by arc length.
 *
 * Sampling by travelled distance (instead of interpolating longitude and
 * latitude independently) keeps the moving point on the drawn line, including
 * through sharp turns, and makes the head of the progress line and the moving
 * dot resolve to the exact same coordinate.
 */
export class TrackPath {
  readonly coordinates: readonly LngLat[];
  readonly segmentLengths: readonly number[];
  readonly cumulativeDistances: readonly number[];
  readonly totalDistance: number;

  constructor(coordinates: readonly LngLat[], options: TrackPathOptions = {}) {
    if (coordinates.length < 2) {
      throw new Error("TrackPath requires at least two coordinates");
    }

    const earthRadiusMeters =
      options.earthRadiusMeters ?? DEFAULT_EARTH_RADIUS_METERS;
    const segmentLengths: number[] = [];
    const cumulativeDistances: number[] = [0];
    let totalDistance = 0;

    for (let index = 1; index < coordinates.length; index += 1) {
      const previous = coordinates[index - 1];
      const current = coordinates[index];
      if (!previous || !current) {
        throw new Error("TrackPath coordinates must not contain empty entries");
      }

      const segmentLength = haversineDistanceMeters(
        previous,
        current,
        earthRadiusMeters,
      );
      segmentLengths.push(segmentLength);
      totalDistance += segmentLength;
      cumulativeDistances.push(totalDistance);
    }

    if (totalDistance <= 0) {
      throw new Error("TrackPath coordinates must contain distinct points");
    }

    this.coordinates = coordinates;
    this.segmentLengths = segmentLengths;
    this.cumulativeDistances = cumulativeDistances;
    this.totalDistance = totalDistance;
  }

  /**
   * Samples the track at `progress` ( `0` = start, `1` = end). The returned
   * coordinate lies on the polyline, interpolated along the active segment by
   * distance.
   */
  getPointAtProgress(progressInput: number): TrackPoint {
    const progress = clampTrackProgress(progressInput);
    const targetDistance = progress * this.totalDistance;
    const cumulative = this.cumulativeDistances;

    let low = 0;
    let high = cumulative.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((cumulative[middle] ?? 0) <= targetDistance) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }

    let segmentIndex = low;
    let segmentFraction = 0;

    if (segmentIndex >= this.coordinates.length - 1) {
      segmentIndex = this.coordinates.length - 2;
      segmentFraction = 1;
    } else {
      const segmentStartDistance = cumulative[segmentIndex] ?? 0;
      const segmentLength = this.segmentLengths[segmentIndex] ?? 0;
      segmentFraction =
        segmentLength > 0
          ? clampTrackProgress(
              (targetDistance - segmentStartDistance) / segmentLength,
            )
          : 0;
    }

    const startCoordinate = this.coordinates[segmentIndex];
    const endCoordinate = this.coordinates[segmentIndex + 1];
    if (!startCoordinate || !endCoordinate) {
      throw new Error("TrackPath segment coordinates are missing");
    }

    const coordinates: LngLat = [
      startCoordinate[0] +
        (endCoordinate[0] - startCoordinate[0]) * segmentFraction,
      startCoordinate[1] +
        (endCoordinate[1] - startCoordinate[1]) * segmentFraction,
    ];

    return {
      coordinates,
      progress,
      distance: targetDistance,
      segmentIndex,
      segmentFraction,
    };
  }

  /**
   * Returns the travelled prefix as ordered coordinates: every fully traversed
   * vertex followed by the interpolated head. The final coordinate is identical
   * to `getPointAtProgress(progress).coordinates` , so the progress line endpoint
   * and the moving dot always coincide.
   *
   * At progress `0` the prefix contains only the start coordinate; callers should
   * render a line only when the result has at least two coordinates.
   */
  getTraveledCoordinates(progressInput: number): LngLat[] {
    const head = this.getPointAtProgress(progressInput);
    const prefix = this.coordinates
      .slice(0, head.segmentIndex + 1)
      .map((coordinate) => [coordinate[0], coordinate[1]] as LngLat);

    if (head.segmentFraction > 0) {
      prefix.push([head.coordinates[0], head.coordinates[1]]);
    }

    return prefix;
  }
}

/**
 * Playback status derived from the player state.
 */
export type TrackReplayStatus = "idle" | "playing" | "paused" | "ended";

/**
 * Options for {@link TrackReplayPlayer}.
 */
export interface TrackReplayPlayerOptions {
  /**
   * Total time needed to replay the whole track at normal speed, in milliseconds.
   */
  durationMs: number;
}

type TrackReplayListener = () => void;

/**
 * Framework-agnostic replay clock with a single source of truth for progress.
 *
 * There is exactly one mutable progress value; rendering derives both the
 * progress line and the dot from it. The clock is advanced by calling
 * {@link TrackReplayPlayer.tick} from a single animation frame loop. Controls never start
 * their own timers or animations, which prevents overlapping playback loops
 * after fast scrubbing or repeated play/pause taps.
 */
export class TrackReplayPlayer {
  readonly durationMs: number;

  private _progress = 0;
  private _playing = false;
  private _scrubbing = false;
  private lastTickAt: number | null = null;
  private readonly listeners = new Set<TrackReplayListener>();

  constructor(options: TrackReplayPlayerOptions) {
    if (!Number.isFinite(options.durationMs) || options.durationMs <= 0) {
      throw new Error("TrackReplayPlayer durationMs must be a positive number");
    }
    this.durationMs = options.durationMs;
  }

  get progress(): number {
    return this._progress;
  }

  get playing(): boolean {
    return this._playing;
  }

  get scrubbing(): boolean {
    return this._scrubbing;
  }

  get status(): TrackReplayStatus {
    if (this._playing) {
      return "playing";
    }
    if (this._progress >= 1) {
      return "ended";
    }
    if (this._progress > 0) {
      return "paused";
    }
    return "idle";
  }

  /**
   * Subscribes to control-state changes (play/pause/seek/reset). The frame loop
   * polls progress directly, so listeners are optional for rendering.
   */
  subscribe(listener: TrackReplayListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitChange(): void {
    this.listeners.forEach((listener) => listener());
  }

  /**
   * Starts (or resumes) playback from the current progress. When the replay
   * already reached the end, pressing play starts a fresh run from the start.
   */
  play(): void {
    if (this._progress >= 1) {
      this._progress = 0;
    }
    this._playing = true;
    this.lastTickAt = null;
    this.emitChange();
  }

  /**
   * Pauses at the current progress. Resuming keeps the exact position instead of
   * restarting.
   */
  pause(): void {
    this._playing = false;
    this.lastTickAt = null;
    this.emitChange();
  }

  /**
   * Toggles between playing and paused.
   */
  toggle(): void {
    if (this._playing) {
      this.pause();
    } else {
      this.play();
    }
  }

  /**
   * Restarts the replay from the start and keeps playing.
   */
  restart(): void {
    this._progress = 0;
    this._playing = true;
    this._scrubbing = false;
    this.lastTickAt = null;
    this.emitChange();
  }

  /**
   * Returns to the start and stops playback.
   */
  reset(): void {
    this._progress = 0;
    this._playing = false;
    this._scrubbing = false;
    this.lastTickAt = null;
    this.emitChange();
  }

  /**
   * Freezes clock advancement while the user drags the progress slider. The
   * current progress still follows {@link seek}.
   */
  beginScrub(): void {
    this._scrubbing = true;
    this.lastTickAt = null;
    this.emitChange();
  }

  /**
   * Sets the progress directly, used by slider dragging and tapping. The clock
   * reference is re-based so the next frame does not apply a large delta.
   */
  seek(progress: number): void {
    this._progress = clampTrackProgress(progress);
    this.lastTickAt = null;
    this.emitChange();
  }

  /**
   * Ends a scrub gesture; playback resumes from the scrubbed position when it was
   * running before the drag.
   */
  endScrub(): void {
    this._scrubbing = false;
    this.lastTickAt = null;
    this.emitChange();
  }

  /**
 * Advances the clock by the elapsed time since the previous frame.
 *
 * @param nowMs - Monotonic frame timestamp (for example
`requestAnimationFrame`'s timestamp).
 * @returns `true` when playback reached the end on this tick and stopped.
 */
  tick(nowMs: number): boolean {
    if (!this._playing || this._scrubbing) {
      this.lastTickAt = nowMs;
      return false;
    }

    if (this.lastTickAt === null) {
      this.lastTickAt = nowMs;
      return false;
    }

    const deltaMs = Math.min(Math.max(nowMs - this.lastTickAt, 0), 250);
    this.lastTickAt = nowMs;

    if (deltaMs === 0) {
      return false;
    }

    this._progress = clampTrackProgress(
      this._progress + deltaMs / this.durationMs,
    );

    if (this._progress >= 1) {
      this._progress = 1;
      this._playing = false;
      this.lastTickAt = null;
      this.emitChange();
      return true;
    }

    return false;
  }
}
