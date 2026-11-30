import ToastContainer from "../components/ui/ToastContainer.jsx";
import { useToastQueue } from "../hooks/toastQueue.js";
import { ToastContext } from "./ToastContext.js";

export default function ToastProvider({ children }) {
  const value = useToastQueue();

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastContainer onDismiss={value.dismissToast} toasts={value.toasts} />
    </ToastContext.Provider>
  );
}
