import type { LngLat, LngLatBounds } from "@maplibre/maplibre-react-native";

export interface ReplayTrack {
  id: string;
  name: string;
  description: string;
  color: string;
  coordinates: LngLat[];
  durationMs: number;
}

export const REPLAY_DURATION_MS = 90_000;

export const REPLAY_TRACKS: ReplayTrack[] = [
  {
    id: "riverside-greenway",
    name: "滨江绿道",
    description: "沿江蜿蜒 · 多弯道",
    color: "#2563eb",
    durationMs: REPLAY_DURATION_MS,
    coordinates: [
      [121.47, 31.228],
      [121.472, 31.2305],
      [121.471, 31.233],
      [121.4745, 31.2345],
      [121.477, 31.2335],
      [121.4795, 31.236],
      [121.478, 31.239],
      [121.481, 31.241],
      [121.4845, 31.24],
      [121.486, 31.243],
      [121.484, 31.246],
      [121.4875, 31.248],
      [121.491, 31.247],
      [121.493, 31.2505],
      [121.4915, 31.2535],
      [121.495, 31.2555],
      [121.4985, 31.254],
      [121.501, 31.257],
      [121.5, 31.2605],
      [121.504, 31.262],
      [121.5075, 31.2605],
      [121.509, 31.264],
      [121.507, 31.267],
      [121.5105, 31.269],
      [121.514, 31.268],
      [121.516, 31.2715],
      [121.5145, 31.2745],
      [121.518, 31.2765],
      [121.5215, 31.275],
      [121.524, 31.278],
      [121.523, 31.2815],
      [121.527, 31.2835],
      [121.5305, 31.282],
      [121.533, 31.2855],
      [121.532, 31.2885],
    ],
  },
  {
    id: "old-town-loop",
    name: "老城环线",
    description: "街巷直角弯 · 闭合环线",
    color: "#ea580c",
    durationMs: REPLAY_DURATION_MS,
    coordinates: [
      [121.44, 31.205],
      [121.44, 31.212],
      [121.446, 31.212],
      [121.446, 31.208],
      [121.452, 31.208],
      [121.452, 31.216],
      [121.448, 31.216],
      [121.448, 31.221],
      [121.456, 31.221],
      [121.456, 31.214],
      [121.462, 31.214],
      [121.462, 31.222],
      [121.468, 31.222],
      [121.468, 31.216],
      [121.474, 31.216],
      [121.474, 31.224],
      [121.468, 31.224],
      [121.468, 31.228],
      [121.46, 31.228],
      [121.46, 31.224],
      [121.454, 31.224],
      [121.454, 31.23],
      [121.446, 31.23],
      [121.446, 31.224],
      [121.44, 31.224],
      [121.44, 31.218],
      [121.436, 31.218],
      [121.436, 31.21],
      [121.44, 31.21],
      [121.44, 31.205],
    ],
  },
];

export function getTrackBounds(coordinates: readonly LngLat[]): LngLatBounds {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;

  for (const [longitude, latitude] of coordinates) {
    west = Math.min(west, longitude);
    east = Math.max(east, longitude);
    south = Math.min(south, latitude);
    north = Math.max(north, latitude);
  }

  const longitudePadding = Math.max((east - west) * 0.12, 0.004);
  const latitudePadding = Math.max((north - south) * 0.12, 0.004);

  return [
    west - longitudePadding,
    south - latitudePadding,
    east + longitudePadding,
    north + latitudePadding,
  ];
}

export function formatClock(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.round(milliseconds / 1_000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
