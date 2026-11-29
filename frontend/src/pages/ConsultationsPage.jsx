import { useState } from "react";

import {
  deleteAccessEvent,
  deleteCharge,
  listAccessEvents,
  listCharges,
  resetPlateHistory,
} from "../api/consultationService.js";
import { useToast } from "../hooks/useToast.js";
import {
  formatearFechaHora,
  formatearMonedaCOP,
} from "../utils/formatters.js";
import { normalizarPlaca } from "../utils/plate.js";
import Alert from "../components/Alert.jsx";
import DataTable from "../components/DataTable.jsx";
import Field from "../components/Field.jsx";
import { IconSearch } from "../components/Icons.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import Modal from "../components/ui/Modal.jsx";
import ToastContainer from "../components/ui/ToastContainer.jsx";

const pageSize = 10;

export default function ConsultationsPage() {
  const [kind, setKind] = useState("eventos");
  const [filters, setFilters] = useState({
    placa: "",
    desde: "",
    hasta: "",
    estado: "",
  });
  const [result, setResult] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pendingDeletion, setPendingDeletion] = useState(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const { toasts, showToast, dismissToast } = useToast();

  function updateFilter(event) {
    const value =
      event.target.name === "placa"
        ? event.target.value.toUpperCase()
        : event.target.value;
    setFilters((current) => ({ ...current, [event.target.name]: value }));
  }

  function resetFilters() {
    setFilters({ placa: "", desde: "", hasta: "", estado: "" });
    setResult(null);
    setPage(1);
    setError("");
    setSuccess("");
  }

  async function search(targetPage = 1) {
    setLoading(true);
    setError("");
    try {
      const query = {
        ...filters,
        page: targetPage,
        page_size: pageSize,
      };
      delete query.estado;
      const response =
        kind === "eventos"
          ? await listAccessEvents(query)
          : await listCharges({ ...query, estado: filters.estado });
      setResult(response);
      setPage(targetPage);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  async function confirmDeletion() {
    if (!pendingDeletion) return;
    setDeleting(true);
    setError("");
    setSuccess("");
    try {
      let msg = "";
      if (pendingDeletion.type === "evento") {
        await deleteAccessEvent(pendingDeletion.id);
        msg = `Evento de ${pendingDeletion.placa} eliminado correctamente.`;
      } else if (pendingDeletion.type === "cobro") {
        await deleteCharge(pendingDeletion.id);
        msg = `Cobro de ${pendingDeletion.placa} y sus pases/pagos asociados eliminados.`;
      } else if (pendingDeletion.type === "placa") {
        const res = await resetPlateHistory(pendingDeletion.placa);
        msg = `Historial de ${res.placa} reiniciado (${res.eventos_eliminados} eventos, ${res.cobros_eliminados} cobros, ${res.pases_eliminados} pases).`;
      }
      setPendingDeletion(null);
      setSuccess(msg);
      showToast({
        variant: "success",
        title: "Registro eliminado",
        message: "Base operativa actualizada.",
      });
      if (result) {
        await search(page);
      }
    } catch (requestError) {
      setError(requestError.message);
      setPendingDeletion(null);
    } finally {
      setDeleting(false);
    }
  }

  const columns =
    kind === "eventos"
      ? [
          {
            key: "placa",
            label: "Placa",
            render: (event) => (
              <strong className="tabular-nums">{event.placa}</strong>
            ),
          },
          { key: "carril_id", label: "Carril" },
          {
            key: "ocurrido_en",
            label: "Fecha y hora",
            render: (event) => (
              <span className="tabular-nums">
                {formatearFechaHora(event.ocurrido_en)}
              </span>
            ),
          },
          {
            key: "confianza_lpr",
            label: "Confianza",
            render: (event) => (
              <span className="tabular-nums">
                {(event.confianza_lpr * 100).toFixed(1)}%
              </span>
            ),
          },
          {
            key: "lectura_manual",
            label: "Lectura",
            render: (event) => (
              <span
                className={`status-badge ${
                  event.lectura_manual ? "badge-warning" : "badge-success"
                }`}
              >
                <span className="status-badge-dot" aria-hidden="true" />
                {event.lectura_manual ? "Manual" : "Automática"}
              </span>
            ),
          },
          {
            key: "actions",
            label: "Acciones",
            render: (event) => (
              <button
                className="button button-small button-danger"
                onClick={() =>
                  setPendingDeletion({
                    type: "evento",
                    id: event.id,
                    placa: event.placa,
                  })
                }
                type="button"
              >
                Eliminar
              </button>
            ),
          },
        ]
      : [
          {
            key: "placa",
            label: "Placa",
            render: (charge) => (
              <strong className="tabular-nums">{charge.placa}</strong>
            ),
          },
          { key: "sede_id", label: "Sede" },
          {
            key: "dia_operativo",
            label: "Día operativo",
            render: (charge) => (
              <span className="tabular-nums">{charge.dia_operativo}</span>
            ),
          },
          {
            key: "valor",
            label: "Valor",
            render: (charge) => (
              <strong className="tabular-nums">
                {formatearMonedaCOP(charge.valor)}
              </strong>
            ),
          },
          {
            key: "estado",
            label: "Estado",
            render: (charge) => <StatusBadge status={charge.estado} />,
          },
          {
            key: "actions",
            label: "Acciones",
            render: (charge) => (
              <button
                className="button button-small button-danger"
                onClick={() =>
                  setPendingDeletion({
                    type: "cobro",
                    id: charge.id,
                    placa: charge.placa,
                  })
                }
                type="button"
              >
                Eliminar
              </button>
            ),
          },
        ];

  return (
    <div className="page-content">
      <div className="section-heading">
        <div>
          <p className="eyebrow eyebrow-accent">Actividad del parqueadero</p>
          <h2>Consultas</h2>
          <p className="muted">
            Busca eventos de acceso y cobros por placa, fechas y estado.
          </p>
        </div>

        <div className="query-switch" aria-label="Tipo de consulta">
          <button
            aria-pressed={kind === "eventos"}
            className="button button-secondary"
            onClick={() => {
              setKind("eventos");
              setResult(null);
              setPage(1);
            }}
            type="button"
          >
            Eventos de acceso
          </button>
          <button
            aria-pressed={kind === "cobros"}
            className="button button-secondary"
            onClick={() => {
              setKind("cobros");
              setResult(null);
              setPage(1);
            }}
            type="button"
          >
            Cobros
          </button>
        </div>
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}

      <section className="surface-card">
        <form
          className="filter-grid filter-grid-consultations"
          onSubmit={(event) => {
            event.preventDefault();
            search(1);
          }}
        >
          <Field label="Placa" htmlFor="query-plate">
            <input
              id="query-plate"
              name="placa"
              onChange={updateFilter}
              placeholder="ABC123"
              value={filters.placa}
            />
          </Field>
          <Field label="Desde" htmlFor="query-from">
            <input
              id="query-from"
              name="desde"
              onChange={updateFilter}
              type="date"
              value={filters.desde}
            />
          </Field>
          <Field label="Hasta" htmlFor="query-to">
            <input
              id="query-to"
              name="hasta"
              onChange={updateFilter}
              type="date"
              value={filters.hasta}
            />
          </Field>
          {kind === "cobros" && (
            <Field label="Estado" htmlFor="query-state">
              <select
                id="query-state"
                name="estado"
                onChange={updateFilter}
                value={filters.estado}
              >
                <option value="">Todos</option>
                <option value="PENDIENTE">Pendiente</option>
                <option value="PAGADO">Pagado</option>
                <option value="ANULADO">Anulado</option>
                <option value="VENCIDO">Vencido</option>
              </select>
            </Field>
          )}
          <div className="form-actions">
            <button
              className="button button-primary"
              disabled={loading}
              type="submit"
            >
              <IconSearch />
              {loading ? "Buscando..." : "Buscar"}
            </button>
            <button
              className="button button-quiet"
              disabled={loading}
              onClick={resetFilters}
              type="button"
            >
              Limpiar
            </button>
            {normalizarPlaca(filters.placa) !== "" && (
              <button
                className="button button-danger"
                disabled={loading || deleting}
                onClick={() =>
                  setPendingDeletion({
                    type: "placa",
                    placa: normalizarPlaca(filters.placa),
                  })
                }
                type="button"
              >
                Reiniciar placa
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="surface-card">
        <div className="surface-card-header">
          <div>
            <h3>
              {kind === "eventos"
                ? "Registro de eventos de acceso"
                : "Detalle de cobros"}
            </h3>
            <p className="muted">
              {result
                ? `Mostrando ${result.items?.length ?? 0} registros en esta página`
                : "Aplica los filtros superiores para consultar los registros."}
            </p>
          </div>
          {result && (
            <span className="status-badge badge-neutral tabular-nums">
              Total: {result.total}
            </span>
          )}
        </div>

        <DataTable
          columns={columns}
          emptyMessage={
            result
              ? "No se encontraron resultados."
              : "Aplica filtros para consultar."
          }
          rows={result?.items ?? []}
        />

        {result && (
          <div className="pagination">
            <span className="muted tabular-nums">
              {result.total} resultados · Página {page} de{" "}
              {Math.max(result.total_pages, 1)}
            </span>
            <div className="pagination-actions">
              <button
                className="button button-secondary button-small"
                disabled={loading || page <= 1}
                onClick={() => search(page - 1)}
                type="button"
              >
                Anterior
              </button>
              <span className="page-pill-active tabular-nums">{page}</span>
              <button
                className="button button-secondary button-small"
                disabled={loading || page >= result.total_pages}
                onClick={() => search(page + 1)}
                type="button"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </section>

      <Modal
        eyebrow="Confirmación requerida"
        isOpen={Boolean(pendingDeletion)}
        onClose={() => setPendingDeletion(null)}
        size="md"
        subtitle="Esta acción elimina registros operativos para permitir nuevas pruebas limpias."
        title={
          pendingDeletion?.type === "placa"
            ? "Reiniciar historial de placa"
            : pendingDeletion?.type === "cobro"
              ? "Eliminar cobro y pase"
              : "Eliminar evento de acceso"
        }
      >
        <div className="modal-stack">
          <Alert variant="warning">
            {pendingDeletion?.type === "placa" ? (
              <>
                Se eliminarán todos los eventos de acceso, cobros, pagos y
                pases vigentes de la placa{" "}
                <strong>{pendingDeletion.placa}</strong>.
              </>
            ) : pendingDeletion?.type === "cobro" ? (
              <>
                Se eliminará este cobro de la placa{" "}
                <strong>{pendingDeletion.placa}</strong> junto con sus pagos y
                pases asociados.
              </>
            ) : (
              <>
                Se eliminará este evento de acceso de la placa{" "}
                <strong>{pendingDeletion?.placa}</strong>.
              </>
            )}
          </Alert>
          <div className="form-actions">
            <button
              className="button button-danger"
              disabled={deleting}
              onClick={confirmDeletion}
              type="button"
            >
              {deleting ? "Eliminando..." : "Confirmar eliminación"}
            </button>
            <button
              className="button button-secondary"
              disabled={deleting}
              onClick={() => setPendingDeletion(null)}
              type="button"
            >
              Cancelar
            </button>
          </div>
        </div>
      </Modal>

      <ToastContainer onDismiss={dismissToast} toasts={toasts} />
    </div>
  );
}
