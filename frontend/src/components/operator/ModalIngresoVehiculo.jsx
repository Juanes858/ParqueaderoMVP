import { useMemo, useState } from "react";

import { formatearCOP } from "../../utils/formatters.js";
import {
  construirMensajeVehiculoActivo,
  normalizarPlaca,
  validarFormatoPlaca,
} from "../../utils/plate.js";
import Alert from "../Alert.jsx";
import { IconCheckCircle, IconUpload } from "../Icons.jsx";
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
    }
  }

  return (
    <Modal
      eyebrow="Control de acceso"
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      subtitle="Registra un ingreso por placa o imagen LPR y genera automáticamente su código de referencia."
      title="Registrar entrada de vehículo"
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
                autoFocus
                onChange={(event) => {
                  setPlaca(event.target.value);
                  setLocalError("");
                }}
                placeholder="ABC123"
                value={placa}
              />
              {placa.trim() !== "" && !avisoDuplicado && (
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
                max="1"
                min="0"
                onChange={(event) => setConfianza(event.target.value)}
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
                {cargando ? "Procesando imagen..." : "Subir imagen LPR"}
              </span>
              <input
                accept="image/jpeg,image/png,image/gif,image/webp"
                disabled={cargando || !carrilEntradaId}
                hidden
                onChange={(event) =>
                  onSelectImagen(event, {
                    placaSimulada: normalizarPlaca(placa),
                    confianzaSimulada: Number(confianza),
                  })
                }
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
              disabled={cargando || !carrilEntradaId || Boolean(vehiculoActivo)}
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
              <span
                className={`estado-badge ${
                  ultimoTicket.paseVigente ? "badge-success" : "badge-info"
                }`}
              >
                <IconCheckCircle size={15} />
                {ultimoTicket.paseVigente
                  ? "Pagado / Listo para Salir"
                  : "En Parqueadero"}
              </span>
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
              <span>Tipo: {ultimoTicket.tipoVehiculo}</span>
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
