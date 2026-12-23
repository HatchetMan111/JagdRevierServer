import React, { useMemo, useState } from "react";

import { CommentsButton } from "../components/Comments";
import { SightingFormModal } from "../components/forms";
import { PhotoGallery } from "../components/Photos";
import { ConfirmDialog, EmptyState, PageHeader } from "../components/ui";
import { entryWeatherText, formatDateTime, formatDistance, getSpecies } from "../constants";
import { useApp } from "../store";

export default function SightingsPage() {
  const { items, upsertItem, deleteItem, user, toast } = useApp();
  const [modal, setModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [query, setQuery] = useState("");

  const sightings = useMemo(
    () =>
      Object.values(items)
        .filter((item) => !item.deleted && item.kind === "sighting")
        .sort((a, b) => String(b.data?.observed_at || "").localeCompare(String(a.data?.observed_at || ""))),
    [items]
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return sightings;
    return sightings.filter((item) => {
      const label = getSpecies(item.data?.species).label.toLowerCase();
      return (
        label.includes(term) ||
        String(item.data?.note || "").toLowerCase().includes(term)
      );
    });
  }, [sightings, query]);

  const totalCount = useMemo(
    () => sightings.reduce((sum, item) => sum + (Number(item.data?.count) || 0), 0),
    [sightings]
  );

  const canWrite = user && user.role !== "guest";

  return (
    <div className="page">
      <PageHeader
        icon="👁️"
        title="Beobachtungen"
        subtitle={`${sightings.length} Sichtungen · ${totalCount} Stück im Revier`}
        actions={
          canWrite ? (
            <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
              ＋ Beobachtung
            </button>
          ) : null
        }
      />

      {sightings.length > 0 ? (
        <div className="toolbar-row">
          <input
            type="search"
            className="search-input"
            placeholder="Wildart oder Notiz suchen …"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Beobachtungen durchsuchen"
          />
        </div>
      ) : null}

      {!sightings.length ? (
        <EmptyState
          emoji="👁️"
          title="Noch keine Beobachtungen"
          text="Halte Sichtungen mit Wildart, Anzahl, Zeit und Ort fest – auf dem Handy oder am Rechner."
          action={
            canWrite ? (
              <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
                Erste Beobachtung erfassen
              </button>
            ) : null
          }
        />
      ) : !filtered.length ? (
        <EmptyState emoji="🔍" title="Keine Treffer" text="Keine Beobachtung passt zur Suche." />
      ) : (
        <div className="card-list">
          {filtered.map((item) => {
            const data = item.data || {};
            const sp = getSpecies(data.species);
            return (
              <article key={item.id} className="event-card">
                <div className="event-emoji" aria-hidden="true">
                  {sp.emoji}
                </div>
                <div className="event-main">
                  <div className="event-title-row">
                    <h2>{sp.label}</h2>
                    <span className="pill">{data.count || 1} Stück</span>
                  </div>
                  <p className="event-meta">{formatDateTime(data.observed_at)}</p>
                  {data.distance_m !== null && data.distance_m !== undefined || entryWeatherText(data) ? (
                    <p className="event-meta event-meta--weapon">
                      {data.distance_m !== null && data.distance_m !== undefined
                        ? `📏 ${formatDistance(data.distance_m)}`
                        : null}
                      {data.distance_m !== null && data.distance_m !== undefined && entryWeatherText(data)
                        ? " · "
                        : ""}
                      {entryWeatherText(data) ? `🌡️ ${entryWeatherText(data)}` : ""}
                    </p>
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

      <SightingFormModal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        initial={modal?.mode === "edit" ? modal.item : null}
        onSubmit={(data) => {
          const saved =
            modal?.mode === "edit"
              ? upsertItem("sighting", data, modal.item.id)
              : upsertItem("sighting", data);
          if (saved) toast(modal?.mode === "edit" ? "Beobachtung aktualisiert." : "Beobachtung gespeichert.", "success");
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Beobachtung löschen?"
        message={
          deleteTarget
            ? `${getSpecies(deleteTarget.data?.species).label} vom ${formatDateTime(
                deleteTarget.data?.observed_at
              )} wird für alle Nutzer gelöscht.`
            : ""
        }
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteItem(deleteTarget.id);
            toast("Beobachtung gelöscht.", "success");
          }
        }}
      />
    </div>
  );
}
