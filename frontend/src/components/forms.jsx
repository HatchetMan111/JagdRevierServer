import React, { useEffect, useMemo, useState } from "react";

import {
  AGE_OPTIONS,
  DIARY_HUNT_TYPES,
  DIARY_WEATHER_PRESETS,
  MARKER_TYPES,
  SEX_OPTIONS,
  SPECIES,
  WEAPON_TYPES,
  formatDateTime,
  formatDistance,
  formatTemperature,
  formatWind,
  fromLocalInput,
  getLastMeasurement,
  localDateTime,
  parseCoord,
  toLocalInput,
  weatherInfo,
  weatherSnapshot,
  windDirection,
} from "../constants";
import { useApp } from "../store";
import { PhotoInput } from "./Photos";
import { Field, Modal } from "./ui";

function useInitialForm(open, build) {
  const [form, setForm] = useState(build);
  useEffect(() => {
    if (open) setForm(build());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return [form, setForm];
}

function updateField(setForm, key) {
  return (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setForm((prev) => ({ ...prev, [key]: value }));
  };
}

function coordDefaults(revier, coords) {
  return {
    lat: coords?.lat ?? revier?.center_lat ?? 51.1657,
    lng: coords?.lng ?? revier?.center_lng ?? 10.4515,
  };
}

function pickWeatherFields(initial, weather) {
  const d = initial?.data || {};
  const existing = {};
  for (const key of [
    "weather_temp",
    "weather_wind_kmh",
    "weather_wind_dir",
    "weather_wind_label",
    "weather_code",
  ]) {
    if (d[key] !== undefined) existing[key] = d[key];
  }
  return Object.keys(existing).length ? existing : weatherSnapshot(weather);
}

function CurrentWeatherNote({ weather }) {
  if (!weather) return null;
  return (
    <p className="form-hint-box weather-snapshot-note">
      🌡️ Aktuell: {formatTemperature(weather.temp)}
      {formatWind(weather.wind, weather.wind_dir) ? ` · Wind ${formatWind(weather.wind, weather.wind_dir)}` : ""}
      {" "}– wird beim Speichern mit erfasst.
    </p>
  );
}

function LastMeasureButton({ onUse }) {
  const last = getLastMeasurement();
  if (!last) return null;
  return (
    <button type="button" className="btn btn-small btn-secondary measure-use-btn" onClick={() => onUse(last.meters)}>
      📏 Letzte Messung übernehmen ({formatDistance(last.meters)})
    </button>
  );
}

export function MarkerFormModal({ open, onClose, initial, coords, onSubmit }) {
  const { revier, toast } = useApp();
  const [form, setForm] = useInitialForm(open, () => ({
    type: initial?.data?.type || "kanzel",
    name: initial?.data?.name || "",
    note: initial?.data?.note || "",
    ...coordDefaults(revier, coords || initial?.data),
  }));

  const submit = (event) => {
    event.preventDefault();
    const name = form.name.trim();
    const lat = parseCoord(form.lat);
    const lng = parseCoord(form.lng);
    if (!name) return toast("Bitte einen Namen für die Einrichtung angeben.", "error");
    if (!Number.isFinite(lat) || lat < -90 || lat > 90)
      return toast("Breitengrad muss zwischen -90 und 90 liegen.", "error");
    if (!Number.isFinite(lng) || lng < -180 || lng > 180)
      return toast("Längengrad muss zwischen -180 und 180 liegen.", "error");
    onSubmit({
      type: form.type,
      name,
      note: form.note.trim(),
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? "Einrichtung bearbeiten" : "Neue Einrichtung"}
      subtitle="Kanzel, Hochsitz, Wildkamera, Falle oder Futterstelle"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="marker-form" className="btn btn-primary">
            Speichern
          </button>
        </>
      }
    >
      <form id="marker-form" className="form-grid" onSubmit={submit}>
        <Field label="Art">
          <select value={form.type} onChange={updateField(setForm, "type")}>
            {Object.entries(MARKER_TYPES).map(([key, def]) => (
              <option key={key} value={key}>
                {def.emoji} {def.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Name">
          <input
            type="text"
            value={form.name}
            onChange={updateField(setForm, "name")}
            placeholder="z. B. Kanzel Alte Eiche"
            maxLength={80}
            required
          />
        </Field>
        <div className="form-row-2">
          <Field label="Breitengrad">
            <input
              type="text"
              inputMode="decimal"
              value={form.lat}
              onChange={updateField(setForm, "lat")}
            />
          </Field>
          <Field label="Längengrad">
            <input
              type="text"
              inputMode="decimal"
              value={form.lng}
              onChange={updateField(setForm, "lng")}
            />
          </Field>
        </div>
        <Field label="Notiz (optional)">
          <textarea
            rows={3}
            value={form.note}
            onChange={updateField(setForm, "note")}
            placeholder="Zugang, Besonderheiten, Zustand …"
            maxLength={600}
          />
        </Field>
      </form>
    </Modal>
  );
}

export function SightingFormModal({ open, onClose, initial, coords, onSubmit }) {
  const { revier, weather, toast } = useApp();
  const [form, setForm] = useInitialForm(open, () => ({
    species: initial?.data?.species || "rehwild",
    count: initial?.data?.count ?? 1,
    observed_at: initial?.data?.observed_at
      ? toLocalInput(new Date(initial.data.observed_at))
      : toLocalInput(new Date()),
    distance_m: initial?.data?.distance_m ?? "",
    photos: Array.isArray(initial?.data?.photos) ? initial.data.photos : [],
    note: initial?.data?.note || "",
    ...coordDefaults(revier, coords || initial?.data),
  }));

  const submit = (event) => {
    event.preventDefault();
    const count = Number(form.count);
    const lat = parseCoord(form.lat);
    const lng = parseCoord(form.lng);
    const observed = fromLocalInput(form.observed_at);
    const distanceRaw = String(form.distance_m ?? "").replace(",", ".").trim();
    const distance = distanceRaw === "" ? null : Number(distanceRaw);
    if (!SPECIES[form.species]) return toast("Bitte eine Wildart wählen.", "error");
    if (!Number.isInteger(count) || count < 1 || count > 999)
      return toast("Anzahl muss zwischen 1 und 999 liegen.", "error");
    if (!observed) return toast("Bitte Datum und Uhrzeit angeben.", "error");
    if (distance !== null && (!Number.isFinite(distance) || distance < 0 || distance > 2000))
      return toast("Entfernung muss zwischen 0 und 2000 m liegen.", "error");
    if (!Number.isFinite(lat) || lat < -90 || lat > 90)
      return toast("Breitengrad muss zwischen -90 und 90 liegen.", "error");
    if (!Number.isFinite(lng) || lng < -180 || lng > 180)
      return toast("Längengrad muss zwischen -180 und 180 liegen.", "error");
    onSubmit({
      species: form.species,
      count,
      observed_at: observed,
      distance_m: distance === null ? null : Math.round(distance),
      ...pickWeatherFields(initial, weather),
      photos: form.photos,
      note: form.note.trim(),
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? "Beobachtung bearbeiten" : "Neue Beobachtung"}
      subtitle="Sichtung mit Wildart, Anzahl, Zeit und Ort"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="sighting-form" className="btn btn-primary">
            Speichern
          </button>
        </>
      }
    >
      <form id="sighting-form" className="form-grid" onSubmit={submit}>
        <div className="form-row-2">
          <Field label="Wildart">
            <select value={form.species} onChange={updateField(setForm, "species")}>
              {Object.entries(SPECIES).map(([key, def]) => (
                <option key={key} value={key}>
                  {def.emoji} {def.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Anzahl">
            <input
              type="number"
              min={1}
              max={999}
              inputMode="numeric"
              value={form.count}
              onChange={updateField(setForm, "count")}
            />
          </Field>
        </div>
        <Field label="Datum & Uhrzeit">
          <input
            type="datetime-local"
            value={form.observed_at}
            onChange={updateField(setForm, "observed_at")}
            required
          />
        </Field>
        <div className="form-row-2">
          <Field label="Breitengrad">
            <input
              type="text"
              inputMode="decimal"
              value={form.lat}
              onChange={updateField(setForm, "lat")}
            />
          </Field>
          <Field label="Längengrad">
            <input
              type="text"
              inputMode="decimal"
              value={form.lng}
              onChange={updateField(setForm, "lng")}
            />
          </Field>
        </div>
        <Field label="Entfernung in m (optional)">
          <input
            type="text"
            inputMode="decimal"
            value={form.distance_m}
            onChange={updateField(setForm, "distance_m")}
            placeholder="z. B. 120 – oder auf der Karte messen"
          />
        </Field>
        <LastMeasureButton onUse={(meters) => setForm((prev) => ({ ...prev, distance_m: String(meters) }))} />
        <CurrentWeatherNote weather={weather} />
        <PhotoInput
          photos={form.photos}
          onChange={(photos) => setForm((prev) => ({ ...prev, photos }))}
        />
        <Field label="Notiz (optional)">
          <textarea
            rows={3}
            value={form.note}
            onChange={updateField(setForm, "note")}
            placeholder="Verhalten, Wechsel, Begleitumstände …"
            maxLength={600}
          />
        </Field>
      </form>
    </Modal>
  );
}

export function KillFormModal({ open, onClose, initial, coords, onSubmit }) {
  const { revier, items, user, weather, toast } = useApp();
  const weapons = useMemo(
    () =>
      Object.values(items)
        .filter((i) => !i.deleted && i.kind === "weapon")
        .sort((a, b) => String(a.data?.name || "").localeCompare(String(b.data?.name || ""), "de")),
    [items]
  );
  const [form, setForm] = useInitialForm(open, () => ({
    species: initial?.data?.species || "rehwild",
    sex: initial?.data?.sex || "unbekannt",
    age: initial?.data?.age || "unbekannt",
    weight_kg: initial?.data?.weight_kg ?? "",
    weapon_id: initial?.data?.weapon_id || "",
    hunter: initial?.data?.hunter || user?.display_name || "",
    distance_m: initial?.data?.distance_m ?? "",
    area: initial?.data?.area || "",
    photos: Array.isArray(initial?.data?.photos) ? initial.data.photos : [],
    hunted_at: initial?.data?.hunted_at
      ? toLocalInput(new Date(initial.data.hunted_at))
      : toLocalInput(new Date()),
    note: initial?.data?.note || "",
    ...coordDefaults(revier, coords || initial?.data),
  }));

  const submit = (event) => {
    event.preventDefault();
    const lat = parseCoord(form.lat);
    const lng = parseCoord(form.lng);
    const hunted = fromLocalInput(form.hunted_at);
    const weightRaw = String(form.weight_kg ?? "").replace(",", ".").trim();
    const weight = weightRaw === "" ? null : Number(weightRaw);
    const distanceRaw = String(form.distance_m ?? "").replace(",", ".").trim();
    const distance = distanceRaw === "" ? null : Number(distanceRaw);
    const weapon = weapons.find((w) => w.id === form.weapon_id) || null;
    if (!SPECIES[form.species]) return toast("Bitte eine Wildart wählen.", "error");
    if (!hunted) return toast("Bitte Datum und Uhrzeit angeben.", "error");
    if (weight !== null && (!Number.isFinite(weight) || weight < 0 || weight > 1000))
      return toast("Gewicht muss zwischen 0 und 1000 kg liegen.", "error");
    if (distance !== null && (!Number.isFinite(distance) || distance < 0 || distance > 2000))
      return toast("Entfernung muss zwischen 0 und 2000 m liegen.", "error");
    if (!Number.isFinite(lat) || lat < -90 || lat > 90)
      return toast("Breitengrad muss zwischen -90 und 90 liegen.", "error");
    if (!Number.isFinite(lng) || lng < -180 || lng > 180)
      return toast("Längengrad muss zwischen -180 und 180 liegen.", "error");
    onSubmit({
      species: form.species,
      sex: form.sex,
      age: form.age,
      weight_kg: weight === null ? null : Number(weight.toFixed(1)),
      weapon_id: weapon?.id || "",
      weapon_name: weapon?.data?.name || "",
      caliber: weapon?.data?.caliber || "",
      hunter: form.hunter.trim(),
      area: form.area.trim(),
      distance_m: distance === null ? null : Math.round(distance),
      ...pickWeatherFields(initial, weather),
      photos: form.photos,
      hunted_at: hunted,
      note: form.note.trim(),
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? "Streckeneintrag bearbeiten" : "Neuer Streckeneintrag"}
      subtitle="Abschuss oder Fallwild dokumentieren"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="kill-form" className="btn btn-primary">
            Speichern
          </button>
        </>
      }
    >
      <form id="kill-form" className="form-grid" onSubmit={submit}>
        <div className="form-row-2">
          <Field label="Wildart">
            <select value={form.species} onChange={updateField(setForm, "species")}>
              {Object.entries(SPECIES).map(([key, def]) => (
                <option key={key} value={key}>
                  {def.emoji} {def.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Geschlecht">
            <select value={form.sex} onChange={updateField(setForm, "sex")}>
              {SEX_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="form-row-2">
          <Field label="Altersklasse">
            <select value={form.age} onChange={updateField(setForm, "age")}>
              {AGE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Gewicht in kg (optional)">
            <input
              type="text"
              inputMode="decimal"
              value={form.weight_kg}
              onChange={updateField(setForm, "weight_kg")}
              placeholder="z. B. 18,5"
            />
          </Field>
        </div>
        <Field label="Waffe">
          <select value={form.weapon_id} onChange={updateField(setForm, "weapon_id")}>
            <option value="">— keine Waffe erfasst —</option>
            {weapons.map((weapon) => (
              <option key={weapon.id} value={weapon.id}>
                {weapon.data?.name}
                {weapon.data?.caliber ? ` (${weapon.data.caliber})` : ""}
                {weapon.data?.weapon_type ? ` · ${weapon.data.weapon_type}` : ""}
              </option>
            ))}
          </select>
        </Field>
        {!weapons.length ? (
          <p className="form-hint-box">
            Noch keine Waffe angelegt – unter <strong>Mehr → Waffen</strong> kannst du Büchsen,
            Flinten und Kaliber pflegen.
          </p>
        ) : null}
        <Field label="Revierteil / Ort (optional)">
          <input
            type="text"
            value={form.area}
            onChange={updateField(setForm, "area")}
            placeholder="z. B. Alte Eiche, Waldwiese, Buchenhang"
            maxLength={80}
          />
        </Field>
        <div className="form-row-2">
          <Field label="Schütze (optional)">
            <input
              type="text"
              value={form.hunter}
              onChange={updateField(setForm, "hunter")}
              maxLength={60}
              placeholder="z. B. Max Jäger"
            />
          </Field>
          <Field label="Entfernung in m (optional)">
            <input
              type="text"
              inputMode="decimal"
              value={form.distance_m}
              onChange={updateField(setForm, "distance_m")}
              placeholder="z. B. 80"
            />
          </Field>
        </div>
        <LastMeasureButton onUse={(meters) => setForm((prev) => ({ ...prev, distance_m: String(meters) }))} />
        <CurrentWeatherNote weather={weather} />
        <PhotoInput
          photos={form.photos}
          onChange={(photos) => setForm((prev) => ({ ...prev, photos }))}
        />
        <Field label="Datum & Uhrzeit">
          <input
            type="datetime-local"
            value={form.hunted_at}
            onChange={updateField(setForm, "hunted_at")}
            required
          />
        </Field>
        <div className="form-row-2">
          <Field label="Breitengrad">
            <input
              type="text"
              inputMode="decimal"
              value={form.lat}
              onChange={updateField(setForm, "lat")}
            />
          </Field>
          <Field label="Längengrad">
            <input
              type="text"
              inputMode="decimal"
              value={form.lng}
              onChange={updateField(setForm, "lng")}
            />
          </Field>
        </div>
        <Field label="Notiz (optional)">
          <textarea
            rows={3}
            value={form.note}
            onChange={updateField(setForm, "note")}
            placeholder="Anschuss, Fluchtstrecke, Verwertung …"
            maxLength={600}
          />
        </Field>
      </form>
    </Modal>
  );
}

export function BookingFormModal({ open, onClose, initial, onSubmit }) {
  const { revier, items, user, toast } = useApp();
  const markers = useMemo(
    () =>
      Object.values(items)
        .filter((i) => !i.deleted && i.kind === "marker")
        .sort((a, b) => String(a.data?.name || "").localeCompare(String(b.data?.name || ""), "de")),
    [items]
  );
  const bookings = useMemo(
    () => Object.values(items).filter((i) => !i.deleted && i.kind === "booking"),
    [items]
  );

  const today = useMemo(() => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }, []);

  const [form, setForm] = useInitialForm(open, () => ({
    marker_id: initial?.data?.marker_id || markers[0]?.id || "",
    date: initial?.data?.start_at
      ? toLocalInput(new Date(initial.data.start_at)).slice(0, 10)
      : today,
    start: initial?.data?.start_at
      ? toLocalInput(new Date(initial.data.start_at)).slice(11, 16)
      : "06:00",
    end: initial?.data?.end_at
      ? toLocalInput(new Date(initial.data.end_at)).slice(11, 16)
      : "08:00",
    hunter: initial?.data?.hunter || user?.display_name || "",
    note: initial?.data?.note || "",
  }));

  const conflict = useMemo(() => {
    if (!form.marker_id || !form.date || !form.start || !form.end) return null;
    const startIso = localDateTime(form.date, form.start);
    const endIso = localDateTime(form.date, form.end);
    if (!startIso || !endIso || endIso <= startIso) return null;
    return (
      bookings.find((b) => {
        if (initial && b.id === initial.id) return false;
        if (b.data?.marker_id !== form.marker_id) return false;
        const bs = b.data?.start_at;
        const be = b.data?.end_at;
        if (!bs || !be) return false;
        return startIso < be && endIso > bs;
      }) || null
    );
  }, [bookings, form, initial]);

  const submit = (event) => {
    event.preventDefault();
    const marker = markers.find((m) => m.id === form.marker_id);
    if (!marker) return toast("Bitte eine Einrichtung wählen.", "error");
    const startIso = localDateTime(form.date, form.start);
    const endIso = localDateTime(form.date, form.end);
    if (!startIso || !endIso) return toast("Bitte Datum, Beginn und Ende angeben.", "error");
    if (endIso <= startIso) return toast("Das Ende muss nach dem Beginn liegen.", "error");
    if (!form.hunter.trim()) return toast("Bitte einen Jäger / Namen angeben.", "error");
    onSubmit({
      marker_id: marker.id,
      marker_name: marker.data?.name || MarkerLabel(marker),
      start_at: startIso,
      end_at: endIso,
      hunter: form.hunter.trim(),
      note: form.note.trim(),
    });
    onClose();
  };

  function MarkerLabel(marker) {
    const def = MARKER_TYPES[marker.data?.type] || MARKER_TYPES.sonstiges;
    return `${def.label}${marker.data?.name ? ` – ${marker.data.name}` : ""}`;
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? "Ansitz bearbeiten" : "Ansitz planen"}
      subtitle="Einrichtung und Zeitfenster reservieren"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="booking-form" className="btn btn-primary" disabled={!markers.length}>
            Speichern
          </button>
        </>
      }
    >
      {!markers.length ? (
        <p className="form-hint-box">
          Bitte zuerst auf der Karte eine Einrichtung (z. B. Kanzel oder Hochsitz) anlegen.
        </p>
      ) : null}
      <form id="booking-form" className="form-grid" onSubmit={submit}>
        <Field label="Einrichtung">
          <select value={form.marker_id} onChange={updateField(setForm, "marker_id")}>
            {markers.map((m) => (
              <option key={m.id} value={m.id}>
                {MarkerLabel(m)}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-row-2">
          <Field label="Datum">
            <input type="date" value={form.date} onChange={updateField(setForm, "date")} required />
          </Field>
          <Field label="Jäger / Name">
            <input
              type="text"
              value={form.hunter}
              onChange={updateField(setForm, "hunter")}
              maxLength={60}
              required
            />
          </Field>
        </div>
        <div className="form-row-2">
          <Field label="Beginn">
            <input type="time" value={form.start} onChange={updateField(setForm, "start")} required />
          </Field>
          <Field label="Ende">
            <input type="time" value={form.end} onChange={updateField(setForm, "end")} required />
          </Field>
        </div>
        {conflict ? (
          <p className="form-warning">
            ⚠️ Überschneidung mit „{conflict.data?.hunter}“ ({formatDateTime(conflict.data?.start_at)} –{" "}
            {formatDateTime(conflict.data?.end_at)}). Bitte prüfen.
          </p>
        ) : null}
        <Field label="Notiz (optional)">
          <textarea
            rows={2}
            value={form.note}
            onChange={updateField(setForm, "note")}
            placeholder="z. B. Ansitz auf Schwarzwild"
            maxLength={400}
          />
        </Field>
      </form>
    </Modal>
  );
}

export function TaskFormModal({ open, onClose, initial, onSubmit }) {
  const { users, user, toast } = useApp();
  const [form, setForm] = useInitialForm(open, () => ({
    title: initial?.data?.title || "",
    due_date: initial?.data?.due_date || "",
    assignee: initial?.data?.assignee ?? user?.display_name ?? "",
    note: initial?.data?.note || "",
    done: Boolean(initial?.data?.done),
  }));

  const submit = (event) => {
    event.preventDefault();
    const title = form.title.trim();
    if (!title) return toast("Bitte einen Aufgabentitel angeben.", "error");
    if (title.length > 120) return toast("Titel ist zu lang (max. 120 Zeichen).", "error");
    onSubmit({
      title,
      due_date: form.due_date || "",
      assignee: form.assignee.trim(),
      note: form.note.trim(),
      done: Boolean(form.done),
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? "Aufgabe bearbeiten" : "Neue Aufgabe"}
      subtitle="Revierarbeit, Termine und Zuständigkeiten"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="task-form" className="btn btn-primary">
            Speichern
          </button>
        </>
      }
    >
      <form id="task-form" className="form-grid" onSubmit={submit}>
        <Field label="Aufgabe">
          <input
            type="text"
            value={form.title}
            onChange={updateField(setForm, "title")}
            placeholder="z. B. Kanzel streichen"
            maxLength={120}
            required
          />
        </Field>
        <div className="form-row-2">
          <Field label="Fällig am (optional)">
            <input type="date" value={form.due_date} onChange={updateField(setForm, "due_date")} />
          </Field>
          <Field label="Zuständig">
            <input
              type="text"
              list="rc-users-list"
              value={form.assignee}
              onChange={updateField(setForm, "assignee")}
              maxLength={60}
            />
            <datalist id="rc-users-list">
              {users.map((u) => (
                <option key={u.id} value={u.display_name} />
              ))}
            </datalist>
          </Field>
        </div>
        <Field label="Notiz (optional)">
          <textarea
            rows={2}
            value={form.note}
            onChange={updateField(setForm, "note")}
            placeholder="Material, Ort, Details …"
            maxLength={500}
          />
        </Field>
        <label className="checkbox-row">
          <input type="checkbox" checked={form.done} onChange={updateField(setForm, "done")} />
          <span>Bereits erledigt</span>
        </label>
      </form>
    </Modal>
  );
}


export function WeaponFormModal({ open, onClose, initial, onSubmit }) {
  const { toast } = useApp();
  const [form, setForm] = useInitialForm(open, () => ({
    name: initial?.data?.name || "",
    weapon_type: initial?.data?.weapon_type || "Büchse",
    caliber: initial?.data?.caliber || "",
    serial: initial?.data?.serial || "",
    optic: initial?.data?.optic || "",
    notes: initial?.data?.notes || "",
  }));

  const submit = (event) => {
    event.preventDefault();
    const name = form.name.trim();
    if (!name) return toast("Bitte einen Namen für die Waffe angeben.", "error");
    if (name.length > 80) return toast("Name ist zu lang (max. 80 Zeichen).", "error");
    onSubmit({
      name,
      weapon_type: form.weapon_type || "Büchse",
      caliber: form.caliber.trim(),
      serial: form.serial.trim(),
      optic: form.optic.trim(),
      notes: form.notes.trim(),
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? "Waffe bearbeiten" : "Neue Waffe"}
      subtitle="Büchse, Flinte, Kaliber und Optik für die Abschussdokumentation"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="weapon-form" className="btn btn-primary">
            Speichern
          </button>
        </>
      }
    >
      <form id="weapon-form" className="form-grid" onSubmit={submit}>
        <div className="form-row-2">
          <Field label="Name">
            <input
              type="text"
              value={form.name}
              onChange={updateField(setForm, "name")}
              placeholder="z. B. Büchse .308"
              maxLength={80}
              required
            />
          </Field>
          <Field label="Art">
            <select value={form.weapon_type} onChange={updateField(setForm, "weapon_type")}>
              {WEAPON_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="form-row-2">
          <Field label="Kaliber">
            <input
              type="text"
              value={form.caliber}
              onChange={updateField(setForm, "caliber")}
              placeholder="z. B. .308 Win"
              maxLength={40}
            />
          </Field>
          <Field label="Optik (optional)">
            <input
              type="text"
              value={form.optic}
              onChange={updateField(setForm, "optic")}
              placeholder="z. B. 2,5–10×50"
              maxLength={80}
            />
          </Field>
        </div>
        <Field label="Seriennummer (optional)">
          <input
            type="text"
            value={form.serial}
            onChange={updateField(setForm, "serial")}
            placeholder="Nur falls gewünscht"
            maxLength={60}
          />
        </Field>
        <Field label="Notizen (optional)">
          <textarea
            rows={2}
            value={form.notes}
            onChange={updateField(setForm, "notes")}
            placeholder="Munition, Einschießen, Besonderheiten …"
            maxLength={500}
          />
        </Field>
      </form>
    </Modal>
  );
}

export function DiaryFormModal({ open, onClose, initial, onSubmit }) {
  const { items, user, weather, toast } = useApp();
  const currentTemp =
    weather && weather.temp !== undefined && weather.temp !== null ? Math.round(Number(weather.temp)) : "";
  const currentWind = weather ? formatWind(weather.wind, weather.wind_dir) : "";
  const currentWeatherLabel = weather ? weatherInfo(weather.code).label : "";
  const markers = useMemo(
    () =>
      Object.values(items)
        .filter((i) => !i.deleted && i.kind === "marker")
        .sort((a, b) => String(a.data?.name || "").localeCompare(String(b.data?.name || ""), "de")),
    [items]
  );
  const [form, setForm] = useInitialForm(open, () => ({
    hunt_type: initial?.data?.hunt_type || "ansitz",
    occurred_at: initial?.data?.occurred_at
      ? toLocalInput(new Date(initial.data.occurred_at))
      : toLocalInput(new Date()),
    end_at: initial?.data?.end_at ? toLocalInput(new Date(initial.data.end_at)) : "",
    marker_id: initial?.data?.marker_id || "",
    place: initial?.data?.place || "",
    hunter: initial?.data?.hunter || user?.display_name || "",
    weather: initial?.data?.weather || currentWeatherLabel || "",
    temperature_c: initial?.data?.temperature_c ?? currentTemp,
    wind: initial?.data?.wind || currentWind || "",
    distance_m: initial?.data?.distance_m ?? "",
    photos: Array.isArray(initial?.data?.photos) ? initial.data.photos : [],
    observation: initial?.data?.observation || "",
    harvest: initial?.data?.harvest || "",
    notes: initial?.data?.notes || "",
  }));

  const applyCurrentWeather = () => {
    if (!weather) return toast("Noch kein Wetterstand geladen – bitte online öffnen.", "info");
    const info = weatherInfo(weather.code);
    setForm((prev) => ({
      ...prev,
      weather: info.label,
      temperature_c:
        weather.temp !== undefined && weather.temp !== null ? Math.round(Number(weather.temp)) : prev.temperature_c,
      wind:
        weather.wind !== undefined && weather.wind !== null
          ? formatWind(weather.wind, weather.wind_dir)
          : prev.wind,
    }));
  };

  const submit = (event) => {
    event.preventDefault();
    const occurred = fromLocalInput(form.occurred_at);
    const ended = form.end_at ? fromLocalInput(form.end_at) : null;
    if (!occurred) return toast("Bitte Datum und Beginn angeben.", "error");
    if (form.end_at && !ended) return toast("Bitte ein gültiges Ende angeben.", "error");
    if (ended && ended <= occurred) return toast("Das Ende muss nach dem Beginn liegen.", "error");
    const tempRaw = String(form.temperature_c ?? "").replace(",", ".").trim();
    const temperature = tempRaw === "" ? null : Number(tempRaw);
    if (temperature !== null && (!Number.isFinite(temperature) || temperature < -50 || temperature > 60))
      return toast("Temperatur muss zwischen -50 und 60 °C liegen.", "error");
    const distanceRaw = String(form.distance_m ?? "").replace(",", ".").trim();
    const distance = distanceRaw === "" ? null : Number(distanceRaw);
    if (distance !== null && (!Number.isFinite(distance) || distance < 0 || distance > 2000))
      return toast("Entfernung muss zwischen 0 und 2000 m liegen.", "error");
    const marker = markers.find((m) => m.id === form.marker_id) || null;
    const place = form.place.trim();
    if (!place && !marker) return toast("Bitte Einrichtung wählen oder einen Ort angeben.", "error");
    onSubmit({
      hunt_type: form.hunt_type,
      occurred_at: occurred,
      end_at: ended,
      marker_id: marker?.id || "",
      marker_name: marker?.data?.name || "",
      place: place || marker?.data?.name || "",
      hunter: form.hunter.trim(),
      weather: form.weather.trim(),
      temperature_c: temperature === null ? null : Number(temperature.toFixed(1)),
      wind: form.wind.trim(),
      distance_m: distance === null ? null : Math.round(distance),
      photos: form.photos,
      observation: form.observation.trim(),
      harvest: form.harvest.trim(),
      notes: form.notes.trim(),
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? "Tagebucheintrag bearbeiten" : "Neuer Tagebucheintrag"}
      subtitle="Ansitz, Pirsch oder Jagderlebnis mit Anblick, Wetter und Abschuss"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="diary-form" className="btn btn-primary">
            Speichern
          </button>
        </>
      }
    >
      <form id="diary-form" className="form-grid" onSubmit={submit}>
        <div className="form-row-2">
          <Field label="Jagdart">
            <select value={form.hunt_type} onChange={updateField(setForm, "hunt_type")}>
              {Object.entries(DIARY_HUNT_TYPES).map(([key, def]) => (
                <option key={key} value={key}>
                  {def.emoji} {def.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Beginn">
            <input
              type="datetime-local"
              value={form.occurred_at}
              onChange={updateField(setForm, "occurred_at")}
              required
            />
          </Field>
        </div>
        <div className="form-row-2">
          <Field label="Ende (optional)">
            <input
              type="datetime-local"
              value={form.end_at}
              onChange={updateField(setForm, "end_at")}
            />
          </Field>
          <Field label="Jäger / Begleitung">
            <input
              type="text"
              value={form.hunter}
              onChange={updateField(setForm, "hunter")}
              maxLength={80}
              placeholder="z. B. Max Jäger"
            />
          </Field>
        </div>
        <div className="form-row-2">
          <Field label="Einrichtung (optional)">
            <select value={form.marker_id} onChange={updateField(setForm, "marker_id")}>
              <option value="">— freie Ortsangabe —</option>
              {markers.map((marker) => (
                <option key={marker.id} value={marker.id}>
                  {marker.data?.name || "Einrichtung"}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Ort / Revierteil">
            <input
              type="text"
              value={form.place}
              onChange={updateField(setForm, "place")}
              maxLength={100}
              placeholder="z. B. Waldwiese am Bach"
            />
          </Field>
        </div>
        <div className="form-row-2">
          <Field label="Wetter">
            <input
              type="text"
              list="rc-weather-presets"
              value={form.weather}
              onChange={updateField(setForm, "weather")}
              maxLength={60}
              placeholder="z. B. Bewölkt"
            />
            <datalist id="rc-weather-presets">
              {DIARY_WEATHER_PRESETS.map((preset) => (
                <option key={preset} value={preset} />
              ))}
            </datalist>
          </Field>
          <Field label="Temperatur (°C)">
            <input
              type="text"
              inputMode="decimal"
              value={form.temperature_c}
              onChange={updateField(setForm, "temperature_c")}
              placeholder="z. B. 4"
            />
          </Field>
        </div>
        <Field label="Wind (optional)">
          <input
            type="text"
            value={form.wind}
            onChange={updateField(setForm, "wind")}
            maxLength={60}
            placeholder="z. B. NW 14 km/h"
          />
        </Field>
        <div className="diary-weather-row">
          <button type="button" className="btn btn-small btn-secondary" onClick={applyCurrentWeather}>
            🌤️ Aktuelles Revierwetter übernehmen
          </button>
        </div>
        <Field label="Entfernung in m (optional)">
          <input
            type="text"
            inputMode="decimal"
            value={form.distance_m}
            onChange={updateField(setForm, "distance_m")}
            placeholder="z. B. 120 – auf der Karte messen und übernehmen"
          />
        </Field>
        <LastMeasureButton onUse={(meters) => setForm((prev) => ({ ...prev, distance_m: String(meters) }))} />
        <PhotoInput
          photos={form.photos}
          onChange={(photos) => setForm((prev) => ({ ...prev, photos }))}
        />
        <Field label="Anblick / Beobachtungen">
          <textarea
            rows={3}
            value={form.observation}
            onChange={updateField(setForm, "observation")}
            placeholder="Was hast du gesehen? Wildart, Stückzahl, Verhalten, Wechsel …"
            maxLength={2000}
          />
        </Field>
        <Field label="Abschuss / Strecke (optional)">
          <textarea
            rows={2}
            value={form.harvest}
            onChange={updateField(setForm, "harvest")}
            placeholder="Wildart, Schussentfernung, Fluchtstrecke, Waffe …"
            maxLength={1200}
          />
        </Field>
        <Field label="Notizen / Besonderheiten (optional)">
          <textarea
            rows={2}
            value={form.notes}
            onChange={updateField(setForm, "notes")}
            placeholder="Stimmung, Wetterwechsel, Revierarbeiten, Hinweise für morgen …"
            maxLength={1200}
          />
        </Field>
      </form>
    </Modal>
  );
}

export const DAMAGE_TYPES = [
  { key: "wildschaden", label: "Wildschaden (Feld/Wiese)" },
  { key: "fallwild", label: "Fallwild" },
  { key: "zaunschaden", label: "Zaun- / Verbissschaden" },
  { key: "ernteschaden", label: "Ernteschaden" },
  { key: "sonstiges", label: "Sonstiges" },
];

export const DAMAGE_STATUS = [
  { key: "offen", label: "Offen" },
  { key: "in_bearbeitung", label: "In Bearbeitung" },
  { key: "erledigt", label: "Erledigt" },
];

export function DamageFormModal({ open, onClose, initial, onSubmit }) {
  const { revier, user, toast } = useApp();
  const [form, setForm] = useInitialForm(open, () => ({
    title: initial?.data?.title || "",
    damage_type: initial?.data?.damage_type || "wildschaden",
    species: initial?.data?.species || "",
    detected_at: initial?.data?.detected_at
      ? toLocalInput(new Date(initial.data.detected_at))
      : toLocalInput(new Date()),
    status: initial?.data?.status || "offen",
    reporter: initial?.data?.reporter || user?.display_name || "",
    place: initial?.data?.place || "",
    description: initial?.data?.description || "",
    photos: Array.isArray(initial?.data?.photos) ? initial.data.photos : [],
    ...coordDefaults(revier, initial?.data),
  }));

  const submit = (event) => {
    event.preventDefault();
    const title = form.title.trim();
    const detected = fromLocalInput(form.detected_at);
    const lat = parseCoord(form.lat);
    const lng = parseCoord(form.lng);
    if (!title) return toast("Bitte einen Titel / eine Bezeichnung angeben.", "error");
    if (!detected) return toast("Bitte Datum und Uhrzeit angeben.", "error");
    if (!form.place.trim()) return toast("Bitte einen Ort / Revierteil angeben.", "error");
    if (!Number.isFinite(lat) || lat < -90 || lat > 90)
      return toast("Breitengrad muss zwischen -90 und 90 liegen.", "error");
    if (!Number.isFinite(lng) || lng < -180 || lng > 180)
      return toast("Längengrad muss zwischen -180 und 180 liegen.", "error");
    onSubmit({
      title,
      damage_type: form.damage_type,
      species: form.species,
      detected_at: detected,
      status: form.status,
      reporter: form.reporter.trim(),
      place: form.place.trim(),
      description: form.description.trim(),
      photos: form.photos,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? "Meldung bearbeiten" : "Neue Wildschaden-Meldung"}
      subtitle="Schaden oder Fallwild mit Foto, Ort und Status dokumentieren"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" form="damage-form" className="btn btn-primary">
            Speichern
          </button>
        </>
      }
    >
      <form id="damage-form" className="form-grid" onSubmit={submit}>
        <Field label="Titel / Bezeichnung">
          <input
            type="text"
            value={form.title}
            onChange={updateField(setForm, "title")}
            placeholder="z. B. Wildschaden Maisfeld am Waldrand"
            maxLength={120}
            required
          />
        </Field>
        <div className="form-row-2">
          <Field label="Art">
            <select value={form.damage_type} onChange={updateField(setForm, "damage_type")}>
              {DAMAGE_TYPES.map((type) => (
                <option key={type.key} value={type.key}>
                  {type.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select value={form.status} onChange={updateField(setForm, "status")}>
              {DAMAGE_STATUS.map((status) => (
                <option key={status.key} value={status.key}>
                  {status.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="form-row-2">
          <Field label="Wildart (optional)">
            <select value={form.species} onChange={updateField(setForm, "species")}>
              <option value="">— keine Angabe —</option>
              {Object.entries(SPECIES).map(([key, def]) => (
                <option key={key} value={key}>
                  {def.emoji} {def.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Datum & Uhrzeit">
            <input
              type="datetime-local"
              value={form.detected_at}
              onChange={updateField(setForm, "detected_at")}
              required
            />
          </Field>
        </div>
        <div className="form-row-2">
          <Field label="Ort / Flur / Revierteil">
            <input
              type="text"
              value={form.place}
              onChange={updateField(setForm, "place")}
              placeholder="z. B. Feldrand Buchenhang"
              maxLength={120}
              required
            />
          </Field>
          <Field label="Gemeldet von">
            <input
              type="text"
              value={form.reporter}
              onChange={updateField(setForm, "reporter")}
              maxLength={80}
            />
          </Field>
        </div>
        <div className="form-row-2">
          <Field label="Breitengrad">
            <input
              type="text"
              inputMode="decimal"
              value={form.lat}
              onChange={updateField(setForm, "lat")}
            />
          </Field>
          <Field label="Längengrad">
            <input
              type="text"
              inputMode="decimal"
              value={form.lng}
              onChange={updateField(setForm, "lng")}
            />
          </Field>
        </div>
        <Field label="Beschreibung (optional)">
          <textarea
            rows={3}
            value={form.description}
            onChange={updateField(setForm, "description")}
            placeholder="Umfang, betroffene Fläche, Schadensbild, Zeugen …"
            maxLength={1500}
          />
        </Field>
        <PhotoInput
          photos={form.photos}
          onChange={(photos) => setForm((prev) => ({ ...prev, photos }))}
        />
      </form>
    </Modal>
  );
}
