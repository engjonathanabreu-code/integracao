// COD-C8: partes do App.jsx foram para módulos próprios em src/. Os testes que
// conferem o texto do código leem o arquivo (ou os arquivos) onde o trecho mora.
import {readFileSync} from 'node:fs';
export const lerSrc = (...arquivos) => arquivos.map(a => readFileSync(new URL(`../../src/${a}`, import.meta.url), 'utf8')).join('\n');
// O App.jsx e os módulos que saíram dele. Conferências que valem para a tela
// inteira (contagens, "isto não aparece mais") leem todos juntos.
export const MODULOS_APP = ['App.jsx', 'AbaDocumentos.jsx', 'AbaCadastro.jsx', 'AbaComercialCliente.jsx', 'PaginaProcesso.jsx', 'ModalMetaERP.jsx', 'ModalAnaliseDevolutiva.jsx', 'ModalDetalheMeta.jsx', 'PaginaMetas.jsx', 'estilos-app.js', 'PaginaNucleo.jsx', 'ModalMorador.jsx', 'PaginaCalendario.jsx', 'PaginaConfig.jsx', 'PaginaCampoOffline.jsx'];
export const lerApp = () => lerSrc(...MODULOS_APP);
// Texto das declarações de topo (função, const) com esses nomes, na ordem pedida.
// Serve aos testes que executam o código real da tela num contexto isolado.
import {parse} from '@babel/parser';
export function declaracoes(arquivo, ...nomes) {
  const fonte = lerSrc(arquivo), ast = parse(fonte, {sourceType: 'module', plugins: ['jsx']});
  return nomes.map(nome => {
    const no = ast.program.body.find(n => n.type === 'FunctionDeclaration' ? n.id?.name === nome
      : n.type === 'VariableDeclaration' && n.declarations.some(d => d.id.name === nome));
    if (!no) throw new Error(`${nome} não está em src/${arquivo}`);
    return fonte.slice(no.start, no.end);
  }).join('\n');
}
