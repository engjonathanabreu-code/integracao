// Os geradores de PDF (jspdf) e de Word (docx + jszip) são pesados e só servem
// na hora de gerar um documento. Estes atalhos têm as mesmas funções dos
// módulos originais, mas só baixam a biblioteca no primeiro uso; o navegador
// reaproveita o módulo já carregado nas chamadas seguintes.
const carregarPdf = () => import("./documento-pdf.js");
const carregarDocx = () => import("./documento-docx.js");

export const documentoPdf = Object.freeze({
  gerarPdf: (...args) => carregarPdf().then((m) => m.gerarPdf(...args)),
  baixarPdf: (...args) => carregarPdf().then((m) => m.baixarPdf(...args)),
});

export const documentoDocx = Object.freeze({
  gerarDocx: (...args) => carregarDocx().then((m) => m.gerarDocx(...args)),
  baixarDocx: (...args) => carregarDocx().then((m) => m.baixarDocx(...args)),
});
