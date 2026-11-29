import { formatearFechaHora } from "./formatters.js";

/**
 * Expresión regular compartida, alineada con backend `PLACA_COLOMBIANA_REGEX`
 * (`ClasificadorPlaca` en `app/modules/accesos/domain/placa.py`).
 */
export const PLACA_COLOMBIANA_REGEX = /^(?:[A-Z]{3}\d{3}|[A-Z]{3}\d{2}[A-Z])$/;
const PLACA_CARRO_REGEX = /^[A-Z]{3}\d{3}$/;
const PLACA_MOTO_REGEX = /^[A-Z]{3}\d{2}[A-Z]$/;

export function normalizarPlaca(placa) {
  return String(placa || "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "");
}

export function validarFormatoPlaca(placa) {
  const limpia = normalizarPlaca(placa);
  if (!limpia) {
    return { valid: false, message: "" };
  }
  if (!PLACA_COLOMBIANA_REGEX.test(limpia)) {
    return {
      valid: false,
      message: "Formato esperado: ABC123 (carro) o ABC12D (moto).",
    };
  }
  if (PLACA_CARRO_REGEX.test(limpia)) {
    return {
      valid: true,
      message: "Placa válida · Formato automóvil",
    };
  }
  if (PLACA_MOTO_REGEX.test(limpia)) {
    return {
      valid: true,
      message: "Placa válida · Formato motocicleta",
    };
  }
  return { valid: false, message: "Formato esperado: ABC123 (carro) o ABC12D (moto)." };
}

export function validarRangoConfianza(valor) {
  if (valor === "" || valor === null || valor === undefined) {
    return "Ingresa un valor de confianza entre 0 y 1.";
  }
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero < 0 || numero > 1) {
    return "La confianza LPR debe estar entre 0 y 1.";
  }
  return "";
}

export function validarValorTarifa(valor) {
  if (valor === "" || valor === null || valor === undefined) {
    return "Ingresa el valor de la tarifa.";
  }
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero < 0) {
    return "El valor no puede ser negativo.";
  }
  return "";
}

export function construirMensajeVehiculoActivo(vehiculo) {
  if (!vehiculo) return "";
  const horaTexto = formatearFechaHora(vehiculo.hora_entrada);
  const referenciaTexto = vehiculo.codigo_referencia
    ? `, código de referencia ${vehiculo.codigo_referencia}`
    : "";
  return (
    `El vehículo ${vehiculo.placa} ya está dentro del parqueadero ` +
    `(entrada: ${horaTexto}${referenciaTexto}). Valida el pago y registra la salida antes de volver a ingresarlo.`
  );
}
