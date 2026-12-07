export const MAP_MAX_ZOOM = 18;

export const MAP_TILE_URL =
  import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.de/{z}/{x}/{y}.png';

export const MAP_TILE_ATTRIBUTION =
  import.meta.env.VITE_TILE_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
