# Razão Clara

A DRE da empresa, em gráfico, a partir do arquivo que o sistema contábil exporta. Serve à contabilidade, que cuida de vários clientes, e à empresa, que acompanha a sua. Formação de preço e controle de caixa são extras, ligados por empresa.

| Menu | O que faz | Quem vê |
|---|---|---|
| Clientes | Todos os clientes do escritório mês a mês, envio de vários arquivos de uma vez e pedidos de mês | Escritório |
| DRE | Mês, trimestre ou ano, do faturamento ao lucro, com cada imposto; Excel e PDF; meses | Todos |
| Análise | Resumo do ano, período, saúde e meta, projeções | Todos |
| Planilhas | Envio de balancete ou DRE e cadastro por planilha: baixar o modelo, preencher, conferir e gravar | Quem edita |
| Preços (extra) | Preço por modelo e canal, custos, rateio, fichas técnicas e a conferência com a DRE | Conforme o extra |
| Caixa (extra) | Contas a pagar e a receber, extrato, previsão e bancos | Conforme o extra |
| Equipe | Pessoas do escritório e acessos dos clientes, por link de convite | Administrador do escritório |
| Escritórios | As contabilidades que usam o sistema, o limite de empresas e os extras de cada uma | Administrador do sistema |
| Cadastros | Empresas e grupos, clientes e fornecedores, categorias, histórico e usuários | Quem edita |

## Rodar

Precisa de Node 20 ou mais novo e MySQL 8.

1. Crie `backend/.env` com `DB_HOST`, `DB_USER`, `DB_PASSWORD` e `DB_NAME`.
2. Instale: `npm --prefix backend install` e `npm --prefix frontend install`.
3. Servidor (porta 4000): `npm --prefix backend start`.
4. Tela (porta 3000): `npm --prefix frontend run dev`.

O servidor cria as tabelas que faltarem. Num banco vazio, cria também o primeiro administrador e grava a senha em `backend/.primeiro-acesso.txt` (fora do git; apague depois de entrar e trocar a senha). `ADMIN_EMAIL` e `ADMIN_PASSWORD` no `.env` definem outro.

Esqueceu a senha? `node backend/trocarSenha.js` cadastra uma nova; para outra pessoa, passe o e-mail dela no fim.

Para outros computadores da rede, veja `README_REDE.md`.

## Cópia de segurança

- `npm --prefix backend run backup` grava o banco em `backend/backups` e guarda as 30 últimas cópias. Com `-- --pasta D:/copias`, grava em outra pasta. As cópias têm os dados das empresas: guarde em outro disco e com acesso restrito.
- `npm --prefix backend run backup -- --restaurar ARQUIVO BANCO` abre uma cópia num banco novo, sem tocar no atual.
- Agende uma por dia (Agendador de Tarefas no Windows, cron no Linux) e, de vez em quando, restaure uma para ter certeza de que abre.

## Hospedar

Tela e servidor podem ficar no mesmo endereço, com um servidor web (Nginx, Caddy ou o da hospedagem) cuidando do HTTPS.

1. Gere a tela: `npm --prefix frontend run build`. Ela usa o próprio endereço; só se o servidor ficar em outro, defina `VITE_SERVER_URL` antes.
2. No `backend/.env`, além dos dados do banco:
   - `SERVE_UI=1`: o servidor entrega também a tela.
   - `TRUST_PROXY=1`: há um servidor web na frente. Sem isso, a trava de senha errada conta todo mundo como um computador só. Não ligue se o servidor for acessado direto.
   - `JWT_SECRET`: um texto longo e aleatório. Sem ele, o servidor cria um em `backend/.jwt-secret`.
3. Ligue com `npm --prefix backend start` e deixe um gerenciador (systemd, PM2) religar se cair.
4. Use um usuário do MySQL só para este banco, com senha, e não deixe a porta do MySQL aberta para a internet.
5. Agende o backup, para um lugar fora do servidor.

## Conferir

- Testes do servidor: `npm --prefix backend test`
- Preços contra as planilhas do Excel, sem gravar nada: `npm --prefix backend run planilhas:conferir`
- Tela: `npm --prefix frontend run lint` e `npm --prefix frontend run build`

## Quem vê o quê

O acesso é conferido no servidor em toda rota (`backend/services/security/access.js`).

- **Escritório:** a equipe vê todas as empresas dele e lança os meses. Só o administrador do escritório cuida da equipe e dos acessos.
- **Cliente:** vê só a empresa dele. Quem edita cuida dos extras e dos cadastros; os meses, quem lança é a contabilidade. Quem só consulta não altera nada e pode pedir um mês que falta.
- **Empresa sem escritório:** quem cadastrou cuida de tudo.

## De onde vem cada mês

Cada mês vem de um lugar só: do arquivo enviado ou dos totais digitados, se houver; se não, da soma das contas do Caixa que pertencem a ele, pagas ou não. Nunca dos dois.

O balancete serve com qualquer plano de contas: o sistema lê os nomes dos grupos, não os números, e mostra onde cada conta entra antes de gravar. O que não dá para saber fica para a pessoa escolher, e a escolha vale para os próximos meses daquela empresa. O arquivo precisa ter código, nome, débito e crédito, de um mês só. A tela Planilhas explica como tirar o arquivo de cada sistema contábil.

## Onde fica cada coisa

- `backend/services/pricing/engine.js`: cálculo do preço, igual às planilhas de markup.
- `backend/services/dre/engine.js`: estrutura e classificação da DRE.
- `backend/services/finance/`: totais do mês, contas, extrato, previsão, resumo e saúde. Todas as telas usam os mesmos totais (`months.js` decide de onde vem cada mês).
- `backend/services/import/`: leitura de balancete e de DRE, em Excel ou CSV, e os arquivos que esperam conferência.
- `backend/services/sheets/`: cadastro por planilha.
- `backend/services/security/`: senhas, sessão e acesso por empresa.
- `frontend/src/pages/`: uma pasta por item do menu.
- `frontend/src/components/Brand.jsx`: nome e marca.
