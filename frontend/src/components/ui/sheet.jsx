// Células de planilha: amarelas = o usuário digita; cinza-claro = calculadas.
// Usadas dentro de <table className="sheet"> (estilos em src/index.css).
import React, { useLayoutEffect, useRef, useState } from 'react';
import { money, pct, qty, toInput, toNumber } from '../../utils/format';
import { useReadOnly } from './readOnly';
import { moveOnKey, openOnMouseDown } from '../../utils/input';

const FORMATTERS = {
  money: (v) => money(v),
  money3: (v) => money(v, Math.abs(v) > 0 && Math.abs(v) < 1 ? 3 : 2),
  percent: (v) => pct(v),
  int: (v) => qty(v, 0),
  qty: (v) => qty(v, Number.isInteger(v) ? 0 : 2),
};

/**
 * Célula numérica editável. Mostra o valor formatado; ao clicar vira campo de
 * texto ("1.234,56" ou "12,5"). Confirma com Enter, setas ou ao sair; Esc desfaz.
 * onCommit(numero) só é chamado se o valor mudou. Se ele devolver uma promessa, a
 * célula mostra o valor digitado até a gravação terminar.
 */
const NumberInput = ({ value, onCommit, format = 'money', disabled = false, label, className = '', min }) => {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const input = useRef(null);
  const cancelled = useRef(false);
  const [pending, setPending] = useState(null);
  const lastSave = useRef(0);
  const saved = value === null || value === undefined || value === '' ? null : Number(value);
  const number = pending ?? saved;

  // Ao abrir, o texto muda de "1.234,56" para "1234,56": só dá para selecionar depois disso.
  useLayoutEffect(() => { if (editing) input.current.select(); }, [editing]);

  const save = (next) => {
    const saving = onCommit?.(next);
    if (!saving?.then) return;
    const id = ++lastSave.current;
    setPending(next);
    saving.finally(() => { if (id === lastSave.current) setPending(null); });
  };

  const commit = () => {
    setEditing(false);
    if (cancelled.current) { cancelled.current = false; return; }
    const next = toNumber(text);
    if (min !== undefined && next < min) return;
    if (number === null ? text.trim() !== '' : Math.abs(next - number) > 1e-9) save(next);
  };

  return (
    <td className={`input ${className}`}>
      <input
        ref={input}
        className="sheet-input right"
        inputMode="decimal"
        aria-label={label}
        disabled={disabled}
        value={editing ? text : number === null ? '' : FORMATTERS[format](number)}
        onMouseDown={openOnMouseDown}
        onFocus={() => { setEditing(true); setText(toInput(number)); }}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          moveOnKey(e);
          if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur(); }
        }}
      />
    </td>
  );
};

export const NumberCell = (props) => (useReadOnly() ? <CalcCell value={props.value} format={props.format} className={props.className} /> : <NumberInput {...props} />);

/** Célula de texto editável (nome, NCM...). onCommit(texto) ao sair, se mudou. */
const TextInput = ({ value, onCommit, placeholder, label, className = '', disabled = false, required = false }) => {
  const [text, setText] = useState(value ?? '');
  const cancelled = useRef(false);
  // Valor mudou fora daqui (recarga): acompanha, sem efeito colateral.
  const [source, setSource] = useState(value);
  if (source !== value) { setSource(value); setText(value ?? ''); }
  return (
    <td className={`input ${className}`}>
      <input
        className="sheet-input"
        aria-label={label}
        placeholder={placeholder}
        disabled={disabled}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (cancelled.current) { cancelled.current = false; setText(value ?? ''); return; }
          const next = text.trim();
          if (required && !next) { setText(value ?? ''); return; }
          if (next !== (value ?? '')) onCommit?.(next);
        }}
        onMouseDown={openOnMouseDown}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => {
          moveOnKey(e);
          if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur(); }
        }}
      />
    </td>
  );
};

export const TextCell = (props) => (useReadOnly() ? <td className={`cell ${props.className ?? ''}`}>{props.value || '–'}</td> : <TextInput {...props} />);

/** Célula de seleção editável. */
export const SelectCell = ({ value, onChange, children, label, className = '', disabled: off = false }) => {
  const readOnly = useReadOnly();
  const disabled = off || readOnly;
  return (
  <td className={`input ${className}`}>
    <select className="sheet-input" aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {children}
    </select>
  </td>
  );
};

/** Célula calculada (somente leitura). */
export const CalcCell = ({ value, format = 'money', className = '', strong = false, children, title }) => (
  <td className={`calc text-right num whitespace-nowrap ${strong ? 'font-semibold !text-ink' : ''} ${className}`} title={title}>
    {children ?? (value === null || value === undefined ? '—' : FORMATTERS[format](Number(value)))}
  </td>
);

/** Moldura com rolagem horizontal para planilhas largas. */
export const SheetFrame = ({ children, className = '', maxHeight }) => (
  <div className={`relative overflow-auto print:overflow-visible print:!max-h-none scroll-thin rounded-[10px] border border-line bg-surface ${className}`} style={maxHeight ? { maxHeight } : undefined}>
    {children}
  </div>
);
