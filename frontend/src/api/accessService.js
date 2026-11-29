import { apiClient } from "./client.js";

export function registerEntry(payload) {
  return apiClient.post("/accesos/entrada", payload);
}

export function registerSimulatedEntry(payload, options) {
  return apiClient.post("/accesos/entrada/simulada", payload, options);
}

export function registerEntryByImage(formData, options) {
  return apiClient.post("/accesos/entrada/imagen", formData, options);
}

export function registerExit(payload) {
  return apiClient.post("/accesos/salida", payload);
}

export function listActiveVehicles(options) {
  return apiClient.get("/accesos/vehiculos-activos", options);
}
