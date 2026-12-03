import type * as Leaflet from "leaflet";

// Free OpenStreetMap tiles. Their usage policy asks for this credit on the map.
export const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

// US Geological Survey maps: public domain, US only, drawn down to zoom 16
// and stretched (a bit blurry) past that.
const USGS = "https://basemap.nationalmap.gov/arcgis/rest/services";
const USGS_ATTRIBUTION = 'Tiles: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a>';
export const MAX_ZOOM = 19;

const BASE_LAYERS = {
  Map: { url: TILE_URL, attribution: TILE_ATTRIBUTION, maxNativeZoom: 19 },
  Topo: { url: `${USGS}/USGSTopo/MapServer/tile/{z}/{y}/{x}`, attribution: USGS_ATTRIBUTION, maxNativeZoom: 16 },
  Satellite: {
    url: `${USGS}/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}`,
    attribution: USGS_ATTRIBUTION,
    maxNativeZoom: 16,
  },
} as const;

type BaseLayerName = keyof typeof BASE_LAYERS;
const LAYER_KEY = "wp-map-layer";

/**
 * Adds the map, topo and satellite layers with a switcher in the corner.
 * The last one picked is remembered in this browser.
 */
export function addBaseLayers(L: typeof Leaflet, m: Leaflet.Map) {
  let chosen: BaseLayerName = "Map";
  try {
    const saved = localStorage.getItem(LAYER_KEY);
    if (saved && Object.hasOwn(BASE_LAYERS, saved)) chosen = saved as BaseLayerName;
  } catch {
    // No storage (private window and so on): start on the plain map.
  }

  const layers = {} as Record<BaseLayerName, Leaflet.TileLayer>;
  for (const name of Object.keys(BASE_LAYERS) as BaseLayerName[]) {
    const b = BASE_LAYERS[name];
    layers[name] = L.tileLayer(b.url, {
      attribution: b.attribution,
      maxNativeZoom: b.maxNativeZoom,
      maxZoom: MAX_ZOOM,
      // Fetched with CORS so the service worker (public/sw.js) can keep
      // tiles you've looked at for use without signal.
      crossOrigin: true,
    });
  }
  layers[chosen].addTo(m);
  L.control.layers(layers, undefined, { position: "topright" }).addTo(m);
  m.on("baselayerchange", (e: Leaflet.LayersControlEvent) => {
    try {
      localStorage.setItem(LAYER_KEY, e.name);
    } catch {
      // Not remembered; fine.
    }
  });
}

// Where an empty map starts: the US West Coast.
export const DEFAULT_CENTER: [number, number] = [41, -120];
export const DEFAULT_ZOOM = 5;
export const PIN_ZOOM = 13;

export type PinColor = "blaze" | "forest";

/** Leaflet touches window when imported, so load it only in the browser. */
export async function loadLeaflet(): Promise<typeof Leaflet> {
  const mod = await import("leaflet");
  return (mod as unknown as { default?: typeof Leaflet }).default ?? mod;
}

/**
 * A round pin drawn with CSS, so no marker image files are needed. The
 * styles are inline so the pin never depends on a stylesheet loading.
 */
export function pinIcon(L: typeof Leaflet, color: PinColor) {
  const style = [
    "display:block",
    "box-sizing:border-box",
    "width:22px",
    "height:22px",
    "border-radius:9999px",
    "border:3px solid #fff",
    "box-shadow:0 1px 4px rgb(0 0 0 / 0.45)",
    `background:var(--${color})`,
  ].join(";");
  return L.divIcon({
    className: "",
    html: `<span style="${style}"></span>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}
