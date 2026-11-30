import { apiClient } from "./client.js";

export function listPendingPayments(accessToken = "") {
  const token = accessToken.trim();
  const headers = token
    ? { Authorization: `Bearer ${token}` }
    : undefined;

  return apiClient.get("/api/v1/pagos/pendientes", { headers });
}

export function registerCashPayment(payload) {
  return apiClient.post("/api/v1/pagos/efectivo", payload);
}

export function validatePaymentCode(codigoReferencia) {
  const normalized = String(codigoReferencia || "").trim().toUpperCase();
  return apiClient.post("/api/v1/pagos/validar", {
    codigo_referencia: normalized,
  });
}

export function createGatewayIntent(payload) {
  return apiClient.post("/api/v1/pagos/pasarela/intencion", payload);
}

export function confirmGatewayPayment(payload) {
  return apiClient.post("/api/v1/pagos/pasarela/confirmar", payload);
}
