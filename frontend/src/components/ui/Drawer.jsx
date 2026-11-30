import { DialogFrame } from "./DialogFrame.jsx";

export default function Drawer({
  isOpen,
  onClose,
  title,
  subtitle = "",
  eyebrow = "",
  children,
  footer = null,
}) {
  return (
    <DialogFrame
      containerClassName="modal-drawer"
      dataVariant="drawer"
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
