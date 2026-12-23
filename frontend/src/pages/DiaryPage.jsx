import React, { useMemo, useState } from "react";

import { CommentsButton } from "../components/Comments";
import { DiaryFormModal } from "../components/forms";
import { PhotoGallery } from "../components/Photos";
import { ConfirmDialog, EmptyState, PageHeader } from "../components/ui";
import { diaryToCsv, downloadText, formatDateTime, formatDistance, getDiaryType } from "../constants";
import { exportDiaryPdf } from "../pdf";
import { useApp } from "../store";

function monthLabel(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Ohne Datum";
  const text = date.toLocaleDateString("de-DE", { month: "long", year: "numeric" });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function timeOnly(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
}

export default function DiaryPage() {
  const { items, revier, upsertItem, deleteItem, user, toast } = useApp();
  const [modal, setModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [query, setQuery] = useState("");

  const entries = useMemo(
    () =>
      Object.values(items)
        .filter((item) => !item.deleted && item.kind === "diary")
        .sort((a, b) => String(b.data?.occurred_at || "").localeCompare(String(a.data?.occurred_at || ""))),
    [items]
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return entries;
    return entries.filter((item) => {
      const d = item.data || {};
      const haystack = [
        getDiaryType(d.hunt_type).label,
        d.place,
        d.marker_name,
        d.hunter,
        d.weather,
        d.observation,
        d.harvest,
        d.notes,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [entries, query]);

  const groups = useMemo(() => {
    const map = new Map();
    for (const item of filtered) {
      const label = monthLabel(item.data?.occurred_at);
      if (!map.has(label)) map.set(label, []);
      map.get(label).push(item);
    }
    return [...map.entries()];
  }, [filtered]);

  const withHarvest = entries.filter((item) => Boolean(String(item.data?.harvest || "").trim())).length;
  const withObservation = entries.filter((item) => Boolean(String(item.data?.observation || "").trim())).length;
  const canWrite = user && user.role !== "guest";

  const exportCsv = () => {
    if (!entries.length) return;
    const stamp = new Date().toISOString().slice(0, 10);
    downloadText(`jagdtagebuch-${stamp}.csv`, diaryToCsv(entries));
    toast("Jagdtagebuch als CSV exportiert.", "success");
  };

  const printDiary = () => {
    if (!entries.length) return;
    window.print();
  };

  const exportPdf = () => {
    if (!entries.length) return;
    exportDiaryPdf(entries, revier?.name || "Mein Revier");
    toast("Jagdtagebuch als PDF exportiert.", "success");
  };

  return (
    <div className="page diary-page">
      <PageHeader
        icon="📖"
        title="Jagdtagebuch"
        subtitle="Ansitze, Pirschgänge und Jagderlebnisse chronologisch festhalten"
        actions={
          <div className="action-group">
            {entries.length ? (
              <>
                <button type="button" className="btn btn-secondary no-print" onClick={printDiary}>
                  🖨️ Drucken
                </button>
                <button type="button" className="btn btn-secondary no-print" onClick={exportPdf}>
                  📄 PDF
                </button>
                <button type="button" className="btn btn-secondary no-print" onClick={exportCsv}>
                  ⬇ CSV-Export
                </button>
              </>
            ) : null}
            {canWrite ? (
              <button
                type="button"
                className="btn btn-primary no-print"
                onClick={() => setModal({ mode: "new" })}
              >
                ＋ Eintrag
              </button>
            ) : null}
          </div>
        }
      />

      {entries.length > 0 ? (
        <>
          <div className="stat-grid">
            <div className="stat-card">
              <span className="stat-value">{entries.length}</span>
              <span className="stat-label">Tagebucheinträge</span>
            </div>
            <div className="stat-card">
              <span className="stat-value">{withObservation}</span>
              <span className="stat-label">mit Anblick</span>
            </div>
            <div className="stat-card">
              <span className="stat-value">{withHarvest}</span>
              <span className="stat-label">mit Abschuss</span>
            </div>
          </div>

          <div className="toolbar-row no-print">
            <input
              type="search"
              className="search-input"
              placeholder="Ort, Anblick, Abschuss, Notiz suchen …"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Jagdtagebuch durchsuchen"
            />
          </div>
        </>
      ) : null}

      {!entries.length ? (
        <EmptyState
          emoji="📖"
          title="Noch keine Tagebucheinträge"
          text="Halte jeden Ansitz und jede Pirsch fest: Datum, Ort, Wetter, Anblick, Abschuss und persönliche Notizen. Das Jagdtagebuch bleibt lokal und offline verfügbar."
          action={
            canWrite ? (
              <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
                Ersten Eintrag schreiben
              </button>
            ) : null
          }
        />
      ) : !filtered.length ? (
        <EmptyState emoji="🔍" title="Keine Treffer" text="Kein Tagebucheintrag passt zur Suche." />
      ) : (
        groups.map(([label, groupItems]) => (
          <section key={label} className="section-block diary-month">
            <h2 className="section-title">{label}</h2>
            <div className="card-list">
              {groupItems.map((item) => {
                const d = item.data || {};
                const type = getDiaryType(d.hunt_type);
                const place = d.place || d.marker_name || "Ohne Ortsangabe";
                const weatherBits = [
                  d.weather,
                  d.temperature_c !== null && d.temperature_c !== undefined
                    ? `${Number(d.temperature_c).toFixed(0)} °C`
                    : null,
                  d.wind,
                  d.distance_m !== null && d.distance_m !== undefined
                    ? `📏 ${formatDistance(d.distance_m)}`
                    : null,
                ].filter(Boolean);
                return (
                  <article key={item.id} className="event-card diary-card">
                    <div className="event-emoji" aria-hidden="true">
                      {type.emoji}
                    </div>
                    <div className="event-main">
                      <div className="event-title-row">
                        <h2>{type.label} · {place}</h2>
                        {d.hunter ? <span className="pill">{d.hunter}</span> : null}
                      </div>
                      <p className="event-meta">
                        {formatDateTime(d.occurred_at)}
                        {d.end_at ? ` – ${timeOnly(d.end_at)}` : ""}
                      </p>
                      {weatherBits.length ? (
                        <p className="diary-weather-line">🌤️ {weatherBits.join(" · ")}</p>
                      ) : null}
                      {d.observation ? (
                        <div className="diary-block">
                          <strong>Anblick</strong>
                          <p>{d.observation}</p>
                        </div>
                      ) : null}
                      {d.harvest ? (
                        <div className="diary-block diary-block--harvest">
                          <strong>Abschuss / Strecke</strong>
                          <p>{d.harvest}</p>
                        </div>
                      ) : null}
                      {d.notes ? <p className="event-note">{d.notes}</p> : null}
                      <PhotoGallery photos={d.photos || []} />
                    </div>
                    <div className="event-actions no-print">
                      <CommentsButton target={item} />
                      {canWrite ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-small btn-secondary"
                            onClick={() => setModal({ mode: "edit", item })}
                          >
                            Bearbeiten
                          </button>
                          <button
                            type="button"
                            className="btn btn-small btn-danger-ghost"
                            onClick={() => setDeleteTarget(item)}
                          >
                            Löschen
                          </button>
                        </>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))
      )}

      <DiaryFormModal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        initial={modal?.mode === "edit" ? modal.item : null}
        onSubmit={(data) => {
          const saved =
            modal?.mode === "edit"
              ? upsertItem("diary", data, modal.item.id)
              : upsertItem("diary", data);
          if (saved) toast(modal?.mode === "edit" ? "Tagebucheintrag aktualisiert." : "Tagebucheintrag gespeichert.", "success");
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Tagebucheintrag löschen?"
        message={
          deleteTarget
            ? `Der Eintrag vom ${formatDateTime(deleteTarget.data?.occurred_at)} wird für alle Nutzer gelöscht.`
            : ""
        }
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteItem(deleteTarget.id);
            toast("Tagebucheintrag gelöscht.", "success");
          }
        }}
      />
    </div>
  );
}
