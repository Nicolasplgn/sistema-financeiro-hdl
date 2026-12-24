import { pctShort } from './format';

/** "12,3% acima de 2025" / "igual a 2025"; null quando não há com o que comparar. */
export const compareText = (current, previous, label) => {
  if (!previous) return null;
  const change = ((current - previous) / Math.abs(previous)) * 100;
  if (Math.abs(change) < 0.05) return `igual a ${label}`;
  return `${pctShort(Math.abs(change), 1)} ${change > 0 ? 'acima de' : 'abaixo de'} ${label}`;
};
