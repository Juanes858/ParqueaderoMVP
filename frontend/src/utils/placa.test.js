import { expect, it } from "vitest";

import {
  formatearCOP,
  formatearFechaHora,
  formatearHoraCorta,
} from "./formatters.js";
import {
  normalizarPlaca,
  validarFormatoPlaca,
  validarRangoConfianza,
  validarValorTarifa,
} from "./placa.js";

it("normaliza placas en mayúsculas sin espacios ni guiones", () => {
  expect(normalizarPlaca(" abc-12 3 ")).toBe("ABC123");
  expect(normalizarPlaca("mto-12d")).toBe("MTO12D");
});

it("valida formato de carro y moto alineado con el backend", () => {
  expect(validarFormatoPlaca("abc 123").valid).toBe(true);
  expect(validarFormatoPlaca("abc12d").valid).toBe(true);
  expect(validarFormatoPlaca("12345")).toEqual({
    valid: false,
    message: "Formato esperado: ABC123 (carro) o ABC12D (moto).",
  });
});

it("valida rangos de confianza LPR y valor de tarifa", () => {
  expect(validarRangoConfianza("0.85")).toBe("");
  expect(validarRangoConfianza("1.2")).toMatch(/entre 0 y 1/i);
  expect(validarRangoConfianza("-0.1")).toMatch(/entre 0 y 1/i);
  expect(validarValorTarifa("0")).toBe("");
  expect(validarValorTarifa("-500")).toMatch(/no puede ser negativo/i);
});

it("formatea moneda COP y fechas de forma consistente", () => {
  expect(formatearCOP(12000)).toContain("12.000");
  expect(formatearHoraCorta("2026-03-10T14:00:00Z")).not.toBe("--:--");
  expect(formatearFechaHora(null)).toBe("--");
});
