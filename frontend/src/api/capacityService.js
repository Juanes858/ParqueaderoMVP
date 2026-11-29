import { apiClient } from "./client.js";

export function listSites() {
  return apiClient.get("/api/v1/sedes/");
}

export function getSiteCapacity(siteId) {
  return apiClient.get(`/api/v1/sedes/${siteId}/cupos`);
}

export function updateSiteCapacity(siteId, payload) {
  return apiClient.put(`/api/v1/sedes/${siteId}/cupos`, payload);
}
