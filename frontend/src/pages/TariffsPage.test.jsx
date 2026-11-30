import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { listSites } from "../api/capacityService.js";
import { listTariffs } from "../api/tariffService.js";
import {
  getOperatingDayDate,
  getTariffValidityStatus,
} from "../utils/tariffValidity.js";
import TariffsPage from "./TariffsPage.jsx";

vi.mock("../api/capacityService.js", () => ({
  listSites: vi.fn(),
}));

vi.mock("../api/tariffService.js", () => ({
  listTariffs: vi.fn(),
  createOrUpdateTariff: vi.fn(),
  updateTariff: vi.fn(),
  deleteTariff: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("TariffsPage operating day and validity status", () => {
  it("computes operating day boundaries at 01:13, 05:59, 06:00 and 18:00 America/Bogota", () => {
    expect(getOperatingDayDate(new Date("2026-11-30T01:13:00-05:00"))).toBe(
      "2026-11-29",
    );
    expect(getOperatingDayDate(new Date("2026-11-30T05:59:59-05:00"))).toBe(
      "2026-11-29",
    );
    expect(getOperatingDayDate(new Date("2026-11-30T06:00:00-05:00"))).toBe(
      "2026-11-30",
    );
    expect(getOperatingDayDate(new Date("2026-11-30T18:00:00-05:00"))).toBe(
      "2026-11-30",
    );
  });

  it("classifies VIGENTE, PROGRAMADA, VENCIDO and INACTIVA relative to operating day", () => {
    const operatingDay = "2026-11-29";
    expect(
      getTariffValidityStatus(
        { activa: true, vigente_desde: "2026-11-28", vigente_hasta: null },
        operatingDay,
      ),
    ).toBe("VIGENTE");
    expect(
      getTariffValidityStatus(
        { activa: true, vigente_desde: "2026-11-30", vigente_hasta: null },
        operatingDay,
      ),
    ).toBe("PROGRAMADA");
    expect(
      getTariffValidityStatus(
        {
          activa: true,
          vigente_desde: "2026-11-01",
          vigente_hasta: "2026-11-28",
        },
        operatingDay,
      ),
    ).toBe("VENCIDO");
    expect(
      getTariffValidityStatus(
        { activa: false, vigente_desde: "2026-11-28", vigente_hasta: null },
        operatingDay,
      ),
    ).toBe("INACTIVA");
  });

  it("renders PROGRAMADA for future operating day tariffs and VIGENTE only when started", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T01:13:00-05:00"));

    listSites.mockResolvedValue([
      { id: "sede-1", nombre: "Sede Demo Parqueadero" },
    ]);
    listTariffs.mockResolvedValue([
      {
        id: "t-vigente",
        sede_id: "sede-1",
        nombre: "Carro Nocturna Hoy",
        tipo_vehiculo: "CARRO",
        franja: "NOCTURNA",
        valor: "4000.00",
        tiempo_gracia_min: 0,
        activa: true,
        vigente_desde: "2026-11-29",
        vigente_hasta: null,
      },
      {
        id: "t-programada",
        sede_id: "sede-1",
        nombre: "Carro Nocturna Futura",
        tipo_vehiculo: "CARRO",
        franja: "NOCTURNA",
        valor: "4500.00",
        tiempo_gracia_min: 0,
        activa: true,
        vigente_desde: "2026-11-30",
        vigente_hasta: null,
      },
      {
        id: "t-vencida",
        sede_id: "sede-1",
        nombre: "Moto Anterior",
        tipo_vehiculo: "MOTO",
        franja: "NOCTURNA",
        valor: "2000.00",
        tiempo_gracia_min: 0,
        activa: true,
        vigente_desde: "2026-11-01",
        vigente_hasta: "2026-11-28",
      },
      {
        id: "t-inactiva",
        sede_id: "sede-1",
        nombre: "Moto Pausada",
        tipo_vehiculo: "MOTO",
        franja: "DIURNA",
        valor: "4000.00",
        tiempo_gracia_min: 0,
        activa: false,
        vigente_desde: "2026-11-20",
        vigente_hasta: null,
      },
    ]);

    render(<TariffsPage />);

    await vi.waitFor(() => {
      expect(screen.getByTestId("tarifa-vigencia-t-vigente")).toHaveTextContent(
        "VIGENTE",
      );
    });
    expect(screen.getByTestId("tarifa-vigencia-t-programada")).toHaveTextContent(
      "PROGRAMADA",
    );
    expect(screen.getByText("Desde 2026-11-30")).toBeInTheDocument();
    expect(screen.getByTestId("tarifa-vigencia-t-vencida")).toHaveTextContent(
      "VENCIDO",
    );
    expect(screen.getByTestId("tarifa-vigencia-t-inactiva")).toHaveTextContent(
      "Inactiva",
    );
  });
});
