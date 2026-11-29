import { DialogFrame } from "./DialogFrame.jsx";

export default function Modal({
  isOpen,
  onClose,
  title,
  subtitle = "",
  eyebrow = "",
  size = "md",
  children,
  footer = null,
}) {
  return (
    <DialogFrame
      containerClassName={`modal-${size}`}
      dataVariant="modal"
      eyebrow={eyebrow}
      footer={footer}
      isOpen={isOpen}
      onClose={onClose}
      subtitle={subtitle}
      title={title}
    >
      {children}
    </DialogFrame>
  );
}
