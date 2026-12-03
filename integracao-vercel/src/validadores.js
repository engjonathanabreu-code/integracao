// PEND-13: registro único de validadores.
//
// Cada validador é uma função pura que confere uma regra que o banco aplica e a
// tela nem sempre avisava antes. Devolve nada, um problema ou uma lista de
// problemas no formato {campo, regra, mensagem}:
// - campo: caminho do campo no registro do aplicativo ("requerente.cpf");
// - regra: chave fixa (nome da CHECK quando existe), usada no diagnóstico;
// - mensagem: o que está errado, em qual campo e como corrigir, em português simples.
//
// Usos:
// - diario.adicionar (gravação feita pela tela): um problema recusa a gravação
//   antes de ela entrar na fila, sem criar pendência (erro VALIDACAO_LOCAL);
// - prepararItem: só anota as regras para o diagnóstico; nunca bloqueia, descarta
//   ou altera o que já está guardado no aparelho;
// - formulários: chamam validarRegistro para avisar antes do Salvar.
//
// Só a gravação nova é conferida: em registro existente, só os campos que mudaram
// nesta gravação. Um valor antigo, já gravado assim, não impede salvar outra
// alteração do mesmo registro (quem edita pode nem ter permissão para corrigi-lo).
//
// As frentes seguintes acrescentam os seus validadores na coleção certa de
// VALIDADORES, no mesmo formato, com teste que passa e que recusa.
import {erroStatusFicha,STATUS_CRM} from './crm-regras.js';
import {diaCivilEvento} from './calendario-ocorrencias.js';
import {COLUNAS_FINANCEIRAS} from './contrato-financeiro.js';
import {MENSAGEM_FICHA_SEM_VINCULO} from './vinculo-ficha.js';
import {SETOR_POR_TIPO_PERFIL} from './permissoes.js';
import {ideiaPlanejamento} from './planejamento-metas.js';

const texto=v=>String(v??'').trim();
const digitos=v=>String(v??'').replace(/\D/g,'');
const ler=(registro,caminho)=>caminho.split('.').reduce((x,k)=>x==null?undefined:x[k],registro);
// Registro novo (sem antes): todos os campos são desta gravação.
const mudou=(depois,antes,...caminhos)=>antes==null||caminhos.some(c=>JSON.stringify(ler(depois,c))!==JSON.stringify(ler(antes,c)));
const problema=(campo,regra,mensagem)=>({campo,regra,mensagem});

/* ---------------- metas ---------------- */
// metas_status_check (20261130011417): os quatro status de meta.
export const STATUS_META=Object.freeze(['Em andamento','Aguardando aprovação','Concluído','Cancelado']);
// Ideia e plano do Planejamento (status "Ideia" etc.) ficam só em integracao_metas, fora de
// public.metas e da CHECK. Ao virar meta, a linha de public.metas é criada naquela
// gravação: o status é conferido mesmo sem mudar.
function statusMeta(depois,antes){
 if(ideiaPlanejamento(depois))return null;
 const entraNaTabela=antes==null||ideiaPlanejamento(antes);
 if((!entraNaTabela&&!mudou(depois,antes,'status'))||depois.status===undefined||STATUS_META.includes(depois.status))return null;
 return problema('status','metas_status_check','Status da meta: escolha Em andamento, Aguardando aprovação, Concluído ou Cancelado.');
}

/* ---------------- clientes (coleção processos) ---------------- */
// fin_receb_clientes_cpf_cnpj_tamanho_check (20261130011625): vazio, ou 11 (CPF) ou 14 (CNPJ) dígitos.
// O documento gravado é o CNPJ na pessoa jurídica e o CPF nos demais casos.
function documentoCliente(depois,antes){
 const pj=depois?.requerente?.tipoPessoa==='juridica',campo=pj?'requerente.cnpj':'requerente.cpf';
 if(!mudou(depois,antes,campo,'requerente.tipoPessoa'))return null;
 const valor=ler(depois,campo);
 if(!texto(valor)||[11,14].includes(digitos(valor).length))return null;
 return problema(campo,'fin_receb_clientes_cpf_cnpj_tamanho_check',pj
  ?'CNPJ do requerente: o CNPJ precisa ter 14 dígitos. Corrija o número ou deixe o campo vazio.'
  :'CPF do requerente: o CPF precisa ter 11 dígitos. Corrija o número ou deixe o campo vazio; se for empresa, mude Tipo de pessoa para Pessoa jurídica e informe o CNPJ (14 dígitos).');
}
// PEND-17: documento antigo fora da regra. A CHECK acima é NOT VALID (os 22 clientes
// antigos fora dela continuam gravados), mas o banco a confere em todo UPDATE da linha
// de fin_receb_clientes: mudar nome, código, município, remessa, situação ou condições
// de venda de um deles é recusado (23514) por um documento que ninguém tocou. Exceção
// única à regra "valor antigo não impede outra alteração": aqui o banco impede.
// Desde 02/12/2026 é false: o SQL que só confere o documento quando ele muda
// (supabase/migrations/20261202193505_cpf_cnpj_confere_so_quando_muda.sql) foi aplicado,
// e o documento antigo só gera o aviso da ficha. Se ele for revertido sem o Financeiro ter
// corrigido os documentos, volte para true.
export let BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO=false;
// Só para os testes que cobrem o banco sem aquele SQL (a regra ligada).
export function simularBancoConfereDocumentoEmTodaGravacao(ligado){BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO=!!ligado;}
// Campos do aplicativo gravados em colunas de fin_receb_clientes (mapa de processos em
// src/dados-compartilhados.js), fora o próprio documento.
const CAMPOS_LINHA_CLIENTE=Object.freeze(['codigo','municipioId','remessaId','situacao','requerente.nome','comercial.primeiroVencimento',...Object.keys(COLUNAS_FINANCEIRAS).map(k=>`comercial.${k}`)]);
const documentoDe=r=>r?.requerente?.tipoPessoa==='juridica'?r?.requerente?.cnpj:r?.requerente?.cpf;
const documentoForaDoTamanho=v=>!!texto(v)&&![11,14].includes(digitos(v).length);
// Aviso da ficha: o documento gravado está fora da regra do banco. {campo, mensagem} ou null.
export function avisoDocumentoGravado(registro,{bancoConfereSempre=BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO}={}){
 const documento=documentoDe(registro);
 if(!documentoForaDoTamanho(documento))return null;
 const pj=registro?.requerente?.tipoPessoa==='juridica',nome=pj?'CNPJ':'CPF',n=digitos(documento).length;
 return {campo:pj?'requerente.cnpj':'requerente.cpf',mensagem:`O ${nome} gravado deste cliente tem ${n} ${n===1?'dígito':'dígitos'}, e o banco só aceita CPF com 11 ou CNPJ com 14. `
  +(bancoConfereSempre?'Até ele ser corrigido, não dá para salvar mudanças de nome, código, remessa, situação ou condições de venda deste cliente. ':'')
  +`Corrija o ${nome} na aba Cadastro ou, se não tiver o documento certo, peça ao Financeiro.`};
}
// contexto.registroServidor(colecao,id): o registro como foi lido do servidor. O antes
// local já traz as pendências não terminais (inclusive as recusadas): voltar um campo ao
// valor do servidor não deixa nada a gravar na linha (composição da Fase 1) e passa.
function documentoGravadoForaDoTamanho(depois,antes,contexto){
 if(!BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO||antes==null)return null;
 const gravado=documentoDe(antes);
 if(!documentoForaDoTamanho(gravado))return null;
 // O documento que fica gravado: o desta gravação; numa troca de tipo de pessoa sem o
 // documento novo, a coluna não muda (documentoAoTrocarTipoPessoa) e fica o antigo.
 const novo=documentoDe(depois),fica=mudou(depois,antes,'requerente.tipoPessoa')&&!texto(novo)?gravado:novo;
 // Corrigido, apagado ou trocado nesta gravação: o novo valor é conferido por documentoCliente.
 if(texto(fica)!==texto(gravado))return null;
 const servidor=typeof contexto?.registroServidor==='function'?contexto.registroServidor('processos',depois?.id):null;
 if(!CAMPOS_LINHA_CLIENTE.some(c=>mudou(depois,antes,c)&&(servidor==null||mudou(depois,servidor,c))))return null;
 return problemaDocumentoGravado(antes);
}
function problemaDocumentoGravado(gravado){
 const pj=gravado?.requerente?.tipoPessoa==='juridica',nome=pj?'CNPJ':'CPF';
 return problema(pj?'requerente.cnpj':'requerente.cpf','fin_receb_clientes_cpf_cnpj_tamanho_check',
  `${nome} do requerente: o ${nome} gravado deste cliente não tem ${pj?'14':'11'} dígitos, e o banco não aceita salvar mudanças de nome, código, remessa, situação ou condições de venda enquanto ele não for corrigido. Corrija o ${nome} na aba Cadastro (${pj?'14 dígitos':'11 dígitos'}) ou deixe o campo vazio, e salve de novo. ${pj?'':'Se for empresa, mude Tipo de pessoa para Pessoa jurídica e informe o CNPJ (14 dígitos). '}Se não tiver o documento certo, peça ao Financeiro.`);
}
// Gravações fora da fila que mudam a linha do cliente (mover de município, RPC
// integracao_mover_cliente_municipio): o banco recusa pela mesma CHECK. {campo, regra,
// mensagem} ou null.
export function problemaDocumentoGravadoNaLinha(registro){
 if(!BANCO_CONFERE_DOCUMENTO_EM_TODA_GRAVACAO||!documentoForaDoTamanho(documentoDe(registro)))return null;
 return problemaDocumentoGravado(registro);
}
// Gatilho projetos_codigo (proteger_codigo): o código, sem espaços nas pontas e em
// maiúsculas, tem até 64 letras, números, hífens ou sublinhados. Vazio é aceito.
export const FORMATO_CODIGO_CLIENTE=/^[A-Z0-9][A-Z0-9_-]{0,63}$/;
function codigoCliente(depois,antes){
 if(!mudou(depois,antes,'codigo'))return null;
 const valor=texto(depois.codigo).toUpperCase();
 if(!valor||FORMATO_CODIGO_CLIENTE.test(valor))return null;
 return problema('codigo','codigo_cliente_formato','Código do cliente: use até 64 letras sem acento, números, hífens ou sublinhados, começando por letra ou número e sem espaços (por exemplo, ABC01_012).');
}
// Status do cliente (requerente): espelhado no cartão do CRM, que só aceita os cinco
// status (integracao_crm_cards_status_check; decisão D3). Mesma regra do Salvar da ficha.
function statusClienteCRM(depois,antes){
 if(!mudou(depois,antes,'requerente.statusCRM'))return null;
 const erro=erroStatusFicha(depois?.requerente?.statusCRM,antes?.requerente?.statusCRM??'',true);
 if(!erro)return null;
 return problema('requerente.statusCRM','integracao_crm_cards_status_check',texto(depois?.requerente?.statusCRM)
  ?`Status do cliente: escolha um dos status do CRM (${STATUS_CRM.join(', ')}).`
  :`Status do cliente: depois de definido, ele não volta para "Não definido". Escolha um dos status do CRM (${STATUS_CRM.join(', ')}).`);
}

// PEND-16: ficha compartilhada sem vínculo confirmado com o cliente do Financeiro. A
// preparação da fila recusaria a edição (SVINC) e nenhuma tela de cadastro conserta:
// só a religação pela Diretoria (decisão D10). Depende do estado lido do servidor, que
// a tela passa em contexto.fichaSemVinculo (vinculo-ficha.js); sem contexto (preparação
// da fila, testes de regra) não confere nada.
function vinculoFicha(depois,antes,contexto){
 if(antes==null||typeof contexto?.fichaSemVinculo!=='function'||!contexto.fichaSemVinculo(depois))return null;
 return problema('financeiroRef','ficha_sem_vinculo',MENSAGEM_FICHA_SEM_VINCULO);
}

/* ---------------- calendário (coleção eventos) ---------------- */
// erp_collab_private.mutate, op 'evento' (definição de produção em
// tests/fixtures/chat-mutate-producao.sql), só na criação: o último dia da série
// fica entre o dia do início e dois anos depois (dia de Brasília), e a série tem
// no máximo 366 ocorrências.
export const LIMITE_OCORRENCIAS_SERIE=366;
// PEND-19: as repetições que o banco aceita (erp_eventos_recorrencia_check e a mesma
// lista em mutate, que recusa as outras com "Recorrência inválida"). "A cada 15 dias"
// (quinzenal) não está entre elas e saiu da tela.
export const RECORRENCIAS_EVENTO=Object.freeze(['nenhuma','diaria','semanal','mensal']);
const PASSO_RECORRENCIA={diaria:{dias:1},semanal:{dias:7},mensal:{meses:1}};
const diaUTC=dia=>{const [a,m,d]=dia.split('-').map(Number);return {a,m,d};};
const formatar=(a,m,d)=>`${String(a).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
const ultimoDia=(a,m)=>new Date(Date.UTC(a,m,0)).getUTCDate();
// Soma como o PostgreSQL: meses e anos mantêm o dia, limitado ao último dia do mês.
function somar(dia,{dias=0,meses=0}){
 const {a,m,d}=diaUTC(dia);
 if(meses){const total=(m-1)+meses,ano=a+Math.floor(total/12),mes=total%12+1;return formatar(ano,mes,Math.min(d,ultimoDia(ano,mes)));}
 const x=new Date(Date.UTC(a,m-1,d+dias));return formatar(x.getUTCFullYear(),x.getUTCMonth()+1,x.getUTCDate());
}
const dataBR=dia=>dia.split('-').reverse().join('/');
// PEND-19: os dias de uma série, como mutate os gera (dia de Brasília; passo n a partir
// do primeiro dia, até a data final, no máximo LIMITE_OCORRENCIAS_SERIE). Sem repetição
// ou repetição desconhecida: só o primeiro dia.
export function diasDaSerie(inicio,recorrencia,ate){
 const passo=PASSO_RECORRENCIA[recorrencia],dias=[inicio];
 if(!passo||!/^\d{4}-\d{2}-\d{2}$/.test(String(ate||'')))return dias;
 for(let n=1;n<LIMITE_OCORRENCIAS_SERIE;n++){
  const dia=somar(inicio,{dias:(passo.dias||0)*n,meses:(passo.meses||0)*n});
  if(dia>ate)break;dias.push(dia);
 }
 return dias;
}
function recorrenciaAceita(depois,antes){
 if(depois?.status==='cancelado'||depois?.recorrencia===undefined||!mudou(depois,antes,'recorrencia')||RECORRENCIAS_EVENTO.includes(depois.recorrencia))return null;
 return problema('recorrencia','erp_eventos_recorrencia_check','Repetir: o servidor não aceita esta repetição (por exemplo, "A cada 15 dias"). Escolha Não repete, Toda semana ou Todo mês.');
}
function recorrenciaEvento(depois,antes){
 if(antes!=null||depois?.status==='cancelado')return null;
 const inicio=diaCivilEvento(depois?.inicio),ate=texto(depois?.recorrenciaAte).slice(0,10);
 if(!inicio||!/^\d{4}-\d{2}-\d{2}$/.test(ate))return null;
 const limite=somar(inicio,{meses:24});
 if(ate<inicio)return problema('recorrenciaAte','evento_recorrencia_periodo',`Repetir até: a data final da repetição não pode ser antes do dia do evento (${dataBR(inicio)}). Escolha uma data a partir desse dia.`);
 if(ate>limite)return problema('recorrenciaAte','evento_recorrencia_periodo',`Repetir até: a repetição pode durar no máximo dois anos. Escolha uma data até ${dataBR(limite)}.`);
 const passo=PASSO_RECORRENCIA[depois.recorrencia];
 if(passo&&somar(inicio,{dias:(passo.dias||0)*LIMITE_OCORRENCIAS_SERIE,meses:(passo.meses||0)*LIMITE_OCORRENCIAS_SERIE})<=ate)
  return problema('recorrenciaAte','evento_recorrencia_limite',`Repetir até: a série passaria de ${LIMITE_OCORRENCIAS_SERIE} ocorrências. Escolha uma data final mais próxima.`);
 return null;
}

/* ---------------- lead do CRM (gravado por RPC, fora da fila) ---------------- */
// integracao_crm_privado.cadastrar_lead: nome com 2 letras ou mais, telefone com 10
// a 15 dígitos e município. editar_card: nome de 2 a 200 letras; telefone opcional,
// mas, se informado, só com números e + ( ) . - espaço, de 10 a 25 caracteres e 10
// dígitos ou mais. `edicao` escolhe a regra de editar_card; `municipioObrigatorio`
// vale para lead (cartão sem cliente).
export function validarLeadCRM({nome,telefone,municipio}={},{edicao=false,municipioObrigatorio=true}={}){
 const lista=[],n=texto(nome).length,t=texto(telefone),dt=digitos(telefone).length;
 if(n<2||(edicao&&n>200))lista.push(problema('nome','crm_lead_nome',n<2?'Nome do lead: informe pelo menos 2 letras.':'Nome: use no máximo 200 caracteres.'));
 const telefoneOk=edicao?!t||(/^[+()0-9 .-]{10,25}$/.test(t)&&dt>=10):dt>=10&&dt<=15&&/^[+()0-9 .-]+$/.test(t);
 if(!telefoneOk)lista.push(problema('telefone','crm_lead_telefone','Telefone: informe o DDD e o número, com 10 a 15 dígitos, por exemplo (48) 99999-9999.'));
 if(municipioObrigatorio&&!texto(municipio))lista.push(problema('municipio','crm_lead_municipio','Município do lead: escolha o município na lista.'));
 return lista;
}

/* ---------------- usuários (Configurações > Usuários) ---------------- */
// PEND-20 (decisão D5): o setor de quem entra pela conta do ERP é gravado em
// profiles.setor, mas Diretoria vem só do tipo de acesso (Administrador, Diretor
// Técnico, Diretor de Projetos), na tela e nas funções do banco. Setor que a
// releitura do perfil não devolveria ficaria para sempre em "gravado, conferindo".
function setorDiretoriaPeloTipo(depois,antes){
 if(!depois?.erpRef||!texto(depois.tipoERP)||!mudou(depois,antes,'setor'))return null;
 const diretor=SETOR_POR_TIPO_PERFIL[depois.tipoERP]==='diretoria';
 if(diretor===(depois.setor==='diretoria'))return null;
 return problema('setor','usuario_setor_diretoria_tipo',diretor
  ?'Setor: esta pessoa tem acesso de Administrador ou Diretor, por isso fica sempre na Diretoria. Deixe o setor Diretoria; para mudar, o tipo de acesso dela precisa ser trocado antes pela administração do sistema.'
  :'Setor: a Diretoria é só para quem tem acesso de Administrador ou Diretor. Escolha outro setor para esta pessoa; para colocá-la na Diretoria, o tipo de acesso dela precisa ser trocado antes pela administração do sistema.');
}
// Só o Administrador grava profiles (políticas profiles_admin_all e erp_admin_full_access,
// conferidas em 02/12/2026): de outra conta, a gravação seria recusada pelo banco.
// Depende de quem edita, por isso fica fora de VALIDADORES (a fila não conhece o editor);
// o formulário de usuário chama esta função junto com validarRegistro.
const CAMPOS_PERFIL_USUARIO=Object.freeze({setor:'Setor',nome:'Nome',email:'E-mail',ativo:'Situação'});
export function validarEdicaoPerfil(depois,antes,editor){
 if(!antes?.erpRef||!editor?.erpRef)return [];
 const campo=Object.keys(CAMPOS_PERFIL_USUARIO).find(c=>mudou(depois,antes,c));
 if(!campo||(texto(editor.tipoERP).toLowerCase()==='administrador'&&editor.ativo!==false))return [];
 return [problema(campo,'usuario_perfil_so_administrador',`${CAMPOS_PERFIL_USUARIO[campo]}: só um Administrador pode mudar setor, nome, e-mail ou situação de quem entra pela conta do ERP. Desfaça essa mudança e peça a um Administrador para fazê-la.`)];
}

/* ---------------- registro ---------------- */
// Por coleção do aplicativo (db.<coleção>), na ordem em que os problemas aparecem.
export const VALIDADORES=Object.freeze({
 processos:Object.freeze([vinculoFicha,codigoCliente,documentoCliente,documentoGravadoForaDoTamanho,statusClienteCRM]),
 metas:Object.freeze([statusMeta]),
 eventos:Object.freeze([recorrenciaAceita,recorrenciaEvento]),
 usuarios:Object.freeze([setorDiretoriaPeloTipo]),
});
// Regras conhecidas: o diagnóstico só relata chaves desta lista.
export const REGRAS_VALIDADORES=Object.freeze(new Set(['metas_status_check','fin_receb_clientes_cpf_cnpj_tamanho_check','codigo_cliente_formato','integracao_crm_cards_status_check','evento_recorrencia_periodo','evento_recorrencia_limite','erp_eventos_recorrencia_check','crm_lead_nome','crm_lead_telefone','crm_lead_municipio','ficha_sem_vinculo','usuario_setor_diretoria_tipo','usuario_perfil_so_administrador']));

// Problemas de um registro gravado (depois) sobre o anterior (antes; ausente quando é novo).
// contexto: o que só a tela sabe (estado lido do servidor), opcional.
export function validarRegistro(colecao,depois,antes,contexto){
 if(!depois||typeof depois!=='object'||!Object.hasOwn(VALIDADORES,colecao))return [];
 return VALIDADORES[colecao].flatMap(v=>{const r=v(depois,antes??null,contexto);return r?[].concat(r):[];});
}
// Problemas das edições de uma gravação (formato de extrairIntencao). Remoção não é conferida.
export function validarEdicoes(edicoes,contexto){
 return (edicoes||[]).flatMap(e=>{
  if(!e?.id||!e.depois?.existe)return [];
  return validarRegistro(e.colecao,e.depois.valor,e.antes?.existe?e.antes.valor:null,contexto).map(p=>({colecao:e.colecao,id:e.id,...p}));
 });
}
// Só a regra e o campo, sem valores: é o que vai para o diário e o diagnóstico.
export const resumoValidacao=problemas=>[...new Map((problemas||[]).map(p=>[`${p.regra}|${p.campo}`,{regra:p.regra,campo:p.campo}])).values()];
// Recusa da gravação na tela: nada foi guardado nem enviado.
export function erroValidacaoLocal(problemas){
 const mensagens=[...new Set(problemas.map(p=>p.mensagem))];
 return Object.assign(new Error(mensagens.join(' ')),{code:'VALIDACAO_LOCAL',status:422,naoEnviada:true,problemas:problemas.map(p=>({...p}))});
}
