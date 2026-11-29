import { useContext } from "react";

import { ToastContext } from "../context/ToastContext.js";
import { useToastQueue } from "./toastQueue.js";

export function useToast() {
  const context = useContext(ToastContext);
  const localQueue = useToastQueue();
  return context ?? localQueue;
}
