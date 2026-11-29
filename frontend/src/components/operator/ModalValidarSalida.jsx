import { useEffect, useMemo, useState } from "react";

import { normalizarPlaca, validarFormatoPlaca } from "../../utils/placa.js";
import Alert from "../Alert.jsx";
import Modal from "../ui/Modal.jsx";

export default function ModalValidarSalida({
  isOpen,
  onClose,
  initialPlate = "",
  carrilesSalida,
  carrilSalidaId,
  onSelectCarrilSalida,
  onSubmitSalida,
  cargando,
  errorMessage = "",
}) {
  const [placaSalida, setPlacaSalida] = useState("");
  const [localError, setLocalError] = useState("");

  useEffect(() => {
    if (isOpen) {
      setPlacaSalida(normalizarPlaca(initialPlate));
      setLocalError("");
    }
  }, [initialPlate, isOpen]);

  const validacion = useMemo(
    () => validarFormatoPlaca(placaSalida),
    [placaSalida],
  );

  async function handleSubmit(event) {
    event.preventDefault();
    setLocalError("");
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
    if (resultado !== null) {
      onClose();
    }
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
                setLocalError("");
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
