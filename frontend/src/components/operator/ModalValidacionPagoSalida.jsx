import { useEffect, useState } from "react";

import { usePaymentReference } from "../../hooks/usePaymentReference.js";
import { formatearCOP, formatearFechaHora } from "../../utils/formatters.js";
import { normalizarPlaca } from "../../utils/plate.js";
import Alert from "../Alert.jsx";
import { EstadoBadge } from "../EstadoBadge.jsx";
import { IconCheckCircle, IconSearch } from "../Icons.jsx";
import Modal from "../ui/Modal.jsx";

export default function ModalValidacionPagoSalida({
  isOpen,
  onClose,
  initialCode = "",
  initialPlate = "",
  carrilesSalida,
  carrilSalidaId,
  onSelectCarrilSalida,
  onPaymentConfirmed,
  onExitVehicle,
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
    if (isOpen) {
      reset(initialCode);
      setPlacaSalida(initialPlate || "");
    }
  }, [isOpen, initialCode, initialPlate, reset]);

  async function handleValidateCode(event) {
    event.preventDefault();
    const resultado = await consultarCodigo();
    if (resultado?.placa) {
      setPlacaSalida(resultado.placa);
    }
  }

  async function handleRegisterExit() {
    const targetPlate = normalizarPlaca(detalle?.placa || placaSalida);
    if (!targetPlate) {
      setError("Indica una placa válida para registrar la salida.");
      return;
    }
    setLoadingExit(true);
    setError("");
    try {
      const resultado = await onExitVehicle(targetPlate);
      if (resultado?.barrera_abre) {
        onClose();
      }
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
    <Modal
      eyebrow="Caja y salida"
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      subtitle="Consulta el código de referencia único, liquida el tiempo transcurrido y autoriza la salida."
      title="Validación de pago y salida"
    >
      <div className="modal-stack">
        {error && <Alert variant="error">{error}</Alert>}
        {confirmadoMsg && <Alert variant="success">{confirmadoMsg}</Alert>}

        <form className="reference-lookup-form" onSubmit={handleValidateCode}>
          <label className="field" style={{ flex: 1 }}>
            <span className="field-label">Código de Referencia de Pago</span>
            <input
              autoFocus
              data-testid="input-codigo-referencia"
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
            {loadingLookup ? "Validando..." : "Validar Pago"}
          </button>
        </form>

        {detalle && (
          <div className="validation-detail-card" data-testid="detalle-referencia">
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
                <p className="metric-tile-label">Monto a cobrar</p>
                <p
                  className="metric-tile-value tabular-nums"
                  data-testid="monto-calculado"
                >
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
                . No se puede cobrar nuevamente; el vehículo tiene la salida
                habilitada.
              </Alert>
            )}

            <div className="form-actions">
              {detalle.puede_confirmar && (
                <button
                  className="button button-primary"
                  disabled={loadingConfirm}
                  onClick={confirmarPago}
                  type="button"
                >
                  <IconCheckCircle />
                  {loadingConfirm
                    ? "Confirmando pago..."
                    : `Confirmar Pago (${formatearCOP(detalle.monto_a_cobrar)})`}
                </button>
              )}

              {detalle.puede_salir && (
                <button
                  className="button button-navy"
                  disabled={loadingExit || !carrilSalidaId}
                  onClick={handleRegisterExit}
                  type="button"
                >
                  {loadingExit ? "Registrando salida..." : "Registrar salida ahora"}
                </button>
              )}
            </div>
          </div>
        )}

        <div className="modal-divider-section">
          <span className="eyebrow">Salida directa por placa (sin código)</span>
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
            <button
              className="button button-navy"
              disabled={loadingExit || !carrilSalidaId}
              onClick={handleRegisterExit}
              type="button"
            >
              Validar salida
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
