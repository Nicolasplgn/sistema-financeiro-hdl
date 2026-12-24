# Razão Clara

Controle financeiro para empresas: contas a pagar e a receber, previsão do caixa, resultado (DRE) e formação de preço, para uma ou várias empresas.

| Menu | O que faz |
|---|---|
| Início | O caixa de hoje, quanto vendeu, para onde foi o dinheiro e o que falta fazer |
| Caixa | Contas a pagar e a receber, extrato, previsão de 30 a 90 dias e bancos |
| Resultado | DRE, meses (com importação de balancete e DRE), análise com um gráfico por imposto, saúde e meta, projeções |
| Preços | Preço por modelo e canal, custos da estrutura, rateio e fichas técnicas |
| Cadastros | Empresas e grupos, clientes e fornecedores, categorias, histórico e usuários |

## Rodar

Precisa de Node 20 ou mais novo e MySQL 8.

1. Crie `backend/.env` com `DB_HOST`, `DB_USER`, `DB_PASSWORD` e `DB_NAME`.
2. Instale: `npm --prefix backend install` e `npm --prefix frontend install`.
3. Servidor (porta 4000): `npm --prefix backend start`.
4. Tela (porta 3000): `npm --prefix frontend run dev`.

O servidor cria as tabelas que faltarem. Num banco vazio, cria também o primeiro administrador e grava a senha em `backend/.primeiro-acesso.txt` (fora do git; apague depois de entrar e trocar a senha). `ADMIN_EMAIL` e `ADMIN_PASSWORD` no `.env` definem outro.

Esqueceu a senha? `node backend/trocarSenha.js` cadastra uma nova; para outra pessoa, passe o e-mail dela no fim.

Para outros computadores da rede, veja `README_REDE.md`.

## Conferir

- Testes do servidor: `npm --prefix backend test`
- Preços contra as planilhas do Excel, sem gravar nada: `npm --prefix backend run planilhas:conferir`
- Tela: `npm --prefix frontend run lint` e `npm --prefix frontend run build`

## De onde vem cada mês

Cada mês vem de um lugar só: dos totais digitados ou importados, se houver; se não, da soma das contas do Caixa que pertencem a ele, pagas ou não. Nunca dos dois. A categoria da conta diz em que linha da DRE ela entra; empréstimo, retirada e transferência mexem no caixa, não no resultado.

O balancete importado serve com qualquer plano de contas: o sistema lê os nomes dos grupos, não os números, e mostra onde cada conta entra antes de gravar. O que não dá para saber fica para a pessoa escolher; nada é gravado enquanto faltar conta. O arquivo precisa ter código, nome, débito e crédito, de um mês só.

## Onde fica cada coisa

- `backend/services/pricing/engine.js`: cálculo do preço, igual às planilhas de markup.
- `backend/services/dre/engine.js`: estrutura e classificação da DRE.
- `backend/services/finance/`: totais do mês, contas, extrato, previsão, visão do Início e saúde. Todas as telas usam os mesmos totais (`months.js` decide de onde vem cada mês).
- `backend/services/import/`: leitura de balancete e de DRE, em Excel ou CSV.
- `backend/services/security/`: senhas, sessão e acesso por empresa.
- `frontend/src/pages/`: uma pasta por item do menu.
- `frontend/src/components/Brand.jsx`: nome e marca.
