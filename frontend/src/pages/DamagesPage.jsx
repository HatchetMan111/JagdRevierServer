import React, { useMemo, useState } from "react";

import { CommentsButton } from "../components/Comments";
import { DAMAGE_STATUS, DAMAGE_TYPES, DamageFormModal } from "../components/forms";
import { PhotoGallery } from "../components/Photos";
import { ConfirmDialog, EmptyState, PageHeader } from "../components/ui";
import { formatDateTime, getSpecies } from "../constants";
import { useApp } from "../store";

function statusLabel(key) {
  return DAMAGE_STATUS.find((s) => s.key === key)?.label || key || "Offen";
}

export default function DamagesPage() {
  const { items, upsertItem, deleteItem, user, toast } = useApp();
  const [modal, setModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");

  const damages = useMemo(
    () =>
      Object.values(items)
        .filter((item) => !item.deleted && item.kind === "damage")
        .sort((a, b) => String(b.data?.detected_at || "").localeCompare(String(a.data?.detected_at || ""))),
    [items]
  );

  const filtered = useMemo(
    () =>
      statusFilter === "all"
        ? damages
        : damages.filter((item) => (item.data?.status || "offen") === statusFilter),
    [damages, statusFilter]
  );

  const openCount = damages.filter((d) => (d.data?.status || "offen") === "offen").length;
  const progressCount = damages.filter((d) => d.data?.status === "in_bearbeitung").length;
  const doneCount = damages.filter((d) => d.data?.status === "erledigt").length;
  const canWrite = user && user.role !== "guest";

  const setStatus = (item, status) => {
    const saved = upsertItem("damage", { ...(item.data || {}), status }, item.id);
    if (saved) toast(`Status: ${statusLabel(status)}.`, "success");
  };

  return (
    <div className="page">
      <PageHeader
        icon="🚧"
        title="Wildschaden"
        subtitle="Meldungen mit Foto, Ort und Status dokumentieren"
        actions={
          canWrite ? (
            <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
              ＋ Meldung
            </button>
          ) : null
        }
      />

      {damages.length ? (
        <>
          <div className="stat-grid">
            <div className="stat-card">
              <span className="stat-value">{openCount}</span>
              <span className="stat-label">Offen</span>
            </div>
            <div className="stat-card">
              <span className="stat-value">{progressCount}</span>
              <span className="stat-label">In Bearbeitung</span>
            </div>
            <div className="stat-card">
              <span className="stat-value">{doneCount}</span>
              <span className="stat-label">Erledigt</span>
            </div>
          </div>
          <div className="toolbar-row">
            <span className="field-label">Status filtern:</span>
            <div className="species-chips">
              {[{ key: "all", label: "Alle" }, ...DAMAGE_STATUS].map((status) => (
                <button
                  key={status.key}
                  type="button"
                  className={`filter-chip${statusFilter === status.key ? " is-active" : ""}`}
                  onClick={() => setStatusFilter(status.key)}
                >
                  {status.label}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : null}

      {!damages.length ? (
        <EmptyState
          emoji="🚧"
          title="Noch keine Wildschaden-Meldungen"
          text="Erfasse Wildschäden, Fallwild oder Zaunschäden mit Foto, Ort und Status – so behält die Reviergemeinschaft den Überblick."
          action={
            canWrite ? (
              <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
                Erste Meldung erfassen
              </button>
            ) : null
          }
        />
      ) : !filtered.length ? (
        <EmptyState emoji="🔍" title="Keine Meldungen" text="Keine Meldung passt zum gewählten Status." />
      ) : (
        <div className="card-list">
          {filtered.map((item) => {
            const d = item.data || {};
            const status = d.status || "offen";
            const type = DAMAGE_TYPES.find((t) => t.key === d.damage_type);
            return (
              <article key={item.id} className="event-card damage-card">
                <div className="event-emoji" aria-hidden="true">
                  🚧
                </div>
                <div className="event-main">
                  <div className="event-title-row">
                    <h2>{d.title}</h2>
                    <span className={`pill${status === "offen" ? " pill-danger" : ""}`}>
                      {statusLabel(status)}
                    </span>
                  </div>
                  <p className="event-meta">
                    {formatDateTime(d.detected_at)} · {type?.label || "Wildschaden"}
                    {d.species ? ` · ${getSpecies(d.species).label}` : ""}
                    {d.place ? ` · ${d.place}` : ""}
                  </p>
                  {d.reporter ? <p className="event-meta">Gemeldet von {d.reporter}</p> : null}
                  {d.description ? <p className="event-note">{d.description}</p> : null}
                  <PhotoGallery photos={d.photos || []} />
                  <p className="event-coords">
                    {Number(d.lat).toFixed(5)}° N, {Number(d.lng).toFixed(5)}° O
                  </p>
                </div>
                <div className="event-actions">
                  <CommentsButton target={item} />
                  {canWrite && status !== "erledigt" ? (
                    <button
                      type="button"
                      className="btn btn-small btn-secondary"
                      onClick={() => setStatus(item, "erledigt")}
                    >
                      ✓ Erledigt
                    </button>
                  ) : null}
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

      <DamageFormModal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        initial={modal?.mode === "edit" ? modal.item : null}
        onSubmit={(data) => {
          const saved =
            modal?.mode === "edit"
              ? upsertItem("damage", data, modal.item.id)
              : upsertItem("damage", data);
          if (saved) toast(modal?.mode === "edit" ? "Meldung aktualisiert." : "Meldung gespeichert.", "success");
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Meldung löschen?"
        message={
          deleteTarget
            ? `„${deleteTarget.data?.title}“ wird für alle Nutzer gelöscht.`
            : ""
        }
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteItem(deleteTarget.id);
            toast("Meldung gelöscht.", "success");
          }
        }}
      />
    </div>
  );
}
