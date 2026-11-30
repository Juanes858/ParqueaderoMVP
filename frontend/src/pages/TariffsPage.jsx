import { useEffect, useMemo, useState } from "react";

import { listSites } from "../api/capacityService.js";
import {
  createOrUpdateTariff,
  deleteTariff,
  listTariffs,
  updateTariff,
} from "../api/tariffService.js";
import Alert from "../components/Alert.jsx";
import DataTable from "../components/DataTable.jsx";
import { EstadoBadge } from "../components/EstadoBadge.jsx";
import Field from "../components/Field.jsx";
import Drawer from "../components/ui/Drawer.jsx";
import Modal from "../components/ui/Modal.jsx";
import { useToast } from "../hooks/useToast.js";
import { formatearCOP } from "../utils/formatters.js";
import {
  getOperatingDayDate,
  getTariffValidityStatus,
  shiftIsoDate,
} from "../utils/tariffValidity.js";

function dayAfter(value) {
  return shiftIsoDate(value, 1);
}

function emptyForm(sedeId = "") {
  return {
    sede_id: sedeId,
    nombre: "",
    tipo_vehiculo: "CARRO",
    franja: "DIURNA",
    valor: "12000",
    tiempo_gracia_min: "0",
    activa: true,
    vigente_desde: getOperatingDayDate(),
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

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState("create"); // "create" | "version" | "edit"
  const [editingTariff, setEditingTariff] = useState(null);
  const [form, setForm] = useState(() => emptyForm());
  const [drawerError, setDrawerError] = useState("");

  const [deletingTariff, setDeletingTariff] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const { showToast } = useToast();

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

  function updateFilter(event) {
    setFilters((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }));
  }

  function openCreateDrawer() {
    setDrawerMode("create");
    setEditingTariff(null);
    setForm(emptyForm(sedes[0]?.id || form.sede_id || ""));
    setDrawerError("");
    setError("");
    setSuccess("");
    setDrawerOpen(true);
  }

  function startNewVersion(tarifa) {
    const earliestStart = dayAfter(tarifa.vigente_desde);
    const operatingDay = getOperatingDayDate();
    const startDate = earliestStart > operatingDay ? earliestStart : operatingDay;
    setDrawerMode("version");
    setEditingTariff(null);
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
    setDrawerError("");
    setError("");
    setSuccess("");
    setDrawerOpen(true);
  }

  function openEditDrawer(tarifa) {
    setDrawerMode("edit");
    setEditingTariff(tarifa);
    setForm({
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
    setDrawerError("");
    setError("");
    setSuccess("");
    setDrawerOpen(true);
  }

  function closeDrawer() {
    setDrawerOpen(false);
    setDrawerError("");
    setEditingTariff(null);
    setDrawerMode("create");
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
    setDrawerError("");
    setError("");
    setSuccess("");

    const isVersion = drawerMode === "version";
    const isEdit = drawerMode === "edit" && Boolean(editingTariff);
    const validationError = validateTariffValues(form, {
      editingId: editingTariff?.id ?? null,
      isVersionMode: isVersion,
    });
    if (validationError) {
      setDrawerError(validationError);
      return;
    }

    const payload = {
      sede_id: form.sede_id,
      nombre: form.nombre.trim(),
      tipo_vehiculo: form.tipo_vehiculo,
      franja: form.franja,
      valor: form.valor,
      tiempo_gracia_min: Number(form.tiempo_gracia_min || 0),
      activa: Boolean(form.activa),
      vigente_desde: form.vigente_desde,
      vigente_hasta: form.vigente_hasta || null,
    };

    setLoading(true);
    try {
      if (isEdit) {
        await updateTariff(editingTariff.id, payload);
        setSuccess("Tarifa actualizada correctamente.");
        showToast({
          variant: "success",
          title: "Tarifa actualizada",
          message: "Los cambios quedaron guardados.",
        });
      } else {
        await createOrUpdateTariff(payload);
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
      }
      closeDrawer();
      setForm(emptyForm(form.sede_id));
      setTarifas(await listTariffs(filters));
    } catch (requestError) {
      const formatted = formatTariffError(requestError);
      setDrawerError(formatted);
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
      const formatted = formatTariffError(requestError);
      setError(formatted);
      showToast({
        variant: "error",
        title: "No se pudo eliminar",
        message: formatted,
      });
      setDeletingTariff(null);
    } finally {
      setLoading(false);
    }
  }

  const columns = [
    {
      key: "nombre",
      label: "Nombre / Categoría",
      render: (tarifa) => (
        <span style={{ fontWeight: 600 }}>
          {tarifa.nombre || `${tarifa.tipo_vehiculo} ${tarifa.franja}`}
        </span>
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
          {formatearCOP(tarifa.valor)}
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
      render: (tarifa) => {
        const operatingDay = getOperatingDayDate();
        const estadoVigencia = getTariffValidityStatus(tarifa, operatingDay);
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
            <EstadoBadge
              estado={estadoVigencia}
              testId={`tarifa-vigencia-${tarifa.id}`}
            />
            {estadoVigencia === "PROGRAMADA" && (
              <span className="tabular-nums">Desde {tarifa.vigente_desde}</span>
            )}
            {tarifa.vigente_hasta && (
              <span className="tabular-nums">Hasta {tarifa.vigente_hasta}</span>
            )}
          </div>
        );
      },
    },
    {
      key: "activa",
      label: "Estado",
      render: (tarifa) => (
        <EstadoBadge estado={tarifa.activa !== false ? "ACTIVA" : "INACTIVA"} />
      ),
    },
    {
      key: "action",
      label: "Acciones",
      render: (tarifa) => (
        <div className="form-actions">
          <button
            className="button button-small button-secondary"
            onClick={() => openEditDrawer(tarifa)}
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
    editingId: editingTariff?.id ?? null,
    isVersionMode: drawerMode === "version",
    isLive: true,
  });
  const liveRn02Warning = getLiveRn02Warning(form, {
    editingId: editingTariff?.id ?? null,
  });

  const drawerTitle =
    drawerMode === "edit"
      ? "Editar tarifa"
      : drawerMode === "version"
        ? "Crear nueva versión"
        : "Registrar tarifa";

  const drawerSubmitLabel = loading
    ? "Guardando..."
    : drawerMode === "edit"
      ? "Guardar cambios"
      : drawerMode === "version"
        ? "Guardar versión"
        : "Crear tarifa";

  return (
    <div className="page-content">
      {error && !drawerOpen && <Alert variant="error">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}

      <section className="surface-card" aria-labelledby="tariff-list-title">
        <div className="surface-card-header">
          <div>
            <p className="eyebrow eyebrow-accent">Reglas de cobro · CRUD</p>
            <h2 id="tariff-list-title">Historial de tarifas</h2>
            <p className="muted">
              Administra tarifas por sede, vehículo y franja horaria (RN-01 y RN-02).
            </p>
          </div>
          <div className="btn-group">
            <span className="status-badge badge-neutral tabular-nums">
              {tarifas.length} registros
            </span>
            <button
              className="button button-primary"
              data-testid="btn-nueva-tarifa"
              disabled={sedes.length === 0}
              onClick={openCreateDrawer}
              type="button"
            >
              Registrar tarifa
            </button>
          </div>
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

      <Drawer
        eyebrow="Reglas de cobro · Vigencia"
        isOpen={drawerOpen}
        onClose={closeDrawer}
        subtitle="Configura tarifa, vigencia y estado. RN-02 exige tarifa nocturna estrictamente menor a la diurna."
        title={drawerTitle}
      >
        <form className="form-grid" onSubmit={submitTariff}>
          {drawerError && (
            <div style={{ gridColumn: "1 / -1" }}>
              <Alert variant="error">{drawerError}</Alert>
            </div>
          )}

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
              disabled={drawerMode === "edit"}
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
              {drawerSubmitLabel}
            </button>
            <button
              className="button button-secondary"
              onClick={closeDrawer}
              type="button"
            >
              Cancelar
            </button>
          </div>
        </form>
      </Drawer>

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
            por {formatearCOP(deletingTariff?.valor || 0)}?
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
    </div>
  );
}
