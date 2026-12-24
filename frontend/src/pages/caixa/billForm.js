// Uma conta sendo digitada: valores iniciais, conferência e o que vai para o servidor.
import { toNumber } from '../../utils/format';

export const emptyBill = (day, type = 'EXPENSE') => ({
  type, description: '', category_id: '', partner_name: '', bank_account_id: '', due_date: day, competence: day.slice(0, 7), ownMonth: false, amount: '', kind: 'once', count: '3', notes: '',
});

/** Mudou o vencimento: o mês do resultado acompanha, a não ser que a pessoa já tenha escolhido outro. */
export const withDue = (form, due) => ({ ...form, due_date: due, competence: form.ownMonth || !due ? form.competence : due.slice(0, 7) });

/** { campo, mensagem } do primeiro problema, ou null. */
export const problemOf = (form) => {
  if (!form.due_date) return { field: 'due_date', message: 'Escolha o vencimento.' };
  if (!form.description.trim()) return { field: 'description', message: 'Escreva a descrição da conta.' };
  if (!form.category_id) return { field: 'category_id', message: 'Escolha a categoria. É ela que diz onde a conta entra no resultado.' };
  if (!(toNumber(form.amount) > 0)) return { field: 'amount', message: 'Informe o valor, por exemplo 1.250,00.' };
  if (form.kind === 'installments' && !(Number(form.count) >= 2 && Number(form.count) <= 120)) return { field: 'count', message: 'Informe de 2 a 120 parcelas.' };
  return null;
};

export const bodyOf = (form, companyId) => ({
  companyId, type: form.type, description: form.description.trim(), category_id: form.category_id, partner_name: form.partner_name.trim(), bank_account_id: form.bank_account_id || null,
  due_date: form.due_date, competence: form.competence, amount: toNumber(form.amount), notes: form.notes, repeat: { kind: form.kind, ...(form.kind === 'installments' ? { count: Number(form.count) } : {}) },
});
