import { createContext, useContext } from 'react';

/**
 * Quem só consulta não vê botão de mudar nem campo de digitar.
 * O servidor recusa de qualquer jeito; aqui é para a tela não oferecer o que não funciona.
 */
export const ReadOnly = createContext(false);
export const useReadOnly = () => useContext(ReadOnly);
