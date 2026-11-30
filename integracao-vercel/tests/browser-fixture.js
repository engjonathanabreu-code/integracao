import {instalarMailingFixture} from './mailing-browser-fixture.js';
import {instalarAtribuicoesFixture} from './atribuicoes-browser-fixture.js';
import {instalarMetasVendasFixture} from './metas-vendas-browser-fixture.js';
import {instalarOficiosFixture} from './oficios-browser-fixture.js';
const oficiosFixture=new URLSearchParams(location.search).has('oficios')?instalarOficiosFixture():null;
// Realtime is isolated too: no test connects to a production WebSocket.
class SocketFixture {
 constructor(){this.readyState=0;window.socketFixture=this;setTimeout(()=>{this.readyState=1;this.onopen?.();},0);}
 send(text){const m=JSON.parse(text);if(m.event==='phx_join'){this.topic=m.topic;setTimeout(()=>{this.onmessage?.({data:JSON.stringify({topic:m.topic,event:'phx_reply',ref:m.ref,payload:{status:'ok'}})});this.onmessage?.({data:JSON.stringify({topic:m.topic,event:'system',payload:{status:'ok'}})});},0);}if(m.event==='heartbeat')setTimeout(()=>this.onmessage?.({data:JSON.stringify({topic:'phoenix',event:'phx_reply',ref:m.ref,payload:{status:'ok'}})}),0);}
 close(){this.readyState=3;}
}
window.WebSocket=SocketFixture;
window.simularRevisao=modulo=>window.socketFixture?.onmessage?.({data:JSON.stringify({topic:window.socketFixture.topic,event:'postgres_changes',payload:{data:{record:{modulo,versao:1}}}})});
import {instalarPontoFixture} from './ponto-browser-fixture.js';
const pontoFixture=new URLSearchParams(location.search).has('ponto')?instalarPontoFixture():null;
// Development-only harness. Never included in the production entry point.
import {resumirMoradores} from '../src/resumo-moradores.js';
import {compactarResumo} from '../src/resumo-transporte.js';
import {agruparResumoMoradores} from '../src/resumo-detalhes-clientes.js';
import {fixture,id} from './fixture.js';
import {instalarCRMFixture} from './crm-browser-fixture.js';
const base=fixture();window.baseFixture=base;base.meta_arquivos=[];base.erp_exclusoes_chat=[];base.documentos=[];
const atribuicoesFixture=instalarAtribuicoesFixture(base,id);
const mailingFixture=new URLSearchParams(location.search).has('mailing')?instalarMailingFixture(base):null;
const crmFixture=new URLSearchParams(location.search).has('crm')?instalarCRMFixture(base):null;
const chatFixture=new URLSearchParams(location.search).has('chat');
if(chatFixture){
 base.profiles[0].tipo=new URLSearchParams(location.search).get('chatPerfil')||base.profiles[0].tipo;
 base.profiles.push({id:id(70),nome:'Ana Teste',tipo:'Topografia',ativo:true});
 base.erp_conversas=[{id:id(80),tipo:'direto',titulo:'Conversa teste',participantes:[id(1),id(70)],created_by:id(1)},{id:id(81),tipo:'grupo',titulo:'Grupo teste',participantes:[id(1),id(70)],created_by:id(1)}];
 base.erp_mensagens=[{id:id(82),conversa_id:id(80),autor_id:id(70),texto:'Você pode revisar os documentos do núcleo?',created_at:'2026-09-28T12:00:00Z'}];
}

const vendasFixture=instalarMetasVendasFixture(base);
if(new URLSearchParams(location.search).has('calendario')) {
  const hoje=new Date().toISOString().slice(0,10);
  base.profiles.push({id:id(70),nome:'Ana Topografia',tipo:'Topografia',ativo:true},{id:id(71),nome:'Bia Projetos',tipo:'Projetos',ativo:true});
  base.meta_setores.push({id:id(72),nome:'Projetos',ativo:true});
  base.metas[0].prazo=hoje;base.metas[0].titulo='Meta ativa da Ana';base.meta_responsaveis=[{meta_id:id(7),usuario_id:id(70)}];
  base.metas.push({...base.metas[0],id:id(73),titulo:'Meta ativa da Bia',setor_id:id(72)},{...base.metas[0],id:id(74),titulo:'Meta concluída invisível',status:'Concluído'});
  base.meta_responsaveis.push({meta_id:id(73),usuario_id:id(71)});
  base.etapas_plano[0].status='Em andamento';base.etapas_plano[0].prazo=hoje;base.etapas_plano[0].titulo='Etapa em andamento da Ana';base.etapa_responsaveis=[{etapa_id:id(9),usuario_id:id(70)}];
  base.etapas_plano.push({...base.etapas_plano[0],id:id(75),titulo:'Etapa concluída invisível',status:'Concluída'});
}
if(new URLSearchParams(location.search).has('calendario')) {
 const hoje=new Date().toISOString().slice(0,10);
 base.erp_agendas=[{id:id(81),nome:'Sala de reuniões',cor:'#2563b8'},{id:id(82),nome:'Carro',cor:'#198754'}];
 const evento={inicio:hoje+'T13:00:00-03:00',fim:hoje+'T14:00:00-03:00',status:'ativo',publico:true,cor:'#2563b8',participantes:[],created_by:id(71)};
 base.erp_eventos=[{...evento,id:id(83),titulo:'Reserva compartilhada',agenda_id:id(81)},{...evento,id:id(84),titulo:'Compromisso pessoal da Bia'},{...evento,id:id(85),titulo:'Compromisso pessoal da Ana',participantes:[id(70)]}];
}
base.fin_receb_municipios.push({id:id(102),nome:'Segundo município',uf:'SC',prefixo:'SEG'});
if(new URLSearchParams(location.search).has('incompletos')){delete base.fin_receb_municipios[1].nome;base.fin_receb_municipios.push({id:id(105),nome:null,uf:'SC'});base.profiles[0].tipo=new URLSearchParams(location.search).get('tipo')||'Comercial';}
base.fin_receb_remessas.push({id:id(103),municipio_id:id(102),codigo:'SEG01',nome:'Segunda remessa'});
base.fin_receb_clientes.push({...base.fin_receb_clientes[0],id:id(104),municipio_id:id(102),remessa_id:id(103),nome:'Morador do segundo',codigo:'SEG01_001'});
if(new URLSearchParams(location.search).has('incompletos')){base.fin_receb_clientes.push({...base.fin_receb_clientes[0],id:id(106),codigo:undefined,nome:'Morador sem código'});}
// EDI-C10/EDI-C12: segunda remessa no mesmo município e um segundo morador para mover em massa.
if(new URLSearchParams(location.search).has('mover')){base.fin_receb_remessas.push({id:id(107),municipio_id:id(2),codigo:'TST02',nome:'Remessa dois'});base.fin_receb_clientes.push({...base.fin_receb_clientes[0],id:id(108),codigo:'TST01_002',nome:'Morador Dois'});}

if(new URLSearchParams(location.search).has('confrontantes') || new URLSearchParams(location.search).has('prf')) {
  base.fin_receb_clientes[0].cpf_cnpj='52998224725';
  base.integracao_moradores.push({colecao:'processos',registro_id:id(4),referencia_tabela:'fin_receb_clientes',referencia_id:id(4),dados:{id:id(4),etapa:3,nucleoId:id(5),extras:{'2be328c2-7ccd-4448-a942-cfc6f62631fc':'Rua já cadastrada'},checks:{medicao:true,lepac:true,conferencia:true},unidades:[{id:'un1',area:'200',memorial:'Memorial fictício suficientemente longo para validar a etapa.'}],campo:{respostas:{},fotos:[],data:''}}});
}
if(new URLSearchParams(location.search).has('busca')) {
  base.fin_receb_clientes[0].nome='João da Silva';
  base.fin_receb_clientes.push({id:id(201),nome:'João Comércio Ltda',codigo:'TST02_002',municipio_id:id(2),remessa_id:null,ativo:true}, {id:id(202),nome:'João Avulso',codigo:'AVU_003',municipio_id:null,remessa_id:null,ativo:true});
  base.integracao_moradores.push({colecao:'processos',registro_id:id(201),referencia_tabela:'fin_receb_clientes',referencia_id:id(201),dados:{requerente:{tipoPessoa:'juridica'}}});
}
if(new URLSearchParams(location.search).has('financeiroTeste'))base.integracao_moradores.push({colecao:'processos',registro_id:id(4),referencia_id:id(4),referencia_tabela:'fin_receb_clientes',dados:{nucleoId:id(5)}});
base.fin_receb_parcelas=[{id:id(301),cliente_id:id(4),numero:1,vencimento:'2026-10-10',valor_previsto:100,juros:2,multa:3,valor_liquidado:0,status:'Pendente',tipo:'Parcela',versao:1,ativo:true}];
let detailReads=[];
if(new URLSearchParams(location.search).has('duracao'))base.erp_eventos.push({id:id(150),titulo:'Evento de doze horas',inicio:'2026-09-15T08:00:00Z',fim:'2026-09-15T20:00:00Z',status:'ativo',publico:true,participantes:[],created_by:id(1)});
const perfilFinanceiroTeste=new URLSearchParams(location.search).get('financeiroTeste');
if(perfilFinanceiroTeste){
  base.profiles[0].tipo=perfilFinanceiroTeste;
  base.profiles[0].setor=new URLSearchParams(location.search).get('setorFinanceiroTeste')||perfilFinanceiroTeste;
  if(new URLSearchParams(location.search).has('financeiroInativo'))base.profiles[0].ativo=false;
}
base.integracao_acessos=[];base.integracao_agentes_pessoais_registros=[];
if(new URLSearchParams(location.search).has('ajustes')) {
  base.meta_setores.push({...base.meta_setores[0],id:id(95)});
  base.metas[0].setor_id=id(95);
 const hoje=new Date().toISOString().slice(0,10);const seg=new Date(hoje+'T12:00:00');seg.setDate(seg.getDate()-(seg.getDay()+6)%7);
 for(const m of base.metas)m.semana_inicio=seg.toISOString().slice(0,10);
 base.metas.push({...base.metas[0],id:id(91),titulo:'Devolutiva antiga',integracao_nucleo_id:id(5),prazo:'2026-09-01'});
 base.meta_responsaveis.push({meta_id:id(91),usuario_id:id(70)});
 base.integracao_metas.push({colecao:'metas',registro_id:id(91),referencia_tabela:'metas',referencia_id:id(91),dados:{devolutiva:{origem:'Prefeitura',chegada:'2026-09-01',prazo:'2026-09-30',textoOriginal:'Corrigir a área do memorial.',analiseIA:{etapa1:{resumo:'Corrigir a área do memorial.',itens:[{id:'i1',descricao:'Área divergente',oQueFazer:'Corrigir memorial',categoria:'Topografia'}]}}}}});
 base.ordens_servico=[{id:id(92),nome:'OS 10',municipio:'Zortéa',estado:'SC'},{id:id(93),nome:'OS 2',municipio:'Água Doce',estado:'SC'}];
}
if(new URLSearchParams(location.search).has('protocolados')) {
 base.profiles[0].tipo=new URLSearchParams(location.search).get('tipo')||'Administrador';
 Object.assign(base.processos_kanban[0],{etapa_atual:'Protocolo',etapa_prefeitura:'Parecer Social',etapa_prefeitura_iniciada_em:'2026-09-25T12:00:00Z'});
 base.processos_kanban.push({...base.processos_kanban[0],id:id(400),nucleo:'NUI02',etapa_prefeitura:null});
 base.integracao_nucleo_ia=[{id:id(5),habilitado:false,instrucao:'Autorização anterior desativada'}];
}
if(new URLSearchParams(location.search).has('restrito')){for(const k of Object.keys(base))base[k]=JSON.parse(JSON.stringify(base[k]).replaceAll(id(1),'0f5e3976-ab5f-427b-923b-781fa5eaf3f0'));base.profiles[0].nome='Jonathan Abreu';base.profiles.push({id:id(71),nome:'Jeizer André Poffo',tipo:'Administrador',ativo:true},{id:id(72),nome:'Maria Eugênia',tipo:'Topografia',ativo:true},{id:id(73),nome:'Marcelo Magalhães',tipo:'Projetos',ativo:true});}
if(new URLSearchParams(location.search).has('agentecomercial')){base.profiles[0].tipo='Comercial';base.integracao_crm_cards[0].responsavel_id=base.profiles[0].id;base.integracao_crm_cards[0].responsaveis_ids=[base.profiles[0].id];base.integracao_crm_followups=[{id:id(980),card_id:base.integracao_crm_cards[0].id,status:'pendente',previsto_em:'2026-09-01T15:00:00Z',prazo_dias:2},{id:id(981),card_id:base.integracao_crm_cards[1].id,status:'pendente',previsto_em:'2026-09-01T15:00:00Z',prazo_dias:2}];}
const original=window.fetch.bind(window);let writes=0;
const objects=new Map();
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
window.finRequests=[];
window.fetch=async(input,options={})=>{
  if(atribuicoesFixture){const nome=new URL(typeof input==='string'?input:input.url,location.href).pathname.split('/').pop();if(['integracao_atribuicoes_ler','integracao_atribuicoes_salvar'].includes(nome))try{return json(atribuicoesFixture(nome,JSON.parse(options.body)));}catch(e){return json({message:e.message},409);}}
  const url=new URL(typeof input==='string'?input:input.url,location.href);window.finRequests.push(url.pathname);if(url.pathname==='/api/agente-pessoal')return json({mode:'indisponivel',autonomous:false});if(url.pathname.endsWith('/rest/v1/integracao_agentes_pessoais_registros')&&options.method==='POST'){const x=JSON.parse(options.body);base.integracao_agentes_pessoais_registros.push(...(Array.isArray(x)?x:[x]));return new Response(null,{status:201});}if(url.pathname.endsWith('/rest/v1/integracao_agentes_pessoais_registros')&&options.method==='PATCH'){const x=base.integracao_agentes_pessoais_registros.find(r=>r.kind==='avatar'&&r.record_id==='current');if(x)Object.assign(x,JSON.parse(options.body));return new Response(null,{status:204});}
  if(oficiosFixture){const r=oficiosFixture(url,options,json);if(r!==undefined)return r;}
  if(url.pathname==='/api/ia'&&new URLSearchParams(location.search).has('prfpessoal')){window.pedidoPRF=JSON.parse(options.body);return json({content:[{type:'text',text:JSON.stringify({html:'<h1>PRF pessoal {{nucleo.nome}}</h1><p>Infraestrutura do núcleo conforme cadastro oficial.</p><script>alert("unsafe")</script>'})}]});}
  if(url.pathname==='/api/agentes' && new URLSearchParams(location.search).has('ajustes')) { const body=JSON.parse(options.body); return json(body.modo==='acoes' ? {setor:body.setor,acoes:'1. Revisar o memorial do NUI03 hoje. O andamento de 26/09 registra material corrigido recebido; Ana pode conferir antes de encerrar a pendência.'} : {setor:body.setor,painel:{setor:body.setor,metas:{abertas:3,vencidas:1},andamentos:{recentes:[]}},comercial:null}); }
  if(url.pathname==='/api/ia' && new URLSearchParams(location.search).has('ajustes'))return json({content:[{type:'text',text:JSON.stringify({resumo:'Corrigir a área e revisar o memorial.',itens:[{descricao:'Área divergente',oQueFazer:'Revisar memorial',categoria:'Topografia'}]})}]});
  if(url.pathname.endsWith('/rpc/integracao_carteira_delta')){
    const registros={};for(const r of base.integracao_moradores.filter(x=>x.colecao==='processos'))registros['m/'+r.registro_id]={registro_id:r.registro_id,referencia_id:r.referencia_id,nome:r.dados?.requerente?.nome,telefone:r.dados?.requerente?.telefone,status_crm:r.dados?.requerente?.statusCRM,situacao:r.dados?.situacao,municipioId:r.dados?.municipioId,codigo:r.dados?.codigo,arquivamento:r.dados?.extras?.arquivamento};
    for(const r of base.fin_receb_clientes)registros['c/'+r.id]={id:r.id,nome:r.nome,codigo:r.codigo,municipio_id:r.municipio_id,ativo:r.ativo};
    const manifesto=Object.fromEntries(Object.entries(registros).map(([k,v])=>[k,JSON.stringify(v)])),conhecidos=JSON.parse(options.body).conhecidos||{};
    return json({manifesto,alterados:Object.fromEntries(Object.entries(registros).filter(([k])=>conhecidos[k]!==manifesto[k]))});
  }
  if(url.pathname==='/api/resumo-moradores'){const {contexto,agrupado}=JSON.parse(options.body);const moradores=resumirMoradores({clientes:base.fin_receb_clientes,complementos:base.integracao_moradores},contexto);window.resumosServidor=(window.resumosServidor||0)+1;return json(agrupado===true?{grupos:agruparResumoMoradores(moradores)}:{resumo:compactarResumo(moradores)});}
  if(url.pathname==='/api/ler-matricula'&&new URLSearchParams(location.search).has('leitor'))return json({arquivo:'matricula-ficticia.pdf',hash:'fixture-sha256',modelo:'Leitor de teste',analisadoEm:new Date().toISOString(),dados:{matricula:{numero:'12345',cartorio:'Cartório de teste',comarca:'Município teste'},proprietario:{nome:'Proprietário fictício'},imovel:{area_registral:200,unidade_area:'m2',descricao:'Imóvel fictício para conferência'},historico_registro:[{ato:'R.1',tipo:'Usucapião',para:'Proprietário fictício',data:'01/02/2020',descricao:'Registro fictício de usucapião.'}],evidencias:[{campo:'numero',trecho:'Matrícula 12345',pagina:1}],alertas:['Dados fictícios: conferir antes de salvar.']}});
  if(url.origin===location.origin || url.protocol==='data:')return original(input,options);
  // Fail closed: the fixture cannot send any request to a real external API.
  if(!url.hostname.endsWith('.supabase.co'))return json({message:'Rede externa bloqueada no teste'},503);
  if(pontoFixture){const result=pontoFixture(url,options,json);if(result!==undefined)return result;}
  if(vendasFixture){const result=vendasFixture(url,options,json);if(result!==undefined)return result;}
  if(mailingFixture){const r=mailingFixture(url,options,json);if(r!==undefined)return r;}
  if(crmFixture){const result=crmFixture(url,options,json);if(result!==undefined)return result;}
  if(url.pathname.endsWith('/rpc/integracao_registrar_acesso')){const p=JSON.parse(options.body);base.integracao_acessos.push({id:crypto.randomUUID(),usuario_id:base.profiles[0].id,usuario_nome:base.profiles[0].nome,evento:p.p_evento,motivo:p.p_motivo,ocorrido_em:new Date().toISOString()});return json(null);}
  if(url.pathname==='/auth/v1/token')return json({access_token:'fixture-only',refresh_token:'fixture-only',expires_in:3600,user:{id:new URLSearchParams(location.search).get('perfil')==='topografia'?id(70):base.profiles[0].id}});
  if(url.pathname.includes('/storage/v1/object/')) {
    const path=url.pathname.replace(/^\/storage\/v1\/object\/(authenticated\/)?/,'');
    if(options.method==='POST'){objects.set(path,options.body);return json({});}
    return objects.has(path) ? new Response(objects.get(path)) : json({message:'Arquivo não encontrado no teste'},404);
  }
  if(url.pathname.endsWith('/rpc/integracao_moradores_carga')){const {municipio,inicio}=JSON.parse(options.body);detailReads.push(municipio);document.getElementById('diagnostico').textContent='Consultas de moradores: '+detailReads.join(', ');return json({clientes:inicio?[]:base.fin_receb_clientes.filter(c=>c.municipio_id===municipio),complementos:inicio?[]:base.integracao_moradores.filter(e=>base.fin_receb_clientes.some(c=>c.id===e.referencia_id&&c.municipio_id===municipio)),total:0});}
  if(url.pathname.endsWith('/rpc/integracao_contagens_clientes'))return json(base.fin_receb_clientes.map(c=>({municipio_id:c.municipio_id,remessa_id:c.remessa_id,total:1,ativos:c.ativo===false?0:1})));
  if(url.pathname.endsWith('/rpc/integracao_financeiro_resumo')){
    const diretor=perfilFinanceiroTeste?.startsWith('Diretor ');
    return json([{municipio_id:id(2),remessa_id:diretor?null:id(3),nucleo_id:diretor?'':id(5),clientes:1,parcelas:1,pagas:base.fin_receb_parcelas[0].status==='Pago'?1:0,previsto:105,recebido:base.fin_receb_parcelas[0].valor_liquidado}]);
  }
  if(url.pathname.endsWith('/rpc/financeiro_baixa_manual')){
    const b=JSON.parse(options.body),parcela=base.fin_receb_parcelas.find(p=>p.id===b.p_id);
    if(!parcela||String(parcela.versao)!==String(b.p_versao)||parcela.status!==b.p_status)return json({code:'PT409',message:'Esta parcela mudou. Confira novamente.'},409);
    if(b.p_acao==='baixar')Object.assign(parcela,{status:'Pago',origem_baixa:'manual',pago_em:'2026-10-10',valor_liquidado:105});
    else if(b.p_acao==='estornar'&&b.p_motivo)Object.assign(parcela,{status:'Pendente',origem_baixa:null,pago_em:null,valor_liquidado:0});
    else return json({message:'Motivo indispensável'},400);
    parcela.versao++;
    return json(parcela);
  }
  if(url.pathname.endsWith('/rpc/integracao_financeiro_editar_conciliado')){const b=JSON.parse(options.body),p=base.fin_receb_parcelas.find(p=>p.id===b.p_id);for(const k of Object.keys(b.p_dados))if(JSON.stringify(p[k]??null)!==JSON.stringify(b.p_anterior[k])&&JSON.stringify(p[k]??null)!==JSON.stringify(b.p_dados[k]))return json({message:'Valores diferentes na parcela',code:'PT409'},409);Object.assign(p,b.p_dados,{versao:p.versao+1});return json(p);}
  if(url.pathname.endsWith('/rpc/integracao_financeiro_editar')){const b=JSON.parse(options.body),p=base.fin_receb_parcelas.find(p=>p.id===b.p_id);if(p.versao!==b.p_versao)return json({message:'Esta parcela mudou. Atualize antes de salvar.'},409);Object.assign(p,b.p_dados,{versao:p.versao+1});return json(p);}
  if(url.pathname.endsWith('/rpc/integracao_atribuicoes_contrato_ler'))return json(window.contratoFixture||{regras:{},pendencias:[]});
  if(url.pathname.endsWith('/rpc/integracao_atribuicoes_autorizar')){const p=JSON.parse(options.body);return json(window.contratoFixture?.regras?.[p.p_recurso]?.[p.p_acao]!==false);}
  if(url.pathname.endsWith('/rpc/erp_collab_directory'))return json(base.profiles);
  if(url.pathname.endsWith('/rpc/integracao_gravar')) {
    const {operacoes}=JSON.parse(options.body);
    if(new URLSearchParams(location.search).has('sincronizacao')&&!window.permissaoCorrigida&&operacoes.some(o=>o.table==='fin_receb_municipios'))return json({message:'new row violates row-level security policy for table fin_receb_municipios'},403);
    for(const op of operacoes) {
      if(op.action==='evento'){base.erp_eventos.push({...op.payload,id:op.tempId,created_by:base.profiles[0].id,status:'ativo'});continue;}
      if(chatFixture&&op.action==='mensagem'){base.erp_mensagens.push({...op.payload,id:op.tempId,autor_id:id(1),created_at:new Date().toISOString()});continue;}
      if(!op.table)return json({message:'Ação não implementada no simulador'},400);
      const rows=base[op.table] ||= [];
      const matches=r=>Object.entries(op.key).every(([k,v])=>r[k]===v);
      if(op.insert)rows.push({created_at:new Date().toISOString(),...op.key,...op.changes});
      else {const row=rows.find(matches);if(!row)return json({message:'Registro ausente'},400);if(op.remove)base[op.table]=rows.filter(r=>!matches(r));else Object.assign(row,op.changes);}
    }
    writes++;document.getElementById('diagnostico').textContent=`Gravações: ${writes}; tabelas: ${operacoes.map(o=>o.table).join(', ')}`;
    return json({aliases:{}});
  }
  const table=url.pathname.endsWith('/rpc/integracao_eventos')?'erp_eventos':url.pathname.split('/').at(-1);
  if(table in base) {
    let rows=base[table];const id=url.searchParams.get('id');if(id?.startsWith('eq.'))rows=rows.filter(r=>r.id===id.slice(3));
    for(const k of ['referencia_id','registro_id','colecao','municipio_id','remessa_id','cliente_id']) { const filtro=url.searchParams.get(k);if(filtro?.startsWith('eq.'))rows=rows.filter(r=>r[k]===filtro.slice(3));if(filtro?.startsWith('in.('))rows=rows.filter(r=>filtro.slice(4,-1).split(',').includes(r[k])); }
    // C3 record-scope reads: `col=in.(a,"b,c")` on any column (PostgREST quoting).
    for(const [k,filtro] of url.searchParams) if(!['referencia_id','registro_id','colecao','municipio_id','remessa_id','cliente_id'].includes(k)&&filtro.startsWith('in.(')){const valores=filtro.slice(4,-1).match(/"(?:[^"\\]|\\.)*"|[^,]+/g)?.map(v=>v.startsWith('"')?v.slice(1,-1).replace(/\\(.)/g,'$1'):v)||[];rows=rows.filter(r=>valores.includes(String(r[k])));}
    // USO-M4: `col=ilike.*texto*` (PostgREST: * vira %), sem diferenciar maiúsculas.
    for(const [k,filtro] of url.searchParams) if(filtro.startsWith('ilike.')){const padrao=new RegExp('^'+filtro.slice(6).split('*').map(p=>p.replace(/[.+?^${}()|[\]\\]/g,'\\$&')).join('.*')+'$','i');rows=rows.filter(r=>padrao.test(String(r[k]??'')));}
    if(table==='integracao_moradores' && url.searchParams.get('select')==='referencia_id,nucleo:dados->>nucleoId')rows=rows.map(e=>({referencia_id:e.referencia_id,nucleo:e.dados?.nucleoId}));
    if(table==='integracao_moradores' && url.searchParams.get('select')==='referencia_id,nucleo_id:dados->>nucleoId')rows=rows.map(e=>({referencia_id:e.referencia_id,nucleo_id:e.dados?.nucleoId}));
    if(table==='integracao_moradores' && url.searchParams.get('select')?.includes('nome:dados')) rows=rows.map(e=>({registro_id:e.registro_id,referencia_id:e.referencia_id,nome:e.dados?.requerente?.nome,tipoPessoa:e.dados?.requerente?.tipoPessoa,municipioId:e.dados?.municipioId,remessaId:e.dados?.remessaId,nucleoId:e.dados?.nucleoId,codigo:e.dados?.codigo,arquivamento:e.dados?.extras?.arquivamento}));
    const offset=Number(url.searchParams.get('offset')||0);return json(rows.slice(offset,offset+Number(url.searchParams.get('limit')||500)));
  }
  return json({message:`Consulta inesperada no teste: ${url.pathname}`},500);
};
if(new URLSearchParams(location.search).has('prf')) {
  // Captura a saída real de baixarArquivo para inspeção, sem depender do suporte
  // a downloads de blob do navegador usado na verificação automatizada.
  const blobs=new Map(), criarURL=URL.createObjectURL.bind(URL);
  URL.createObjectURL=blob=>{const url=criarURL(blob);blobs.set(url,blob);return url};
  document.addEventListener('click',async event=>{
    const a=event.target.closest?.('a[download]'),blob=a&&blobs.get(a.href);if(!blob)return;
    event.preventDefault();
    let out=document.getElementById('exportacao-teste');if(!out){out=document.createElement('pre');out.id='exportacao-teste';document.body.append(out)}
    out.setAttribute('data-nome',a.download);out.setAttribute('data-tipo',blob.type);out.textContent=a.download.endsWith('.docx')?'Arquivo DOCX gerado: '+blob.size+' bytes':await blob.text();
  },true);
  const {instalarArmazenamento}=await import('../src/armazenamento-local.js');instalarArmazenamento();
  await window.storage.set('integracao-prf-modelo-v4','<h1>PRF {{municipio.nome}}</h1><p>{{#se:nucleo.nome}}Núcleo {{nucleo.nome}}{{/se}}</p><table><tr><td>{{#cada:unidades}}{{unidade.codigo}}</td><td>{{unidade.nome}}</td><td>{{unidade.cpf}}{{/cada}}</td></tr></table><p>{{bloco.lista_lotes}}</p><p>Responsável: ______</p><mark>Redação alternativa para decisão humana</mark>');
}
await import('../src/main.jsx');
const {agendarArquivo}=await import('../src/arquivos-compartilhados.js');
const assetButton=document.createElement('button');assetButton.textContent='Verificar arquivo isolado';assetButton.style.cssText='position:fixed;bottom:30px;right:0;z-index:99999;background:white;color:black;padding:4px';
assetButton.onclick=()=>agendarArquivo('integracao-prf-modelo-v4','<p>Modelo fictício de verificação</p>');document.body.append(assetButton);

