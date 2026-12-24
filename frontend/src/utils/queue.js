/**
 * Fila de gravações: uma por vez, na ordem em que foram pedidas. Quem digita rápido,
 * descendo a coluna com Enter, dispara várias: sem a fila, a resposta de uma antiga
 * poderia chegar por último e mostrar (ou gravar) o valor velho.
 */
export const createQueue = () => {
  let last = Promise.resolve();
  return (job) => {
    const result = last.then(job);
    last = result.catch(() => {});
    return result;
  };
};
