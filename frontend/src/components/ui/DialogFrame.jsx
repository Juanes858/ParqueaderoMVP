import { useRef } from "react";

import { IconXCircle } from "../Icons.jsx";
import { useDialogAccessibility } from "./useDialogAccessibility.js";

/**
 * Contenedor accesible compartido por Modal y Drawer.
 */
export function DialogFrame({
  isOpen,
  onClose,
  title,
  subtitle = "",
  eyebrow = "",
  containerClassName,
  dataVariant,
  children,
  footer = null,
}) {
  const containerRef = useRef(null);
  useDialogAccessibility({ isOpen, onClose, containerRef });

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      role="presentation"
    >
      <section
        aria-label={title}
        aria-modal="true"
        className={`modal-container ${containerClassName}`}
        data-variant={dataVariant}
        ref={containerRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className="modal-header">
          <div>
            {eyebrow && <p className="eyebrow eyebrow-accent">{eyebrow}</p>}
            <h2 className="modal-title">{title}</h2>
            {subtitle && <p className="muted modal-subtitle">{subtitle}</p>}
          </div>
          <button
            aria-label="Cerrar ventana"
            className="button button-quiet button-small modal-close-btn"
            onClick={onClose}
            type="button"
          >
            <IconXCircle size={18} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-footer">{footer}</footer>}
      </section>
    </div>
  );
}
