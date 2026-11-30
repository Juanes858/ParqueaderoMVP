import { useEffect, useState } from "react";

import { getSiteOccupancy } from "../../api/capacityService.js";
import {
  formatearCOP,
  formatearFechaHora,
  formatearHoraCorta,
} from "../../utils/formatters.js";
import Alert from "../Alert.jsx";
import { EstadoBadge } from "../EstadoBadge.jsx";
import { PanelBarrera } from "../PanelBarrera.jsx";

function LaneCard({
  testId,
  estadoTestId,
  ultimaOperacionTestId,
  title,
  estado,
  carriles,
  value,
  onChange,
  placeholder,
  required = false,
  cuposResumen = null,
  ultimaOperacion,
  actionLabel,
  actionClassName,
  actionTestId,
  onAction,
}) {
  return (
    <section
      className={`lane-card lane-card--${estado.tone}`}
      data-testid={testId}
    >
      <div className="lane-card-header">
        <h4 className="lane-card-title">{title}</h4>
        <span
          className={`lane-status-badge lane-status-badge--${estado.tone}`}
          data-testid={estadoTestId}
        >
          {estado.label}
        </span>
      </div>

      <label className="field">
        <span className="field-label">{title}</span>
        <select
          aria-label={title}
          onChange={(event) => onChange(event.target.value)}
          required={required}
          value={value}
        >
          <option value="">{placeholder}</option>
          {carriles.map((carril) => (
            <option key={carril.id} value={carril.id}>
              {carril.sede_nombre} · {carril.id.slice(0, 8)}
            </option>
          ))}
        </select>
      </label>

      {cuposResumen && (
        <div className="lane-type-quotas">
          {["carro", "moto"].map((tipo) => {
            const resumen = cuposResumen[tipo];
            const lleno = resumen.estado === "LLENO";
            return (
              <div
                className="lane-type-quota-row"
                data-testid={`carril-entrada-cupo-${tipo}`}
                key={tipo}
              >
                <span>{tipo === "carro" ? "Carros" : "Motos"}</span>
                <span
                  className={`lane-type-quota-badge ${
                    lleno
                      ? "lane-type-quota-badge--danger"
                      : "lane-type-quota-badge--success"
                  }`}
                >
                  {resumen.estado}
                </span>
                <span className="tabular-nums">{resumen.libres} libres</span>
              </div>
            );
          })}
        </div>
      )}

      <div className="lane-last-operation" data-testid={ultimaOperacionTestId}>
        <span className="lane-last-operation-label">Última operación</span>
        {!value ? (
          <p className="lane-last-operation-empty">Sin carril seleccionado</p>
        ) : ultimaOperacion ? (
          <div className="lane-last-operation-body">
            {ultimaOperacion.placa && (
              <strong className="tabular-nums">{ultimaOperacion.placa}</strong>
            )}
            <span>{ultimaOperacion.resumen}</span>
            {ultimaOperacion.hora && (
              <span className="muted tabular-nums">
                {formatearHoraCorta(ultimaOperacion.hora)}
              </span>
            )}
          </div>
        ) : (
          <p className="lane-last-operation-empty">Sin operaciones registradas.</p>
        )}
      </div>

      <div className="lane-card-actions">
        <button
          className={actionClassName}
          data-testid={actionTestId}
          onClick={onAction}
          type="button"
        >
          {actionLabel}
        </button>
      </div>
    </section>
  );
}

export default function LaneControlView({
  carrilesEntrada,
  carrilesSalida,
  carrilEntradaId,
  onSelectCarrilEntrada,
  carrilSalidaId,
  onSelectCarrilSalida,
  sinTarifasActivas,
  panel,
  ultimaOperacionEntrada = null,
  ultimaOperacionSalida = null,
  ultimoTicket,
  actualizacionOcupacion = 0,
  onRefreshOcupacion,
  onOpenIngreso,
  onOpenSalida,
  onOpenPago,
  onOpenManual,
  onCopyCode,
}) {
  const [ocupacion, setOcupacion] = useState(null);
  const [ocupacionCargando, setOcupacionCargando] = useState(false);
  const [ocupacionError, setOcupacionError] = useState("");
  const [localActualizacion, setLocalActualizacion] = useState(0);
  const sedeId = carrilesEntrada.find((carril) => carril.id === carrilEntradaId)
    ?.sede_id;
  const triggerOcupacion = actualizacionOcupacion + localActualizacion;

  useEffect(() => {
    let active = true;
    if (!sedeId) {
      setOcupacion(null);
      setOcupacionError("");
      setOcupacionCargando(false);
      return () => {
        active = false;
      };
    }

    setOcupacion((prev) => (prev?.sede_id === sedeId ? prev : null));
    setOcupacionCargando(true);
    setOcupacionError("");
    getSiteOccupancy(sedeId)
      .then((data) => {
        if (active) setOcupacion(data);
      })
      .catch((error) => {
        if (!active) return;
        setOcupacionError(
          error?.message || "No fue posible consultar los cupos disponibles.",
        );
      })
      .finally(() => {
        if (active) setOcupacionCargando(false);
      });

    return () => {
      active = false;
    };
  }, [sedeId, triggerOcupacion]);

  const ambosLlenos =
    ocupacion?.carro?.estado === "LLENO" &&
    ocupacion?.moto?.estado === "LLENO";
  const estadoEntrada = !carrilEntradaId
    ? { label: "Sin carril", tone: "neutral" }
    : ambosLlenos
      ? { label: "LLENO", tone: "danger" }
      : { label: "ABIERTO", tone: "success" };

  const estadoSalida = !carrilSalidaId
    ? { label: "Sin carril", tone: "neutral" }
    : { label: "ABIERTO", tone: "success" };

  return (
    <div className="operator-hero-grid">
      <section className="card">
        <div className="section-heading">
          <div>
            <p className="eyebrow eyebrow-accent">Control de carril</p>
            <h3>Estado del punto de acceso</h3>
            <p className="muted">
              Selecciona los carriles activos y ejecuta ingreso, salida, pago o lectura manual.
            </p>
          </div>
        </div>

        <section aria-labelledby="ocupacion-title" className="surface-card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Disponibilidad de la sede</p>
              <h3 id="ocupacion-title">Cupos por tipo de vehículo</h3>
            </div>
            <button
              className="button button-secondary button-small"
              disabled={!sedeId || ocupacionCargando}
              onClick={() => {
                if (onRefreshOcupacion) {
                  onRefreshOcupacion();
                } else {
                  setLocalActualizacion((actual) => actual + 1);
                }
              }}
              type="button"
            >
              {ocupacionCargando ? "Actualizando..." : "Actualizar"}
            </button>
          </div>

          {ocupacionError && (
            <p className="muted" role="status">
              {ocupacionError}
            </p>
          )}
          {!sedeId && (
            <p className="muted">Selecciona un carril de entrada para consultar los cupos.</p>
          )}
          {ocupacion && (
            <>
              {["carro", "moto"].some(
                (tipo) => ocupacion[tipo].estado === "LLENO",
              ) && (
                <Alert variant="warning">
                  {["carro", "moto"]
                    .filter((tipo) => ocupacion[tipo].estado === "LLENO")
                    .map((tipo) => ocupacion[tipo].tipo_vehiculo)
                    .join(" y ")}{" "}
                  sin cupos disponibles en {ocupacion.sede_nombre}.
                </Alert>
              )}
              <div className="metric-grid">
                {["carro", "moto"].map((tipo) => {
                  const resumen = ocupacion[tipo];
                  return (
                    <div className="metric-tile" key={resumen.tipo_vehiculo}>
                      <div className="section-heading">
                        <p className="metric-tile-label">
                          {resumen.tipo_vehiculo === "CARRO" ? "Carros" : "Motos"}
                        </p>
                        <EstadoBadge
                          estado={resumen.estado}
                          testId={`ocupacion-${tipo}-estado`}
                        />
                      </div>
                      <p
                        className="metric-tile-value tabular-nums"
                        data-testid={`ocupacion-${tipo}-libres`}
                      >
                        {resumen.libres} / {resumen.capacidad} libres
                      </p>
                      <p className="muted">
                        {resumen.ocupados} ocupados · {resumen.libres} disponibles
                      </p>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {sinTarifasActivas && (
          <Alert variant="warning">
            No hay tarifas activas configuradas. Solicita al Administrador
            configurar al menos una tarifa vigente.
          </Alert>
        )}

        <div className="form-stack">
          <div className="lane-cards-grid">
            <LaneCard
              actionClassName="button button-primary"
              actionLabel="Registrar ingreso"
              actionTestId="btn-abrir-ingreso"
              carriles={carrilesEntrada}
              cuposResumen={carrilEntradaId ? ocupacion : null}
              estado={estadoEntrada}
              estadoTestId="carril-entrada-estado"
              onAction={onOpenIngreso}
              onChange={onSelectCarrilEntrada}
              placeholder="Selecciona carril de entrada"
              required
              testId="tarjeta-carril-entrada"
              title="Carril de entrada"
              ultimaOperacion={ultimaOperacionEntrada}
              ultimaOperacionTestId="carril-entrada-ultima-operacion"
              value={carrilEntradaId}
            />

            <LaneCard
              actionClassName="button button-navy"
              actionLabel="Validar salida"
              actionTestId="btn-abrir-salida"
              carriles={carrilesSalida}
              estado={estadoSalida}
              estadoTestId="carril-salida-estado"
              onAction={onOpenSalida}
              onChange={onSelectCarrilSalida}
              placeholder="Selecciona carril de salida"
              testId="tarjeta-carril-salida"
              title="Carril de salida"
              ultimaOperacion={ultimaOperacionSalida}
              ultimaOperacionTestId="carril-salida-ultima-operacion"
              value={carrilSalidaId}
            />
          </div>

          <div
            aria-label="Acciones de carril"
            className="btn-group"
            style={{ flexWrap: "wrap" }}
          >
            <button
              className="button button-secondary"
              data-testid="btn-abrir-pago"
              onClick={() => onOpenPago(panel.codigoReferencia || "", panel.placa || "")}
              type="button"
            >
              Pago / Validar código
            </button>
            <button
              className="button button-secondary"
              data-testid="btn-abrir-manual"
              onClick={onOpenManual}
              type="button"
            >
              Lectura manual
            </button>
          </div>
        </div>
      </section>

      <aside className="operator-right-stack">
        <section className="card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Última lectura</p>
              <h3 className="plate-display tabular-nums" data-testid="placa-leida">
                {panel.placa || "SIN PLACA"}
              </h3>
              {panel.tipoVehiculo && (
                <p className="muted" data-testid="tipo-vehiculo-leido">
                  {panel.tipoVehiculo}
                </p>
              )}
            </div>
            <EstadoBadge estado={panel.estado} />
          </div>

          <div className="metric-grid">
            <div className="metric-tile">
              <p className="metric-tile-label">Último evento</p>
              <p className="metric-tile-value tabular-nums">
                {formatearHoraCorta(panel.ultimaActualizacion)}
              </p>
            </div>
            <div className="metric-tile">
              <p className="metric-tile-label">Tarifa base</p>
              <p className="metric-tile-value tabular-nums">
                {formatearCOP(panel.valorPagar)}
              </p>
            </div>
          </div>

          {panel.codigoReferencia && (
            <div className="reference-code-box" style={{ marginTop: "0.75rem" }}>
              <div>
                <span className="reference-code-label">Código de referencia</span>
                <strong
                  className="reference-code-value tabular-nums"
                  data-testid="codigo-referencia-actual"
                >
                  {panel.codigoReferencia}
                </strong>
              </div>
              <div className="btn-group">
                <button
                  className="button button-secondary button-small"
                  onClick={() => onCopyCode(panel.codigoReferencia)}
                  type="button"
                >
                  Copiar
                </button>
                <button
                  className="button button-primary button-small"
                  onClick={() => onOpenPago(panel.codigoReferencia, panel.placa)}
                  type="button"
                >
                  Validar código
                </button>
              </div>
            </div>
          )}
        </section>

        <PanelBarrera
          abierta={Boolean(panel.barreraAbierta)}
          motivo={panel.motivoBarrera}
        />

        {ultimoTicket?.codigoReferencia && (
          <section className="reference-ticket-card" data-testid="ultimo-ticket-control">
            <div className="reference-ticket-header">
              <div>
                <span className="eyebrow">Último comprobante generado</span>
                <h3>Ticket · {ultimoTicket.placa}</h3>
              </div>
              <strong className="reference-code-value tabular-nums">
                {ultimoTicket.codigoReferencia}
              </strong>
            </div>
            <div className="reference-ticket-meta">
              <span>Tipo: {ultimoTicket.tipoVehiculo || "—"}</span>
              <span>Hora: {formatearFechaHora(ultimoTicket.horaEntrada)}</span>
              <span>Base: {formatearCOP(ultimoTicket.valor)}</span>
              {ultimoTicket.paseVigente && (
                <span>Estado: Pase vigente del día</span>
              )}
            </div>
          </section>
        )}
      </aside>
    </div>
  );
}
