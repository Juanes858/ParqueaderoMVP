import { apiClient } from "./client.js";

export function listTariffs(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  return apiClient.get(query ? `/tarifas/?${query}` : "/tarifas/");
}

export function getTariff(tariffId) {
  return apiClient.get(`/tarifas/${tariffId}`);
}

export function createOrUpdateTariff(payload) {
  return apiClient.post("/tarifas/", payload);
}

export function updateTariff(tariffId, payload) {
  return apiClient.put(`/tarifas/${tariffId}`, payload);
}

export function deleteTariff(tariffId) {
  return apiClient.delete(`/tarifas/${tariffId}`);
}

export function listOperatorTariffs(sedeId = "") {
  const query = sedeId ? `?sede_id=${encodeURIComponent(sedeId)}` : "";
  return apiClient.get(`/accesos/tarifas-vigentes${query}`);
}
