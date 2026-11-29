import { useEffect, useState } from "react";

import { usePaymentReference } from "../../hooks/usePaymentReference.js";
import { formatearCOP, formatearFechaHora } from "../../utils/formatters.js";
import { normalizarPlaca } from "../../utils/plate.js";
import Alert from "../Alert.jsx";
import { EstadoBadge } from "../EstadoBadge.jsx";
import { IconCheckCircle, IconSearch } from "../Icons.jsx";

export default function CashValidationView({
  initialCode = "",
  initialPlate = "",
  carrilesSalida,
  carrilSalidaId,
  onSelectCarrilSalida,
  onExitVehicle,
  onPaymentConfirmed,
  onToast,
}) {
  const {
    codigo,
    setCodigo,
    detalle,
    loadingLookup,
    loadingConfirm,
    error,
    setError,
    confirmadoMsg,
    reset,
    consultarCodigo,
    confirmarPago,
  } = usePaymentReference({ onPaymentConfirmed, onToast });

  const [placaSalida, setPlacaSalida] = useState(initialPlate);
  const [loadingExit, setLoadingExit] = useState(false);

  useEffect(() => {
    reset(initialCode);
    setPlacaSalida(initialPlate || "");
  }, [initialCode, initialPlate, reset]);

  async function handleBuscar(event) {
    event.preventDefault();
    const resultado = await consultarCodigo();
    if (resultado?.placa) {
      setPlacaSalida(resultado.placa);
    }
  }

  async function handleExit() {
    const targetPlate = normalizarPlaca(detalle?.placa || placaSalida);
    if (!targetPlate) {
      setError("Indica una placa válida para registrar la salida.");
      return;
    }
    setLoadingExit(true);
    setError("");
    try {
      await onExitVehicle(targetPlate);
    } finally {
      setLoadingExit(false);
    }
  }

  const estadoBadgeKey =
    detalle?.estado_referencia === "PAGADA"
      ? "LISTO_PARA_SALIR"
      : detalle?.estado_referencia === "PENDIENTE"
        ? "PENDIENTE_PAGO"
        : "EN_PARQUEADERO";

  return (
    <section className="card">
      <div className="section-heading">
        <div>
          <p className="eyebrow eyebrow-accent">Caja y validación por referencia</p>
          <h2>Liquidación de pago y autorización de salida</h2>
          <p className="muted">
            Consulta el código de referencia del ticket, liquida el valor según el
            tiempo transcurrido y confirma el pago para habilitar la salida.
          </p>
        </div>
      </div>

      <div className="modal-stack">
        {error && <Alert variant="error">{error}</Alert>}
        {confirmadoMsg && <Alert variant="success">{confirmadoMsg}</Alert>}

        <form className="reference-lookup-form" onSubmit={handleBuscar}>
          <label className="field" style={{ flex: 1 }}>
            <span className="field-label">Código de Referencia de Pago</span>
            <input
              data-testid="caja-input-codigo-referencia"
              onChange={(event) => setCodigo(event.target.value)}
              placeholder="PAY-8492"
              value={codigo}
            />
          </label>
          <button
            className="button button-primary"
            disabled={loadingLookup}
            type="submit"
          >
            <IconSearch />
            {loadingLookup ? "Consultando..." : "Consultar referencia"}
          </button>
        </form>

        {detalle && (
          <div className="validation-detail-card">
            <div className="reference-ticket-header">
              <div>
                <span className="eyebrow">
                  Vehículo asociado · {detalle.codigo_referencia}
                </span>
                <h3>
                  {detalle.placa} · {detalle.tipo_vehiculo}
                </h3>
              </div>
              <EstadoBadge estado={estadoBadgeKey} />
            </div>

            <div className="validation-detail-grid">
              <div className="metric-tile">
                <p className="metric-tile-label">Hora de entrada</p>
                <p className="validation-tile-text tabular-nums">
                  {formatearFechaHora(detalle.hora_entrada)}
                </p>
              </div>
              <div className="metric-tile">
                <p className="metric-tile-label">Tiempo total</p>
                <p className="metric-tile-value tabular-nums">
                  {detalle.tiempo_formateado}
                </p>
              </div>
              <div className="metric-tile">
                <p className="metric-tile-label">Monto calculado</p>
                <p className="metric-tile-value tabular-nums">
                  {formatearCOP(detalle.monto_a_cobrar)}
                </p>
              </div>
            </div>

            <div className="reference-ticket-meta">
              <span>
                Tarifa: <strong>{detalle.tarifa_nombre}</strong> (
                {formatearCOP(detalle.tarifa_valor)})
              </span>
              <span>Gracia: {detalle.tiempo_gracia_min} min</span>
              <span>Sede: {detalle.sede_nombre}</span>
            </div>

            {detalle.estado_referencia === "PAGADA" && !confirmadoMsg && (
              <Alert variant="info">
                Esta referencia ya se encuentra <strong>PAGADA</strong>
                {detalle.pagado_en
                  ? ` (validada el ${formatearFechaHora(detalle.pagado_en)})`
                  : ""}
                . No se puede cobrar nuevamente.
              </Alert>
            )}

            <div className="btn-group">
              {detalle.puede_confirmar && (
                <button
                  className="button button-primary"
                  disabled={loadingConfirm}
                  onClick={confirmarPago}
                  type="button"
                >
                  <IconCheckCircle />
                  {loadingConfirm
                    ? "Confirmando..."
                    : `Confirmar pago (${formatearCOP(detalle.monto_a_cobrar)})`}
                </button>
              )}

              {detalle.puede_salir && (
                <button
                  className="button button-navy"
                  disabled={loadingExit || !carrilSalidaId}
                  onClick={handleExit}
                  type="button"
                >
                  {loadingExit ? "Registrando salida..." : "Registrar salida ahora"}
                </button>
              )}
            </div>
          </div>
        )}

        <div className="modal-divider-section">
          <span className="eyebrow">Salida directa por placa</span>
          <div className="form-row">
            <label className="field">
              <span className="field-label">Carril de salida</span>
              <select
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
            <label className="field">
              <span className="field-label">Placa</span>
              <input
                onChange={(event) => setPlacaSalida(event.target.value.toUpperCase())}
                placeholder="ABC123"
                value={placaSalida}
              />
            </label>
            <div style={{ display: "flex", alignItems: "flex-end" }}>
              <button
                className="button button-navy"
                disabled={loadingExit || !carrilSalidaId}
                onClick={handleExit}
                type="button"
              >
                Validar salida
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
