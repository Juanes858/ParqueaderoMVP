import { useMemo, useState } from "react";

import { normalizarPlaca, validarFormatoPlaca } from "../../utils/placa.js";
import Alert from "../Alert.jsx";
import Modal from "../ui/Modal.jsx";

export default function ModalLecturaManual({
  isOpen,
  onClose,
  carrilesEntrada,
  carrilEntradaId,
  onSelectCarrilEntrada,
  placaManual,
  onChangePlacaManual,
  onConfirmarPlacaManual,
  cargando,
  errorMessage = "",
}) {
  const [localError, setLocalError] = useState("");
  const validacion = useMemo(
    () => validarFormatoPlaca(placaManual),
    [placaManual],
  );

  async function handleSubmit(event) {
    event.preventDefault();
    setLocalError("");
    const limpia = normalizarPlaca(placaManual);
    if (!limpia) {
      setLocalError("Ingresa la placa corregida antes de confirmar.");
      return;
    }
    if (!validacion.valid) {
      setLocalError("Formato de placa inválido (ej. ABC123 o ABC12D).");
      return;
    }
    await onConfirmarPlacaManual(event, { placa: limpia });
  }

  return (
    <Modal
      eyebrow="Validación LPR asistida"
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      subtitle="Corrige la placa cuando la confianza LPR no alcanza el umbral configurado."
      title="Lectura manual"
    >
      <div className="modal-stack">
        {(localError || errorMessage) && (
          <Alert variant="error">{localError || errorMessage}</Alert>
        )}

        <form className="stack-form" onSubmit={handleSubmit} style={{ marginTop: 0 }}>
          <label className="field">
            <span className="field-label">Carril de entrada</span>
            <select
              aria-label="Carril de entrada (manual)"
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
            <span className="field-label">Placa corregida</span>
            <input
              aria-label="Placa corregida"
              autoFocus
              onChange={(event) => {
                onChangePlacaManual(normalizarPlaca(event.target.value));
                setLocalError("");
              }}
              placeholder="ABC123"
              value={placaManual}
            />
            {placaManual !== "" && (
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
              className="button button-primary"
              disabled={cargando || !carrilEntradaId}
              type="submit"
            >
              {cargando ? "Confirmando..." : "Confirmar placa manual"}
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
