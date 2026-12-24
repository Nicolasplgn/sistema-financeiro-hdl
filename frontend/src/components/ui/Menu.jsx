import React, { useEffect, useRef, useState } from 'react';
import { cx } from '../../utils/cx';

/**
 * Botão que abre uma caixa de opções. `trigger` recebe { open, toggle, props };
 * `children` recebe a função que fecha.
 */
const Menu = ({ trigger, children, className = '', align = 'left', side = 'bottom' }) => {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', esc); };
  }, [open]);

  return (
    <div ref={box} className="relative">
      {trigger({ open, toggle: () => setOpen((o) => !o), props: { 'aria-haspopup': 'true', 'aria-expanded': open } })}
      {open && (
        <div className={cx('pop absolute z-50 min-w-[230px] rounded-[10px] border border-line bg-surface text-ink shadow-pop p-1.5', align === 'right' ? 'right-0' : 'left-0', side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2', className)}>
          {children(close)}
        </div>
      )}
    </div>
  );
};

export const MenuItem = ({ icon: Icon, children, active, className = '', ...props }) => (
  <button type="button" className={cx('w-full flex items-center gap-2.5 min-h-10 px-3 py-2 rounded-[6px] text-left text-sm hover:bg-surface-3', active && 'bg-surface-3 font-semibold', className)} {...props}>
    {Icon && <Icon size={16} className="text-ink-2 shrink-0" />}
    <span className="min-w-0 flex-1">{children}</span>
  </button>
);

export default Menu;
