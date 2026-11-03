// A dotted map of Nigeria for "Where your buyers are": a simplified border, the dots inside
// it, and where a place sits on the map. No map service, no tiles: a few kilobytes.

/** Nigeria's border, simplified: [longitude, latitude], clockwise from the Benin border on the coast. */
export const OUTLINE: [number, number][] = [
  [2.70, 6.37], [2.72, 6.95], [2.78, 7.60], [2.73, 8.10], [2.77, 8.50], [2.95, 9.06], [3.10, 9.40], [3.37, 9.80],
  [3.57, 10.27], [3.75, 10.60], [3.62, 11.10], [3.65, 11.70], [3.95, 12.40], [4.15, 13.45], [4.85, 13.75], [5.55, 13.88],
  [6.40, 13.60], [6.90, 13.15], [7.80, 13.35], [8.55, 13.05], [9.30, 12.80], [10.05, 13.20], [10.80, 13.40], [11.85, 13.25],
  [12.60, 13.30], [13.25, 13.55], [13.65, 13.70], [14.10, 13.10], [14.60, 12.20], [14.65, 11.55], [14.20, 11.20], [13.75, 10.65],
  [13.30, 10.05], [13.20, 9.55], [12.85, 9.35], [12.40, 8.60], [12.05, 7.90], [11.75, 7.25], [11.20, 6.70], [10.60, 6.95],
  [10.15, 6.90], [9.75, 6.45], [9.25, 6.15], [8.85, 5.80], [8.60, 4.95], [8.30, 4.55], [7.60, 4.45], [7.15, 4.40],
  [6.60, 4.32], [6.10, 4.28], [5.70, 4.65], [5.35, 5.15], [5.10, 5.55], [4.75, 6.00], [4.30, 6.28], [3.85, 6.43],
  [3.40, 6.42],
];

const WEST = 2.6, EAST = 14.8, NORTH = 14.0, SOUTH = 4.1;
/** The map's width and height in its own units (100 wide). */
export const MAP_W = 100;
export const MAP_H = Math.round(((NORTH - SOUTH) / (EAST - WEST)) * 100 * 100) / 100;

/** A place on the map, in map units. */
export const project = (lat: number, lng: number) => ({ x: ((lng - WEST) / (EAST - WEST)) * MAP_W, y: ((NORTH - lat) / (NORTH - SOUTH)) * MAP_H });

/** Is this point inside Nigeria's outline? (Ray casting.) */
export function inside(lat: number, lng: number, poly = OUTLINE): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** The dots, as one SVG path ("M x y h0" each, drawn with round caps): a single element, however many dots. */
export function dotPath(step = 0.22): string {
  const parts: string[] = [];
  for (let lat = NORTH - step / 2; lat > SOUTH; lat -= step) {
    for (let lng = WEST + step / 2; lng < EAST; lng += step) {
      if (!inside(lat, lng)) continue;
      const p = project(lat, lng);
      parts.push(`M${p.x.toFixed(2)} ${p.y.toFixed(2)}h0`);
    }
  }
  return parts.join('');
}
