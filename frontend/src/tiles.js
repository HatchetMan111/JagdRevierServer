import L from "leaflet";

import { getTile, putTile } from "./db";

const OFFLINE_TILE =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">' +
      '<rect width="256" height="256" fill="#e8e4d8"/>' +
      '<path d="M0 0h256v256H0z" fill="none" stroke="#d6d0bf" stroke-width="1"/>' +
      '<text x="128" y="132" text-anchor="middle" font-family="sans-serif" font-size="15" fill="#9a937f">offline</text>' +
      "</svg>"
  );

export function expandTileUrl(template, z, x, y) {
  let url = template
    .replace("{z}", String(z))
    .replace("{x}", String(x))
    .replace("{y}", String(y));
  if (url.includes("{s}")) {
    const subdomains = "abc";
    url = url.replace("{s}", subdomains[Math.abs(x + y) % subdomains.length]);
  }
  return url;
}

export function createCachedTileLayer(template, options = {}) {
  const CachedTileLayer = L.TileLayer.extend({
    createTile(coords, done) {
      const tile = document.createElement("img");
      tile.alt = "";
      tile.setAttribute("role", "presentation");
      tile.setAttribute("draggable", "false");
      const url = this.getTileUrl(coords);
      let objectUrl = null;
      let finished = false;
      const finish = (err) => {
        if (finished) return;
        finished = true;
        done(err, tile);
      };
      tile.onload = () => {
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
          objectUrl = null;
        }
        finish();
      };
      tile.onerror = () => {
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
          objectUrl = null;
        }
        finish(new Error("Kachel konnte nicht geladen werden"));
      };

      (async () => {
        const cached = await getTile(url);
        if (cached) {
          objectUrl = URL.createObjectURL(cached);
          tile.src = objectUrl;
          return;
        }
        if (navigator.onLine === false) {
          tile.src = OFFLINE_TILE;
          return;
        }
        try {
          const res = await fetch(url, { mode: "cors", credentials: "omit" });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const blob = await res.blob();
          await putTile(url, blob);
          objectUrl = URL.createObjectURL(blob);
          tile.src = objectUrl;
        } catch {
          if (navigator.onLine === false) {
            tile.src = OFFLINE_TILE;
          } else {
            // Falls der Tile-Server kein CORS erlaubt: direkt einbinden (ohne Cache).
            tile.src = url;
          }
        }
      })();

      return tile;
    },
  });
  return new CachedTileLayer(template, options);
}

function clampLat(lat) {
  return Math.max(-85.0511, Math.min(85.0511, lat));
}

export function lngToTileX(lng, z) {
  return Math.floor(((lng + 180) / 360) * 2 ** z);
}

export function latToTileY(lat, z) {
  const rad = (clampLat(lat) * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z
  );
}

export function buildTileList(template, bounds, minZoom, maxZoom) {
  const west = bounds.getWest();
  const east = bounds.getEast();
  const north = bounds.getNorth();
  const south = bounds.getSouth();
  const urls = [];
  for (let z = minZoom; z <= maxZoom; z += 1) {
    const xMin = lngToTileX(west, z);
    const xMax = lngToTileX(east, z);
    const yMin = latToTileY(north, z);
    const yMax = latToTileY(south, z);
    for (let x = xMin; x <= xMax; x += 1) {
      for (let y = yMin; y <= yMax; y += 1) {
        urls.push(expandTileUrl(template, z, x, y));
      }
    }
  }
  return urls;
}

export function countTiles(bounds, minZoom, maxZoom) {
  return buildTileList("https://example.invalid/{z}/{x}/{y}.png", bounds, minZoom, maxZoom).length;
}

export async function downloadTiles({
  template,
  bounds,
  minZoom,
  maxZoom,
  onProgress,
  shouldCancel,
  concurrency = 4,
}) {
  const urls = buildTileList(template, bounds, minZoom, maxZoom);
  const total = urls.length;
  if (total > 1500) {
    throw new Error(
      `Zu viele Kacheln (${total}). Bitte Zoombereich verkleinern oder Ausschnitt vergrößern (max. 1500).`
    );
  }
  let nextIndex = 0;
  let downloaded = 0;
  let skipped = 0;
  let failed = 0;
  let cancelled = false;
  const report = () => {
    if (onProgress) {
      onProgress({
        done: downloaded + skipped + failed,
        total,
        downloaded,
        skipped,
        failed,
        cancelled,
      });
    }
  };
  report();

  async function worker() {
    while (true) {
      if (shouldCancel && shouldCancel()) {
        cancelled = true;
        return;
      }
      const index = nextIndex;
      nextIndex += 1;
      if (index >= urls.length) return;
      const url = urls[index];
      try {
        const existing = await getTile(url);
        if (existing) {
          skipped += 1;
        } else {
          const res = await fetch(url, { mode: "cors", credentials: "omit" });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const blob = await res.blob();
          await putTile(url, blob);
          downloaded += 1;
        }
      } catch {
        failed += 1;
      }
      report();
    }
  }

  await Promise.all(
    Array.from({ length: Math.max(1, concurrency) }, () => worker())
  );
  report();
  return { total, downloaded, skipped, failed, cancelled };
}
