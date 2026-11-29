import { describe, expect, it } from "vitest";

import { formatearCOP, formatearFechaHora, formatearHoraCorta } from "./formatters.js";
import {
  clasificarTipoVehiculo,
  construirMensajeVehiculoActivo,
  normalizarPlaca,
  validarFormatoPlaca,
} from "./plate.js";

describe("plate utilities", () => {
  it("normalizes plates by trimming, uppercasing, and removing spaces/hyphens", () => {
    expect(normalizarPlaca(" abc-123 ")).toBe("ABC123");
    expect(normalizarPlaca("xyz 12a")).toBe("XYZ12A");
    expect(normalizarPlaca("")).toBe("");
  });

  it("classifies car and moto plates and rejects invalid formats", () => {
    expect(clasificarTipoVehiculo("abc 123")).toBe("CARRO");
    expect(clasificarTipoVehiculo("abc12d")).toBe("MOTO");
    expect(clasificarTipoVehiculo("12345")).toBe("");

    expect(validarFormatoPlaca("abc-123").valid).toBe(true);
    expect(validarFormatoPlaca("abc-123").codigoTipo).toBe("CARRO");
    expect(validarFormatoPlaca("abc12d").codigoTipo).toBe("MOTO");
    expect(validarFormatoPlaca("INVALID").valid).toBe(false);
  });

  it("formats duplicate-active-vehicle conflict message with entry time and code", () => {
    const msg = construirMensajeVehiculoActivo({
      placa: "ABC123",
      hora_entrada: "2026-03-10T13:30:00Z",
      codigo_referencia: "PAY-4321",
    });
    expect(msg).toContain("ABC123");
    expect(msg).toContain("PAY-4321");
  });

  it("formats currency and invalid dates gracefully", () => {
    expect(formatearCOP(12000)).toContain("12.000");
    expect(formatearFechaHora(null)).toBe("--");
    expect(formatearFechaHora("not-a-date")).toBe("--");
    expect(formatearHoraCorta(undefined)).toBe("--:--");
  });
});
