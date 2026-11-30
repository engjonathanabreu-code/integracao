// BD-M8: auditoria e histórico de metas só recebem linhas novas (o banco não
// concede UPDATE/DELETE a quem usa o app). Numa leitura por grupo (aviso do
// tempo real), relê-las inteiras a cada aviso custa toda a tabela; basta pedir
// as linhas a partir da última marca do servidor, com margem para gravações
// que começaram antes e terminaram depois da leitura anterior (o banco corta
// qualquer instrução do app em 8 s). A leitura completa (abertura, reconexão e
// releitura periódica, no máximo a cada 7 min) continua lendo tudo e é a única
// que renova a validade da marca: linhas que passam a ser visíveis por mudança
// de permissão, ou apagadas por um prazo de guarda, aparecem nela.
export const LEITURA_INCREMENTAL=Object.freeze({
 integracao_auditoria:Object.freeze({coluna:'updated_at',chave:'registro_id'}),
 // Uma meta que acabou de ficar visível traz o histórico antigo inteiro.
 meta_historico:Object.freeze({coluna:'created_at',chave:'id',pai:Object.freeze({tabela:'metas',coluna:'meta_id'})}),
});
export const MARGEM_INCREMENTAL_MS=5*60*1000,VALIDADE_INCREMENTAL_MS=10*60*1000;
const instante=v=>{const t=typeof v==='string'?Date.parse(v):NaN;return Number.isFinite(t)?t:null;};
const maior=(rows,coluna,inicial=null)=>{let max=inicial;for(const r of rows||[]){const t=instante(r?.[coluna]);if(t!==null&&(max===null||t>max))max=t;}return max;};
// Marca de uma leitura inteira da tabela: o maior instante gravado pelo
// servidor (nunca o relógio do aparelho) e quando a leitura inteira foi feita.
export function marcaDaLeitura(table,rows,agora=Date.now()){
 const regra=LEITURA_INCREMENTAL[table],ate=regra?maior(rows,regra.coluna):null;
 return ate===null?null:{ate:new Date(ate).toISOString(),completaEm:agora};
}
// Filtro PostgREST da leitura incremental, ou null quando a tabela precisa ser
// lida inteira: sem leitura anterior, sem marca, marca inválida ou vencida, ou
// relógio que voltou.
export function filtroIncremental(table,anterior,agora=Date.now()){
 const regra=LEITURA_INCREMENTAL[table],marca=anterior?._leituraIncremental?.[table];
 if(!regra||!Array.isArray(anterior?.[table])||!marca)return null;
 const ate=instante(marca.ate),idade=agora-Number(marca.completaEm);
 if(ate===null||!(idade>=0&&idade<VALIDADE_INCREMENTAL_MS))return null;
 return `&${regra.coluna}=gte.${encodeURIComponent(new Date(ate-MARGEM_INCREMENTAL_MS).toISOString())}`;
}
// A marca avança com as linhas novas; a validade continua a da leitura inteira.
export function avancarMarca(table,marca,rows){
 const regra=LEITURA_INCREMENTAL[table],ate=maior(rows,regra.coluna,instante(marca.ate));
 return {ate:new Date(ate).toISOString(),completaEm:marca.completaEm};
}
// Metas presentes agora e ausentes da leitura anterior (criadas ou que
// passaram a ser visíveis): o histórico delas é lido por meta_id, inteiro.
export function paisNovos(table,anterior,atual){
 const pai=LEITURA_INCREMENTAL[table]?.pai;
 if(!pai||!Array.isArray(atual?.[pai.tabela])||atual[pai.tabela]===anterior?.[pai.tabela])return [];
 const antes=new Set((anterior?.[pai.tabela]||[]).map(r=>String(r?.id)));
 return [...new Set(atual[pai.tabela].map(r=>r?.id).filter(id=>id!=null&&!antes.has(String(id))).map(String))];
}
