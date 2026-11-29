import { formatearFechaHora } from "./formatters.js";

const CAR_PLATE_REGEX = /^[A-Z]{3}\d{3}$/;
const MOTO_PLATE_REGEX = /^[A-Z]{3}\d{2}[A-Z]$/;

export function normalizarPlaca(placa) {
  return String(placa || "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "");
}

export function clasificarTipoVehiculo(placa) {
  const limpia = normalizarPlaca(placa);
  if (CAR_PLATE_REGEX.test(limpia)) return "CARRO";
  if (MOTO_PLATE_REGEX.test(limpia)) return "MOTO";
  return "";
}

export function validarFormatoPlaca(placa) {
  const limpia = normalizarPlaca(placa);
  if (!limpia) {
    return { valid: false, tipo: null, codigoTipo: "", message: "" };
  }
  if (CAR_PLATE_REGEX.test(limpia)) {
    return {
      valid: true,
      tipo: "Automóvil (CARRO)",
      codigoTipo: "CARRO",
      message: "Placa válida · Automóvil",
    };
  }
  if (MOTO_PLATE_REGEX.test(limpia)) {
    return {
      valid: true,
      tipo: "Motocicleta (MOTO)",
      codigoTipo: "MOTO",
      message: "Placa válida · Motocicleta",
    };
  }
  return {
    valid: false,
    tipo: null,
    codigoTipo: "",
    message: "Formato esperado: ABC123 (carro) o ABC12D (moto).",
  };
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
