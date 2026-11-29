import { beforeEach, expect, it, vi } from "vitest";

import { listCarriles } from "./carrilService.js";
import { apiClient } from "./client.js";

vi.mock("./client.js", () => ({
  apiClient: {
    get: vi.fn(),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

it("consulta GET /carriles filtrando por sentido cuando se especifica", async () => {
  apiClient.get.mockResolvedValue([]);

  await listCarriles({ sentido: "ENTRADA" });
  expect(apiClient.get).toHaveBeenCalledWith("/api/v1/carriles?sentido=ENTRADA", {
    headers: undefined,
  });

  await listCarriles({ sentido: "SALIDA" });
  expect(apiClient.get).toHaveBeenCalledWith("/api/v1/carriles?sentido=SALIDA", {
    headers: undefined,
  });

  await listCarriles();
  expect(apiClient.get).toHaveBeenCalledWith("/api/v1/carriles", {
    headers: undefined,
  });
});
