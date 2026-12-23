import React, { useEffect, useMemo, useState } from "react";

import {
  AGE_OPTIONS,
  MARKER_TYPES,
  SEX_OPTIONS,
  SPECIES,
  formatDateTime,
  fromLocalInput,
  localDateTime,
  parseCoord,
  toLocalInput,
} from "../constants";
import { useApp } from "../store";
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
  const { revier, toast } = useApp();
  const [form, setForm] = useInitialForm(open, () => ({
    species: initial?.data?.species || "rehwild",
    count: initial?.data?.count ?? 1,
    observed_at: initial?.data?.observed_at
      ? toLocalInput(new Date(initial.data.observed_at))
      : toLocalInput(new Date()),
    note: initial?.data?.note || "",
    ...coordDefaults(revier, coords || initial?.data),
  }));

  const submit = (event) => {
    event.preventDefault();
    const count = Number(form.count);
    const lat = parseCoord(form.lat);
    const lng = parseCoord(form.lng);
    const observed = fromLocalInput(form.observed_at);
    if (!SPECIES[form.species]) return toast("Bitte eine Wildart wählen.", "error");
    if (!Number.isInteger(count) || count < 1 || count > 999)
      return toast("Anzahl muss zwischen 1 und 999 liegen.", "error");
    if (!observed) return toast("Bitte Datum und Uhrzeit angeben.", "error");
    if (!Number.isFinite(lat) || lat < -90 || lat > 90)
      return toast("Breitengrad muss zwischen -90 und 90 liegen.", "error");
    if (!Number.isFinite(lng) || lng < -180 || lng > 180)
      return toast("Längengrad muss zwischen -180 und 180 liegen.", "error");
    onSubmit({
      species: form.species,
      count,
      observed_at: observed,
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
  const { revier, toast } = useApp();
  const [form, setForm] = useInitialForm(open, () => ({
    species: initial?.data?.species || "rehwild",
    sex: initial?.data?.sex || "unbekannt",
    age: initial?.data?.age || "unbekannt",
    weight_kg: initial?.data?.weight_kg ?? "",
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
    if (!SPECIES[form.species]) return toast("Bitte eine Wildart wählen.", "error");
    if (!hunted) return toast("Bitte Datum und Uhrzeit angeben.", "error");
    if (weight !== null && (!Number.isFinite(weight) || weight < 0 || weight > 1000))
      return toast("Gewicht muss zwischen 0 und 1000 kg liegen.", "error");
    if (!Number.isFinite(lat) || lat < -90 || lat > 90)
      return toast("Breitengrad muss zwischen -90 und 90 liegen.", "error");
    if (!Number.isFinite(lng) || lng < -180 || lng > 180)
      return toast("Längengrad muss zwischen -180 und 180 liegen.", "error");
    onSubmit({
      species: form.species,
      sex: form.sex,
      age: form.age,
      weight_kg: weight === null ? null : Number(weight.toFixed(1)),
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
