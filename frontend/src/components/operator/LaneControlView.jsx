import {
  formatearCOP,
  formatearFechaHora,
  formatearHoraCorta,
} from "../../utils/formatters.js";
import { construirMensajeVehiculoActivo } from "../../utils/plate.js";
import Alert from "../Alert.jsx";
import { EstadoBadge } from "../EstadoBadge.jsx";
import { IconUpload } from "../Icons.jsx";
import { PanelBarrera } from "../PanelBarrera.jsx";

export default function LaneControlView({
  carrilesEntrada,
  carrilesSalida,
  carrilEntradaId,
  onSelectCarrilEntrada,
  carrilSalidaId,
  onSelectCarrilSalida,
  placa,
  onChangePlaca,
  placaManual,
  onChangePlacaManual,
  validacionPlaca,
  vehiculoActivoEnCampo,
  confianza,
  onChangeConfianza,
  cargando,
  sinTarifasActivas,
  panel,
  ultimoTicket,
  onSubmitEntradaManual,
  onConfirmarPlacaManual,
  onSelectImagen,
  onValidarSalida,
  onCopyCode,
  onAbrirCajaConCodigo,
}) {
  const avisoDuplicado = vehiculoActivoEnCampo
    ? construirMensajeVehiculoActivo(vehiculoActivoEnCampo)
    : "";

  async function handleFormSubmit(event) {
    event.preventDefault();
    await onSubmitEntradaManual();
  }

  return (
    <div className="operator-hero-grid">
      <section className="card">
        <div className="section-heading">
          <div>
            <p className="eyebrow eyebrow-accent">Control de carril</p>
            <h3>Registro de entrada y lectura LPR</h3>
            <p className="muted">
              Ingresa la placa manualmente o carga una imagen para detectar entrada
              o salida automática.
            </p>
          </div>
        </div>

        {sinTarifasActivas && (
          <Alert variant="warning">
            No hay tarifas activas configuradas. Solicita al Administrador
            configurar al menos una tarifa vigente.
          </Alert>
        )}

        <form className="form-stack" onSubmit={handleFormSubmit}>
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

          <div className="form-row">
            <label className="field">
              <span className="field-label">Placa</span>
              <input
                aria-label="Placa"
                onChange={(event) => onChangePlaca(event.target.value)}
                placeholder="ABC123"
                value={placa}
              />
              {placa.trim() !== "" && !avisoDuplicado && (
                <span
                  className={
                    validacionPlaca.valid
                      ? "field-validation-ok"
                      : "field-validation-error"
                  }
                >
                  {validacionPlaca.message}
                </span>
              )}
              {avisoDuplicado && (
                <span className="field-validation-error">{avisoDuplicado}</span>
              )}
            </label>

            <label className="field">
              <span className="field-label">Confianza LPR (0 a 1)</span>
              <input
                aria-label="Confianza LPR"
                max="1"
                min="0"
                onChange={(event) => onChangeConfianza(event.target.value)}
                step="0.01"
                type="number"
                value={confianza}
              />
            </label>
          </div>

          <div className="image-upload-row">
            <label className="image-upload-button">
              <IconUpload />
              <span>
                {cargando ? "Procesando imagen..." : "Cargar imagen de placa"}
              </span>
              <input
                accept="image/jpeg,image/png,image/gif,image/webp"
                disabled={cargando || !carrilEntradaId}
                hidden
                onChange={onSelectImagen}
                type="file"
              />
            </label>
            <span className="image-upload-hint">
              Al cargar una imagen se detecta automáticamente entrada o salida.
            </span>
          </div>

          <div className="btn-group">
            <button
              className="button button-primary"
              disabled={cargando || !carrilEntradaId || Boolean(vehiculoActivoEnCampo)}
              type="submit"
            >
              {cargando ? "Procesando..." : "Registrar ingreso"}
            </button>
            <button
              className="button button-navy"
              disabled={cargando || !carrilSalidaId}
              onClick={() => onValidarSalida(placa || panel.placa)}
              type="button"
            >
              Validar salida
            </button>
          </div>
        </form>

        {(panel.requiereManual || panel.estado === "BAJA_CONFIANZA") && (
          <section
            aria-label="Validación manual"
            className="modal-divider-section"
          >
            <form className="form-row" onSubmit={onConfirmarPlacaManual}>
              <label className="field">
                <span className="field-label">Placa corregida</span>
                <input
                  onChange={(event) => onChangePlacaManual(event.target.value)}
                  placeholder="ABC123"
                  value={placaManual}
                />
              </label>
              <div style={{ display: "flex", alignItems: "flex-end" }}>
                <button
                  className="button button-primary"
                  disabled={cargando || !carrilEntradaId}
                  type="submit"
                >
                  Confirmar placa manual
                </button>
              </div>
            </form>
          </section>
        )}
      </section>

      <aside className="operator-right-stack">
        <section className="card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Lectura actual</p>
              <h3 className="plate-display tabular-nums" data-testid="placa-leida">
                {panel.placa || "SIN PLACA"}
              </h3>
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
                  onClick={() =>
                    onAbrirCajaConCodigo(panel.codigoReferencia, panel.placa)
                  }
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
              <span>Tipo: {ultimoTicket.tipoVehiculo}</span>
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
