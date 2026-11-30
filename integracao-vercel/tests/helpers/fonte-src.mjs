// COD-C8: partes do App.jsx foram para módulos próprios em src/. Os testes que
// conferem o texto do código leem o arquivo (ou os arquivos) onde o trecho mora.
import {readFileSync} from 'node:fs';
export const lerSrc = (...arquivos) => arquivos.map(a => readFileSync(new URL(`../../src/${a}`, import.meta.url), 'utf8')).join('\n');
