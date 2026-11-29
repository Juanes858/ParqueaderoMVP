import { apiClient } from "./client.js";

export function login(username, password) {
  const form = new URLSearchParams({ username, password });
  return apiClient.post("/api/v1/auth/login", form);
}

export function getCurrentUser() {
  return apiClient.get("/api/v1/auth/me");
}
