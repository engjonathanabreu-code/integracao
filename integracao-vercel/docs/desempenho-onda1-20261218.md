# Desempenho — onda 1 (18/12/2026)

Primeira onda do plano de desempenho (análise de 3 agentes, só leitura, em 18/12/2026). Nada muda no banco nem nas regras de sincronização.

## O que mudou
- **Calendário e Início:** os formatadores de data e hora são criados uma vez (`src/calendario-ocorrencias.js`, `hhmm` em `src/App.jsx`); hora e cor de cada evento são calculadas uma vez, não por ocorrência. No experimento da análise (React de desenvolvimento, dados fictícios com 1.500 eventos), o login até o Início caiu de 1.728 ms para 195 ms de renderização e o Calendário de 318 ms para 28 ms. Saída idêntica: `tests/desempenho-onda1-datas.test.js`.
- **Leitor de .docx:** a pré-visualização de anexo usa o mesmo módulo dos outros pontos (`mammoth/mammoth.browser.js`); o build deixa de gerar uma segunda cópia (~100 kB gzip) que também ia para o service worker.
- **Logo da Integral:** saiu do código (base64) para `src/assets/logo-integral.png`. O build gera o arquivo com hash e o service worker o guarda para uso sem internet. Código da abertura: 2.373,75 kB / 783,81 kB gzip → 2.315,21 kB / 738,58 kB gzip.
- **Leitura por chave (`lerPorChave`):** se a chave não mudar entre páginas (servidor ou proxy ignorando o `gt.`), a leitura para com erro em vez de repetir a mesma página sem fim; teto de 200 mil linhas. Só igualdade é conferida, porque a ordem de texto do banco segue a collation.
- **Busca de clientes:** aviso de tempo real com ids de fichas corrige só essas linhas do índice (`corrigirIndiceClientes`), em vez de descartar o índice inteiro (~5,7 MB por aparelho com a busca aberta, a cada edição de qualquer usuário). Sem ids, com leitura completa em andamento ou em falha, volta ao comportamento anterior (invalidar). Gravação do próprio aparelho continua invalidando.

## Adiado para a onda seguinte
Abrir um cliente pela busca sem baixar o município inteiro. Na inspeção, a ficha tem ações que dependem das outras fichas do município (por exemplo "Nova unidade", que gera código novo a partir dos clientes da remessa). Carregar só a ficha exigiria carregar o município antes dessas ações; isso vai junto com o "modo lista" do município, na onda que mexe na carga.

## Verificação
`npm test` (2.888 testes, todos passando), build do Vite, e jornadas de navegador: busca de clientes, calendário (vencimento, recorrência, PEND-19, otimização) e anexos (metas e devolutivas).
