export const APP_VERSION = "1.3.0";

export const MARKER_TYPES = {
  kanzel: { label: "Kanzel", emoji: "🏕️", color: "#2f6b4b" },
  hochsitz: { label: "Hochsitz", emoji: "🪜", color: "#3f7d5a" },
  wildkamera: { label: "Wildkamera", emoji: "📷", color: "#3c6e91" },
  falle: { label: "Falle", emoji: "🪤", color: "#8a5a3b" },
  kirrung: { label: "Kirrung", emoji: "🌾", color: "#a07b2b" },
  futterstelle: { label: "Futterstelle", emoji: "🌽", color: "#b58a2b" },
  wechsel: { label: "Wildwechsel", emoji: "🐾", color: "#7b5b3a" },
  sonstiges: { label: "Sonstiges", emoji: "📍", color: "#64748b" },
};

export const SPECIES = {
  rehwild: { label: "Rehwild", emoji: "🦌" },
  rotwild: { label: "Rotwild", emoji: "🦌" },
  damwild: { label: "Damwild", emoji: "🦌" },
  schwarzwild: { label: "Schwarzwild", emoji: "🐗" },
  fuchs: { label: "Fuchs", emoji: "🦊" },
  hase: { label: "Hase", emoji: "🐇" },
  dachs: { label: "Dachs", emoji: "🦡" },
  waschbaer: { label: "Waschbär", emoji: "🦝" },
  marder: { label: "Marder", emoji: "🐾" },
  wolf: { label: "Wolf", emoji: "🐺" },
  luchs: { label: "Luchs", emoji: "🐈" },
  fasan: { label: "Fasan", emoji: "🐦" },
  ente: { label: "Ente", emoji: "🦆" },
  gans: { label: "Gans", emoji: "🪿" },
  sonstiges: { label: "Sonstiges", emoji: "🐾" },
};

export const SEX_OPTIONS = ["unbekannt", "männlich", "weiblich"];
export const AGE_OPTIONS = ["unbekannt", "Jungtier", "Schmalreh / Schmalspießer", "Altier"];

export const WEAPON_TYPES = [
  "Büchse",
  "Flinte",
  "Bergstutzen",
  "Drilling",
  "Bockbüchse",
  "Bockbüchselflinte",
  "Revolver",
  "Pistole",
  "Bogen",
  "Armbrust",
  "Sonstiges",
];

export const DIARY_HUNT_TYPES = {
  ansitz: { label: "Ansitz", emoji: "🌅" },
  pirsch: { label: "Pirsch", emoji: "🥾" },
  drueckjagd: { label: "Drückjagd", emoji: "🚩" },
  gesellschaftsjagd: { label: "Gesellschaftsjagd", emoji: "🎺" },
  revierarbeit: { label: "Revierarbeit", emoji: "🛠️" },
  sonstiges: { label: "Sonstiges", emoji: "📓" },
};

export const DIARY_WEATHER_PRESETS = [
  "Sonnig",
  "Überwiegend klar",
  "Teilweise bewölkt",
  "Bewölkt",
  "Nebel",
  "Nieselregen",
  "Regen",
  "Schneefall",
  "Gewitter",
  "Frost",
  "Windig",
];

export function getDiaryType(type) {
  return DIARY_HUNT_TYPES[type] || DIARY_HUNT_TYPES.sonstiges;
}

export const TILE_LAYERS = {
  osm: {
    label: "OpenStreetMap",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap-Mitwirkende</a>',
    maxZoom: 19,
  },
  topo: {
    label: "OpenTopoMap",
    url: "https://a.tile.opentopomap.org/{z}/{x}/{y}.png",
    attribution:
      'Kartendaten &copy; OpenStreetMap-Mitwirkende, SRTM | Darstellung &copy; <a href="https://opentopomap.org" target="_blank" rel="noreferrer">OpenTopoMap</a> (CC-BY-SA)',
    maxZoom: 17,
  },
};

export function getMarkerType(type) {
  return MARKER_TYPES[type] || MARKER_TYPES.sonstiges;
}

export function getSpecies(id) {
  return SPECIES[id] || SPECIES.sonstiges;
}

export function uuid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    try {
      return crypto.randomUUID();
    } catch {
      /* insecure context */
    }
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `item-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateShort(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("de-DE", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateOnly(value) {
  if (!value) return "—";
  const d = new Date(`${value}T12:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function toLocalInput(date = new Date()) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function localDateTime(dateStr, timeStr) {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T${timeStr || "00:00"}:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function parseCoord(value) {
  if (typeof value === "number") return value;
  const n = Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}

export function isoNow() {
  return new Date().toISOString();
}

export function moonInfo(date = new Date()) {
  const synodic = 29.530588853;
  const knownNewMoon = Date.UTC(2000, 0, 6, 18, 14);
  const days = (date.getTime() - knownNewMoon) / 86400000;
  const normalized = ((days % synodic) + synodic) % synodic;
  const phase = normalized / synodic;
  const illumination = Math.round(((1 - Math.cos(2 * Math.PI * phase)) / 2) * 100);
  let name = "Neumond";
  let emoji = "🌑";
  if (phase < 0.03 || phase >= 0.97) {
    name = "Neumond";
    emoji = "🌑";
  } else if (phase < 0.22) {
    name = "Zunehmende Sichel";
    emoji = "🌒";
  } else if (phase < 0.28) {
    name = "Erstes Viertel";
    emoji = "🌓";
  } else if (phase < 0.47) {
    name = "Zunehmender Mond";
    emoji = "🌔";
  } else if (phase < 0.53) {
    name = "Vollmond";
    emoji = "🌕";
  } else if (phase < 0.72) {
    name = "Abnehmender Mond";
    emoji = "🌖";
  } else if (phase < 0.78) {
    name = "Letztes Viertel";
    emoji = "🌗";
  } else {
    name = "Abnehmende Sichel";
    emoji = "🌘";
  }
  return { phase, illumination, name, emoji };
}

export function weatherInfo(code) {
  if (code === 0) return { label: "Klar", emoji: "☀️" };
  if (code === 1) return { label: "Überwiegend klar", emoji: "🌤️" };
  if (code === 2) return { label: "Teilweise bewölkt", emoji: "⛅" };
  if (code === 3) return { label: "Bewölkt", emoji: "☁️" };
  if (code === 45 || code === 48) return { label: "Nebel", emoji: "🌫️" };
  if (code >= 51 && code <= 57) return { label: "Nieselregen", emoji: "🌦️" };
  if (code >= 61 && code <= 67) return { label: "Regen", emoji: "🌧️" };
  if (code >= 71 && code <= 77) return { label: "Schnee", emoji: "❄️" };
  if (code >= 80 && code <= 82) return { label: "Regenschauer", emoji: "🌦️" };
  if (code === 85 || code === 86) return { label: "Schneeschauer", emoji: "🌨️" };
  if (code >= 95) return { label: "Gewitter", emoji: "⛈️" };
  return { label: "Wetter", emoji: "🌤️" };
}

export function windDirection(deg) {
  if (deg === null || deg === undefined || Number.isNaN(Number(deg))) return "";
  const dirs = ["N", "NNO", "NO", "ONO", "O", "OSO", "SO", "SSO", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return dirs[Math.round((Number(deg) % 360) / 22.5) % 16];
}

export function compassLabel(deg) {
  return windDirection(deg);
}

// Meteorologische Windrichtung = Richtung, AUS der der Wind kommt.
// Der Pfeil zeigt, wohin der Wind weht (deg + 180°).
export function windArrowRotation(deg) {
  if (deg === null || deg === undefined || Number.isNaN(Number(deg))) return 0;
  return (Number(deg) + 180) % 360;
}

export function formatTemperature(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return `${Math.round(n)} °C`;
}

export function formatWind(speed, deg) {
  const parts = [];
  const s = Number(speed);
  if (Number.isFinite(s)) parts.push(`${Math.round(s)} km/h`);
  const dir = windDirection(deg);
  if (dir) parts.push(`aus ${dir}`);
  return parts.join(" ");
}

export function formatDistance(meters) {
  const n = Number(meters);
  if (!Number.isFinite(n) || n < 0) return "—";
  if (n < 1000) return `${Math.round(n)} m`;
  return `${(n / 1000).toFixed(2).replace(".", ",")} km`;
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (v) => (Number(v) * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2) - toRad(lat1);
  const dLng = toRad(lng2) - toRad(lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDegrees(lat1, lng1, lat2, lng2) {
  const toRad = (v) => (Number(v) * Math.PI) / 180;
  const toDeg = (v) => (v * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function saveLastMeasurement(meters) {
  try {
    localStorage.setItem(
      "rc_last_measurement",
      JSON.stringify({ meters: Math.round(Number(meters) || 0), at: new Date().toISOString() })
    );
  } catch {
    /* localStorage optional */
  }
}

export function getLastMeasurement() {
  try {
    const raw = localStorage.getItem("rc_last_measurement");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Number.isFinite(Number(parsed.meters)) || Number(parsed.meters) <= 0) return null;
    return { meters: Number(parsed.meters), at: parsed.at || null };
  } catch {
    return null;
  }
}

export function weatherSnapshot(weather) {
  if (!weather) return {};
  const out = {};
  if (Number.isFinite(Number(weather.temp))) out.weather_temp = Math.round(Number(weather.temp));
  if (Number.isFinite(Number(weather.wind))) out.weather_wind_kmh = Math.round(Number(weather.wind));
  if (Number.isFinite(Number(weather.wind_dir))) {
    out.weather_wind_dir = Math.round(Number(weather.wind_dir));
    out.weather_wind_label = windDirection(weather.wind_dir);
  }
  if (Number.isFinite(Number(weather.code))) out.weather_code = Number(weather.code);
  return out;
}

export function entryWeatherText(data) {
  if (!data) return "";
  const parts = [];
  if (data.weather_temp !== undefined && data.weather_temp !== null && data.weather_temp !== "") {
    parts.push(formatTemperature(data.weather_temp));
  }
  if (data.weather_wind_kmh !== undefined && data.weather_wind_kmh !== null) {
    const dir = data.weather_wind_label || windDirection(data.weather_wind_dir);
    parts.push(dir ? `${dir} ${Math.round(Number(data.weather_wind_kmh))} km/h` : `${Math.round(Number(data.weather_wind_kmh))} km/h`);
  }
  return parts.join(" · ");
}

export function csvEscape(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function killsToCsv(items) {
  const header = [
    "Wildart",
    "Geschlecht",
    "Altersklasse",
    "Gewicht (kg)",
    "Datum",
    "Waffe",
    "Kaliber",
    "Schuetze",
    "Entfernung (m)",
    "Breitengrad",
    "Laengengrad",
    "Notiz",
  ];
  const rows = [...items]
    .sort((a, b) => String(b.data.hunted_at || "").localeCompare(String(a.data.hunted_at || "")))
    .map((item) => {
      const d = item.data || {};
      return [
        getSpecies(d.species).label,
        d.sex || "",
        d.age || "",
        d.weight_kg ?? "",
        d.hunted_at ? new Date(d.hunted_at).toLocaleString("de-DE") : "",
        d.weapon_name || "",
        d.caliber || "",
        d.hunter || "",
        d.distance_m ?? "",
        d.lat ?? "",
        d.lng ?? "",
        d.note || "",
      ]
        .map(csvEscape)
        .join(";");
    });
  return `\ufeff${[header.map(csvEscape).join(";"), ...rows].join("\r\n")}\r\n`;
}

export function diaryToCsv(items) {
  const header = [
    "Datum",
    "Beginn",
    "Ende",
    "Jagdart",
    "Ort / Einrichtung",
    "Jaeger",
    "Wetter",
    "Temperatur (C)",
    "Wind",
    "Entfernung (m)",
    "Anblick / Beobachtung",
    "Abschuss / Strecke",
    "Notizen",
  ];
  const rows = [...items]
    .sort((a, b) => String(b.data?.occurred_at || "").localeCompare(String(a.data?.occurred_at || "")))
    .map((item) => {
      const d = item.data || {};
      const start = d.occurred_at ? new Date(d.occurred_at) : null;
      const end = d.end_at ? new Date(d.end_at) : null;
      const dateText = start && !Number.isNaN(start.getTime())
        ? start.toLocaleDateString("de-DE")
        : "";
      const timeText = (dt) =>
        dt && !Number.isNaN(dt.getTime())
          ? dt.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
          : "";
      return [
        dateText,
        timeText(start),
        timeText(end),
        getDiaryType(d.hunt_type).label,
        d.place || d.marker_name || "",
        d.hunter || "",
        d.weather || "",
        d.temperature_c ?? "",
        d.wind || "",
        d.distance_m ?? "",
        d.observation || "",
        d.harvest || "",
        d.notes || "",
      ]
        .map(csvEscape)
        .join(";");
    });
  return `\ufeff${[header.map(csvEscape).join(";"), ...rows].join("\r\n")}\r\n`;
}

function icsDate(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function icsEscape(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

export function bookingsToIcs(bookings, revierName = "Mein Revier") {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//RevierCockpit//Jagdplanung//DE",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(`Ansitze – ${revierName}`)}`,
  ];
  for (const item of bookings) {
    const d = item.data || {};
    const start = icsDate(d.start_at);
    const end = icsDate(d.end_at);
    if (!start || !end) continue;
    const title = `Ansitz: ${d.marker_name || "Einrichtung"}${d.hunter ? ` (${d.hunter})` : ""}`;
    const desc = [d.note, `Revier: ${revierName}`, d.hunter ? `Jäger: ${d.hunter}` : ""]
      .filter(Boolean)
      .join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${item.id}@reviercockpit`,
      `DTSTAMP:${icsDate(new Date().toISOString())}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${icsEscape(title)}`,
      `LOCATION:${icsEscape(revierName)}`,
      `DESCRIPTION:${icsEscape(desc)}`,
      "BEGIN:VALARM",
      "TRIGGER:-PT30M",
      "ACTION:DISPLAY",
      "DESCRIPTION:Ansitz beginnt in 30 Minuten",
      "END:VALARM",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

export function downloadText(filename, content, mime = "text/csv;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
