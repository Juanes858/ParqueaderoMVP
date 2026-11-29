import { apiClient } from "./client.js";

export function registerCashPayment(payload) {
  return apiClient.post("/pagos/efectivo", payload);
}

export function validatePaymentReference(code) {
  const normalized = encodeURIComponent(String(code || "").trim().toUpperCase());
  return apiClient.get(`/pagos/referencia/${normalized}`);
}

export function confirmPaymentReference(code) {
  const normalized = encodeURIComponent(String(code || "").trim().toUpperCase());
  return apiClient.post(`/pagos/referencia/${normalized}/confirmar`);
}
