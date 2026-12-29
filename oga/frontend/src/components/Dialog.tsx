import { useEffect, useRef, type ReactNode } from "react";
import { useCabinet } from "../context";
import { Icon } from "../icons";

/** Нативный модальный dialog: фокус внутри окна, Esc и щелчок по подложке закрывают его. */
export function Dialog({ className, onClose, children }: { className: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Без close() в очистке: событие close закрыло бы окно при повторном монтировании (StrictMode),
  // а удалённый из DOM dialog и так покидает top layer
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby="dialog-title"
      onClose={onClose}
      onClick={(e) => {
        const dialog = ref.current;
        if (!dialog || e.target !== dialog || e.clientX < 0) return;
        const r = dialog.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
      }}
    >
      {children}
    </dialog>
  );
}

export function DialogHeader({ title, sub, onClose }: { title: string; sub?: string; onClose: () => void }) {
  const { t } = useCabinet();
  return (
    <div className="dialog-head">
      <div>
        {sub && <p>{sub}</p>}
        <h2 id="dialog-title">{title}</h2>
      </div>
      <button type="button" className="iconbtn" onClick={onClose} title={t.close} aria-label={t.close}>
        <Icon name="close" size={20} />
      </button>
    </div>
  );
}
