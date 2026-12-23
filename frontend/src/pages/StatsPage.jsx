import React, { useEffect, useMemo, useState } from "react";

import { EmptyState, PageHeader } from "../components/ui";
import { SEX_OPTIONS, SPECIES, formatDistance, getSpecies } from "../constants";
import { useApp } from "../store";

const MONTH_LABELS = ["Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez", "Jan", "Feb", "Mär"];

function jagdjahrOf(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const year = d.getFullYear();
  const month = d.getMonth();
  const start = month >= 3 ? year : year - 1;
  return `${start}/${start + 1}`;
}

function currentJagdjahr() {
  return jagdjahrOf(new Date().toISOString());
}

function monthIndexInJagdjahr(iso, startYear) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return -1;
  const offset = (d.getFullYear() - startYear) * 12 + d.getMonth() - 3;
  return offset >= 0 && offset < 12 ? offset : -1;
}

function BarList({ entries, emptyText }) {
  const max = Math.max(1, ...entries.map((e) => e.count));
  if (!entries.length) return <p className="settings-hint">{emptyText}</p>;
  return (
    <div className="stats-mini-list">
      {entries.map((entry) => (
        <div key={entry.key} className="stats-mini-row">
          <span className="stats-mini-label">{entry.label}</span>
          <div className="stats-mini-track">
            <div className="stats-mini-fill" style={{ width: `${(entry.count / max) * 100}%` }} />
          </div>
          <strong className="stats-mini-count">{entry.count}</strong>
        </div>
      ))}
    </div>
  );
}

export default function StatsPage() {
  const { items, user, upsertItem, toast } = useApp();
  const [year, setYear] = useState(currentJagdjahr);
  const [weaponFilter, setWeaponFilter] = useState("all");
  const [areaFilter, setAreaFilter] = useState("all");

  const kills = useMemo(
    () => Object.values(items).filter((item) => !item.deleted && item.kind === "kill"),
    [items]
  );
  const plans = useMemo(
    () => Object.values(items).filter((item) => !item.deleted && item.kind === "plan"),
    [items]
  );

  const years = useMemo(() => {
    const set = new Set([currentJagdjahr()]);
    for (const kill of kills) {
      const y = jagdjahrOf(kill.data?.hunted_at);
      if (y) set.add(y);
    }
    for (const plan of plans) {
      if (plan.data?.jagdjahr) set.add(plan.data.jagdjahr);
    }
    return [...set].sort().reverse();
  }, [kills, plans]);

  useEffect(() => {
    if (!years.includes(year)) setYear(years[0]);
  }, [years, year]);

  const yearKills = useMemo(
    () => kills.filter((kill) => jagdjahrOf(kill.data?.hunted_at) === year),
    [kills, year]
  );

  const weaponOptions = useMemo(() => {
    const map = new Map();
    for (const kill of yearKills) {
      const key = kill.data?.weapon_name || "__none__";
      if (!map.has(key)) map.set(key, kill.data?.weapon_name || "Ohne Waffe");
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "de"));
  }, [yearKills]);

  const areaOptions = useMemo(() => {
    const map = new Map();
    for (const kill of yearKills) {
      const key = kill.data?.area || "__none__";
      if (!map.has(key)) map.set(key, kill.data?.area || "Ohne Angabe");
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "de"));
  }, [yearKills]);

  useEffect(() => {
    if (weaponFilter !== "all" && !weaponOptions.some(([key]) => key === weaponFilter)) {
      setWeaponFilter("all");
    }
  }, [weaponOptions, weaponFilter]);
  useEffect(() => {
    if (areaFilter !== "all" && !areaOptions.some(([key]) => key === areaFilter)) {
      setAreaFilter("all");
    }
  }, [areaOptions, areaFilter]);

  const filteredKills = useMemo(
    () =>
      yearKills.filter((kill) => {
        const weaponKey = kill.data?.weapon_name || "__none__";
        const areaKey = kill.data?.area || "__none__";
        if (weaponFilter !== "all" && weaponKey !== weaponFilter) return false;
        if (areaFilter !== "all" && areaKey !== areaFilter) return false;
        return true;
      }),
    [yearKills, weaponFilter, areaFilter]
  );

  const currentPlan = useMemo(
    () => plans.find((plan) => plan.data?.jagdjahr === year) || null,
    [plans, year]
  );

  const [planForm, setPlanForm] = useState(() => {
    const initial = {};
    for (const key of Object.keys(SPECIES)) {
      const value = Number(currentPlan?.data?.targets?.[key] ?? 0);
      initial[key] = Number.isFinite(value) ? value : 0;
    }
    return initial;
  });

  useEffect(() => {
    const next = {};
    for (const key of Object.keys(SPECIES)) {
      const value = Number(currentPlan?.data?.targets?.[key] ?? 0);
      next[key] = Number.isFinite(value) ? value : 0;
    }
    setPlanForm(next);
  }, [year, currentPlan?.id, currentPlan?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const actualBySpecies = useMemo(() => {
    const counts = {};
    for (const kill of filteredKills) {
      const key = kill.data?.species || "sonstiges";
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [filteredKills]);

  const speciesRows = useMemo(() => {
    const keys = new Set([...Object.keys(actualBySpecies), ...Object.keys(planForm)]);
    const rows = [];
    for (const key of keys) {
      const actual = actualBySpecies[key] || 0;
      const target = Number(planForm[key] || 0);
      if (actual === 0 && target === 0) continue;
      rows.push({ key, actual, target, label: getSpecies(key).label, emoji: getSpecies(key).emoji });
    }
    return rows.sort((a, b) => b.actual - a.actual || b.target - a.target || a.label.localeCompare(b.label, "de"));
  }, [actualBySpecies, planForm]);

  const maxSpeciesValue = Math.max(
    1,
    ...speciesRows.map((row) => Math.max(row.actual, row.target))
  );
  const totalActual = filteredKills.length;
  const totalTarget = speciesRows.reduce((sum, row) => sum + row.target, 0);
  const totalWeight = filteredKills.reduce((sum, kill) => {
    const w = Number(kill.data?.weight_kg);
    return sum + (Number.isFinite(w) ? w : 0);
  }, 0);

  const byWeapon = useMemo(() => {
    const counts = new Map();
    for (const kill of filteredKills) {
      const key = kill.data?.weapon_name || "__none__";
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()]
      .map(([key, count]) => ({ key, count, label: key === "__none__" ? "Ohne Waffe" : key }))
      .sort((a, b) => b.count - a.count);
  }, [filteredKills]);

  const byArea = useMemo(() => {
    const counts = new Map();
    for (const kill of filteredKills) {
      const key = kill.data?.area || "__none__";
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()]
      .map(([key, count]) => ({ key, count, label: key === "__none__" ? "Ohne Angabe" : key }))
      .sort((a, b) => b.count - a.count);
  }, [filteredKills]);

  const bySex = useMemo(() => {
    const counts = new Map();
    for (const kill of filteredKills) {
      const key = kill.data?.sex || "unbekannt";
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return SEX_OPTIONS.filter((sex) => counts.get(sex)).map((sex) => ({
      key: sex,
      label: sex.charAt(0).toUpperCase() + sex.slice(1),
      count: counts.get(sex),
    }));
  }, [filteredKills]);

  const monthly = useMemo(() => {
    const startYear = Number(year.slice(0, 4));
    const counts = new Array(12).fill(0);
    for (const kill of yearKills) {
      const idx = monthIndexInJagdjahr(kill.data?.hunted_at, startYear);
      if (idx >= 0) counts[idx] += 1;
    }
    return counts;
  }, [yearKills, year]);
  const maxMonth = Math.max(1, ...monthly);

  const canWrite = user && user.role !== "guest";

  const savePlan = () => {
    const targets = {};
    for (const [key, value] of Object.entries(planForm)) {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 0) targets[key] = Math.min(9999, Math.round(n));
    }
    const saved = upsertItem("plan", { jagdjahr: year, targets }, currentPlan?.id);
    if (saved) toast(`Jahresabschussplan ${year} gespeichert.`, "success");
  };

  return (
    <div className="page">
      <PageHeader
        icon="📊"
        title="Statistik"
        subtitle="Jahresabschussplan, Soll/Ist und Auswertungen nach Jagdjahr"
      />

      <div className="toolbar-row stats-filters">
        <label className="field">
          <span className="field-label">Jagdjahr</span>
          <select value={year} onChange={(event) => setYear(event.target.value)}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Waffe</span>
          <select value={weaponFilter} onChange={(event) => setWeaponFilter(event.target.value)}>
            <option value="all">Alle Waffen</option>
            {weaponOptions.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Revierteil</span>
          <select value={areaFilter} onChange={(event) => setAreaFilter(event.target.value)}>
            <option value="all">Alle Revierteile</option>
            {areaOptions.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <span className="stat-value">{totalActual}</span>
          <span className="stat-label">Abschüsse (gefiltert)</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">
            {totalTarget ? `${totalActual} / ${totalTarget}` : "—"}
          </span>
          <span className="stat-label">Ist / Soll Jagdjahr</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{totalWeight.toFixed(1).replace(".", ",")} kg</span>
          <span className="stat-label">erfasstes Gewicht</span>
        </div>
      </div>

      {!kills.length && !plans.length ? (
        <EmptyState
          emoji="📊"
          title="Noch keine Daten für Statistiken"
          text="Sobald Abschüsse erfasst sind, erscheinen hier Soll/Ist pro Wildart, Monatsverlauf und Auswertungen nach Waffe und Revierteil."
        />
      ) : (
        <>
          <section className="settings-card stats-card">
            <h2>Soll/Ist pro Wildart · {year}</h2>
            {speciesRows.length ? (
              <div className="stats-bars">
                {speciesRows.map((row) => {
                  const pct = row.target > 0 ? Math.round((row.actual / row.target) * 100) : null;
                  const over = row.target > 0 && row.actual > row.target;
                  return (
                    <div key={row.key} className="stats-bar-row">
                      <div className="stats-bar-label">
                        <span aria-hidden="true">{row.emoji}</span> {row.label}
                      </div>
                      <div className="stats-bar-track" title={`Ist ${row.actual} · Soll ${row.target}`}>
                        <div
                          className={`stats-bar-fill${over ? " is-over" : ""}`}
                          style={{ width: `${(row.actual / maxSpeciesValue) * 100}%` }}
                        />
                        {row.target > 0 ? (
                          <span
                            className="stats-bar-target"
                            style={{ left: `${(row.target / maxSpeciesValue) * 100}%` }}
                          />
                        ) : null}
                      </div>
                      <div className="stats-bar-value">
                        <strong>{row.actual}</strong>
                        <span>
                          / Soll {row.target}
                          {pct !== null ? ` · ${pct} %` : ""}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="settings-hint">Keine Abschüsse mit den aktuellen Filtern.</p>
            )}
            <p className="settings-hint">
              Graue Markierung = Planwert (Soll). Plan für {year} eintragen:
            </p>
            <div className="plan-grid">
              {Object.entries(SPECIES).map(([key, def]) => (
                <label key={key} className="field">
                  <span className="field-label">
                    {def.emoji} {def.label}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={9999}
                    value={planForm[key] ?? 0}
                    disabled={!canWrite}
                    onChange={(event) =>
                      setPlanForm((prev) => ({ ...prev, [key]: event.target.value }))
                    }
                    aria-label={`Soll ${def.label} (${year})`}
                  />
                </label>
              ))}
            </div>
            {canWrite ? (
              <div className="settings-actions">
                <button type="button" className="btn btn-primary" onClick={savePlan}>
                  Plan speichern
                </button>
              </div>
            ) : null}
          </section>

          <div className="stats-two-col">
            <section className="settings-card">
              <h2>Monatsverlauf {year}</h2>
              <div className="stats-month-chart" role="img" aria-label="Abschüsse pro Monat">
                {monthly.map((count, index) => (
                  <div key={MONTH_LABELS[index]} className="stats-month-col" title={`${MONTH_LABELS[index]}: ${count}`}>
                    <span className="stats-month-count">{count || ""}</span>
                    <div className="stats-month-track">
                      <div
                        className="stats-month-fill"
                        style={{ height: `${(count / maxMonth) * 100}%` }}
                      />
                    </div>
                    <span className="stats-month-label">{MONTH_LABELS[index]}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="settings-card">
              <h2>Nach Waffe</h2>
              <BarList entries={byWeapon} emptyText="Keine Abschüsse im Jagdjahr." />
              <h2 className="stats-subhead">Nach Revierteil</h2>
              <BarList entries={byArea} emptyText="Keine Revierteile erfasst." />
              <h2 className="stats-subhead">Nach Geschlecht</h2>
              <BarList entries={bySex} emptyText="Keine Angaben." />
            </section>
          </div>
        </>
      )}
    </div>
  );
}
