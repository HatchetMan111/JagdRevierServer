import React, { useMemo, useState } from "react";

import { CommentsButton } from "../components/Comments";
import { KillFormModal } from "../components/forms";
import { PhotoGallery } from "../components/Photos";
import { ConfirmDialog, EmptyState, PageHeader } from "../components/ui";
import { downloadText, entryWeatherText, formatDateTime, getSpecies, killsToCsv } from "../constants";
import { exportKillsPdf } from "../pdf";
import { useApp } from "../store";

export default function KillsPage() {
  const { items, revier, upsertItem, deleteItem, user, toast } = useApp();
  const [modal, setModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [query, setQuery] = useState("");

  const kills = useMemo(
    () =>
      Object.values(items)
        .filter((item) => !item.deleted && item.kind === "kill")
        .sort((a, b) => String(b.data?.hunted_at || "").localeCompare(String(a.data?.hunted_at || ""))),
    [items]
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return kills;
    return kills.filter((item) => {
      const d = item.data || {};
      const label = getSpecies(d.species).label.toLowerCase();
      const haystack = [label, d.note, d.weapon_name, d.caliber, d.hunter, d.sex, d.age]
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [kills, query]);

  const bySpecies = useMemo(() => {
    const counts = new Map();
    for (const item of kills) {
      const key = item.data?.species || "sonstiges";
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()]
      .map(([species, count]) => ({ species, count, label: getSpecies(species).label }))
      .sort((a, b) => b.count - a.count);
  }, [kills]);

  const totalWeight = useMemo(
    () =>
      kills.reduce((sum, item) => {
        const w = Number(item.data?.weight_kg);
        return sum + (Number.isFinite(w) ? w : 0);
      }, 0),
    [kills]
  );

  const exportCsv = () => {
    if (!kills.length) return;
    const stamp = new Date().toISOString().slice(0, 10);
    downloadText(`streckenliste-${stamp}.csv`, killsToCsv(kills));
    toast("Streckenliste als CSV exportiert.", "success");
  };

  const exportPdf = () => {
    if (!kills.length) return;
    exportKillsPdf(kills, revier?.name || "Mein Revier");
    toast("Streckenliste als PDF exportiert.", "success");
  };

  const canWrite = user && user.role !== "guest";

  return (
    <div className="page">
      <PageHeader
        icon="🎯"
        title="Strecke"
        subtitle="Abschüsse und Fallwild dokumentieren"
        actions={
          <div className="action-group">
            {kills.length ? (
              <>
                <button type="button" className="btn btn-secondary" onClick={exportPdf}>
                  📄 PDF
                </button>
                <button type="button" className="btn btn-secondary" onClick={exportCsv}>
                  ⬇ CSV-Export
                </button>
              </>
            ) : null}
            {canWrite ? (
              <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
                ＋ Eintrag
              </button>
            ) : null}
          </div>
        }
      />

      {kills.length > 0 ? (
        <>
          <div className="stat-grid">
            <div className="stat-card">
              <span className="stat-value">{kills.length}</span>
              <span className="stat-label">Einträge gesamt</span>
            </div>
            <div className="stat-card">
              <span className="stat-value">{bySpecies.length}</span>
              <span className="stat-label">Wildarten</span>
            </div>
            <div className="stat-card">
              <span className="stat-value">{totalWeight.toFixed(1).replace(".", ",")} kg</span>
              <span className="stat-label">erfasstes Gewicht</span>
            </div>
          </div>

          <div className="species-chips">
            {bySpecies.map((entry) => (
              <span key={entry.species} className="species-chip">
                {getSpecies(entry.species).emoji} {entry.label}{" "}
                <strong>{entry.count}</strong>
              </span>
            ))}
          </div>

          <div className="toolbar-row">
            <input
              type="search"
              className="search-input"
              placeholder="Wildart, Waffe, Schütze oder Notiz suchen …"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Streckeneinträge durchsuchen"
            />
          </div>
        </>
      ) : null}

      {!kills.length ? (
        <EmptyState
          emoji="🎯"
          title="Noch keine Streckeneinträge"
          text="Dokumentiere Abschüsse mit Wildart, Geschlecht, Altersklasse, Gewicht und Ort. Die Streckenliste lässt sich als CSV exportieren."
          action={
            canWrite ? (
              <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
                Ersten Eintrag erfassen
              </button>
            ) : null
          }
        />
      ) : !filtered.length ? (
        <EmptyState emoji="🔍" title="Keine Treffer" text="Kein Eintrag passt zur Suche." />
      ) : (
        <div className="card-list">
          {filtered.map((item) => {
            const data = item.data || {};
            const sp = getSpecies(data.species);
            return (
              <article key={item.id} className="event-card event-card--kill">
                <div className="event-emoji" aria-hidden="true">
                  {sp.emoji}
                </div>
                <div className="event-main">
                  <div className="event-title-row">
                    <h2>{sp.label}</h2>
                    {data.weight_kg !== null && data.weight_kg !== undefined ? (
                      <span className="pill">
                        {Number(data.weight_kg).toFixed(1).replace(".", ",")} kg
                      </span>
                    ) : null}
                  </div>
                  <p className="event-meta">
                    {formatDateTime(data.hunted_at)} · {data.sex || "unbekannt"} ·{" "}
                    {data.age || "unbekannt"}
                    {data.area ? ` · Revierteil: ${data.area}` : ""}
                  </p>
                  {data.weapon_name || data.hunter || data.distance_m ? (
                    <p className="event-meta event-meta--weapon">
                      {data.weapon_name
                        ? `🔫 ${data.weapon_name}${data.caliber ? ` (${data.caliber})` : ""}`
                        : null}
                      {data.hunter ? `${data.weapon_name ? " · " : ""}Schütze: ${data.hunter}` : null}
                      {data.distance_m !== null && data.distance_m !== undefined
                        ? ` · ${data.distance_m} m`
                        : ""}
                    </p>
                  ) : null}
                  {entryWeatherText(data) ? (
                    <p className="event-meta event-meta--weapon">🌡️ {entryWeatherText(data)}</p>
                  ) : null}
                  {data.note ? <p className="event-note">{data.note}</p> : null}
                  <PhotoGallery photos={data.photos || []} />
                  <p className="event-coords">
                    {Number(data.lat).toFixed(5)}° N, {Number(data.lng).toFixed(5)}° O
                  </p>
                </div>
                <div className="event-actions">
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
      )}

      <KillFormModal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        initial={modal?.mode === "edit" ? modal.item : null}
        onSubmit={(data) => {
          const saved =
            modal?.mode === "edit"
              ? upsertItem("kill", data, modal.item.id)
              : upsertItem("kill", data);
          if (saved) toast(modal?.mode === "edit" ? "Streckeneintrag aktualisiert." : "Streckeneintrag gespeichert.", "success");
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Streckeneintrag löschen?"
        message={
          deleteTarget
            ? `${getSpecies(deleteTarget.data?.species).label} vom ${formatDateTime(
                deleteTarget.data?.hunted_at
              )} wird für alle Nutzer gelöscht.`
            : ""
        }
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteItem(deleteTarget.id);
            toast("Streckeneintrag gelöscht.", "success");
          }
        }}
      />
    </div>
  );
}
