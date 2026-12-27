// Como tirar o balancete de cada sistema contábil. Os caminhos vêm dos guias públicos
// de cada programa; os nomes dos menus podem mudar de uma versão para outra.
export const SYSTEMS = [
  { name: 'Domínio', steps: ['Relatórios > Balancetes, do primeiro ao último dia do mês', 'Na aba Imprimir, marque Classificação', 'Em dezembro, marque Desconsiderar zeramento', 'Salve em Excel'] },
  { name: 'Questor', steps: ['Balancete - Débito Crédito', 'Um arquivo por mês, em CSV'] },
  { name: 'Alterdata', steps: ['Livros e Relatórios > Balancete', 'Escolha Analítico e marque Desprezar o encerramento de exercício', 'Salve como XLS para arquivo'] },
  { name: 'Contmatic', steps: ['Relatórios > Balancetes, no modo Mensal', 'Marque Eliminar período encerrado', 'Escolha Formato XLS'] },
  { name: 'SCI', steps: ['Relatórios > Balancete', 'Desmarque Tipo e Detalhar por participante', 'Salve em CSV'] },
  { name: 'Mastermaq', steps: ['Relatórios > Balancetes', 'Exportar > Excel'] },
  { name: 'Sage', steps: ['Relatórios > Balancete de Verificação', 'Escolha Excel (*.xls)'] },
  { name: 'Cordilheira', steps: ['Relatórios > Contábeis > Balancete de Verificação', 'Salve em Excel'] },
  { name: 'WK Radar', steps: ['Relatórios > Contábeis > Balancete', 'Escolha Com Débito Crédito e Saldo - Balancete', 'Salve em Excel'] },
  { name: 'Nasajon', steps: ['Relatórios > Verificação', 'Salve em Excel ou CSV'] },
  { name: 'Netspeed', steps: ['Relatórios > Centro de Custo > Balancete', 'Salvar Arquivo HTML'] },
  { name: 'Nucont', steps: ['Use a mesma planilha padrão que você já envia para lá: código, classificação, descrição, saldo anterior, débito, crédito e saldo atual'] },
  { name: 'Fortes, Makro e outros', steps: ['Serve qualquer balancete em Excel ou CSV com código, nome, débito e crédito de cada conta', 'Tire um arquivo por mês, sem o encerramento'] },
];

/** O nome guardado no cadastro da empresa → a ajuda certa. */
export const systemHelp = (name) => SYSTEMS.find((s) => s.name === name) ?? (['Fortes', 'Makro', 'Outro', 'Prosoft'].includes(name) ? SYSTEMS.at(-1) : null);

/** Opções do cadastro, iguais às do servidor (backend/services/companies.js). */
export const SYSTEM_OPTIONS = ['Domínio', 'Questor', 'Alterdata', 'Contmatic', 'Prosoft', 'SCI', 'Fortes', 'Mastermaq', 'Sage', 'Cordilheira', 'WK Radar', 'Nasajon', 'Netspeed', 'Makro', 'Outro'];
