import { useEffect, useMemo, useState } from "react";

import { formatearCOP } from "../../utils/formatters.js";
import { normalizarPlaca, validarFormatoPlaca } from "../../utils/placa.js";
import Alert from "../Alert.jsx";
import { IconUpload } from "../Icons.jsx";
import Modal from "../ui/Modal.jsx";

export default function ModalValidarSalida({
  isOpen,
  onClose,
  initialPlate = "",
  carrilesSalida,
  carrilSalidaId,
  onSelectCarrilSalida,
  onSubmitSalida,
  onSelectImagenSalida,
  cargando,
  errorMessage = "",
}) {
  const [placaSalida, setPlacaSalida] = useState("");
  const [placaEditada, setPlacaEditada] = useState(false);
  const [localError, setLocalError] = useState("");
  const [resultadoPendiente, setResultadoPendiente] = useState(null);

  useEffect(() => {
    if (isOpen) {
      setPlacaSalida(normalizarPlaca(initialPlate));
      setPlacaEditada(false);
      setLocalError("");
      setResultadoPendiente(null);
    }
  }, [initialPlate, isOpen]);

  const validacion = useMemo(
    () => validarFormatoPlaca(placaSalida),
    [placaSalida],
  );

  function procesarResultadoSalida(resultado) {
    if (!resultado) return;
    if (resultado.barrera_abre) {
      setResultadoPendiente(null);
      onClose();
      return;
    }
    setResultadoPendiente(resultado);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setLocalError("");
    setResultadoPendiente(null);
    const limpia = normalizarPlaca(placaSalida);
    if (!limpia) {
      setLocalError("Ingresa la placa del vehículo para validar la salida.");
      return;
    }
    if (!validacion.valid) {
      setLocalError("Formato de placa inválido (ej. ABC123 o ABC12D).");
      return;
    }
    const resultado = await onSubmitSalida(limpia);
    procesarResultadoSalida(resultado);
  }

  async function handleImageChange(event) {
    if (!onSelectImagenSalida) return;
    setLocalError("");
    setResultadoPendiente(null);
    const limpia = normalizarPlaca(placaSalida);
    const overrides = placaEditada && limpia ? { placaSimulada: limpia } : {};
    const resultado = await onSelectImagenSalida(event, overrides);
    procesarResultadoSalida(resultado);
  }

  return (
    <Modal
      eyebrow="Control de salida"
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      subtitle="Verifica el estado del pase o cobro del vehículo y autoriza la apertura de barrera."
      title="Validar salida"
    >
      <div className="modal-stack">
        {(localError || errorMessage) && (
          <Alert variant="error">{localError || errorMessage}</Alert>
        )}

        {resultadoPendiente && !resultadoPendiente.barrera_abre && (
          <Alert variant="warning">
            <span data-testid="salida-valor-pagar">
              Valor a pagar: {formatearCOP(resultadoPendiente.valor ?? 0)}
            </span>
            {resultadoPendiente.codigo_referencia
              ? ` · Referencia: ${resultadoPendiente.codigo_referencia}`
              : ""}
          </Alert>
        )}

        <form className="stack-form" onSubmit={handleSubmit} style={{ marginTop: 0 }}>
          <label className="field">
            <span className="field-label">Carril de salida</span>
            <select
              aria-label="Carril de salida (salida)"
              onChange={(event) => onSelectCarrilSalida(event.target.value)}
              required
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
            <span className="field-label">Placa del vehículo</span>
            <input
              aria-label="Placa de salida"
              autoFocus
              onChange={(event) => {
                setPlacaSalida(normalizarPlaca(event.target.value));
                setPlacaEditada(true);
                setLocalError("");
                setResultadoPendiente(null);
              }}
              placeholder="ABC123"
              value={placaSalida}
            />
            {placaSalida !== "" && (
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
          </label>

          <div className="image-upload-row">
            <label className="image-upload-button">
              <IconUpload />
              <span>
                {cargando ? "Procesando imagen..." : "Cargar imagen de salida"}
              </span>
              <input
                accept="image/jpeg,image/png,image/gif,image/webp"
                disabled={cargando || !carrilSalidaId}
                hidden
                onChange={handleImageChange}
                type="file"
              />
            </label>
            <span className="image-upload-hint">
              Sube la imagen capturada en el carril de salida para validar la barrera.
            </span>
          </div>

          <div className="form-actions">
            <button
              className="button button-navy"
              disabled={cargando || !carrilSalidaId}
              type="submit"
            >
              {cargando ? "Validando..." : "Confirmar salida"}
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
      </div>
    </Modal>
  );
}
