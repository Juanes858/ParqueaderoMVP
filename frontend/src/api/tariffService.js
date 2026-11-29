import { apiClient } from "./client.js";

export function listTariffs(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  return apiClient.get(
    query ? `/api/v1/tarifas/?${query}` : "/api/v1/tarifas/",
  );
}

export function getTariff(tariffId) {
  return apiClient.get(`/api/v1/tarifas/${tariffId}`);
}

export function createOrUpdateTariff(payload) {
  return apiClient.post("/api/v1/tarifas/", payload);
}

export function updateTariff(tariffId, payload) {
  return apiClient.put(`/api/v1/tarifas/${tariffId}`, payload);
}

export function deleteTariff(tariffId) {
  return apiClient.delete(`/api/v1/tarifas/${tariffId}`);
}

export function listOperatorTariffs(sedeId = "") {
  const query = sedeId ? `?sede_id=${encodeURIComponent(sedeId)}` : "";
  return apiClient.get(`/api/v1/accesos/tarifas-vigentes${query}`);
}
