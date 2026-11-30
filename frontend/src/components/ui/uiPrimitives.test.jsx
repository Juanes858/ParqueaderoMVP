import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import Drawer from "./Drawer.jsx";
import Modal from "./Modal.jsx";
import ToastProvider from "../../context/ToastProvider.jsx";
import { useToast } from "../../hooks/useToast.js";

afterEach(() => {
  cleanup();
});

function ModalHarness({ kind = "modal" }) {
  const [open, setOpen] = useState(false);
  const Wrapper = kind === "drawer" ? Drawer : Modal;
  return (
    <div>
      <button onClick={() => setOpen(true)} type="button">
        Abrir ventana
      </button>
      <Wrapper
        isOpen={open}
        onClose={() => setOpen(false)}
        title={kind === "drawer" ? "Drawer de prueba" : "Modal de prueba"}
      >
        <input aria-label="Campo interno" type="text" />
        <button onClick={() => setOpen(false)} type="button">
          Confirmar
        </button>
      </Wrapper>
    </div>
  );
}

function ToastHarness() {
  const { showToast } = useToast();
  return (
    <div>
      <button
        onClick={() =>
          showToast({
            variant: "success",
            title: "Operación exitosa",
            message: "Todo salió bien",
            duration: 2000,
          })
        }
        type="button"
      >
        Lanzar éxito
      </button>
      <button
        onClick={() =>
          showToast({
            variant: "error",
            title: "Error de prueba",
            message: "Falló algo",
            duration: 0,
          })
        }
        type="button"
      >
        Lanzar error
      </button>
    </div>
  );
}

describe("Modal, Drawer y ToastProvider", () => {
  it("abre Modal, atrapa foco con Tab, cierra con Escape y devuelve foco al disparador", async () => {
    const user = userEvent.setup();
    render(<ModalHarness kind="modal" />);

    const opener = screen.getByRole("button", { name: "Abrir ventana" });
    opener.focus();
    await user.click(opener);

    const dialog = screen.getByRole("dialog", { name: "Modal de prueba" });
    expect(dialog).toHaveAttribute("aria-modal", "true");

    const closeBtn = screen.getByRole("button", { name: "Cerrar ventana" });
    const input = screen.getByLabelText("Campo interno");
    const confirmBtn = screen.getByRole("button", { name: "Confirmar" });

    // El foco inicia dentro del modal
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(closeBtn);

    await user.tab();
    expect(document.activeElement).toBe(input);
    await user.tab();
    expect(document.activeElement).toBe(confirmBtn);
    await user.tab();
    expect(document.activeElement).toBe(closeBtn);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(confirmBtn);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(opener);
  });

  it("cierra Modal al hacer clic en el backdrop", async () => {
    const user = userEvent.setup();
    render(<ModalHarness kind="modal" />);

    await user.click(screen.getByRole("button", { name: "Abrir ventana" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("presentation"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("abre Drawer, cierra con Escape y devuelve foco al botón disparador", async () => {
    const user = userEvent.setup();
    render(<ModalHarness kind="drawer" />);

    const opener = screen.getByRole("button", { name: "Abrir ventana" });
    opener.focus();
    await user.click(opener);

    const drawer = screen.getByRole("dialog", { name: "Drawer de prueba" });
    expect(drawer).toHaveAttribute("data-variant", "drawer");
    expect(drawer).toHaveAttribute("aria-modal", "true");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(opener);
  });

  it("muestra toasts con ToastProvider y permite autocierre o descarte manual", () => {
    vi.useFakeTimers();
    try {
      render(
        <ToastProvider>
          <ToastHarness />
        </ToastProvider>,
      );

      fireEvent.click(screen.getByRole("button", { name: "Lanzar éxito" }));
      expect(screen.getByTestId("toast-success")).toHaveTextContent(
        "Operación exitosa",
      );

      act(() => {
        vi.advanceTimersByTime(2100);
      });
      expect(screen.queryByTestId("toast-success")).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Lanzar error" }));
      expect(screen.getByTestId("toast-error")).toHaveTextContent("Error de prueba");
      fireEvent.click(screen.getByRole("button", { name: "Descartar notificación" }));
      expect(screen.queryByTestId("toast-error")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
