// Peças comuns de todas as telas.
import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { NavLink } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import { cx } from '../../utils/cx';
import { useReadOnly } from './readOnly';

/** O que está aqui dentro só aparece para quem pode mudar. */
export const CanEdit = ({ children }) => (useReadOnly() ? null : children);

// ---------------------------------------------------------------------------- estrutura da página

export const Page = ({ children, wide = false, className = '' }) => (
  <div className={cx('mx-auto w-full px-4 sm:px-8 py-6 sm:py-8 space-y-8 print:p-0 print:space-y-4', wide ? 'max-w-[1720px]' : 'max-w-[1280px]', className)}>{children}</div>
);

/** Título da tela, com as ações à direita. */
export const PageHeader = ({ title, description, actions, className = '' }) => (
  <header className={cx('flex flex-wrap items-end justify-between gap-x-6 gap-y-4', className)}>
    <div className="min-w-0 max-w-3xl">
      <h1 className="text-xl sm:text-2xl font-heavy text-ink">{title}</h1>
      {description && <p className="mt-1 text-ink-2">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div>}
  </header>
);

/** Trecho da página com título próprio, sem moldura. */
export const Section = ({ title, description, actions, children, className = '', id }) => (
  <section id={id} className={cx('min-w-0', className)}>
    {(title || actions) && (
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 mb-3">
        <div className="min-w-0 max-w-3xl">
          {title && <h2 className="text-lg font-heavy text-ink">{title}</h2>}
          {description && <p className="mt-0.5 text-sm text-ink-2">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div>}
      </div>
    )}
    {children}
  </section>
);

/** Superfície branca com contorno, para tabelas e blocos que precisam de limite. */
export const Panel = ({ children, className = '', padded = true, ...props }) => (
  <div className={cx('bg-surface border border-line rounded-[10px] min-w-0', padded && 'p-5', className)} {...props}>{children}</div>
);

/**
 * Faixa de números do mesmo assunto: rótulo em cima, valor embaixo, separados
 * por linhas. items: [{ label, value, hint?, tone?, title? }]
 */
export const Figures = ({ items, className = '' }) => (
  <dl className={cx('grid grid-cols-2 sm:flex sm:flex-wrap bg-surface border border-line rounded-[10px] overflow-hidden', className)}>
    {items.filter(Boolean).map((it) => (
      <div key={it.label} title={it.title} className="flex-1 min-w-[150px] px-5 py-4 -mb-px border-b border-r border-line last:border-r-0">
        <dt className="text-sm text-ink-2">{it.label}</dt>
        <dd className={cx('mt-0.5 text-lg font-heavy num', TONE_TEXT[it.tone] || 'text-ink')}>{it.value}</dd>
        {it.hint && <dd className="text-xs text-ink-2 mt-0.5">{it.hint}</dd>}
      </div>
    ))}
  </dl>
);

const TONE_TEXT = { pos: 'text-pos', neg: 'text-neg', warn: 'text-warn' };

// ---------------------------------------------------------------------------- botões

const BUTTON_VARIANTS = {
  primary: 'bg-brand text-brand-ink hover:bg-brand-hover border-transparent',
  secondary: 'bg-surface text-ink border-line-strong hover:border-ink',
  ghost: 'bg-transparent text-ink-2 border-transparent hover:bg-surface-3 hover:text-ink',
  danger: 'bg-neg text-white dark:text-[#12211d] border-transparent hover:opacity-90',
  'danger-ghost': 'bg-transparent text-neg border-transparent hover:bg-neg-soft',
};
const BUTTON_SIZES = { sm: 'h-8 px-3 text-sm gap-1.5', md: 'h-10 px-4 text-sm gap-2', lg: 'h-12 px-5 text-base gap-2' };

const buttonClass = (variant, size, className) => cx(
  'inline-flex items-center justify-center rounded-[6px] border font-semibold whitespace-nowrap transition-colors disabled:opacity-45 disabled:cursor-not-allowed',
  BUTTON_VARIANTS[variant], BUTTON_SIZES[size], className,
);

/** `edits`: o botão muda alguma coisa, então some para quem só consulta. */
const forEditors = (Component) => {
  const Guarded = ({ edits = false, ...props }) => (useReadOnly() && edits ? null : <Component {...props} />);
  return Guarded;
};

const BaseButton = ({ variant = 'secondary', size = 'md', icon: Icon, loading = false, children, className = '', disabled, type = 'button', ...props }) => (
  <button type={type} disabled={disabled || loading} className={buttonClass(variant, size, className)} {...props}>
    {loading ? <Loader2 size={16} className="animate-spin" /> : Icon && <Icon size={16} />}
    {children}
  </button>
);

const BaseButtonLink = ({ to, variant = 'secondary', size = 'md', icon: Icon, children, className = '', ...props }) => (
  <NavLink to={to} className={buttonClass(variant, size, className)} {...props}>{Icon && <Icon size={16} />}{children}</NavLink>
);

const BaseIconButton = ({ icon: Icon, label, variant = 'ghost', size = 'md', className = '', ...props }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    className={cx(
      'inline-flex items-center justify-center rounded-[6px] transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0',
      size === 'sm' ? 'w-8 h-8' : 'w-10 h-10',
      variant === 'danger' ? 'text-ink-3 hover:text-neg hover:bg-neg-soft' : variant === 'secondary' ? 'border border-line-strong text-ink-2 hover:border-ink hover:text-ink' : 'text-ink-2 hover:text-ink hover:bg-surface-3',
      className,
    )}
    {...props}
  >
    <Icon size={size === 'sm' ? 15 : 18} />
  </button>
);

export const Button = forEditors(BaseButton);
export const ButtonLink = forEditors(BaseButtonLink);
export const IconButton = forEditors(BaseIconButton);

// ---------------------------------------------------------------------------- etiquetas e estados

const BADGE = { neutral: 'bg-surface-3 text-ink-2', pos: 'bg-pos-soft text-pos', neg: 'bg-neg-soft text-neg', warn: 'bg-warn-soft text-warn' };
export const Badge = ({ tone = 'neutral', children, className = '' }) => (
  <span className={cx('inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-xs font-semibold whitespace-nowrap', BADGE[tone], className)}>{children}</span>
);

export const Loader = ({ size = 18 }) => <Loader2 size={size} className="animate-spin shrink-0" aria-hidden="true" />;

export const Loading = ({ label = 'Carregando…', className = '' }) => (
  <div role="status" className={cx('flex items-center justify-center gap-3 py-24 text-ink-2', className)}>
    <Loader2 size={20} className="animate-spin" /> {label}
  </div>
);

export const EmptyState = ({ title, description, action, className = '' }) => (
  <div className={cx('flex flex-col items-start max-w-xl py-10', className)}>
    <p className="text-lg font-heavy text-ink">{title}</p>
    {description && <p className="mt-1.5 text-ink-2">{description}</p>}
    {action && <div className="mt-5 flex flex-wrap gap-2">{action}</div>}
  </div>
);

const ALERT = {
  info: { box: 'bg-surface-3', icon: Info, iconClass: 'text-ink-2' },
  success: { box: 'bg-pos-soft', icon: CheckCircle2, iconClass: 'text-pos' },
  warning: { box: 'bg-warn-soft', icon: AlertTriangle, iconClass: 'text-warn' },
  error: { box: 'bg-neg-soft', icon: XCircle, iconClass: 'text-neg' },
};

export const Alert = ({ tone = 'info', title, children, action, onClose, className = '' }) => {
  const s = ALERT[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cx('flex flex-wrap items-start gap-x-3 gap-y-2 rounded-[8px] px-4 py-3 text-ink', s.box, className)}>
      <s.icon size={18} className={cx('shrink-0 mt-0.5', s.iconClass)} aria-hidden="true" />
      <div className="flex-1 min-w-[200px]">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'text-sm mt-0.5' : 'text-sm'}>{children}</div>}
      </div>
      {action}
      {onClose && <button type="button" onClick={onClose} className="text-ink-2 hover:text-ink shrink-0" aria-label="Fechar aviso"><X size={16} /></button>}
    </div>
  );
};

/** Falha ao carregar, com o botão de tentar de novo. */
export const LoadError = ({ children, onRetry }) => (
  <Alert tone="error" action={onRetry && <Button size="sm" onClick={onRetry}>Tentar de novo</Button>}>{children}</Alert>
);

// ---------------------------------------------------------------------------- formulário

export const Field = ({ label, hint, error, children, className = '' }) => (
  <label className={cx('block', className)}>
    {label && <span className="block text-sm font-semibold text-ink mb-1.5">{label}</span>}
    {children}
    {error ? <span role="alert" className="block text-sm text-neg mt-1">{error}</span> : hint && <span className="block text-sm text-ink-2 mt-1">{hint}</span>}
  </label>
);

const control = 'w-full h-11 rounded-[6px] border border-line-strong bg-surface px-3 text-base text-ink outline-none transition-colors hover:border-ink-3 focus:border-ink focus:ring-1 focus:ring-ink disabled:opacity-60 disabled:cursor-not-allowed';

export const Input = React.forwardRef(({ className = '', prefix, suffix, ...props }, ref) => (
  prefix || suffix ? (
    <span className={cx('flex items-center rounded-[6px] border border-line-strong bg-surface hover:border-ink-3 focus-within:border-ink focus-within:ring-1 focus-within:ring-ink', className)}>
      {prefix && <span className="pl-3 text-ink-2">{prefix}</span>}
      <input ref={ref} className="flex-1 min-w-0 h-[42px] bg-transparent px-3 text-base text-ink outline-none num" {...props} />
      {suffix && <span className="pr-3 text-ink-2">{suffix}</span>}
    </span>
  ) : <input ref={ref} className={cx(control, className)} {...props} />
));
Input.displayName = 'Input';

export const Select = ({ className = '', compact = false, children, ...props }) => (
  <select className={cx(control, 'cursor-pointer pr-8 font-medium', compact && '!h-10 !w-auto !text-sm', className)} {...props}>{children}</select>
);

export const Textarea = ({ className = '', ...props }) => (
  <textarea className={cx(control, '!h-auto min-h-[84px] py-2 resize-y', className)} {...props} />
);

export const Toggle = ({ checked, onChange, label, description, disabled }) => (
  <label className={cx('flex items-start gap-3 select-none', disabled ? 'opacity-50' : 'cursor-pointer')}>
    <span className="relative inline-flex shrink-0 mt-0.5">
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="w-10 h-6 rounded-full bg-line-strong peer-checked:bg-brand peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink transition-colors" />
      <span className="absolute top-1 left-1 w-4 h-4 rounded-full bg-surface transition-transform peer-checked:translate-x-4" />
    </span>
    <span>
      <span className="block font-semibold text-ink">{label}</span>
      {description && <span className="block text-sm text-ink-2">{description}</span>}
    </span>
  </label>
);

/** Escolha entre poucas opções. items: [{ id, label }] */
export const Segmented = ({ items, value, onChange, label, className = '' }) => (
  <div role="radiogroup" aria-label={label} className={cx('inline-flex flex-wrap rounded-[6px] border border-line-strong bg-surface p-0.5', className)}>
    {items.map((item) => (
      <button
        key={item.id}
        type="button"
        role="radio"
        aria-checked={value === item.id}
        onClick={() => onChange(item.id)}
        className={cx('h-[34px] px-3 rounded-[4px] text-sm font-semibold transition-colors', value === item.id ? 'bg-brand text-brand-ink' : 'text-ink-2 hover:text-ink')}
      >
        {item.label}
      </button>
    ))}
  </div>
);

/** Abas que são endereços: cada uma abre direto pelo link. items: [{ to, label, end? }] */
/** items: [{ to, label, end?, active? }]; `active` vale quando o endereço sozinho não diz. */
export const SubNav = ({ items, label }) => (
  <nav aria-label={label} className="print:hidden border-b border-line-strong overflow-x-auto scroll-none">
    <ul className="flex gap-6 min-w-max">
      {items.map((item) => (
        <li key={item.to}>
          <NavLink
            to={item.to}
            end={item.end}
            aria-current={item.active ? 'page' : undefined}
            className={({ isActive }) => cx('block py-3 -mb-px border-b-[3px] font-semibold transition-colors', isActive || item.active ? 'border-ink text-ink' : 'border-transparent text-ink-2 hover:text-ink')}
          >
            {item.label}
          </NavLink>
        </li>
      ))}
    </ul>
  </nav>
);

// ---------------------------------------------------------------------------- janelas

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Prende o foco na janela aberta, fecha no Esc e devolve o foco ao sair. */
const useDialog = (open, onClose) => {
  const ref = useRef(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (!open) return undefined;
    const before = document.activeElement;
    const box = ref.current;
    if (box && !box.contains(document.activeElement)) (box.querySelector('[data-autofocus]') || box.querySelector('.dialog-body input, .dialog-body select') || box).focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current?.(); return; }
      if (e.key !== 'Tab' || !box) return;
      const items = [...box.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0]; const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    box?.addEventListener('keydown', onKey);
    return () => { box?.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, [open]);
  return ref;
};

export const Modal = ({ open, onClose, title, description, children, footer, size = 'md' }) => {
  const ref = useDialog(open, onClose);
  const titleId = useId();
  if (!open) return null;
  const width = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-6xl' }[size];
  // Direto no body: dentro da página, herdaria a margem do espaçamento.
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-4">
      <div className="absolute inset-0 bg-[#0a110f]/55" onClick={onClose} aria-hidden="true" />
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className={cx('pop relative w-full bg-surface rounded-t-[14px] sm:rounded-[12px] shadow-pop flex flex-col max-h-[92vh] outline-none', width)}>
        <div className="flex items-start justify-between gap-4 pl-6 pr-4 pt-5 pb-3">
          <div>
            <h2 id={titleId} className="text-lg font-heavy text-ink">{title}</h2>
            {description && <p className="text-ink-2 mt-0.5">{description}</p>}
          </div>
          <IconButton icon={X} label="Fechar" onClick={onClose} className="-mt-1.5" />
        </div>
        <div className="dialog-body px-6 pb-6 pt-1 overflow-y-auto scroll-thin flex-1">{children}</div>
        {footer && <div className="px-6 py-4 border-t border-line flex flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
};

/** Painel lateral: detalhe de um item sem sair da lista. */
export const Drawer = ({ open, onClose, title, description, children, footer }) => {
  const ref = useDialog(open, onClose);
  const titleId = useId();
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] flex justify-end">
      <div className="absolute inset-0 bg-[#0a110f]/40" onClick={onClose} aria-hidden="true" />
      <aside ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className="slide relative w-full max-w-[560px] h-full bg-surface shadow-pop flex flex-col outline-none">
        <div className="flex items-start justify-between gap-4 pl-6 pr-4 pt-5 pb-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-heavy text-ink">{title}</h2>
            {description && <p className="text-ink-2 mt-0.5">{description}</p>}
          </div>
          <IconButton icon={X} label="Fechar" onClick={onClose} className="-mt-1.5" />
        </div>
        <div className="dialog-body px-6 pb-6 pt-1 overflow-y-auto scroll-thin flex-1">{children}</div>
        {footer && <div className="px-6 py-4 border-t border-line flex flex-wrap justify-end gap-2">{footer}</div>}
      </aside>
    </div>,
    document.body,
  );
};

// ---------------------------------------------------------------------------- ajuda

/** Legenda das células da planilha. */
export const SheetLegend = ({ className = '' }) => (useReadOnly() ? null : (
  <div className={cx('flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-ink-2', className)}>
    <span className="inline-flex items-center gap-2"><span className="w-5 h-4 rounded-[3px] border border-cell-line bg-cell-input" /> você digita</span>
    <span className="inline-flex items-center gap-2"><span className="w-5 h-4 rounded-[3px] border border-line bg-surface-2" /> o sistema calcula</span>
  </div>
));
