/**
 * Clique num campo fechado: entra com tudo selecionado, para digitar por cima.
 * O foco é dado aqui, e não pelo navegador, porque ele poria o cursor no meio do
 * número depois da seleção. Nada de esperar (setTimeout, requestAnimationFrame):
 * a seleção atrasada apagaria os primeiros dígitos de quem digita rápido.
 */
export const openOnMouseDown = (e) => {
  if (document.activeElement === e.currentTarget) return;
  e.preventDefault();
  e.currentTarget.focus();
};

/** Enter e setas andam na coluna, como no Excel. Sem célula adiante, só confirma. */
export const moveOnKey = (e) => {
  const step = { Enter: 'nextElementSibling', ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key];
  if (!step) return;
  e.preventDefault();
  const cell = e.currentTarget.closest('td');
  for (let row = cell.parentElement[step]; row; row = row[step]) {
    const target = row.cells[cell.cellIndex]?.querySelector('input:not(:disabled)');
    if (target) { target.focus(); return; }
  }
  if (e.key === 'Enter') e.currentTarget.blur();
};
