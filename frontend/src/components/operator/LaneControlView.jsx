import {
  formatearCOP,
  formatearFechaHora,
  formatearHoraCorta,
} from "../../utils/formatters.js";
import Alert from "../Alert.jsx";
import { EstadoBadge } from "../EstadoBadge.jsx";
import { PanelBarrera } from "../PanelBarrera.jsx";

export default function LaneControlView({
  carrilesEntrada,
  carrilesSalida,
  carrilEntradaId,
  onSelectCarrilEntrada,
  carrilSalidaId,
  onSelectCarrilSalida,
  sinTarifasActivas,
  panel,
  ultimoTicket,
  onOpenIngreso,
  onOpenSalida,
  onOpenPago,
  onOpenManual,
  onCopyCode,
}) {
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

        {sinTarifasActivas && (
          <Alert variant="warning">
            No hay tarifas activas configuradas. Solicita al Administrador
            configurar al menos una tarifa vigente.
          </Alert>
        )}

        <div className="form-stack">
          <div className="form-row">
            <label className="field">
              <span className="field-label">Carril de entrada</span>
              <select
                aria-label="Carril de entrada"
                onChange={(event) => onSelectCarrilEntrada(event.target.value)}
                required
                value={carrilEntradaId}
              >
                <option value="">Selecciona carril de entrada</option>
                {carrilesEntrada.map((carril) => (
                  <option key={carril.id} value={carril.id}>
                    {carril.sede_nombre} · {carril.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span className="field-label">Carril de salida</span>
              <select
                aria-label="Carril de salida"
                onChange={(event) => onSelectCarrilSalida(event.target.value)}
                value={carrilSalidaId}
              >
                <option value="">Selecciona carril de salida</option>
                {carrilesSalida.map((carril) => (
                  <option key={carril.id} value={carril.id}>
                    {carril.sede_nombre} · {carril.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div
            aria-label="Acciones de carril"
            className="btn-group"
            style={{ flexWrap: "wrap" }}
          >
            <button
              className="button button-primary"
              data-testid="btn-abrir-ingreso"
              onClick={onOpenIngreso}
              type="button"
            >
              Registrar ingreso
            </button>
            <button
              className="button button-navy"
              data-testid="btn-abrir-salida"
              onClick={onOpenSalida}
              type="button"
            >
              Validar salida
            </button>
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
