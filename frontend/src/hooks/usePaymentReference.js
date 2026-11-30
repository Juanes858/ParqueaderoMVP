import { useCallback, useState } from "react";

import {
  confirmGatewayPayment,
  createGatewayIntent,
  validatePaymentCode,
} from "../api/paymentService.js";

function resolverMensajeErrorCodigo(requestError) {
  const codigo = requestError?.codigo ?? requestError?.detail?.codigo ?? null;
  const mensaje =
    requestError?.mensaje ??
    requestError?.detail?.mensaje ??
    requestError?.message;

  if (codigo === "REFERENCIA_NO_ENCONTRADA") {
    return mensaje || "No existe ningún cobro asociado a ese código de referencia.";
  }
  if (codigo === "REFERENCIA_YA_USADA") {
    return (
      mensaje ||
      "El código de referencia ya fue validado y pagado; no puede reutilizarse."
    );
  }
  if (codigo === "COBRO_NO_PAGABLE") {
    return mensaje || "El cobro asociado no admite pago en su estado actual.";
  }
  return mensaje || "No fue posible validar el código de referencia.";
}

export function usePaymentReference({ onPaymentConfirmed, onToast } = {}) {
  const [codigo, setCodigo] = useState("");
  const [detalle, setDetalle] = useState(null);
  const [loadingValidate, setLoadingValidate] = useState(false);
  const [loadingGateway, setLoadingGateway] = useState(false);
  const [error, setError] = useState("");
  const [confirmadoMsg, setConfirmadoMsg] = useState("");

  const reset = useCallback((initialCode = "") => {
    setCodigo(String(initialCode || "").toUpperCase());
    setDetalle(null);
    setError("");
    setConfirmadoMsg("");
  }, []);

  const validarPago = useCallback(
    async (rawCode) => {
      const limpio = String(rawCode ?? codigo).trim().toUpperCase();
      if (!limpio) {
        setError("Ingresa el código de referencia de pago (ej. REF-A7K9M2P4).");
        return null;
      }

      setLoadingValidate(true);
      setError("");
      setConfirmadoMsg("");
      try {
        const pago = await validatePaymentCode(limpio);
        setDetalle(pago);
        setCodigo(pago.codigo_referencia || limpio);
        setConfirmadoMsg(
          `Pago validado (${pago.codigo_referencia}). Salida habilitada para ${pago.placa}.`,
        );
        onToast?.({
          variant: "success",
          title: "Pago validado",
          message: `Referencia ${pago.codigo_referencia} marcada como ${pago.estado_cobro || "PAGADO"}.`,
        });
        onPaymentConfirmed?.(pago);
        return pago;
      } catch (requestError) {
        setDetalle(null);
        setError(resolverMensajeErrorCodigo(requestError));
        return null;
      } finally {
        setLoadingValidate(false);
      }
    },
    [codigo, onPaymentConfirmed, onToast],
  );

  const pagarConPasarela = useCallback(
    async ({ cobroId, medio }) => {
      if (!cobroId) {
        setError("Selecciona un cobro pendiente para pagar con pasarela.");
        return null;
      }

      setLoadingGateway(true);
      setError("");
      setConfirmadoMsg("");
      try {
        const intencion = await createGatewayIntent({
          cobro_id: cobroId,
          medio,
        });
        const confirmacion = await confirmGatewayPayment({
          referencia_pasarela: intencion.referencia_pasarela,
        });
        if (!confirmacion.aprobado) {
          setDetalle(null);
          setError(confirmacion.motivo || "La pasarela rechazó el pago.");
          return confirmacion;
        }
        const codigoRef =
          confirmacion.codigo_referencia ||
          codigo ||
          confirmacion.referencia_pasarela;
        setDetalle({
          ...confirmacion,
          codigo_referencia: codigoRef,
        });
        if (confirmacion.codigo_referencia) {
          setCodigo(confirmacion.codigo_referencia);
        }
        setConfirmadoMsg(
          `Pago aprobado por pasarela (${confirmacion.medio} · ${confirmacion.referencia_pasarela}). Salida habilitada para ${confirmacion.placa}.`,
        );
        onToast?.({
          variant: "success",
          title: "Pago con pasarela aprobado",
          message: `${confirmacion.medio} · ${confirmacion.referencia_pasarela}`,
        });
        onPaymentConfirmed?.(confirmacion);
        return confirmacion;
      } catch (requestError) {
        setDetalle(null);
        setError(resolverMensajeErrorCodigo(requestError));
        return null;
      } finally {
        setLoadingGateway(false);
      }
    },
    [codigo, onPaymentConfirmed, onToast],
  );

  return {
    codigo,
    setCodigo: (value) => setCodigo(String(value || "").toUpperCase()),
    detalle,
    setDetalle,
    loadingValidate,
    loadingGateway,
    error,
    setError,
    confirmadoMsg,
    setConfirmadoMsg,
    reset,
    validarPago,
    pagarConPasarela,
  };
}
