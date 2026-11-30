import { useEffect, useState } from "react";

import { usePaymentReference } from "../../hooks/usePaymentReference.js";
import { formatearCOP, formatearFechaHora } from "../../utils/formatters.js";
import { normalizarPlaca } from "../../utils/placa.js";
import Alert from "../Alert.jsx";
import { EstadoBadge } from "../EstadoBadge.jsx";
import { IconCheckCircle } from "../Icons.jsx";

export default function CashValidationView({
  initialCode = "",
  initialPlate = "",
  initialCobroId = "",
  vehiculosActivos = [],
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
    loadingValidate,
    loadingGateway,
    error,
    setError,
    confirmadoMsg,
    reset,
    validarPago,
    pagarConPasarela,
  } = usePaymentReference({ onPaymentConfirmed, onToast });

  const [placaSalida, setPlacaSalida] = useState(initialPlate);
  const [medioPasarela, setMedioPasarela] = useState("TARJETA");
  const [loadingExit, setLoadingExit] = useState(false);

  const vehiculoCoincidente = vehiculosActivos.find(
    (item) =>
      (codigo && item.codigo_referencia === codigo) ||
      (placaSalida && normalizarPlaca(item.placa) === normalizarPlaca(placaSalida)),
  );
  const cobroIdObjetivo =
    (initialCobroId && (!codigo || codigo === initialCode) ? initialCobroId : "") ||
    vehiculoCoincidente?.cobro_id ||
    "";

  useEffect(() => {
    reset(initialCode);
    setPlacaSalida(initialPlate || "");
  }, [initialCode, initialPlate, reset]);

  async function handleValidar(event) {
    event.preventDefault();
    const resultado = await validarPago();
    if (resultado?.placa) {
      setPlacaSalida(resultado.placa);
    }
  }

  async function handlePagarPasarela() {
    const resultado = await pagarConPasarela({
      cobroId: cobroIdObjetivo,
      medio: medioPasarela,
    });
    if (resultado?.aprobado && resultado?.placa) {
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

  return (
    <section className="card">
      <div className="section-heading">
        <div>
          <p className="eyebrow eyebrow-accent">Caja y validación por referencia</p>
          <h2>Validación de pago y autorización de salida</h2>
          <p className="muted">
            Ingresa el código de referencia del ticket y pulsa Validar pago para
            registrar el pase diario y habilitar la salida.
          </p>
        </div>
      </div>

      <div className="modal-stack">
        {error && <Alert variant="error">{error}</Alert>}
        {confirmadoMsg && <Alert variant="success">{confirmadoMsg}</Alert>}

        <form className="reference-lookup-form" onSubmit={handleValidar}>
          <label className="field" style={{ flex: 1 }}>
            <span className="field-label">Código de referencia</span>
            <input
              data-testid="caja-input-codigo-referencia"
              onChange={(event) => setCodigo(event.target.value)}
              placeholder="REF-A7K9M2P4"
              value={codigo}
            />
          </label>
          <button
            className="button button-primary"
            disabled={loadingValidate || loadingGateway}
            type="submit"
          >
            <IconCheckCircle />
            {loadingValidate ? "Validando..." : "Validar pago"}
          </button>
          <label className="field">
            <span className="field-label">Medio pasarela</span>
            <select
              aria-label="Medio de pago pasarela"
              disabled={loadingValidate || loadingGateway}
              onChange={(event) => setMedioPasarela(event.target.value)}
              value={medioPasarela}
            >
              <option value="TARJETA">TARJETA</option>
              <option value="PSE">PSE</option>
              <option value="NEQUI">NEQUI</option>
            </select>
          </label>
          <button
            className="button button-navy"
            disabled={loadingValidate || loadingGateway || !cobroIdObjetivo}
            onClick={handlePagarPasarela}
            type="button"
          >
            {loadingGateway ? "Procesando..." : "Pagar con pasarela"}
          </button>
        </form>

        {detalle && (
          <div className="validation-detail-card">
            <div className="reference-ticket-header">
              <div>
                <span className="eyebrow">
                  Vehículo asociado · {detalle.codigo_referencia}
                </span>
                <h3>{detalle.placa}</h3>
                {detalle.referencia_pasarela && (
                  <p
                    className="muted tabular-nums"
                    data-testid="caja-referencia-pasarela"
                  >
                    Pasarela ({detalle.medio}): {detalle.referencia_pasarela}
                  </p>
                )}
              </div>
              <EstadoBadge estado="LISTO_PARA_SALIR" />
            </div>

            <div className="validation-detail-grid">
              <div className="metric-tile">
                <p className="metric-tile-label">Valor pagado</p>
                <p className="metric-tile-value tabular-nums">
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
              <div className="btn-group">
                <button
                  className="button button-navy"
                  disabled={loadingExit || !carrilSalidaId}
                  onClick={handleExit}
                  type="button"
                >
                  {loadingExit ? "Registrando salida..." : "Registrar salida ahora"}
                </button>
              </div>
            )}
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
