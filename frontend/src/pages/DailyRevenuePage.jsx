import { useCallback, useEffect, useState } from "react";

import { getDailyRevenue } from "../api/consultationService.js";
import { formatearMonedaCOP } from "../utils/formatters.js";
import Alert from "../components/Alert.jsx";
import DataTable from "../components/DataTable.jsx";
import Field from "../components/Field.jsx";
import { IconSearch } from "../components/Icons.jsx";

export default function DailyRevenuePage() {
  const [filters, setFilters] = useState({ desde: "", hasta: "" });
  const [summary, setSummary] = useState({
    items: [],
    total_acumulado: "0",
    total_pagos: 0,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadRevenue = useCallback(async (activeFilters) => {
    setLoading(true);
    setError("");
    try {
      const data = await getDailyRevenue(activeFilters);
      setSummary({
        items: data?.items ?? [],
        total_acumulado: data?.total_acumulado ?? "0",
        total_pagos: data?.total_pagos ?? 0,
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRevenue({ desde: "", hasta: "" });
  }, [loadRevenue]);

  function updateFilter(event) {
    setFilters((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }));
  }

  const ultimoDia = summary.items[0];

  const columns = [
    {
      key: "dia",
      label: "Día operativo",
      render: (row) => <strong className="tabular-nums">{row.dia}</strong>,
    },
    {
      key: "cantidad_pagos",
      label: "Pagos validados",
      render: (row) => (
        <span className="status-badge badge-neutral tabular-nums">
          {row.cantidad_pagos} pagos
        </span>
      ),
    },
    {
      key: "total_ingresado",
      label: "Total ingresado",
      render: (row) => (
        <strong className="tabular-nums" style={{ color: "var(--color-success-ink)" }}>
          {formatearMonedaCOP(row.total_ingresado)}
        </strong>
      ),
    },
    {
      key: "promedio",
      label: "Promedio por pago",
      render: (row) => {
        const avg =
          row.cantidad_pagos > 0
            ? Number(row.total_ingresado) / row.cantidad_pagos
            : 0;
        return <span className="tabular-nums">{formatearMonedaCOP(avg)}</span>;
      },
    },
  ];

  return (
    <div className="page-content">
      <div className="section-heading">
        <div>
          <p className="eyebrow eyebrow-accent">Recaudo diario</p>
          <h2>Ingresos por día</h2>
          <p className="muted">
            Consulta el dinero ingresado por cada día operativo a partir de los
            pagos validados.
          </p>
        </div>
      </div>

      {error && <Alert variant="error">{error}</Alert>}

      <div className="capacity-grid">
        <div className="metric-tile">
          <p className="metric-tile-label">
            {ultimoDia ? `Último día (${ultimoDia.dia})` : "Último día"}
          </p>
          <p
            className="metric-tile-value tabular-nums"
            data-testid="recaudo-ultimo-dia"
          >
            {formatearMonedaCOP(ultimoDia?.total_ingresado ?? 0)}
          </p>
        </div>
        <div className="metric-tile">
          <p className="metric-tile-label">Total recaudado en el período</p>
          <p
            className="metric-tile-value tabular-nums"
            data-testid="recaudo-total-acumulado"
          >
            {formatearMonedaCOP(summary.total_acumulado)}
          </p>
        </div>
        <div className="metric-tile">
          <p className="metric-tile-label">Pagos validados</p>
          <p className="metric-tile-value tabular-nums">
            {summary.total_pagos}
          </p>
        </div>
      </div>

      <section className="surface-card">
        <form
          className="filter-grid filter-grid-consultations"
          onSubmit={(event) => {
            event.preventDefault();
            void loadRevenue(filters);
          }}
        >
          <Field label="Desde" htmlFor="revenue-from">
            <input
              id="revenue-from"
              name="desde"
              onChange={updateFilter}
              type="date"
              value={filters.desde}
            />
          </Field>
          <Field label="Hasta" htmlFor="revenue-to">
            <input
              id="revenue-to"
              name="hasta"
              onChange={updateFilter}
              type="date"
              value={filters.hasta}
            />
          </Field>
          <div className="form-actions">
            <button
              className="button button-primary"
              disabled={loading}
              type="submit"
            >
              <IconSearch />
              {loading ? "Consultando..." : "Consultar"}
            </button>
            <button
              className="button button-quiet"
              disabled={loading}
              onClick={() => {
                const reset = { desde: "", hasta: "" };
                setFilters(reset);
                void loadRevenue(reset);
              }}
              type="button"
            >
              Limpiar
            </button>
          </div>
        </form>
      </section>

      <section className="surface-card">
        <div className="surface-card-header">
          <div>
            <h3>Detalle diario de ingresos</h3>
            <p className="muted">
              Totales consolidados por fecha operativa.
            </p>
          </div>
          <span className="status-badge badge-neutral tabular-nums">
            {summary.items.length} días
          </span>
        </div>

        <DataTable
          columns={columns}
          emptyMessage={
            loading
              ? "Cargando ingresos diarios..."
              : "No hay pagos registrados en el rango seleccionado."
          }
          rowKey="dia"
          rows={summary.items}
        />
      </section>
    </div>
  );
}
