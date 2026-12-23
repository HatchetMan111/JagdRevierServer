import React, { useId, useRef, useState } from "react";

import { uuid } from "../constants";
import { useApp } from "../store";
import { Modal } from "./ui";

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Bild konnte nicht gelesen werden."));
    img.src = dataUrl;
  });
}

function drawJpeg(img, maxDim, quality) {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
  const height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", quality);
}

export async function compressImageFile(file) {
  if (!file || !/^image\//i.test(file.type || "")) {
    throw new Error("Bitte eine Bilddatei auswählen.");
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error("Foto ist zu groß (max. 25 MB vor dem Verkleinern).");
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Foto konnte nicht gelesen werden."));
    reader.readAsDataURL(file);
  });
  const img = await loadImage(dataUrl);
  let maxDim = 1024;
  let quality = 0.68;
  let out = drawJpeg(img, maxDim, quality);
  for (const [dim, q] of [
    [900, 0.6],
    [760, 0.55],
    [640, 0.5],
  ]) {
    if (out.length <= 420000) break;
    maxDim = dim;
    quality = q;
    out = drawJpeg(img, maxDim, quality);
  }
  return {
    id: uuid(),
    data: out,
    name: String(file.name || "Foto").slice(0, 80),
    width: Number(img.naturalWidth || img.width),
    height: Number(img.naturalHeight || img.height),
    compressed_bytes: Math.round((out.length * 3) / 4),
  };
}

export function PhotoInput({ photos = [], onChange, max = 3 }) {
  const { toast } = useApp();
  const inputRef = useRef(null);
  const inputId = useId();
  const [busy, setBusy] = useState(false);

  const addFiles = async (fileList) => {
    const files = [...(fileList || [])];
    if (!files.length) return;
    const remaining = Math.max(0, max - photos.length);
    if (remaining <= 0) {
      toast(`Maximal ${max} Fotos pro Eintrag.`, "error");
      return;
    }
    setBusy(true);
    try {
      const next = [...photos];
      for (const file of files.slice(0, remaining)) {
        const photo = await compressImageFile(file);
        next.push(photo);
      }
      onChange(next);
      if (files.length > remaining) toast(`Nur ${remaining} weitere Fotos übernommen (max. ${max}).`, "info");
    } catch (err) {
      toast(err.message || "Foto konnte nicht verarbeitet werden.", "error");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="photo-input">
      <div className="photo-input-head">
        <span className="field-label">Fotos (max. {max}, werden automatisch verkleinert)</span>
        <label htmlFor={inputId} className={`btn btn-small btn-secondary photo-add-btn${busy ? " is-disabled" : ""}`}>
          {busy ? "Verarbeite …" : "📷 Foto hinzufügen"}
          <input
            id={inputId}
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            className="photo-file-input"
            disabled={busy || photos.length >= max}
            onChange={(event) => addFiles(event.target.files)}
          />
        </label>
      </div>
      {photos.length ? (
        <div className="photo-edit-grid">
          {photos.map((photo) => (
            <div key={photo.id} className="photo-edit-item">
              <img src={photo.data} alt={photo.name || "Foto"} />
              <button
                type="button"
                className="photo-remove-btn"
                aria-label="Foto entfernen"
                onClick={() => onChange(photos.filter((p) => p.id !== photo.id))}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function PhotoGallery({ photos = [] }) {
  const [view, setView] = useState(null);
  if (!photos.length) return null;
  return (
    <div className="photo-gallery">
      {photos.map((photo, index) => (
        <button
          key={photo.id || index}
          type="button"
          className="photo-thumb"
          onClick={() => setView(photo)}
          aria-label={`Foto ${index + 1} vergrößern`}
        >
          <img src={photo.data} alt={photo.name || `Foto ${index + 1}`} loading="lazy" />
        </button>
      ))}
      <Modal
        open={Boolean(view)}
        onClose={() => setView(null)}
        title={view?.name || "Foto"}
        subtitle="Anhang"
        size="lg"
      >
        {view ? <img className="photo-lightbox-img" src={view.data} alt={view.name || "Foto"} /> : null}
      </Modal>
    </div>
  );
}
