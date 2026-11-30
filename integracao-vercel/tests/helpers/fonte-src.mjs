// COD-C8: partes do App.jsx foram para módulos próprios em src/. Os testes que
// conferem o texto do código leem o arquivo (ou os arquivos) onde o trecho mora.
import {readFileSync} from 'node:fs';
export const lerSrc = (...arquivos) => arquivos.map(a => readFileSync(new URL(`../../src/${a}`, import.meta.url), 'utf8')).join('\n');
// O App.jsx e os módulos que saíram dele. Conferências que valem para a tela
// inteira (contagens, "isto não aparece mais") leem todos juntos.
export const MODULOS_APP = ['App.jsx', 'AbaDocumentos.jsx', 'AbaCadastro.jsx'];
export const lerApp = () => lerSrc(...MODULOS_APP);
