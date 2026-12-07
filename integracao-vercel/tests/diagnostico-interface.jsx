import React from 'react';
import {createRoot} from 'react-dom/client';
import Diagnostico from '../src/DiagnosticoSincronizacao.jsx';
import {definirSessao} from '../src/dados-compartilhados.js';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
window.relatorioCalls=[];
// PEND-26: banco fictício. `window.bancoSemSqlNovo` simula o banco de hoje (sem a
// coluna `ambiente` e sem a tabela de descartes).
const descartes=[];
const parado={usuario_id:id(1),instalacao_id:id(11),versao:'antiga',ultimo_contato:new Date(Date.now()-3*86400000-3600000).toISOString(),
 resumo:[{estado:'pendente_local',modulo:'arquivos',codigo:'SEM_ERRO',quantidade:4}],ambiente:{plataforma:'android',navegador:'chrome',instalado:false,persistente:false,raizes:1,dependentes:3,discoUsadoMb:80}};
const json=(b,status=200)=>new Response(JSON.stringify(b),{status,headers:{'Content-Type':'application/json'}});
window.fetch=async(url,opts={})=>{
 window.relatorioCalls.push({url,opts});
 const semSql=window.bancoSemSqlNovo===true,caminho=decodeURIComponent(String(url));
 if(caminho.includes('integracao_sincronizacao_descartes')){
  if(semSql)return json({code:'PGRST205',message:'tabela ausente'},404);
  if(opts.method==='POST'){descartes.push({...JSON.parse(opts.body),descartado_em:new Date().toISOString()});return new Response(null,{status:201});}
  return json(descartes);
 }
 if(opts.method==='POST'){if(semSql&&'ambiente' in JSON.parse(opts.body))return json({code:'PGRST204',message:'coluna ausente'},400);return new Response(null,{status:204});}
 if(semSql&&caminho.includes(',ambiente'))return json({code:'42703',message:'coluna ausente'},400);
 const atual={usuario_id:id(1),instalacao_id:localStorage.getItem('integracao-diagnostico-instalacao'),versao:'test',ultimo_contato:new Date(Date.now()-600000).toISOString(),resumo:[]};
 // `window.outroParado`: outra pessoa com aparelho parado (o painel da Diretoria aparece).
 const outro={usuario_id:id(2),instalacao_id:id(22),versao:'antiga',ultimo_contato:new Date(Date.now()-5*86400000-3600000).toISOString(),resumo:[{estado:'pendente_local',modulo:'clientes',codigo:'SEM_ERRO',quantidade:2}]};
 return json([atual,parado,...(window.outroParado===true?[outro]:[])].map(r=>semSql?(({ambiente,...x})=>x)(r):r));
};
definirSessao({user:{id:id(1)},access_token:'token-ficticio',expires_in:3600});
const usuarios=[{erpRef:id(1),nome:'Diretoria fictícia',ativo:true,setor:'diretoria'},{erpRef:id(2),nome:'Pessoa sem contato',ativo:true}];
const sync={diagnosticoPronto:()=>true,pendencias:[{estado:'bloqueado_validacao',original:{modulo:'metas',intencao:{cpf:'conteudo-privado'}},erro:{codigo:'23503'}}]};
window.montar=()=>createRoot(document.getElementById('root')).render(<Diagnostico sync={sync} usuario={usuarios[0]} usuarios={usuarios}/>);
window.pronto=true;
