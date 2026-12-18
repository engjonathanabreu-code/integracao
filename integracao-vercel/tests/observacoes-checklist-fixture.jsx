import React from 'react';
import {createRoot} from 'react-dom/client';
import ObservacoesDocumentos from '../src/ObservacoesDocumentos.jsx';
import {criarApiObservacoesDocumentos} from '../src/observacoes-documentos-api.js';

const uid='00000000-0000-4000-8000-000000000001';
const oid='00000000-0000-4000-8000-000000000002';
const revisaoInicial={id:'00000000-0000-4000-8000-000000000010',processo_id:'ficha-ficticia',autor_id:oid,
 autor_nome:'Colega de teste',versao:1,criado_em:'2026-12-01T10:00:00Z',atualizado_em:'2026-12-01T10:00:00Z',
 conteudo:{version:1,blocks:[{id:'identidade',type:'check',checked:false,runs:[{text:'Conferir identificação'}]},{id:'endereco',type:'check',checked:false,runs:[{text:'Conferir endereço'}]}]}};
let row=JSON.parse(sessionStorage.getItem('observacao-teste')||'null')||revisaoInicial;
const chamadas=[];window.checklistFixture={chamadas};
const api=criarApiObservacoesDocumentos(async(path, options)=>{
 const payload=JSON.parse(options.body);
 if(path==='rpc/integracao_documentos_observacoes_operar'&&payload.p_acao==='listar')return {itens:[row],total:1};
 chamadas.push({path,payload});
 if(path!=='rpc/integracao_documentos_observacoes_marcar'||payload.p_processo_id!==row.processo_id)throw Error('RPC inesperado');
 if(window.checklistFixture.falhar)throw Object.assign(Error('Conflito de versão'),{code:'40001'});
 await new Promise(resolve=>{window.checklistFixture.confirmar=resolve;});
 row={...row,versao:row.versao+1,conteudo:{...row.conteudo, blocks:row.conteudo.blocks.map(b=>b.id===payload.p_item_id?{...b,checked:payload.p_marcado}:b)}};
 sessionStorage.setItem('observacao-teste',JSON.stringify(row));
 return row;
});
const consulta=new URLSearchParams(location.search).has('consulta');
createRoot(document.getElementById('root')).render(<ObservacoesDocumentos processoId="ficha-ficticia" usuario={{id:uid,ativo:true}}
  podeCriar={!consulta} podeGerenciar={false} api={api} />);
