import { useEffect, useMemo, useState } from "react";

import { listSites } from "../api/capacityService.js";
import {
  createOrUpdateTariff,
  deleteTariff,
  listTariffs,
  updateTariff,
} from "../api/tariffService.js";
import { useToast } from "../hooks/useToast.js";
import { formatearMonedaCOP } from "../utils/formatters.js";
import Alert from "../components/Alert.jsx";
import DataTable from "../components/DataTable.jsx";
import Field from "../components/Field.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import Modal from "../components/ui/Modal.jsx";
import ToastContainer from "../components/ui/ToastContainer.jsx";

function localDate() {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().slice(0, 10);
}

function dayAfter(value) {
  const result = new Date(`${value}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + 1);
  return result.toISOString().slice(0, 10);
}

function emptyForm(sedeId = "") {
  return {
    sede_id: sedeId,
    nombre: "",
    tipo_vehiculo: "CARRO",
    franja: "DIURNA",
    valor: "",
    tiempo_gracia_min: "0",
    activa: true,
    vigente_desde: localDate(),
    vigente_hasta: "",
  };
}

export default function TariffsPage() {
  const [sedes, setSedes] = useState([]);
  const [tarifas, setTarifas] = useState([]);
  const [filters, setFilters] = useState({
    sede_id: "",
    tipo_vehiculo: "",
    franja: "",
  });
  const [form, setForm] = useState(() => emptyForm());
  const [isVersion, setIsVersion] = useState(false);
  const [editingTariff, setEditingTariff] = useState(null);
  const [editForm, setEditForm] = useState(() => emptyForm());
  const [editError, setEditError] = useState("");
  const [deletingTariff, setDeletingTariff] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const { toasts, showToast, dismissToast } = useToast();

  useEffect(() => {
    let active = true;
    listSites()
      .then((items) => {
        if (active) {
          setSedes(items);
          setForm((current) => ({
            ...current,
            sede_id: current.sede_id || items[0]?.id || "",
          }));
        }
      })
      .catch((requestError) => {
        if (active) {
          setError(requestError.message);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    listTariffs(filters)
      .then((items) => {
        if (active) {
          setTarifas(items);
          setError("");
        }
      })
      .catch((requestError) => {
        if (active) {
          setError(requestError.message);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [filters]);

  const sedeNames = useMemo(
    () => new Map(sedes.map((sede) => [sede.id, sede.nombre])),
    [sedes],
  );

  function updateForm(event) {
    const value =
      event.target.type === "checkbox"
        ? event.target.checked
        : event.target.value;
    setForm((current) => ({ ...current, [event.target.name]: value }));
  }

  function updateEditForm(event) {
    const value =
      event.target.type === "checkbox"
        ? event.target.checked
        : event.target.value;
    setEditForm((current) => ({ ...current, [event.target.name]: value }));
  }

  function updateFilter(event) {
    setFilters((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }));
  }

  function startNewVersion(tarifa) {
    const earliestStart = dayAfter(tarifa.vigente_desde);
    const startDate = earliestStart > localDate() ? earliestStart : localDate();
    setForm({
      sede_id: tarifa.sede_id,
      nombre: tarifa.nombre || "",
      tipo_vehiculo: tarifa.tipo_vehiculo,
      franja: tarifa.franja,
      valor: String(tarifa.valor),
      tiempo_gracia_min: String(tarifa.tiempo_gracia_min ?? 0),
      activa: tarifa.activa ?? true,
      vigente_desde: startDate,
      vigente_hasta: "",
    });
    setIsVersion(true);
    setError("");
    setSuccess("");
  }

  function openEditModal(tarifa) {
    setEditingTariff(tarifa);
    setEditError("");
    setEditForm({
      sede_id: tarifa.sede_id,
      nombre: tarifa.nombre || "",
      tipo_vehiculo: tarifa.tipo_vehiculo,
      franja: tarifa.franja,
      valor: String(tarifa.valor),
      tiempo_gracia_min: String(tarifa.tiempo_gracia_min ?? 0),
      activa: tarifa.activa ?? true,
      vigente_desde: tarifa.vigente_desde,
      vigente_hasta: tarifa.vigente_hasta || "",
    });
    setError("");
    setSuccess("");
  }

  function formatTariffError(requestError) {
    const codigo = requestError?.codigo ?? requestError?.detail?.codigo ?? null;
    const mensaje =
      requestError?.mensaje ??
      requestError?.detail?.mensaje ??
      requestError?.message;
    if (codigo === "TARIFA_EN_USO") {
      return (
        mensaje ||
        "La tarifa tiene cobros asociados; crea una nueva versión en lugar de cambiar su valor o eliminarla."
      );
    }
    if (codigo === "TARIFA_CON_VEHICULOS_DENTRO") {
      return (
        mensaje ||
        "No se puede eliminar la tarifa vigente mientras haya vehículos de ese tipo dentro."
      );
    }
    if (codigo === "VIGENCIA_SOLAPADA" || codigo === "TARIFA_DUPLICADA") {
      return (
        mensaje ||
        "Ya existe una tarifa con vigencia solapada para esa sede, tipo y franja."
      );
    }
    return mensaje || "No fue posible procesar la operación de tarifa.";
  }

  function getLiveRn02Warning(candidate, { editingId = null } = {}) {
    const rawValor = String(candidate.valor ?? "").trim();
    const valorNum = Number(rawValor);
    if (
      !candidate.activa ||
      rawValor === "" ||
      !Number.isFinite(valorNum) ||
      valorNum < 0 ||
      !candidate.sede_id ||
      !candidate.vigente_desde
    ) {
      return "";
    }
    const franjaOpuesta =
      candidate.franja === "DIURNA" ? "NOCTURNA" : "DIURNA";
    const opuesta = tarifas.find(
      (t) =>
        t.id !== editingId &&
        t.sede_id === candidate.sede_id &&
        t.tipo_vehiculo === candidate.tipo_vehiculo &&
        t.franja === franjaOpuesta &&
        t.activa !== false &&
        t.vigente_desde <= candidate.vigente_desde &&
        (!t.vigente_hasta || t.vigente_hasta >= candidate.vigente_desde),
    );
    if (!opuesta) return "";
    const opuestaValor = Number(opuesta.valor);
    if (candidate.franja === "DIURNA" && valorNum <= opuestaValor) {
      return "RN-02: La tarifa diurna debe ser mayor estricta que la tarifa nocturna.";
    }
    if (candidate.franja === "NOCTURNA" && valorNum >= opuestaValor) {
      return "RN-02: La tarifa nocturna no puede ser mayor o igual a la diurna.";
    }
    return "";
  }

  function validateTariffValues(
    candidate,
    { editingId = null, isVersionMode = false, isLive = false } = {},
  ) {
    const rawValor = String(candidate.valor ?? "").trim();
    const valorNum = Number(rawValor);
    if (
      (!isLive || rawValor !== "") &&
      (!Number.isFinite(valorNum) || valorNum < 0)
    ) {
      return "El valor de la tarifa no puede ser negativo.";
    }
    const graciaNum = Number(candidate.tiempo_gracia_min);
    if (!Number.isFinite(graciaNum) || graciaNum < 0) {
      return "El tiempo de gracia no puede ser negativo.";
    }
    if (
      candidate.vigente_hasta &&
      candidate.vigente_desde &&
      candidate.vigente_hasta < candidate.vigente_desde
    ) {
      return "La fecha de fin no puede ser anterior a la fecha de inicio.";
    }
    const nombreLimpio = String(candidate.nombre || "").trim().toLowerCase();
    if (nombreLimpio) {
      const duplicada = tarifas.find(
        (t) =>
          t.id !== editingId &&
          t.sede_id === candidate.sede_id &&
          !t.vigente_hasta &&
          String(t.nombre || "").trim().toLowerCase() === nombreLimpio &&
          !(
            isVersionMode &&
            t.tipo_vehiculo === candidate.tipo_vehiculo &&
            t.franja === candidate.franja
          ),
      );
      if (duplicada) {
        return `Ya existe una tarifa vigente con el nombre "${candidate.nombre.trim()}" en esta sede.`;
      }
    }
    return "";
  }

  async function submitTariff(event) {
    event.preventDefault();
    setError("");
    setSuccess("");
    const validationError = validateTariffValues(form, {
      isVersionMode: isVersion,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    setLoading(true);
    try {
      await createOrUpdateTariff({
        sede_id: form.sede_id,
        nombre: form.nombre.trim(),
        tipo_vehiculo: form.tipo_vehiculo,
        franja: form.franja,
        valor: form.valor,
        tiempo_gracia_min: Number(form.tiempo_gracia_min || 0),
        activa: Boolean(form.activa),
        vigente_desde: form.vigente_desde,
        vigente_hasta: form.vigente_hasta || null,
      });
      const msg = isVersion
        ? "Nueva versión creada; el historial anterior se conservó."
        : "Tarifa creada correctamente.";
      setSuccess(msg);
      showToast({
        variant: "success",
        title: "Tarifa guardada",
        message: isVersion
          ? "Versión anterior archivada en el historial."
          : "Nueva tarifa disponible en el catálogo.",
      });
      setIsVersion(false);
      setForm(emptyForm(form.sede_id));
      setTarifas(await listTariffs(filters));
    } catch (requestError) {
      setError(formatTariffError(requestError));
    } finally {
      setLoading(false);
    }
  }

  async function submitEditTariff(event) {
    event.preventDefault();
    if (!editingTariff) return;
    setEditError("");
    setError("");
    setSuccess("");
    const validationError = validateTariffValues(editForm, {
      editingId: editingTariff.id,
    });
    if (validationError) {
      setEditError(validationError);
      return;
    }

    setLoading(true);
    try {
      await updateTariff(editingTariff.id, {
        sede_id: editForm.sede_id,
        nombre: editForm.nombre.trim(),
        tipo_vehiculo: editForm.tipo_vehiculo,
        franja: editForm.franja,
        valor: editForm.valor,
        tiempo_gracia_min: Number(editForm.tiempo_gracia_min || 0),
        activa: Boolean(editForm.activa),
        vigente_desde: editForm.vigente_desde,
        vigente_hasta: editForm.vigente_hasta || null,
      });
      setEditingTariff(null);
      setEditError("");
      setSuccess("Tarifa actualizada correctamente.");
      showToast({
        variant: "success",
        title: "Tarifa actualizada",
        message: "Los cambios quedaron guardados.",
      });
      setTarifas(await listTariffs(filters));
    } catch (requestError) {
      const formatted = formatTariffError(requestError);
      setEditError(formatted);
      setError(formatted);
    } finally {
      setLoading(false);
    }
  }

  async function confirmDeleteTariff() {
    if (!deletingTariff) return;
    setError("");
    setSuccess("");
    setLoading(true);
    try {
      await deleteTariff(deletingTariff.id);
      setDeletingTariff(null);
      setSuccess("Tarifa eliminada correctamente.");
      showToast({
        variant: "success",
        title: "Tarifa eliminada",
        message: "El registro fue eliminado del catálogo.",
      });
      setTarifas(await listTariffs(filters));
    } catch (requestError) {
      setError(formatTariffError(requestError));
      setDeletingTariff(null);
    } finally {
      setLoading(false);
    }
  }

  const columns = [
    {
      key: "nombre",
      label: "Categoría",
      render: (tarifa) => (
        <strong>{tarifa.nombre || `${tarifa.tipo_vehiculo} ${tarifa.franja}`}</strong>
      ),
    },
    {
      key: "sede_id",
      label: "Sede",
      render: (tarifa) => sedeNames.get(tarifa.sede_id) ?? tarifa.sede_id,
    },
    { key: "tipo_vehiculo", label: "Vehículo" },
    { key: "franja", label: "Franja" },
    {
      key: "valor",
      label: "Valor",
      render: (tarifa) => (
        <span className="tabular-nums" style={{ fontWeight: 700 }}>
          {formatearMonedaCOP(tarifa.valor)}
        </span>
      ),
    },
    {
      key: "tiempo_gracia_min",
      label: "Gracia",
      render: (tarifa) => (
        <span className="tabular-nums">{tarifa.tiempo_gracia_min ?? 0} min</span>
      ),
    },
    {
      key: "vigente_hasta",
      label: "Vigencia",
      render: (tarifa) =>
        tarifa.vigente_hasta ? (
          <span className="tabular-nums">{tarifa.vigente_hasta}</span>
        ) : (
          <StatusBadge status="VIGENTE" />
        ),
    },
    {
      key: "activa",
      label: "Estado",
      render: (tarifa) => (
        <span
          className={`status-badge ${
            tarifa.activa !== false ? "badge-success" : "badge-neutral"
          }`}
        >
          <span className="status-badge-dot" aria-hidden="true" />
          {tarifa.activa !== false ? "Activa" : "Inactiva"}
        </span>
      ),
    },
    {
      key: "action",
      label: "Acciones",
      render: (tarifa) => (
        <div className="form-actions">
          <button
            className="button button-small button-secondary"
            onClick={() => openEditModal(tarifa)}
            type="button"
          >
            Editar
          </button>
          {!tarifa.vigente_hasta && (
            <button
              className="button button-small button-secondary"
              onClick={() => startNewVersion(tarifa)}
              type="button"
            >
              Nueva versión
            </button>
          )}
          <button
            className="button button-small button-danger-soft"
            onClick={() => setDeletingTariff(tarifa)}
            type="button"
          >
            Eliminar
          </button>
        </div>
      ),
    },
  ];

  const liveError = validateTariffValues(form, {
    isVersionMode: isVersion,
    isLive: true,
  });
  const liveRn02Warning = getLiveRn02Warning(form);
  const editLiveRn02Warning = editingTariff
    ? getLiveRn02Warning(editForm, { editingId: editingTariff.id })
    : "";

  return (
    <div className="page-content">
      {error && <Alert variant="error">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}

      <div className="two-col-asymmetric">
        <section className="surface-card" aria-labelledby="tariff-form-title">
          <div className="surface-card-header">
            <div>
              <p className="eyebrow eyebrow-accent">Reglas de cobro · CRUD</p>
              <h2 id="tariff-form-title">
                {isVersion ? "Crear nueva versión" : "Registrar tarifa"}
              </h2>
              <p className="muted">
                Cada cambio versionado conserva el historial; también puedes editar
                o eliminar tarifas directamente en la tabla.
              </p>
            </div>
            {isVersion && (
              <span className="status-badge badge-warning">Editando versión</span>
            )}
          </div>

          <form className="form-grid" onSubmit={submitTariff}>
            <Field label="Nombre / Categoría" htmlFor="tariff-name">
              <input
                id="tariff-name"
                name="nombre"
                onChange={updateForm}
                placeholder="Ej. Carro Hora Diurna"
                value={form.nombre}
              />
            </Field>
            <Field label="Sede" htmlFor="tariff-site">
              <select
                id="tariff-site"
                name="sede_id"
                onChange={updateForm}
                required
                value={form.sede_id}
              >
                <option value="">Selecciona una sede</option>
                {sedes.map((sede) => (
                  <option key={sede.id} value={sede.id}>
                    {sede.nombre}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Tipo de vehículo" htmlFor="tariff-vehicle">
              <select
                id="tariff-vehicle"
                name="tipo_vehiculo"
                onChange={updateForm}
                value={form.tipo_vehiculo}
              >
                <option value="CARRO">Carro</option>
                <option value="MOTO">Moto</option>
              </select>
            </Field>
            <Field label="Franja" htmlFor="tariff-band">
              <select
                id="tariff-band"
                name="franja"
                onChange={updateForm}
                value={form.franja}
              >
                <option value="DIURNA">Diurna</option>
                <option value="NOCTURNA">Nocturna</option>
              </select>
            </Field>
            <Field label="Valor (COP)" htmlFor="tariff-value">
              <input
                id="tariff-value"
                min="0"
                name="valor"
                onChange={updateForm}
                placeholder="12000"
                required
                step="0.01"
                type="number"
                value={form.valor}
              />
            </Field>
            <Field label="Tiempo de gracia (min)" htmlFor="tariff-grace">
              <input
                id="tariff-grace"
                min="0"
                name="tiempo_gracia_min"
                onChange={updateForm}
                step="1"
                type="number"
                value={form.tiempo_gracia_min}
              />
            </Field>
            <Field label="Vigente desde" htmlFor="tariff-start">
              <input
                id="tariff-start"
                name="vigente_desde"
                onChange={updateForm}
                required
                type="date"
                value={form.vigente_desde}
              />
            </Field>
            <Field label="Vigente hasta (opcional)" htmlFor="tariff-end">
              <input
                id="tariff-end"
                name="vigente_hasta"
                onChange={updateForm}
                type="date"
                value={form.vigente_hasta}
              />
            </Field>
            <Field label="Estado" htmlFor="tariff-active">
              <select
                id="tariff-active"
                name="activa"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    activa: event.target.value === "true",
                  }))
                }
                value={String(form.activa)}
              >
                <option value="true">Activa</option>
                <option value="false">Inactiva</option>
              </select>
            </Field>

            {(liveError || liveRn02Warning) && (
              <div style={{ gridColumn: "1 / -1" }}>
                <span
                  className="field-validation-error"
                  data-testid="tariff-live-validation"
                >
                  {liveError || liveRn02Warning}
                </span>
              </div>
            )}

            <div className="form-actions" style={{ gridColumn: "1 / -1" }}>
              <button
                className="button button-primary"
                disabled={loading || sedes.length === 0 || Boolean(liveError)}
                type="submit"
              >
                {loading
                  ? "Guardando..."
                  : isVersion
                    ? "Guardar versión"
                    : "Crear tarifa"}
              </button>
              {isVersion && (
                <button
                  className="button button-secondary"
                  onClick={() => {
                    setIsVersion(false);
                    setForm(emptyForm(form.sede_id));
                  }}
                  type="button"
                >
                  Cancelar edición
                </button>
              )}
            </div>
          </form>
        </section>

        <aside className="rules-card">
          <p className="eyebrow">Control normativo</p>
          <h3>Reglas de vigencia</h3>
          <ul className="rules-list">
            <li>
              <span className="rules-bullet" aria-hidden="true" />
              <span>
                RN-02: La tarifa nocturna debe ser estrictamente menor que la
                diurna vigente para la misma sede y vehículo.
              </span>
            </li>
            <li>
              <span className="rules-bullet" aria-hidden="true" />
              <span>
                El tiempo de gracia en minutos permite salidas gratuitas antes de
                iniciar el cobro por fracción.
              </span>
            </li>
            <li>
              <span className="rules-bullet" aria-hidden="true" />
              <span>
                Las tarifas sin cobros asociados pueden eliminarse; las usadas en
                operación pueden desactivarse.
              </span>
            </li>
          </ul>
        </aside>
      </div>

      <section className="surface-card" aria-labelledby="tariff-list-title">
        <div className="surface-card-header">
          <div>
            <h3 id="tariff-list-title">Historial de tarifas</h3>
            <p className="muted">
              Filtra las tarifas por sede, vehículo o franja horaria.
            </p>
          </div>
          <span className="status-badge badge-neutral tabular-nums">
            {tarifas.length} registros
          </span>
        </div>

        <div className="filter-grid" style={{ marginBottom: "1rem" }}>
          <Field label="Sede" htmlFor="filter-site">
            <select
              id="filter-site"
              name="sede_id"
              onChange={updateFilter}
              value={filters.sede_id}
            >
              <option value="">Todas las sedes</option>
              {sedes.map((sede) => (
                <option key={sede.id} value={sede.id}>
                  {sede.nombre}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Vehículo" htmlFor="filter-vehicle">
            <select
              id="filter-vehicle"
              name="tipo_vehiculo"
              onChange={updateFilter}
              value={filters.tipo_vehiculo}
            >
              <option value="">Todos</option>
              <option value="CARRO">Carro</option>
              <option value="MOTO">Moto</option>
            </select>
          </Field>
          <Field label="Franja" htmlFor="filter-band">
            <select
              id="filter-band"
              name="franja"
              onChange={updateFilter}
              value={filters.franja}
            >
              <option value="">Todas</option>
              <option value="DIURNA">Diurna</option>
              <option value="NOCTURNA">Nocturna</option>
            </select>
          </Field>
        </div>

        <DataTable
          columns={columns}
          emptyMessage={loading ? "Cargando tarifas..." : undefined}
          rows={tarifas}
        />
      </section>

      <Modal
        eyebrow="Actualizar tarifa"
        isOpen={Boolean(editingTariff)}
        onClose={() => {
          setEditingTariff(null);
          setEditError("");
        }}
        size="lg"
        subtitle="Modifica categoría, valor, vigencia o estado de la tarifa seleccionada."
        title="Editar tarifa"
      >
        <form className="form-grid" onSubmit={submitEditTariff}>
          {editError && (
            <div style={{ gridColumn: "1 / -1" }}>
              <Alert variant="error">{editError}</Alert>
            </div>
          )}
          <Field label="Nombre / Categoría" htmlFor="edit-tariff-name">
            <input
              id="edit-tariff-name"
              name="nombre"
              onChange={updateEditForm}
              required
              value={editForm.nombre}
            />
          </Field>
          <Field label="Valor (COP)" htmlFor="edit-tariff-value">
            <input
              id="edit-tariff-value"
              min="0"
              name="valor"
              onChange={updateEditForm}
              required
              step="0.01"
              type="number"
              value={editForm.valor}
            />
          </Field>
          <Field label="Vigente desde" htmlFor="edit-tariff-start">
            <input
              id="edit-tariff-start"
              name="vigente_desde"
              onChange={updateEditForm}
              required
              type="date"
              value={editForm.vigente_desde}
            />
          </Field>
          <Field label="Vigente hasta (opcional)" htmlFor="edit-tariff-end">
            <input
              id="edit-tariff-end"
              name="vigente_hasta"
              onChange={updateEditForm}
              type="date"
              value={editForm.vigente_hasta}
            />
          </Field>
          <Field label="Tiempo de gracia (min)" htmlFor="edit-tariff-grace">
            <input
              id="edit-tariff-grace"
              min="0"
              name="tiempo_gracia_min"
              onChange={updateEditForm}
              required
              step="1"
              type="number"
              value={editForm.tiempo_gracia_min}
            />
          </Field>
          <Field label="Estado" htmlFor="edit-tariff-active">
            <select
              id="edit-tariff-active"
              name="activa"
              onChange={(event) =>
                setEditForm((current) => ({
                  ...current,
                  activa: event.target.value === "true",
                }))
              }
              value={String(editForm.activa)}
            >
              <option value="true">Activa</option>
              <option value="false">Inactiva</option>
            </select>
          </Field>
          {editLiveRn02Warning && (
            <div style={{ gridColumn: "1 / -1" }}>
              <span className="field-validation-error">
                {editLiveRn02Warning}
              </span>
            </div>
          )}
          <div className="form-actions" style={{ gridColumn: "1 / -1" }}>
            <button
              className="button button-primary"
              disabled={loading}
              type="submit"
            >
              {loading ? "Actualizando..." : "Guardar cambios"}
            </button>
            <button
              className="button button-secondary"
              onClick={() => {
                setEditingTariff(null);
                setEditError("");
              }}
              type="button"
            >
              Cancelar
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        eyebrow="Confirmación requerida"
        isOpen={Boolean(deletingTariff)}
        onClose={() => setDeletingTariff(null)}
        size="md"
        subtitle="Esta acción elimina permanentemente la tarifa si no tiene cobros asociados."
        title="Eliminar tarifa"
      >
        <div className="modal-stack">
          <Alert variant="warning">
            ¿Estás seguro de eliminar la tarifa{" "}
            <strong>
              {deletingTariff?.nombre ||
                `${deletingTariff?.tipo_vehiculo} ${deletingTariff?.franja}`}
            </strong>{" "}
            por {formatearMonedaCOP(deletingTariff?.valor || 0)}?
          </Alert>
          <div className="form-actions">
            <button
              className="button button-danger"
              disabled={loading}
              onClick={confirmDeleteTariff}
              type="button"
            >
              {loading ? "Eliminando..." : "Confirmar eliminación"}
            </button>
            <button
              className="button button-secondary"
              onClick={() => setDeletingTariff(null)}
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
