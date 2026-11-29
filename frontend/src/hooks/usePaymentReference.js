import { useCallback, useState } from "react";

import {
  confirmPaymentReference,
  validatePaymentReference,
} from "../api/paymentService.js";
import { formatearFechaHora } from "../utils/formatters.js";

export function usePaymentReference({ onPaymentConfirmed, onToast } = {}) {
  const [codigo, setCodigo] = useState("");
  const [detalle, setDetalle] = useState(null);
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [loadingConfirm, setLoadingConfirm] = useState(false);
  const [error, setError] = useState("");
  const [confirmadoMsg, setConfirmadoMsg] = useState("");

  const reset = useCallback((initialCode = "") => {
    setCodigo(String(initialCode || "").toUpperCase());
    setDetalle(null);
    setError("");
    setConfirmadoMsg("");
  }, []);

  const consultarCodigo = useCallback(async (rawCode) => {
    const limpio = String(rawCode ?? codigo).trim().toUpperCase();
    if (!limpio) {
      setError("Ingresa el código de referencia de pago (ej. PAY-8492).");
      return null;
    }

    setLoadingLookup(true);
    setError("");
    setConfirmadoMsg("");
    try {
      const resultado = await validatePaymentReference(limpio);
      setDetalle(resultado);
      setCodigo(resultado.codigo_referencia || limpio);
      return resultado;
    } catch (requestError) {
      setDetalle(null);
      setError(
        requestError?.message || "No se encontró ese código de referencia.",
      );
      return null;
    } finally {
      setLoadingLookup(false);
    }
  }, [codigo]);

  const confirmarPago = useCallback(async () => {
    if (!detalle?.codigo_referencia) return null;
    if (detalle.estado_referencia === "PAGADA") {
      const fechaTexto = detalle.pagado_en
        ? ` el ${formatearFechaHora(detalle.pagado_en)}`
        : "";
      setError(
        `El código de referencia ${detalle.codigo_referencia} ya fue validado y pagado${fechaTexto}.`,
      );
      return null;
    }

    setLoadingConfirm(true);
    setError("");
    try {
      const pago = await confirmPaymentReference(detalle.codigo_referencia);
      setDetalle((prev) =>
        prev
          ? {
              ...prev,
              estado_referencia: "PAGADA",
              monto_a_cobrar: pago.monto_pagado,
              pagado_en: pago.pagado_en,
              puede_confirmar: false,
              puede_salir: true,
            }
          : prev,
      );
      setConfirmadoMsg(
        `Pago confirmado (${pago.codigo_referencia}). Salida habilitada para ${pago.placa}.`,
      );
      onToast?.({
        variant: "success",
        title: "Pago validado",
        message: `Referencia ${pago.codigo_referencia} marcada como PAGADA.`,
      });
      onPaymentConfirmed?.(pago);
      return pago;
    } catch (requestError) {
      setError(requestError?.message || "No fue posible confirmar el pago.");
      return null;
    } finally {
      setLoadingConfirm(false);
    }
  }, [detalle, onPaymentConfirmed, onToast]);

  return {
    codigo,
    setCodigo: (value) => setCodigo(String(value || "").toUpperCase()),
    detalle,
    setDetalle,
    loadingLookup,
    loadingConfirm,
    error,
    setError,
    confirmadoMsg,
    setConfirmadoMsg,
    reset,
    consultarCodigo,
    confirmarPago,
  };
}
