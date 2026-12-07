import type { LngLat } from "../../types/LngLat";
import {
  TrackPath,
  TrackReplayPlayer,
  clampTrackProgress,
  haversineDistanceMeters,
} from "../../utils/trackReplay";

const L_SHAPED_TRACK: LngLat[] = [
  [0, 0],
  [0, 1],
  [1, 1],
];

const WINDING_TRACK: LngLat[] = [
  [121.47, 31.23],
  [121.48, 31.24],
  [121.47, 31.25],
  [121.49, 31.26],
  [121.5, 31.25],
  [121.52, 31.26],
  [121.51, 31.27],
  [121.53, 31.28],
];

describe("haversineDistanceMeters", () => {
  it("measures one degree of latitude as roughly 111.2 km", () => {
    expect(haversineDistanceMeters([0, 0], [0, 1])).toBeCloseTo(111_195, -1);
  });

  it("returns zero for identical coordinates", () => {
    expect(haversineDistanceMeters([121.5, 31.2], [121.5, 31.2])).toBe(0);
  });
});

describe("clampTrackProgress", () => {
  it("clamps into [0, 1] and treats NaN as the start", () => {
    expect(clampTrackProgress(-0.4)).toBe(0);
    expect(clampTrackProgress(1.7)).toBe(1);
    expect(clampTrackProgress(0.42)).toBe(0.42);
    expect(clampTrackProgress(Number.NaN)).toBe(0);
  });
});

describe("TrackPath", () => {
  it("rejects tracks with fewer than two coordinates", () => {
    expect(() => new TrackPath([[121.5, 31.2]])).toThrow();
    expect(() => new TrackPath([])).toThrow();
  });

  it("reports the start and end at progress 0 and 1", () => {
    const path = new TrackPath(WINDING_TRACK);

    expect(path.getPointAtProgress(0).coordinates).toEqual(WINDING_TRACK[0]);
    expect(path.getPointAtProgress(1).coordinates).toEqual(
      WINDING_TRACK[WINDING_TRACK.length - 1],
    );
    expect(path.totalDistance).toBeGreaterThan(0);
  });

  it("samples by arc length instead of interpolating the start-end chord", () => {
    const path = new TrackPath(L_SHAPED_TRACK);
    const half = path.getPointAtProgress(0.5);

    expect(half.coordinates[0]).toBeCloseTo(0, 4);
    expect(half.coordinates[1]).toBeCloseTo(1, 3);
    expect(
      haversineDistanceMeters(half.coordinates, L_SHAPED_TRACK[1]!),
    ).toBeLessThan(2_000);

    const chordMidpoint: LngLat = [0.5, 0.5];
    expect(
      haversineDistanceMeters(half.coordinates, chordMidpoint),
    ).toBeGreaterThan(50_000);
  });

  it("keeps every sampled point on its reported segment", () => {
    const path = new TrackPath(WINDING_TRACK);

    for (const progress of [0, 0.01, 0.137, 0.25, 0.5, 0.618, 0.9, 0.999, 1]) {
      const point = path.getPointAtProgress(progress);
      const start = WINDING_TRACK[point.segmentIndex]!;
      const end = WINDING_TRACK[point.segmentIndex + 1]!;
      const expected: LngLat = [
        start[0] + (end[0] - start[0]) * point.segmentFraction,
        start[1] + (end[1] - start[1]) * point.segmentFraction,
      ];

      expect(point.coordinates[0]).toBeCloseTo(expected[0], 10);
      expect(point.coordinates[1]).toBeCloseTo(expected[1], 10);
      expect(point.distance).toBeCloseTo(progress * path.totalDistance, 6);
    }
  });

  it("builds a prefix that grows from the start and ends at the head", () => {
    const path = new TrackPath(WINDING_TRACK);

    for (const progress of [0, 0.05, 0.25, 0.5, 0.75, 0.99, 1]) {
      const head = path.getPointAtProgress(progress);
      const prefix = path.getTraveledCoordinates(progress);

      expect(prefix[0]).toEqual(WINDING_TRACK[0]);
      expect(prefix[prefix.length - 1]).toEqual(head.coordinates);

      const prefixLine = {
        type: "LineString" as const,
        coordinates: prefix,
      };
      expect(prefixLine.coordinates.length).toBeGreaterThanOrEqual(1);
    }
  });

  it("does not duplicate a vertex when progress lands exactly on a waypoint", () => {
    const path = new TrackPath(L_SHAPED_TRACK);
    const cornerDistance = path.cumulativeDistances[1]!;
    const cornerProgress = cornerDistance / path.totalDistance;
    const prefix = path.getTraveledCoordinates(cornerProgress);

    expect(prefix).toHaveLength(2);
    expect(prefix[1]![0]).toBeCloseTo(L_SHAPED_TRACK[1]![0]!, 10);
    expect(prefix[1]![1]).toBeCloseTo(L_SHAPED_TRACK[1]![1]!, 6);
    expect(prefix[prefix.length - 1]).toEqual(
      path.getPointAtProgress(cornerProgress).coordinates,
    );
  });

  it("returns a single start coordinate at progress zero", () => {
    const path = new TrackPath(WINDING_TRACK);
    expect(path.getTraveledCoordinates(0)).toEqual([WINDING_TRACK[0]]);
  });
});

describe("TrackReplayPlayer", () => {
  it("starts idle and advances progress from frame deltas", () => {
    const player = new TrackReplayPlayer({ durationMs: 1_000 });

    expect(player.status).toBe("idle");
    expect(player.progress).toBe(0);

    player.play();
    expect(player.status).toBe("playing");

    expect(player.tick(0)).toBe(false);
    expect(player.progress).toBe(0);

    expect(player.tick(100)).toBe(false);
    expect(player.progress).toBeCloseTo(0.1, 10);
  });

  it("pauses at the current progress and resumes from there", () => {
    const player = new TrackReplayPlayer({ durationMs: 1_000 });

    player.play();
    player.tick(0);
    player.tick(250);
    expect(player.progress).toBeCloseTo(0.25, 10);

    player.pause();
    expect(player.status).toBe("paused");
    const pausedProgress = player.progress;

    player.tick(1_000);
    expect(player.progress).toBe(pausedProgress);

    player.play();
    player.tick(2_000);
    player.tick(2_100);
    expect(player.progress).toBeCloseTo(0.35, 10);
  });

  it("stops automatically at the end and reports ended", () => {
    const player = new TrackReplayPlayer({ durationMs: 1_000 });

    player.play();
    let now = 0;
    let reachedEnd = false;
    for (let frame = 0; frame < 20 && !reachedEnd; frame += 1) {
      now += 100;
      reachedEnd = player.tick(now);
    }

    expect(reachedEnd).toBe(true);
    expect(player.progress).toBe(1);
    expect(player.playing).toBe(false);
    expect(player.status).toBe("ended");

    player.tick(now + 100);
    expect(player.progress).toBe(1);
  });

  it("restarts from the start when play is pressed after finishing", () => {
    const player = new TrackReplayPlayer({ durationMs: 1_000 });

    player.play();
    let now = 0;
    while (player.status !== "ended" && now < 5_000) {
      now += 100;
      player.tick(now);
    }
    expect(player.status).toBe("ended");

    player.play();
    expect(player.progress).toBe(0);
    expect(player.playing).toBe(true);

    player.tick(0);
    player.tick(250);
    expect(player.progress).toBeCloseTo(0.25, 10);
  });

  it("restart and reset return to the start with the right playback state", () => {
    const player = new TrackReplayPlayer({ durationMs: 1_000 });
    player.seek(0.8);

    player.restart();
    expect(player.progress).toBe(0);
    expect(player.playing).toBe(true);

    player.reset();
    expect(player.progress).toBe(0);
    expect(player.playing).toBe(false);
    expect(player.status).toBe("idle");
  });

  it("freezes the clock while scrubbing and resumes at the scrubbed position", () => {
    const player = new TrackReplayPlayer({ durationMs: 1_000 });

    player.play();
    player.tick(0);
    player.tick(250);
    player.tick(500);
    expect(player.progress).toBeCloseTo(0.5, 10);

    player.beginScrub();
    player.seek(0.2);
    expect(player.progress).toBe(0.2);

    player.tick(600);
    player.tick(900);
    expect(player.progress).toBe(0.2);
    expect(player.scrubbing).toBe(true);

    player.endScrub();
    player.tick(1_000);
    player.tick(1_100);
    expect(player.progress).toBeCloseTo(0.3, 10);
  });

  it("keeps scrubbing positions even when playback was paused", () => {
    const player = new TrackReplayPlayer({ durationMs: 1_000 });
    player.seek(0.4);
    player.beginScrub();
    player.seek(0.7);
    player.endScrub();
    expect(player.progress).toBe(0.7);
    expect(player.playing).toBe(false);
  });

  it("clamps frame deltas so background tabs cannot jump the progress", () => {
    const player = new TrackReplayPlayer({ durationMs: 1_000 });

    player.play();
    player.tick(0);
    player.tick(60_000);

    expect(player.progress).toBeCloseTo(0.25, 10);
  });

  it("toggles play and pause", () => {
    const player = new TrackReplayPlayer({ durationMs: 1_000 });

    player.toggle();
    expect(player.playing).toBe(true);

    player.toggle();
    expect(player.playing).toBe(false);
  });

  it("notifies subscribers on control changes", () => {
    const player = new TrackReplayPlayer({ durationMs: 1_000 });
    const listener = jest.fn();
    const unsubscribe = player.subscribe(listener);

    player.play();
    player.seek(0.5);
    player.pause();

    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
    player.play();
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("rejects non-positive durations", () => {
    expect(() => new TrackReplayPlayer({ durationMs: 0 })).toThrow();
    expect(() => new TrackReplayPlayer({ durationMs: -10 })).toThrow();
  });
});
