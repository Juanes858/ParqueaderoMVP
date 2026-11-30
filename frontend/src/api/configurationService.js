import { apiClient } from "./client.js";

export function getOperationalConfiguration() {
  return apiClient.get("/api/v1/configuracion/operativa");
}

export function updateOperationalConfiguration(payload) {
  return apiClient.put("/api/v1/configuracion/operativa", payload);
}
