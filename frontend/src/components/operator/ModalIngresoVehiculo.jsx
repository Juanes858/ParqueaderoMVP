import { useMemo, useState } from "react";

import { formatearCOP } from "../../utils/formatters.js";
import {
  construirMensajeVehiculoActivo,
  normalizarPlaca,
  validarFormatoPlaca,
  validarRangoConfianza,
} from "../../utils/placa.js";
import Alert from "../Alert.jsx";
import { EstadoBadge } from "../EstadoBadge.jsx";
import { IconUpload } from "../Icons.jsx";
import Modal from "../ui/Modal.jsx";

export default function ModalIngresoVehiculo({
  isOpen,
  onClose,
  carrilesEntrada,
  carrilEntradaId,
  onSelectCarrilEntrada,
  onSubmitEntrada,
  onSelectImagen,
  buscarVehiculoActivo,
  sinTarifasActivas = false,
  cargando,
  errorMessage = "",
  ultimoTicket,
  onCopyCode,
}) {
  const [placa, setPlaca] = useState("");
  const [confianza, setConfianza] = useState("0.98");
  const [localError, setLocalError] = useState("");

  const validacion = useMemo(() => validarFormatoPlaca(placa), [placa]);
  const errorConfianza = useMemo(
    () => validarRangoConfianza(confianza),
    [confianza],
  );
  const vehiculoActivo = useMemo(
    () => (buscarVehiculoActivo ? buscarVehiculoActivo(placa) : null),
    [buscarVehiculoActivo, placa],
  );
  const avisoDuplicado = vehiculoActivo
    ? construirMensajeVehiculoActivo(vehiculoActivo)
    : "";

  async function handleSubmit(event) {
    event.preventDefault();
    setLocalError("");
    const limpia = normalizarPlaca(placa);
    if (!limpia) {
      setLocalError(
        "Ingresa la placa del vehículo antes de registrar el ingreso.",
      );
      return;
    }
    if (!validacion.valid) {
      setLocalError(
        "Verifica el formato de la placa antes de registrar el ingreso.",
      );
      return;
    }
    if (errorConfianza) {
      setLocalError(errorConfianza);
      return;
    }
    if (vehiculoActivo) {
      setLocalError(avisoDuplicado);
      return;
    }
    const ok = await onSubmitEntrada({
      placa: limpia,
      confianza: Number(confianza),
    });
    if (ok) {
      setPlaca("");
      onClose();
    }
  }

  async function handleImageChange(event) {
    setLocalError("");
    const resultado = await onSelectImagen(event, {
      placaSimulada: normalizarPlaca(placa),
      confianzaSimulada: Number(confianza),
    });
    if (resultado?.tipo_movimiento === "ENTRADA") {
      setPlaca("");
      onClose();
    }
  }

  return (
    <Modal
      eyebrow="Control de acceso"
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      subtitle="Registra un ingreso por placa o imagen LPR y genera automáticamente su código de referencia."
      title="Registrar ingreso"
    >
      <div className="modal-stack">
        {sinTarifasActivas && (
          <Alert variant="warning">
            No hay tarifas activas configuradas. El ingreso manual está bloqueado
            hasta que el Administrador cree o active al menos una tarifa.
          </Alert>
        )}
        {(localError || errorMessage) && (
          <Alert variant="error">{localError || errorMessage}</Alert>
        )}

        <form className="stack-form" onSubmit={handleSubmit} style={{ marginTop: 0 }}>
          <label className="field">
            <span className="field-label">Carril de entrada</span>
            <select
              aria-label="Carril de entrada (ingreso)"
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

          <div className="form-grid">
            <label className="field">
              <span className="field-label">Placa del vehículo</span>
              <input
                aria-label="Placa"
                autoFocus
                onChange={(event) => {
                  setPlaca(normalizarPlaca(event.target.value));
                  setLocalError("");
                }}
                placeholder="ABC123"
                value={placa}
              />
              {placa !== "" && !avisoDuplicado && (
                <span
                  className={
                    validacion.valid
                      ? "field-validation-ok"
                      : "field-validation-error"
                  }
                >
                  {validacion.message}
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
                onChange={(event) => {
                  setConfianza(event.target.value);
                  setLocalError("");
                }}
                step="0.01"
                type="number"
                value={confianza}
              />
              {errorConfianza && (
                <span className="field-validation-error">{errorConfianza}</span>
              )}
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
                onChange={handleImageChange}
                type="file"
              />
            </label>
            <span className="image-upload-hint">
              Al seleccionar una imagen se detecta automáticamente entrada o salida.
            </span>
          </div>

          <div className="form-actions">
            <button
              className="button button-primary"
              disabled={
                cargando ||
                !carrilEntradaId ||
                Boolean(vehiculoActivo) ||
                Boolean(errorConfianza)
              }
              type="submit"
            >
              {cargando ? "Registrando..." : "Confirmar ingreso"}
            </button>
            <button
              className="button button-secondary"
              onClick={onClose}
              type="button"
            >
              Cerrar
            </button>
          </div>
        </form>

        {ultimoTicket?.codigoReferencia && (
          <div className="reference-ticket-card" data-testid="ticket-ingreso">
            <div className="reference-ticket-header">
              <div>
                <span className="eyebrow">Comprobante de ingreso generado</span>
                <h3>Ticket · {ultimoTicket.placa}</h3>
              </div>
              <EstadoBadge
                estado={
                  ultimoTicket.paseVigente
                    ? "LISTO_PARA_SALIR"
                    : "EN_PARQUEADERO"
                }
                testId="estado-badge-ticket"
              />
            </div>

            <div className="reference-code-box">
              <div>
                <span className="reference-code-label">
                  Código de Referencia de Pago
                </span>
                <strong
                  className="reference-code-value tabular-nums"
                  data-testid="codigo-referencia-generado"
                >
                  {ultimoTicket.codigoReferencia}
                </strong>
              </div>
              <button
                className="button button-secondary button-small"
                onClick={() => onCopyCode(ultimoTicket.codigoReferencia)}
                type="button"
              >
                Copiar código
              </button>
            </div>

            <div className="reference-ticket-meta">
              <span>Tipo: {ultimoTicket.tipoVehiculo || "—"}</span>
              <span>
                Tarifa base:{" "}
                {formatearCOP(ultimoTicket.valor ?? ultimoTicket.valorPagar)}
              </span>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
