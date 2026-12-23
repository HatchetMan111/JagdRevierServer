import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

import { formatDateTime, getDiaryType, getSpecies } from "./constants";

function clean(value) {
  return String(value ?? "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function fileStamp() {
  return new Date().toISOString().slice(0, 10);
}

function addFooter(doc) {
  const pages = doc.getNumberOfPages();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`RevierCockpit · Seite ${i} von ${pages}`, width - 14, height - 7, { align: "right" });
  }
}

export function exportKillsPdf(kills, revierName) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setProperties({ title: "Streckenliste", creator: "RevierCockpit" });
  doc.setFontSize(16);
  doc.setTextColor(23, 61, 43);
  doc.text(clean(`Streckenliste – ${revierName || "Mein Revier"}`), 14, 15);
  doc.setFontSize(9);
  doc.setTextColor(90);
  doc.text(
    clean(`Stand: ${new Date().toLocaleString("de-DE")} · ${kills.length} Einträge`),
    14,
    21
  );
  const rows = [...kills]
    .sort((a, b) => String(b.data?.hunted_at || "").localeCompare(String(a.data?.hunted_at || "")))
    .map((item) => {
      const d = item.data || {};
      return [
        d.hunted_at ? new Date(d.hunted_at).toLocaleDateString("de-DE") : "",
        getSpecies(d.species).label,
        d.sex || "",
        d.age || "",
        d.weight_kg !== null && d.weight_kg !== undefined ? `${Number(d.weight_kg).toFixed(1).replace(".", ",")} kg` : "",
        [d.weapon_name, d.caliber ? `(${d.caliber})` : ""].filter(Boolean).join(" "),
        d.hunter || "",
        d.area || "",
        d.distance_m !== null && d.distance_m !== undefined ? `${d.distance_m} m` : "",
        d.note || "",
      ].map(clean);
    });
  autoTable(doc, {
    startY: 26,
    head: [[
      "Datum",
      "Wildart",
      "Geschlecht",
      "Alter",
      "Gewicht",
      "Waffe",
      "Schütze",
      "Revierteil",
      "Entfernung",
      "Notiz",
    ]],
    body: rows,
    styles: { fontSize: 8, cellPadding: 1.5, overflow: "linebreak", textColor: [27, 36, 30] },
    headStyles: { fillColor: [31, 82, 58], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [245, 242, 233] },
    columnStyles: {
      0: { cellWidth: 20 },
      1: { cellWidth: 21 },
      2: { cellWidth: 20 },
      3: { cellWidth: 28 },
      4: { cellWidth: 17 },
      5: { cellWidth: 34 },
      6: { cellWidth: 28 },
      7: { cellWidth: 28 },
      8: { cellWidth: 18 },
      9: { cellWidth: "auto" },
    },
    margin: { left: 14, right: 14 },
  });
  addFooter(doc);
  doc.save(`streckenliste-${fileStamp()}.pdf`);
}

export function exportDiaryPdf(entries, revierName) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setProperties({ title: "Jagdtagebuch", creator: "RevierCockpit" });
  doc.setFontSize(16);
  doc.setTextColor(23, 61, 43);
  doc.text(clean(`Jagdtagebuch – ${revierName || "Mein Revier"}`), 14, 15);
  doc.setFontSize(9);
  doc.setTextColor(90);
  doc.text(
    clean(`Stand: ${new Date().toLocaleString("de-DE")} · ${entries.length} Einträge`),
    14,
    21
  );
  const rows = [...entries]
    .sort((a, b) => String(b.data?.occurred_at || "").localeCompare(String(a.data?.occurred_at || "")))
    .map((item) => {
      const d = item.data || {};
      const weather = [
        d.weather,
        d.temperature_c !== null && d.temperature_c !== undefined
          ? `${Number(d.temperature_c).toFixed(0)} °C`
          : "",
        d.wind,
        d.distance_m !== null && d.distance_m !== undefined ? `${d.distance_m} m` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return [
        formatDateTime(d.occurred_at),
        getDiaryType(d.hunt_type).label,
        d.place || d.marker_name || "",
        d.hunter || "",
        weather,
        d.observation || "",
        d.harvest || "",
        d.notes || "",
      ].map(clean);
    });
  autoTable(doc, {
    startY: 26,
    head: [["Datum", "Jagdart", "Ort", "Jäger", "Wetter / Umgebung", "Anblick", "Abschuss / Strecke", "Notizen"]],
    body: rows,
    styles: { fontSize: 7.5, cellPadding: 1.4, overflow: "linebreak", textColor: [27, 36, 30] },
    headStyles: { fillColor: [31, 82, 58], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [245, 242, 233] },
    columnStyles: {
      0: { cellWidth: 28 },
      1: { cellWidth: 20 },
      2: { cellWidth: 30 },
      3: { cellWidth: 24 },
      4: { cellWidth: 34 },
      5: { cellWidth: 48 },
      6: { cellWidth: 43 },
      7: { cellWidth: "auto" },
    },
    margin: { left: 14, right: 14 },
  });
  addFooter(doc);
  doc.save(`jagdtagebuch-${fileStamp()}.pdf`);
}
