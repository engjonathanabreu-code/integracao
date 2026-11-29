// Identificação de um documento gerado para o cliente, guardada no histórico
// (documentosGerados): impressão digital SHA-256 do conteúdo baixado e versão do
// modelo usado (padrão do sistema ou personalizado em Configurações). O arquivo em si
// não é armazenado; com o código dá para conferir se uma cópia corresponde ao que saiu.
async function sha256(texto){
 const dados=new TextEncoder().encode(String(texto??''));
 const hash=await globalThis.crypto.subtle.digest('SHA-256',dados);
 return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
// Sem suporte a criptografia no navegador, o download segue e o histórico fica sem código.
export async function identificacaoDocumento({html,modelo,proprio}){
 try{
  const [conteudo,versao]=await Promise.all([sha256(html),sha256(modelo)]);
  return {codigo:conteudo.slice(0,12).toUpperCase(),conteudoSha256:conteudo,modelo:{origem:proprio?'personalizado':'padrao',versao:versao.slice(0,12)}};
 }catch{return {};}
}
export function textoIdentificacao(g){
 if(!g?.codigo)return '';
 const origem=g.modelo?.origem==='personalizado'?'modelo personalizado':'modelo padrão';
 return `Código ${g.codigo}, ${origem}${g.modelo?.versao?` (versão ${g.modelo.versao})`:''}`;
}
