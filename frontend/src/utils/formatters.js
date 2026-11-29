const currencyFormatter = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});

const dateTimeFormatter = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "short",
  timeStyle: "short",
});

const timeShortFormatter = new Intl.DateTimeFormat("es-CO", {
  hour: "2-digit",
  minute: "2-digit",
});

export function formatearCOP(valor) {
  return `$ ${Number(valor || 0).toLocaleString("es-CO")}`;
}

export function formatearMonedaCOP(valor) {
  return currencyFormatter.format(Number(valor || 0));
}

export function formatearFechaHora(valor) {
  if (!valor) return "--";
  const parsed = new Date(valor);
  if (Number.isNaN(parsed.getTime())) return "--";
  return dateTimeFormatter.format(parsed);
}

export function formatearHoraCorta(valor) {
  if (!valor) return "--:--";
  const parsed = new Date(valor);
  if (Number.isNaN(parsed.getTime())) return "--:--";
  return timeShortFormatter.format(parsed);
}

export function obtenerInicialUsuario(nombre) {
  const limpio = String(nombre || "").trim();
  return (limpio[0] || "O").toUpperCase();
}
