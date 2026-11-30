import { apiClient } from "./client.js";

export function registerEntry(payload) {
  return apiClient.post("/api/v1/accesos/entrada", payload);
}

export function registerSimulatedEntry(payload, options) {
  return apiClient.post("/api/v1/accesos/entrada/simulada", payload, options);
}

export function registerEntryByImage(formData, options) {
  return apiClient.post("/api/v1/accesos/entrada/imagen", formData, options);
}

export function registerExit(payload) {
  return apiClient.post("/api/v1/accesos/salida", payload);
}

export function registerExitByImage(formData, options) {
  return apiClient.post("/api/v1/accesos/salida/imagen", formData, options);
}

export function listActiveVehicles(options) {
  return apiClient.get("/api/v1/accesos/vehiculos-activos", options);
}
