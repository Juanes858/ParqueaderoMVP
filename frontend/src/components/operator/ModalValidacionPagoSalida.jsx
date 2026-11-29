import { useEffect, useState } from "react";

import { usePaymentReference } from "../../hooks/usePaymentReference.js";
import { formatearCOP, formatearFechaHora } from "../../utils/formatters.js";
import { normalizarPlaca } from "../../utils/plate.js";
import Alert from "../Alert.jsx";
import { EstadoBadge } from "../EstadoBadge.jsx";
import { IconCheckCircle } from "../Icons.jsx";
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
    loadingValidate,
    error,
    setError,
    confirmadoMsg,
    reset,
    validarPago,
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
    const resultado = await validarPago();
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

  return (
    <Modal
      eyebrow="Caja y salida"
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      subtitle="Ingresa el código de referencia único y pulsa Validar pago para habilitar la salida."
      title="Validación de pago y salida"
    >
      <div className="modal-stack">
        {error && <Alert variant="error">{error}</Alert>}
        {confirmadoMsg && <Alert variant="success">{confirmadoMsg}</Alert>}

        <form className="reference-lookup-form" onSubmit={handleValidateCode}>
          <label className="field" style={{ flex: 1 }}>
            <span className="field-label">Código de referencia</span>
            <input
              autoFocus
              data-testid="input-codigo-referencia"
              onChange={(event) => setCodigo(event.target.value)}
              placeholder="REF-A7K9M2P4"
              value={codigo}
            />
          </label>
          <button
            className="button button-primary"
            disabled={loadingValidate}
            type="submit"
          >
            <IconCheckCircle />
            {loadingValidate ? "Validando..." : "Validar pago"}
          </button>
        </form>

        {detalle && (
          <div className="validation-detail-card" data-testid="detalle-referencia">
            <div className="reference-ticket-header">
              <div>
                <span className="eyebrow">
                  Vehículo asociado · {detalle.codigo_referencia}
                </span>
                <h3>{detalle.placa}</h3>
              </div>
              <EstadoBadge estado="LISTO_PARA_SALIR" />
            </div>

            <div className="validation-detail-grid">
              <div className="metric-tile">
                <p className="metric-tile-label">Valor pagado</p>
                <p
                  className="metric-tile-value tabular-nums"
                  data-testid="monto-calculado"
                >
                  {formatearCOP(detalle.valor_pagado)}
                </p>
              </div>
              <div className="metric-tile">
                <p className="metric-tile-label">Pagado en</p>
                <p className="validation-tile-text tabular-nums">
                  {formatearFechaHora(detalle.pagado_en)}
                </p>
              </div>
              <div className="metric-tile">
                <p className="metric-tile-label">Pase vigente hasta</p>
                <p className="validation-tile-text tabular-nums">
                  {formatearFechaHora(detalle.vence_pase_en)}
                </p>
              </div>
            </div>

            {detalle.salida_habilitada && (
              <div className="form-actions">
                <button
                  className="button button-navy"
                  disabled={loadingExit || !carrilSalidaId}
                  onClick={handleRegisterExit}
                  type="button"
                >
                  {loadingExit ? "Registrando salida..." : "Registrar salida ahora"}
                </button>
              </div>
            )}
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
