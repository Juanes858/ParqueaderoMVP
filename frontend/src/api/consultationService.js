import { normalizarPlaca } from "../utils/placa.js";
import { apiClient } from "./client.js";

function withQuery(path, filters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  return apiClient.get(query ? `${path}?${query}` : path);
}

export function listAccessEvents(filters) {
  return withQuery("/consultas/eventos", {
    ...filters,
    placa: filters.placa?.trim().toUpperCase(),
  });
}

export function listCharges(filters) {
  return withQuery("/consultas/cobros", {
    ...filters,
    placa: filters.placa?.trim().toUpperCase(),
  });
}

export function getDailyRevenue(filters = {}) {
  return withQuery("/consultas/ingresos-diarios", filters);
}

export function deleteAccessEvent(eventoId) {
  return apiClient.delete(`/consultas/eventos/${encodeURIComponent(eventoId)}`);
}

export function deleteCharge(cobroId) {
  return apiClient.delete(`/consultas/cobros/${encodeURIComponent(cobroId)}`);
}

export function resetPlateHistory(placa) {
  return apiClient.delete(
    `/consultas/vehiculos/${encodeURIComponent(normalizarPlaca(placa))}`,
  );
}
