import { useEffect } from "react";

import { IconXCircle } from "../Icons.jsx";

export default function Modal({
  isOpen,
  onClose,
  title,
  subtitle = "",
  eyebrow = "",
  variant = "modal",
  size = "md",
  children,
  footer = null,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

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
        aria-modal="true"
        aria-label={title}
        className={`modal-container ${
          variant === "drawer" ? "modal-drawer" : `modal-${size}`
        }`}
        role="dialog"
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
