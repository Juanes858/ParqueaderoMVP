const DEFAULT_OPERATING_TIMEZONE = "America/Bogota";
const DEFAULT_OPERATING_DAY_START = "06:00:00";

export function shiftIsoDate(isoDate, deltaDays) {
  const result = new Date(`${isoDate}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + deltaDays);
  return result.toISOString().slice(0, 10);
}

export function getOperatingDayDate(
  now = new Date(),
  {
    timeZone = DEFAULT_OPERATING_TIMEZONE,
    operatingDayStart = DEFAULT_OPERATING_DAY_START,
  } = {},
) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  const localDate = `${parts.year}-${parts.month}-${parts.day}`;
  const localTime = `${parts.hour}:${parts.minute}:${parts.second}`;
  const normalizedStart =
    operatingDayStart.length === 5
      ? `${operatingDayStart}:00`
      : operatingDayStart;
  if (localTime < normalizedStart) {
    return shiftIsoDate(localDate, -1);
  }
  return localDate;
}

export function getTariffValidityStatus(
  tarifa,
  operatingDay = getOperatingDayDate(),
) {
  if (tarifa.activa === false) {
    return "INACTIVA";
  }
  if (tarifa.vigente_hasta && tarifa.vigente_hasta < operatingDay) {
    return "VENCIDO";
  }
  if (tarifa.vigente_desde && tarifa.vigente_desde > operatingDay) {
    return "PROGRAMADA";
  }
  return "VIGENTE";
}
