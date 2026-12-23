import React, { useMemo, useState } from "react";

import { BookingFormModal } from "../components/forms";
import { ConfirmDialog, EmptyState, PageHeader } from "../components/ui";
import { MARKER_TYPES, formatDateTime, formatDateOnly, getMarkerType } from "../constants";
import { useApp } from "../store";

function bookingDate(item) {
  return item.data?.start_at || "";
}

export default function BookingsPage() {
  const { items, upsertItem, deleteItem, user, toast } = useApp();
  const [modal, setModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const bookings = useMemo(
    () =>
      Object.values(items)
        .filter((item) => !item.deleted && item.kind === "booking")
        .sort((a, b) => bookingDate(a).localeCompare(bookingDate(b))),
    [items]
  );

  const nowIso = new Date().toISOString();
  const upcoming = bookings.filter((b) => (b.data?.end_at || "") >= nowIso);
  const past = bookings.filter((b) => (b.data?.end_at || "") < nowIso).reverse();
  const canWrite = user && user.role !== "guest";

  const renderCard = (item, isPast) => {
    const data = item.data || {};
    const marker = items[data.marker_id];
    const markerDef = getMarkerType(marker?.data?.type || "sonstiges");
    const markerName =
      data.marker_name || marker?.data?.name || `${markerDef.label} (gelöscht)`;
    return (
      <article key={item.id} className={`event-card${isPast ? " event-card--past" : ""}`}>
        <div className="event-emoji" aria-hidden="true">
          {markerDef.emoji}
        </div>
        <div className="event-main">
          <div className="event-title-row">
            <h2>{markerName}</h2>
            <span className="pill">{data.hunter || "—"}</span>
          </div>
          <p className="event-meta">
            {formatDateOnly(String(data.start_at || "").slice(0, 10))} ·{" "}
            {new Date(data.start_at).toLocaleTimeString("de-DE", {
              hour: "2-digit",
              minute: "2-digit",
            })}{" "}
            –{" "}
            {new Date(data.end_at).toLocaleTimeString("de-DE", {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
          {data.note ? <p className="event-note">{data.note}</p> : null}
        </div>
        {canWrite ? (
          <div className="event-actions">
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
          </div>
        ) : null}
      </article>
    );
  };

  return (
    <div className="page">
      <PageHeader
        icon="📅"
        title="Ansitz"
        subtitle="Ansitze planen und Einrichtungen reservieren"
        actions={
          canWrite ? (
            <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
              ＋ Ansitz planen
            </button>
          ) : null
        }
      />

      {!bookings.length ? (
        <EmptyState
          emoji="📅"
          title="Noch keine Ansitze geplant"
          text="Reserviere Kanzeln und Hochsitze für bestimmte Zeitfenster – so sieht die Reviergemeinschaft, wer wann wo sitzt."
          action={
            canWrite ? (
              <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: "new" })}>
                Ersten Ansitz planen
              </button>
            ) : null
          }
        />
      ) : (
        <>
          {upcoming.length ? (
            <section className="section-block">
              <h2 className="section-title">Kommende Ansitze</h2>
              <div className="card-list">{upcoming.map((item) => renderCard(item, false))}</div>
            </section>
          ) : null}
          {past.length ? (
            <section className="section-block">
              <h2 className="section-title">Vergangen</h2>
              <div className="card-list">{past.map((item) => renderCard(item, true))}</div>
            </section>
          ) : null}
        </>
      )}

      <BookingFormModal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        initial={modal?.mode === "edit" ? modal.item : null}
        onSubmit={(data) => {
          const saved =
            modal?.mode === "edit"
              ? upsertItem("booking", data, modal.item.id)
              : upsertItem("booking", data);
          if (saved) toast(modal?.mode === "edit" ? "Ansitz aktualisiert." : "Ansitz gespeichert.", "success");
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Ansitz löschen?"
        message={
          deleteTarget
            ? `Ansitz von ${deleteTarget.data?.hunter || "unbekannt"} am ${formatDateTime(
                deleteTarget.data?.start_at
              )} wird gelöscht.`
            : ""
        }
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteItem(deleteTarget.id);
            toast("Ansitz gelöscht.", "success");
          }
        }}
      />
    </div>
  );
}
