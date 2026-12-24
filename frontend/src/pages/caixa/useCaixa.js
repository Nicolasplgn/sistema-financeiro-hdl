import { useMemo } from 'react';
import { useOutletContext } from 'react-router-dom';

/** Dados comuns às abas do Caixa, carregados uma vez no layout. */
export const useCaixa = () => useOutletContext();

/** Categorias que servem para contas, na ordem do resultado e separadas por grupo. */
export const useCategoryGroups = (categories, lines, type) => useMemo(() => {
  const order = new Map(lines.map((l, i) => [`${l.type}|${l.id}`, { ...l, i }]));
  const groups = new Map();
  for (const c of categories) {
    // As da importação de balancete ficam só para ela.
    const line = c.type === type && c.dre_line && !/\(Balancete\)$/.test(c.name) ? order.get(`${c.type}|${c.dre_line}`) : null;
    if (!line) continue;
    if (!groups.has(line.group)) groups.set(line.group, { label: line.group, first: line.i, items: [] });
    const g = groups.get(line.group);
    g.first = Math.min(g.first, line.i);
    g.items.push({ ...c, i: line.i });
  }
  return [...groups.values()].sort((a, b) => a.first - b.first).map((g) => ({ ...g, items: g.items.sort((a, b) => a.i - b.i || a.id - b.id) }));
}, [categories, lines, type]);
