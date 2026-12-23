import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";

import { useApp } from "../store";
import {
  MARKER_TYPES,
  TILE_LAYERS,
  bearingDegrees,
  compassLabel,
  formatDateTime,
  formatDistance,
  formatTemperature,
  formatWind,
  getMarkerType,
  getSpecies,
  haversineMeters,
  saveLastMeasurement,
  weatherInfo,
  windArrowRotation,
} from "../constants";
import { clearTiles, tileStats } from "../db";
import { countTiles, createCachedTileLayer, downloadTiles } from "../tiles";
import { KillFormModal, MarkerFormModal, SightingFormModal } from "./forms";
import { ConfirmDialog } from "./ui";

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function readLayerPrefs() {
  try {
    const raw = localStorage.getItem("rc_layers");
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        markers: parsed.markers !== false,
        sightings: Boolean(parsed.sightings),
        kills: Boolean(parsed.kills),
        tracks: parsed.tracks !== false,
      };
    }
  } catch {
    /* ignore */
  }
  return { markers: true, sightings: false, kills: false, tracks: true };
}

export default function MapView() {
  const { revier, items, updateRevier, upsertItem, deleteItem, user, weather, toast } = useApp();
  const [mapReady, setMapReady] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [addMode, setAddMode] = useState(null);
  const [addForm, setAddForm] = useState(null);
  const [editItem, setEditItem] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [fabOpen, setFabOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [layers, setLayers] = useState(readLayerPrefs);
  const [drawing, setDrawing] = useState({ active: false, points: [] });
  const [measure, setMeasure] = useState({ active: false, points: [] });
  const [recording, setRecording] = useState({ active: false, startedAt: null, points: [] });
  const [viewBounds, setViewBounds] = useState(null);
  const [stats, setStats] = useState({ count: 0, bytes: 0 });
  const [minZoom, setMinZoom] = useState(12);
  const [maxZoom, setMaxZoom] = useState(15);
  const [download, setDownload] = useState(null);

  const mapElRef = useRef(null);
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const boundaryLayerRef = useRef(null);
  const drawLayerRef = useRef(null);
  const measureLayerRef = useRef(null);
  const tracksLayerRef = useRef(null);
  const markersLayerRef = useRef(null);
  const sightingsLayerRef = useRef(null);
  const killsLayerRef = useRef(null);
  const locateLayerRef = useRef(null);
  const clickRef = useRef(null);
  const revierRef = useRef(revier);
  const addModeRef = useRef(addMode);
  const drawingRef = useRef(drawing);
  const measureRef = useRef(measure);
  const recordingRef = useRef(recording);
  const recordWatchRef = useRef(null);
  const cancelDownloadRef = useRef(false);

  revierRef.current = revier;
  addModeRef.current = addMode;
  drawingRef.current = drawing;
  measureRef.current = measure;
  recordingRef.current = recording;

  clickRef.current = (latlng) => {
    const rounded = {
      lat: Number(latlng.lat.toFixed(6)),
      lng: Number(latlng.lng.toFixed(6)),
    };
    if (measureRef.current.active) {
      setMeasure((prev) => ({
        ...prev,
        points: [...prev.points, [rounded.lat, rounded.lng]],
      }));
      return;
    }
    if (drawingRef.current.active) {
      setDrawing((prev) => ({
        ...prev,
        points: [...prev.points, [rounded.lat, rounded.lng]],
      }));
      return;
    }
    if (addModeRef.current) {
      setAddForm({ mode: addModeRef.current, coords: rounded });
      setAddMode(null);
      return;
    }
    setSelectedId(null);
  };

  // Leaflet-Karte initialisieren.
  useEffect(() => {
    if (!mapElRef.current || mapRef.current || !revierRef.current) return undefined;
    const rev = revierRef.current;
    const map = L.map(mapElRef.current, {
      center: [rev.center_lat, rev.center_lng],
      zoom: rev.zoom || 12,
      minZoom: 3,
      maxZoom: 18,
      zoomControl: true,
      attributionControl: false,
    });
    L.control.attribution({ position: "bottomleft", prefix: false }).addTo(map);
    L.control.scale({ imperial: false, position: "bottomright" }).addTo(map);
    map.on("click", (event) => clickRef.current?.(event.latlng));
    const onMoveEnd = () => setViewBounds(map.getBounds());
    map.on("moveend", onMoveEnd);
    map.on("zoomend", onMoveEnd);
    markersLayerRef.current = L.layerGroup().addTo(map);
    sightingsLayerRef.current = L.layerGroup().addTo(map);
    killsLayerRef.current = L.layerGroup().addTo(map);
    drawLayerRef.current = L.layerGroup().addTo(map);
    measureLayerRef.current = L.layerGroup().addTo(map);
    tracksLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    setViewBounds(map.getBounds());
    setMapReady(true);
    const timer = setTimeout(() => map.invalidateSize(), 120);
    let observer = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(mapElRef.current);
    }
    return () => {
      clearTimeout(timer);
      if (observer) observer.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      boundaryLayerRef.current = null;
      drawLayerRef.current = null;
      measureLayerRef.current = null;
      tracksLayerRef.current = null;
      markersLayerRef.current = null;
      sightingsLayerRef.current = null;
      killsLayerRef.current = null;
      locateLayerRef.current = null;
      setMapReady(false);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (recordWatchRef.current != null && navigator.geolocation) {
        navigator.geolocation.clearWatch(recordWatchRef.current);
        recordWatchRef.current = null;
      }
    };
  }, []);

  // Kartenhintergrund.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !revier) return;
    const def = TILE_LAYERS[revier.tile_layer] || TILE_LAYERS.osm;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }
    const layer = createCachedTileLayer(def.url, {
      attribution: def.attribution,
      minZoom: 3,
      maxZoom: 18,
      maxNativeZoom: def.maxZoom,
    });
    layer.addTo(map);
    if (layer.bringToBack) layer.bringToBack();
    tileLayerRef.current = layer;
  }, [revier?.tile_layer, mapReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const visibleItems = useMemo(
    () => Object.values(items).filter((item) => !item.deleted),
    [items]
  );
  const markers = useMemo(
    () => visibleItems.filter((item) => item.kind === "marker"),
    [visibleItems]
  );
  const sightings = useMemo(
    () => visibleItems.filter((item) => item.kind === "sighting"),
    [visibleItems]
  );
  const kills = useMemo(
    () => visibleItems.filter((item) => item.kind === "kill"),
    [visibleItems]
  );
  const tracks = useMemo(
    () => visibleItems.filter((item) => item.kind === "track"),
    [visibleItems]
  );
  const recordInfo = useMemo(() => {
    const pts = recording.points || [];
    let total = 0;
    for (let i = 1; i < pts.length; i += 1) {
      total += haversineMeters(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    }
    return { total };
  }, [recording.points]);
  const selectedItem = selectedId ? visibleItems.find((item) => item.id === selectedId) : null;

  // Reviergrenze.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (boundaryLayerRef.current) {
      map.removeLayer(boundaryLayerRef.current);
      boundaryLayerRef.current = null;
    }
    const boundary = revier?.boundary || [];
    if (!drawing.active && boundary.length >= 3) {
      const polygon = L.polygon(
        boundary.map(([lat, lng]) => [lat, lng]),
        {
          color: "#d3923b",
          weight: 2.5,
          dashArray: "8 6",
          fillColor: "#d3923b",
          fillOpacity: 0.08,
          interactive: false,
        }
      );
      polygon.addTo(map);
      boundaryLayerRef.current = polygon;
    }
  }, [revier?.boundary, drawing.active, mapReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // Zeichnen-Ebene.
  useEffect(() => {
    const group = drawLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!drawing.active) return;
    const pts = drawing.points.map(([lat, lng]) => [lat, lng]);
    if (pts.length) {
      L.polyline(pts, { color: "#173d2b", weight: 4, opacity: 0.85 }).addTo(group);
      pts.forEach((point, index) => {
        L.circleMarker(point, {
          radius: 6,
          color: "#173d2b",
          weight: 2,
          fillColor: index === 0 ? "#d3923b" : "#f4eedf",
          fillOpacity: 1,
        }).addTo(group);
      });
    }
  }, [drawing]);

  // Entfernungsmesser: Gesamtstrecke, Peilung, letzte Messung merken.
  const measureInfo = useMemo(() => {
    const pts = measure.points || [];
    let total = 0;
    for (let i = 1; i < pts.length; i += 1) {
      total += haversineMeters(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    }
    const bearing =
      pts.length >= 2
        ? bearingDegrees(pts[0][0], pts[0][1], pts[pts.length - 1][0], pts[pts.length - 1][1])
        : null;
    return { total, bearing };
  }, [measure.points]);

  useEffect(() => {
    if (measure.active && measure.points.length >= 2 && measureInfo.total > 0) {
      saveLastMeasurement(measureInfo.total);
    }
  }, [measure.active, measure.points.length, measureInfo.total]);

  // Messlinie zeichnen.
  useEffect(() => {
    const group = measureLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!measure.points.length) return;
    const pts = measure.points.map(([lat, lng]) => [lat, lng]);
    if (pts.length > 1) {
      L.polyline(pts, { color: "#3c6e91", weight: 4, opacity: 0.9 }).addTo(group);
    }
    pts.forEach((point, index) => {
      L.circleMarker(point, {
        radius: 6,
        color: "#3c6e91",
        weight: 2,
        fillColor: index === 0 ? "#d3923b" : "#ffffff",
        fillOpacity: 1,
      }).addTo(group);
    });
  }, [measure.points, mapReady]);

  // Pirsch-Tracks + laufende Aufzeichnung zeichnen.
  useEffect(() => {
    const group = tracksLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (layers.tracks) {
      tracks.forEach((item) => {
        const pts = (item.data?.points || [])
          .filter((pt) => Array.isArray(pt) && pt.length >= 2)
          .map(([lat, lng]) => [lat, lng]);
        if (pts.length < 2) return;
        const line = L.polyline(pts, { color: "#7b5b3a", weight: 3.5, opacity: 0.85 }).addTo(group);
        line.on("click", () => {
          setSelectedId(item.id);
          setFabOpen(false);
        });
        L.circleMarker(pts[0], { radius: 5, color: "#7b5b3a", weight: 2, fillColor: "#d3923b", fillOpacity: 1 })
          .addTo(group);
        L.circleMarker(pts[pts.length - 1], { radius: 5, color: "#7b5b3a", weight: 2, fillColor: "#ffffff", fillOpacity: 1 })
          .addTo(group);
      });
    }
    const live = (recording.points || [])
      .filter((pt) => Array.isArray(pt) && pt.length >= 2)
      .map(([lat, lng]) => [lat, lng]);
    if (live.length >= 2) {
      L.polyline(live, { color: "#d3923b", weight: 4, opacity: 0.95, dashArray: "7 6" }).addTo(group);
    }
    if (live.length >= 1) {
      L.circleMarker(live[live.length - 1], {
        radius: 6,
        color: "#d3923b",
        weight: 2,
        fillColor: "#173d2b",
        fillOpacity: 1,
      }).addTo(group);
    }
  }, [tracks, layers.tracks, recording.points, mapReady]);

  // Marker / Sichtungen / Strecke zeichnen.
  useEffect(() => {
    const group = markersLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!layers.markers || drawing.active) return;
    markers.forEach((item) => {
      const data = item.data || {};
      const lat = Number(data.lat);
      const lng = Number(data.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const def = getMarkerType(data.type);
      const selected = item.id === selectedId;
      const icon = L.divIcon({
        className: `rc-marker-wrap${selected ? " is-selected" : ""}`,
        html: `<span class="rc-marker" style="--pin:${def.color}">${def.emoji}</span>`,
        iconSize: [38, 38],
        iconAnchor: [19, 19],
      });
      const marker = L.marker([lat, lng], {
        icon,
        keyboard: true,
        title: `${def.label}: ${data.name || "ohne Namen"}`,
        alt: `${def.label}: ${data.name || "ohne Namen"}`,
        bubblingMouseEvents: false,
      });
      marker.on("click", () => {
        setSelectedId(item.id);
        setFabOpen(false);
      });
      marker.addTo(group);
    });
  }, [markers, layers.markers, selectedId, drawing.active]);

  useEffect(() => {
    const group = sightingsLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!layers.sightings || drawing.active) return;
    sightings.forEach((item) => {
      const data = item.data || {};
      const lat = Number(data.lat);
      const lng = Number(data.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const sp = getSpecies(data.species);
      const selected = item.id === selectedId;
      const icon = L.divIcon({
        className: `rc-marker-wrap rc-marker-wrap--small${selected ? " is-selected" : ""}`,
        html: `<span class="rc-marker rc-marker--sighting">${sp.emoji}</span>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      const marker = L.marker([lat, lng], {
        icon,
        keyboard: true,
        title: `Beobachtung: ${sp.label} (${data.count || 1})`,
        bubblingMouseEvents: false,
      });
      marker.on("click", () => {
        setSelectedId(item.id);
        setFabOpen(false);
      });
      marker.addTo(group);
    });
  }, [sightings, layers.sightings, selectedId, drawing.active]);

  useEffect(() => {
    const group = killsLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!layers.kills || drawing.active) return;
    kills.forEach((item) => {
      const data = item.data || {};
      const lat = Number(data.lat);
      const lng = Number(data.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const sp = getSpecies(data.species);
      const selected = item.id === selectedId;
      const icon = L.divIcon({
        className: `rc-marker-wrap rc-marker-wrap--small${selected ? " is-selected" : ""}`,
        html: `<span class="rc-marker rc-marker--kill">${sp.emoji}</span>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });
      const marker = L.marker([lat, lng], {
        icon,
        keyboard: true,
        title: `Strecke: ${sp.label}`,
        bubblingMouseEvents: false,
      });
      marker.on("click", () => {
        setSelectedId(item.id);
        setFabOpen(false);
      });
      marker.addTo(group);
    });
  }, [kills, layers.kills, selectedId, drawing.active]);

  useEffect(() => {
    try {
      localStorage.setItem("rc_layers", JSON.stringify(layers));
    } catch {
      /* ignore */
    }
  }, [layers]);

  const refreshTileStats = useCallback(async () => {
    const next = await tileStats();
    setStats(next);
  }, []);

  useEffect(() => {
    if (panelOpen) refreshTileStats();
  }, [panelOpen, refreshTileStats]);

  const startAdd = (mode) => {
    setAddMode(mode);
    setFabOpen(false);
    setPanelOpen(false);
    setSelectedId(null);
  };

  const startDrawing = () => {
    setDrawing({
      active: true,
      points: (revier?.boundary || []).map(([lat, lng]) => [lat, lng]),
    });
    setPanelOpen(false);
    setSelectedId(null);
    setFabOpen(false);
  };

  const finishDrawing = () => {
    if (drawing.points.length < 3) {
      toast("Mindestens 3 Punkte für eine Reviergrenze setzen.", "error");
      return;
    }
    updateRevier({ boundary: drawing.points });
    setDrawing({ active: false, points: [] });
    toast("Reviergrenze gespeichert.", "success");
  };

  const cancelDrawing = () => {
    setDrawing({ active: false, points: [] });
  };

  const locateMe = () => {
    const map = mapRef.current;
    if (!map) return;
    if (!("geolocation" in navigator)) {
      toast("Standortbestimmung wird von diesem Browser nicht unterstützt.", "error");
      return;
    }
    if (!window.isSecureContext) {
      toast("Standortbestimmung braucht HTTPS (oder localhost).", "error");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        map.setView([latitude, longitude], 15);
        if (locateLayerRef.current) map.removeLayer(locateLayerRef.current);
        const group = L.layerGroup().addTo(map);
        if (accuracy && accuracy > 5) {
          L.circle([latitude, longitude], {
            radius: accuracy,
            color: "#3c6e91",
            weight: 1,
            fillOpacity: 0.08,
            interactive: false,
          }).addTo(group);
        }
        L.circleMarker([latitude, longitude], {
          radius: 7,
          color: "#ffffff",
          weight: 3,
          fillColor: "#3c6e91",
          fillOpacity: 1,
          interactive: false,
        }).addTo(group);
        locateLayerRef.current = group;
        toast(`Standort: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`, "success");
      },
      (error) => {
        toast(
          error.code === 1
            ? "Standortfreigabe wurde verweigert."
            : "Standort konnte nicht ermittelt werden.",
          "error"
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  const goToCenter = () => {
    const map = mapRef.current;
    if (!map || !revier) return;
    map.setView([revier.center_lat, revier.center_lng], revier.zoom || 12);
  };

  const startDownload = async () => {
    if (!viewBounds || !revier) return;
    const def = TILE_LAYERS[revier.tile_layer] || TILE_LAYERS.osm;
    const low = Math.min(minZoom, maxZoom);
    const high = Math.max(minZoom, maxZoom);
    cancelDownloadRef.current = false;
    setDownload({ running: true, done: 0, total: 0, downloaded: 0, skipped: 0, failed: 0 });
    try {
      const result = await downloadTiles({
        template: def.url,
        bounds: viewBounds,
        minZoom: low,
        maxZoom: high,
        onProgress: (progress) => setDownload({ ...progress, running: true }),
        shouldCancel: () => cancelDownloadRef.current,
      });
      setDownload({ ...result, done: result.total, running: false });
      await refreshTileStats();
      if (result.cancelled) {
        toast(
          `Download abgebrochen: ${result.downloaded} neu, ${result.skipped} vorhanden.`,
          "info"
        );
      } else if (result.failed) {
        toast(
          `${result.downloaded} Kacheln geladen, ${result.skipped} vorhanden, ${result.failed} fehlgeschlagen.`,
          "error"
        );
      } else {
        toast(
          `Offline-Karte gespeichert: ${result.downloaded} neu, ${result.skipped} bereits vorhanden.`,
          "success"
        );
      }
    } catch (err) {
      setDownload(null);
      toast(err.message || "Karten-Download fehlgeschlagen.", "error");
    }
  };

  const estimatedTiles = useMemo(() => {
    if (!viewBounds) return null;
    try {
      return countTiles(viewBounds, Math.min(minZoom, maxZoom), Math.max(minZoom, maxZoom));
    } catch {
      return null;
    }
  }, [viewBounds, minZoom, maxZoom]);

  const renderDetail = (item) => {
    const data = item.data || {};
    if (item.kind === "marker") {
      const def = getMarkerType(data.type);
      return (
        <>
          <div className="map-detail-head">
            <span className="detail-emoji" style={{ background: def.color }}>
              {def.emoji}
            </span>
            <div>
              <h3>{data.name || def.label}</h3>
              <p>{def.label}</p>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label="Detailansicht schließen"
              onClick={() => setSelectedId(null)}
            >
              ✕
            </button>
          </div>
          {data.note ? <p className="map-detail-note">{data.note}</p> : null}
          <p className="map-detail-coords">
            {Number(data.lat).toFixed(5)}° N, {Number(data.lng).toFixed(5)}° O
          </p>
        </>
      );
    }
    if (item.kind === "track") {
      const pts = data.points || [];
      return (
        <>
          <div className="map-detail-head">
            <span className="detail-emoji" style={{ background: "#7b5b3a" }}>
              🥾
            </span>
            <div>
              <h3>{data.name || "Pirsch-Track"}</h3>
              <p>Pirsch-Track · {formatDistance(data.distance_m || 0)}</p>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label="Detailansicht schließen"
              onClick={() => setSelectedId(null)}
            >
              ✕
            </button>
          </div>
          <p className="map-detail-time">{formatDateTime(data.started_at)}</p>
          <p className="map-detail-coords">
            {pts.length} Punkte{data.duration_min ? ` · ${data.duration_min} Min.` : ""}
          </p>
        </>
      );
    }
    const sp = getSpecies(data.species);
    const when = item.kind === "kill" ? data.hunted_at : data.observed_at;
    return (
      <>
        <div className="map-detail-head">
          <span className="detail-emoji detail-emoji--species">{sp.emoji}</span>
          <div>
            <h3>{sp.label}</h3>
            <p>
              {item.kind === "kill"
                ? `Strecke · ${data.sex || "unbekannt"} · ${data.age || "unbekannt"}`
                : `Beobachtung · ${data.count || 1} Stück`}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Detailansicht schließen"
            onClick={() => setSelectedId(null)}
          >
            ✕
          </button>
        </div>
        <p className="map-detail-time">{formatDateTime(when)}</p>
        {data.note ? <p className="map-detail-note">{data.note}</p> : null}
        <p className="map-detail-coords">
          {Number(data.lat).toFixed(5)}° N, {Number(data.lng).toFixed(5)}° O
        </p>
      </>
    );
  };

  const updateRecording = (next) => {
    recordingRef.current = next;
    setRecording(next);
  };

  const cancelTrackRecording = () => {
    if (recordWatchRef.current != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(recordWatchRef.current);
      recordWatchRef.current = null;
    }
    updateRecording({ active: false, startedAt: null, points: [] });
  };

  const stopTrackRecording = () => {
    const current = recordingRef.current;
    if (recordWatchRef.current != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(recordWatchRef.current);
      recordWatchRef.current = null;
    }
    if (!current.active) return;
    const pts = current.points || [];
    if (pts.length < 2) {
      updateRecording({ active: false, startedAt: null, points: [] });
      toast("Track zu kurz – mindestens zwei GPS-Punkte nötig.", "info");
      return;
    }
    let total = 0;
    for (let i = 1; i < pts.length; i += 1) {
      total += haversineMeters(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    }
    const endedAt = new Date().toISOString();
    const startedAt = current.startedAt || endedAt;
    const durationMin = Math.max(1, Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 60000));
    const saved = upsertItem("track", {
      name: `Pirsch ${new Date(startedAt).toLocaleString("de-DE", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })}`,
      started_at: startedAt,
      ended_at: endedAt,
      points: pts.map(([lat, lng]) => [lat, lng]),
      distance_m: Math.round(total),
      duration_min: durationMin,
    });
    updateRecording({ active: false, startedAt: null, points: [] });
    if (saved) toast(`Pirsch-Track gespeichert (${formatDistance(total)}).`, "success");
  };

  const startTrackRecording = () => {
    if (!canWrite) {
      toast("Gast-Konten dürfen nur lesen.", "error");
      return;
    }
    if (recordingRef.current.active) {
      stopTrackRecording();
      return;
    }
    if (!navigator.geolocation) {
      toast("GPS wird von diesem Browser nicht unterstützt.", "error");
      return;
    }
    if (!window.isSecureContext) {
      toast("GPS-Aufzeichnung braucht HTTPS (z. B. https://…:8443) oder localhost.", "error");
      return;
    }
    setPanelOpen(false);
    setFabOpen(false);
    setMeasure({ active: false, points: [] });
    const startedAt = new Date().toISOString();
    updateRecording({ active: true, startedAt, points: [] });
    recordWatchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const cur = recordingRef.current;
        if (!cur.active) return;
        const point = [
          Number(position.coords.latitude.toFixed(6)),
          Number(position.coords.longitude.toFixed(6)),
          new Date().toISOString(),
        ];
        const last = cur.points[cur.points.length - 1];
        if (last && haversineMeters(last[0], last[1], point[0], point[1]) < 3) return;
        updateRecording({ ...cur, points: [...cur.points, point] });
      },
      (err) => {
        if (err?.code === 1) {
          toast("GPS-Zugriff verweigert – bitte Standortfreigabe erlauben.", "error");
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
    toast("Pirsch-Track gestartet – GPS zeichnet deine Route offline auf.", "success");
  };

  const startMeasure = () => {
    if (drawing.active || addMode) {
      toast("Bitte zuerst Zeichnen bzw. Setzen abschließen.", "info");
      return;
    }
    setPanelOpen(false);
    setFabOpen(false);
    setMeasure((prev) => (prev.active ? { active: false, points: [] } : { active: true, points: [] }));
  };

  const finishMeasure = () => {
    if (measureInfo.total > 0) {
      saveLastMeasurement(measureInfo.total);
      toast(
        `Entfernung ${formatDistance(measureInfo.total)} gemerkt – in Beobachtung, Abschuss und Tagebuch übernehmbar.`,
        "success"
      );
    }
    setMeasure({ active: false, points: [] });
  };

  const useMyLocationAsMeasureStart = () => {
    if (!navigator.geolocation) {
      toast("Standortbestimmung wird von diesem Browser nicht unterstützt.", "error");
      return;
    }
    if (!window.isSecureContext) {
      toast("Standortbestimmung braucht HTTPS (z. B. https://…:8443) oder localhost.", "error");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = [
          Number(position.coords.latitude.toFixed(6)),
          Number(position.coords.longitude.toFixed(6)),
        ];
        setMeasure({ active: true, points: [point] });
        const map = mapRef.current;
        if (map) {
          map.setView(point, Math.max(map.getZoom(), 16), { animate: true });
        }
        toast("Standort als Startpunkt gesetzt – jetzt Ziel auf der Karte antippen.", "success");
      },
      () => toast("Standort konnte nicht ermittelt werden.", "error"),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  };

  const canWrite = user && user.role !== "guest";
  const bannerActive = drawing.active || Boolean(addMode);
  const bannerLabel = drawing.active
    ? `Reviergrenze zeichnen – Karte antippen (${drawing.points.length} Punkte, mind. 3)`
    : addMode === "marker"
      ? "Einrichtung setzen – Karte antippen"
      : addMode === "sighting"
        ? "Beobachtung verorten – Karte antippen"
        : addMode === "kill"
          ? "Streckeneintrag verorten – Karte antippen"
          : "";

  return (
    <div className="map-page">
      {bannerActive ? (
        <div className="map-banner">
          <span>{bannerLabel}</span>
          <div className="map-banner-actions">
            {drawing.active ? (
              <>
                <button
                  type="button"
                  className="btn btn-small btn-ghost-light"
                  onClick={() => setDrawing((prev) => ({ ...prev, points: prev.points.slice(0, -1) }))}
                  disabled={!drawing.points.length}
                >
                  Rückgängig
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-ghost-light"
                  onClick={() => setDrawing((prev) => ({ ...prev, points: [] }))}
                  disabled={!drawing.points.length}
                >
                  Leeren
                </button>
                <button type="button" className="btn btn-small btn-accent" onClick={finishDrawing}>
                  Fertig
                </button>
                <button type="button" className="btn btn-small btn-ghost-light" onClick={cancelDrawing}>
                  Abbrechen
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-small btn-ghost-light" onClick={() => setAddMode(null)}>
                Abbrechen
              </button>
            )}
          </div>
        </div>
      ) : null}

      {recording.active ? (
        <div className="map-banner map-banner--record" role="status">
          <span>
            🥾 Pirsch-Track läuft – {recording.points.length} GPS-Punkt
            {recording.points.length === 1 ? "" : "e"}
            {recording.points.length >= 2 ? ` · ${formatDistance(recordInfo.total)}` : ""}
          </span>
          <div className="map-banner-actions">
            <button type="button" className="btn btn-small btn-accent" onClick={stopTrackRecording}>
              Aufzeichnung beenden &amp; speichern
            </button>
            <button type="button" className="btn btn-small btn-ghost-light" onClick={cancelTrackRecording}>
              Verwerfen
            </button>
          </div>
        </div>
      ) : null}

      {measure.active ? (
        <div className="map-banner map-banner--measure" role="status">
          <span>
            {measure.points.length === 0
              ? "📏 Entfernung messen – Startpunkt auf der Karte antippen"
              : measure.points.length === 1
                ? "📏 Startpunkt gesetzt – jetzt Zielpunkt auf der Karte antippen"
                : `📏 ${formatDistance(measureInfo.total)} · Richtung ${compassLabel(measureInfo.bearing)} (${Math.round(measureInfo.bearing)}°)`}
          </span>
          <div className="map-banner-actions">
            {measure.points.length === 0 ? (
              <button
                type="button"
                className="btn btn-small btn-ghost-light"
                onClick={useMyLocationAsMeasureStart}
              >
                📍 Standort als Start
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-small btn-ghost-light"
              onClick={() => setMeasure((prev) => ({ ...prev, points: prev.points.slice(0, -1) }))}
              disabled={!measure.points.length}
            >
              Rückgängig
            </button>
            <button
              type="button"
              className="btn btn-small btn-ghost-light"
              onClick={() => setMeasure((prev) => ({ ...prev, points: [] }))}
              disabled={!measure.points.length}
            >
              Leeren
            </button>
            <button
              type="button"
              className="btn btn-small btn-accent"
              onClick={finishMeasure}
              disabled={measure.points.length < 2}
            >
              Fertig
            </button>
            <button
              type="button"
              className="btn btn-small btn-ghost-light"
              onClick={() => setMeasure({ active: false, points: [] })}
            >
              Abbrechen
            </button>
          </div>
        </div>
      ) : null}

      <div className="map-shell">
        <div
          ref={mapElRef}
          className={`map-canvas${drawing.active || addMode || measure.active || recording.active ? " is-placing" : ""}`}
          aria-label="Revierkarte"
        />

        <div className="map-top-actions">
          <button
            type="button"
            className={`map-tool-btn${panelOpen ? " is-active" : ""}`}
            aria-label="Karten, Ebenen und Offline-Karten"
            title="Karten, Ebenen & Offline-Karten"
            onClick={() => {
              setPanelOpen((open) => !open);
              setFabOpen(false);
            }}
          >
            🗺️
          </button>
          <button
            type="button"
            className={`map-tool-btn${measure.active ? " is-active" : ""}`}
            aria-label="Entfernung auf der Karte messen"
            title="Entfernung messen (Start → Ziel)"
            onClick={startMeasure}
          >
            📏
          </button>
          <button
            type="button"
            className={`map-tool-btn${recording.active ? " is-active" : ""}`}
            aria-label="Pirsch-Track per GPS aufzeichnen"
            title="Pirsch-Track aufzeichnen"
            onClick={startTrackRecording}
          >
            🥾
          </button>
          <button
            type="button"
            className="map-tool-btn"
            aria-label="Meinen Standort anzeigen"
            title="Mein Standort"
            onClick={locateMe}
          >
            📍
          </button>
          <button
            type="button"
            className="map-tool-btn"
            aria-label="Zum Revierzentrum springen"
            title="Revierzentrum"
            onClick={goToCenter}
          >
            🎯
          </button>
        </div>

        <div className="map-weather-badge" role="status" aria-label="Aktuelles Revierwetter">
          {weather ? (
            <>
              <span className="map-weather-main">
                <span aria-hidden="true">{weatherInfo(weather.code).emoji}</span>
                <strong>{formatTemperature(weather.temp)}</strong>
              </span>
              <span className="map-weather-wind">
                <span
                  className="wind-arrow"
                  aria-hidden="true"
                  style={{ transform: `rotate(${windArrowRotation(weather.wind_dir)}deg)` }}
                >
                  ↑
                </span>
                {formatWind(weather.wind, weather.wind_dir)}
              </span>
            </>
          ) : (
            <span>Wetter wird geladen …</span>
          )}
        </div>

        {panelOpen ? (
          <div className="map-panel" role="dialog" aria-label="Karten und Offline-Einstellungen">
            <div className="map-panel-head">
              <h2>Karte & Offline</h2>
              <button
                type="button"
                className="icon-btn"
                aria-label="Kartenpanel schließen"
                onClick={() => setPanelOpen(false)}
              >
                ✕
              </button>
            </div>

            <section className="map-panel-section">
              <h3>Kartenhintergrund</h3>
              <div className="radio-list">
                {Object.entries(TILE_LAYERS).map(([key, def]) => (
                  <label key={key} className="radio-row">
                    <input
                      type="radio"
                      name="tile-layer"
                      checked={(revier?.tile_layer || "osm") === key}
                      onChange={() => updateRevier({ tile_layer: key })}
                      disabled={!canWrite}
                    />
                    <span>{def.label}</span>
                  </label>
                ))}
              </div>
            </section>

            <section className="map-panel-section">
              <h3>Ebenen</h3>
              <div className="check-list">
                {[
                  ["markers", "Einrichtungen"],
                  ["tracks", "Pirsch-Tracks"],
                  ["sightings", "Beobachtungen"],
                  ["kills", "Strecke"],
                ].map(([key, label]) => (
                  <label key={key} className="check-row">
                    <input
                      type="checkbox"
                      checked={Boolean(layers[key])}
                      onChange={(event) =>
                        setLayers((prev) => ({ ...prev, [key]: event.target.checked }))
                      }
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </section>

            <section className="map-panel-section">
              <h3>Reviergrenze</h3>
              <p className="map-panel-hint">
                {revier?.boundary?.length >= 3
                  ? `${revier.boundary.length} Punkte gespeichert.`
                  : "Noch keine Reviergrenze gespeichert."}
              </p>
              <div className="map-panel-buttons">
                <button
                  type="button"
                  className="btn btn-small btn-secondary"
                  onClick={startDrawing}
                  disabled={!canWrite}
                >
                  {revier?.boundary?.length >= 3 ? "Grenze bearbeiten" : "Grenze zeichnen"}
                </button>
                {revier?.boundary?.length >= 3 ? (
                  <button
                    type="button"
                    className="btn btn-small btn-ghost"
                    disabled={!canWrite}
                    onClick={() =>
                      setConfirmState({
                        title: "Reviergrenze löschen?",
                        message:
                          "Die gespeicherte Reviergrenze wird für alle Nutzer entfernt. Die Karte bleibt unverändert.",
                        confirmLabel: "Grenze löschen",
                        onConfirm: () => {
                          updateRevier({ boundary: [] });
                          toast("Reviergrenze gelöscht.", "success");
                        },
                      })
                    }
                  >
                    Löschen
                  </button>
                ) : null}
              </div>
            </section>

            <section className="map-panel-section">
              <h3>Offline-Karten</h3>
              <p className="map-panel-hint">
                Lädt Kartenkacheln für den aktuellen Kartenausschnitt in diesen Browser. Für
                Offline-Start der App (PWA) ist HTTPS nötig.
              </p>
              <div className="zoom-range">
                <label>
                  <span>Von Zoom</span>
                  <select
                    value={minZoom}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      setMinZoom(value);
                      if (value > maxZoom) setMaxZoom(value);
                    }}
                  >
                    {[10, 11, 12, 13, 14, 15].map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Bis Zoom</span>
                  <select
                    value={maxZoom}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      setMaxZoom(value);
                      if (value < minZoom) setMinZoom(value);
                    }}
                  >
                    {[12, 13, 14, 15, 16, 17].map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="map-panel-hint">
                {estimatedTiles === null
                  ? "Ausschnitt wird berechnet …"
                  : `Ca. ${estimatedTiles} Kacheln im aktuellen Ausschnitt (max. 1500).`}
              </p>
              {download?.running ? (
                <div className="download-progress">
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${download.total ? Math.round((download.done / download.total) * 100) : 0}%`,
                      }}
                    />
                  </div>
                  <span>
                    {download.done} / {download.total} Kacheln
                  </span>
                  <button
                    type="button"
                    className="btn btn-small btn-ghost"
                    onClick={() => {
                      cancelDownloadRef.current = true;
                    }}
                  >
                    Abbrechen
                  </button>
                </div>
              ) : (
                <div className="map-panel-buttons">
                  <button
                    type="button"
                    className="btn btn-small btn-primary"
                    onClick={startDownload}
                    disabled={!viewBounds || !estimatedTiles}
                  >
                    Ausschnitt speichern
                  </button>
                  <button
                    type="button"
                    className="btn btn-small btn-ghost"
                    onClick={async () => {
                      await clearTiles();
                      await refreshTileStats();
                      toast("Offline-Karten-Cache geleert.", "success");
                    }}
                    disabled={!stats.count}
                  >
                    Cache leeren
                  </button>
                </div>
              )}
              <p className="map-panel-stats">
                Gespeichert: {stats.count} Kacheln · {formatBytes(stats.bytes)}
              </p>
            </section>
          </div>
        ) : null}

        {selectedItem ? (
          <div className="map-detail">
            {renderDetail(selectedItem)}
            {canWrite ? (
              <div className="map-detail-actions">
                {selectedItem.kind !== "track" ? (
                  <button
                    type="button"
                    className="btn btn-small btn-secondary"
                    onClick={() => setEditItem(selectedItem)}
                  >
                    Bearbeiten
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-small btn-danger-ghost"
                  onClick={() => setDeleteTarget(selectedItem)}
                >
                  Löschen
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {!selectedItem && !panelOpen && canWrite && !drawing.active && !addMode ? (
          <div className="map-fab-wrap">
            {fabOpen ? (
              <div className="map-fab-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => startAdd("marker")}>
                  📍 Einrichtung
                </button>
                <button type="button" role="menuitem" onClick={() => startAdd("sighting")}>
                  👁️ Beobachtung
                </button>
                <button type="button" role="menuitem" onClick={() => startAdd("kill")}>
                  🎯 Strecke
                </button>
              </div>
            ) : null}
            <button
              type="button"
              className="map-fab"
              aria-label={fabOpen ? "Menü schließen" : "Neu hinzufügen"}
              title={fabOpen ? "Menü schließen" : "Neu hinzufügen"}
              onClick={() => setFabOpen((open) => !open)}
            >
              {fabOpen ? "✕" : "＋"}
            </button>
          </div>
        ) : null}
      </div>

      <MarkerFormModal
        open={addForm?.mode === "marker"}
        onClose={() => setAddForm(null)}
        coords={addForm?.coords}
        onSubmit={(data) => {
          const created = upsertItem("marker", data);
          if (created) {
            setSelectedId(created.id);
            toast("Einrichtung gespeichert.", "success");
          }
        }}
      />
      <SightingFormModal
        open={addForm?.mode === "sighting"}
        onClose={() => setAddForm(null)}
        coords={addForm?.coords}
        onSubmit={(data) => {
          const created = upsertItem("sighting", data);
          if (created) toast("Beobachtung gespeichert.", "success");
        }}
      />
      <KillFormModal
        open={addForm?.mode === "kill"}
        onClose={() => setAddForm(null)}
        coords={addForm?.coords}
        onSubmit={(data) => {
          const created = upsertItem("kill", data);
          if (created) toast("Streckeneintrag gespeichert.", "success");
        }}
      />
      <MarkerFormModal
        open={editItem?.kind === "marker"}
        onClose={() => setEditItem(null)}
        initial={editItem}
        onSubmit={(data) => {
          const updated = upsertItem("marker", data, editItem.id);
          if (updated) toast("Einrichtung aktualisiert.", "success");
        }}
      />
      <SightingFormModal
        open={editItem?.kind === "sighting"}
        onClose={() => setEditItem(null)}
        initial={editItem}
        onSubmit={(data) => {
          const updated = upsertItem("sighting", data, editItem.id);
          if (updated) toast("Beobachtung aktualisiert.", "success");
        }}
      />
      <KillFormModal
        open={editItem?.kind === "kill"}
        onClose={() => setEditItem(null)}
        initial={editItem}
        onSubmit={(data) => {
          const updated = upsertItem("kill", data, editItem.id);
          if (updated) toast("Streckeneintrag aktualisiert.", "success");
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eintrag löschen?"
        message={
          deleteTarget
            ? `„${
                deleteTarget.data?.name ||
                getSpecies(deleteTarget.data?.species).label ||
                "Eintrag"
              }“ wird für alle Nutzer gelöscht.`
            : ""
        }
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteItem(deleteTarget.id);
            if (selectedId === deleteTarget.id) setSelectedId(null);
            toast("Eintrag gelöscht.", "success");
          }
        }}
      />
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel || "Bestätigen"}
        onClose={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm?.()}
      />
    </div>
  );
}
