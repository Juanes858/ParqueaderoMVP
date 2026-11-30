import {
  IconAlertTriangle,
  IconCheckCircle,
  IconInfo,
  IconXCircle,
} from "../Icons.jsx";

const toastIcons = {
  success: IconCheckCircle,
  error: IconXCircle,
  warning: IconAlertTriangle,
  info: IconInfo,
};

export default function ToastContainer({ toasts, onDismiss }) {
  if (!toasts || toasts.length === 0) {
    return null;
  }

  return (
    <div aria-live="polite" className="toast-stack" data-testid="toast-stack">
      {toasts.map((toast) => {
        const Icon = toastIcons[toast.variant] ?? IconInfo;
        return (
          <div
            className={`toast-item toast-${toast.variant}`}
            data-testid={`toast-${toast.variant}`}
            key={toast.id}
            role="status"
          >
            <span className="toast-icon">
              <Icon size={18} />
            </span>
            <div className="toast-content">
              {toast.title && <strong className="toast-title">{toast.title}</strong>}
              {toast.message && <p className="toast-message">{toast.message}</p>}
            </div>
            <button
              aria-label="Descartar notificación"
              className="toast-close"
              onClick={() => onDismiss(toast.id)}
              type="button"
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
