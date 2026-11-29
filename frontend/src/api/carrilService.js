import { apiClient } from "./client.js";

export function listCarriles({ sentido = "", accessToken = "" } = {}) {
  const token = String(accessToken || "").trim();
  const headers = token
    ? { Authorization: `Bearer ${token}` }
    : undefined;

  const query = sentido ? `?sentido=${encodeURIComponent(sentido)}` : "";
  return apiClient.get(`/carriles${query}`, { headers });
}
