import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {declaracoes,lerSrc} from './helpers/fonte-src.mjs';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const fonteCadastro=readFileSync(new URL('../src/AbaCadastro.jsx',import.meta.url),'utf8');
const trecho=(inicio,fim)=>fonte.slice(fonte.indexOf(inicio),fonte.indexOf(fim));

test('UI-M6: Devolutivas liga e desliga como os outros botões da barra de Metas',()=>{
 const pagina=trecho('function PaginaMetas(','function AbaMetasNucleo(');
 const botao=pagina.match(/<button[^\n]*?<Reply size=\{16\} \/>Devolutivas<\/button>/)[0];
 assert.match(botao,/onClick=\{\(\) => setTela\(tela === "devolutivas" \? "home" : "devolutivas"\)\}/,'segundo toque volta à visão atual, para qualquer perfil');
 for(const [tela,rotulo] of [['os','Ordens de Serviço'],['ativas','Metas Ativas']])
  assert.match(pagina,new RegExp(`setTela\\(tela === "${tela}" \\? "home" : "${tela}"\\)[^\\n]*${rotulo}`),`${rotulo} segue o mesmo padrão`);
});

test('UI-M7: a barra geral de Metas esconde semana, busca, setor e densidade onde eles não têm efeito',async()=>{
 const {controlesBarraMetas}=await import('../src/interface-regras-onda2.js');
 assert.deepEqual(controlesBarraMetas('home'),{semana:true,filtros:true});
 for(const tela of ['ativas','os'])assert.deepEqual(controlesBarraMetas(tela),{semana:false,filtros:true},tela);
 for(const tela of ['planejamento','devolutivas','oficios',undefined])assert.deepEqual(controlesBarraMetas(tela),{semana:false,filtros:false},String(tela));
 const pagina=trecho('function PaginaMetas(','function AbaMetasNucleo(');
 const barra=pagina.slice(pagina.indexOf('const barra = ('),pagina.indexOf('  return (\n'));
 assert.match(pagina,/const controles = controlesBarraMetas\(tela\);\n  const barra = \(/);
 assert.match(barra,/\{controles\.semana && <><button[^\n]*aria-label="Semana anterior"/);
 assert.match(barra,/\{controles\.filtros && <label className="metas-busca-titulo">/);
 assert.match(barra,/\{controles\.filtros && <select className="inp"[^\n]*aria-label="Filtrar por setor"/);
 assert.match(barra,/\{controles\.filtros && <button className="btn btn-sm" onClick=\{\(\) => setCompacto/);
 // Os filtros escondidos não alteram o que o Planejamento futuro mostra: ele lê db.metas direto.
 assert.match(pagina,/tela==='planejamento' && gerencia && <PlanejamentoMetas db=\{db\}/);
 // Botões de troca de visão e de criação continuam sempre à vista.
 for(const r of ['Ordens de Serviço','Devolutivas','Ofícios','Metas Ativas','Nova Meta'])assert.match(barra,new RegExp(`\\n        (\\{gerencia && )?<button[^\\n]*${r}</button>`),r);
});

test('UI-M8: Novo plano só grava ao salvar, e plano salvo pode ser excluído com confirmação',async()=>{
 const {fixture,blank,id}=await import('./fixture.js');
 const {projetar,prepararEdicao,copy}=await import('../src/dados-compartilhados.js');
 const {criarPlanoPlanejamento,excluirPlanoPlanejamento,converterPlanoPlanejamento}=await import('../src/planejamento-metas.js');
 const {confirmacaoExclusaoPlano}=await import('../src/interface-regras-onda2.js');
 const aplicar=(base,ops)=>{const b=copy(base);for(const op of ops){const rows=b[op.table]||=[];const igual=r=>Object.entries(op.key).every(([k,v])=>r[k]===v);if(op.insert)rows.push({...op.key,...op.changes});else{assert.ok(rows.find(igual),op.table);if(op.remove)b[op.table]=rows.filter(r=>!igual(r));else Object.assign(rows.find(igual),op.changes);}}return b;};
 const base=fixture(),state=projetar(base,blank()),ator=state.db.usuarios[0],antes=copy(state.db),d=copy(antes);
 criarPlanoPlanejamento(d,{id:id(700),titulo:'Plano fictício para excluir',semana:'2026-10-12',setor:''},ator);
 const salvo=aplicar(base,prepararEdicao(antes,d,state,ator)),relido=projetar(salvo,blank());
 assert.ok(relido.db.metas.some(m=>m.id===id(700)));
 const meta=relido.db.metas.find(m=>m.id!==id(700));
 assert.throws(()=>excluirPlanoPlanejamento(copy(relido.db),id(700),{...ator,setor:'campo'}),/administração atual de Metas/);
 const semMeta=excluirPlanoPlanejamento(copy(relido.db),meta.id,ator);
 assert.ok(semMeta.metas.some(m=>m.id===meta.id),'meta de verdade nunca é excluída por aqui');
 const depois=excluirPlanoPlanejamento(copy(relido.db),id(700),ator);
 const ops=prepararEdicao(relido.db,depois,relido,ator);
 assert.deepEqual(ops.map(o=>[o.table,!!o.remove]),[['integracao_metas',true]],'só o complemento do plano é removido');
 const final=projetar(aplicar(salvo,ops),blank());
 assert.ok(!final.db.metas.some(m=>m.id===id(700)));
 assert.deepEqual(final.db.metas.find(m=>m.id===meta.id),meta);
 const convertida=converterPlanoPlanejamento(copy(relido.db),id(700),ator);
 assert.equal(excluirPlanoPlanejamento(copy(convertida),id(700),ator).metas.filter(m=>m.id===id(700)).length,1,'plano convertido em meta não é mais excluído como plano');
 assert.deepEqual(confirmacaoExclusaoPlano(' Visita técnica '),{titulo:'Excluir este plano?',texto:'"Visita técnica" sairá do Planejamento futuro. Metas já existentes não são alteradas.',rotuloBotao:'Excluir plano'});
 assert.match(confirmacaoExclusaoPlano('').texto,/^"Plano sem título"/);
 const tela=readFileSync(new URL('../src/PlanejamentoMetas.jsx',import.meta.url),'utf8');
 const novo=tela.slice(tela.indexOf('const novoPlano='),tela.indexOf('const salvarIdeia='));
 assert.doesNotMatch(novo,/mutar/,'abrir a janela de novo plano não grava nada');
 assert.match(novo,/setIdeia\(\{id:crypto\.randomUUID\(\),titulo:'',[^}]*novo:true\}\)/);
 assert.match(tela,/if\(ideia\.novo\)\{[^\n]*mutar\(d=>\{criarPlanoPlanejamento\(d,/,'o plano novo é criado no Salvar plano');
 assert.match(tela,/\{!ideia\.novo&&<button className="btn btn-perigo" onClick=\{\(\)=>setExclusao\(confirmacaoExclusaoPlano\(ideia\.titulo\)\)\}>Excluir plano<\/button>\}/,'a lixeira só abre a pergunta');
 assert.match(tela,/\{exclusao&&ideia&&ModalConfirmar&&<ModalConfirmar \{\.\.\.exclusao\} onConfirmar=\{excluirPlano\}/);
 assert.match(tela,/const excluirPlano=\(\)=>\{[^\n]*mutar\(d=>excluirPlanoPlanejamento\(d,id,usuario\),'Plano de planejamento excluído'/);
 assert.match(fonte,/<PlanejamentoMetas [^\n]*ModalConfirmar=\{ModalConfirmar\}\/>/);
});

test('UI-M9: os rótulos dizem o que acontece: Enviar para aprovação, Título da meta e Cancelar',()=>{
 const detalhe=trecho('function ModalDetalheMeta(','function CartaoMeta(');
 assert.match(detalhe,/podeSolicitarConclusao\(m, usuario\) \? <button className="btn btn-primario" disabled=\{envio\.bloqueada\} onClick=\{concluir\}>Enviar para aprovação<\/button>/);
 assert.match(detalhe,/"Meta: conclusão solicitada", \{detalhe:m\.titulo\}, "Meta enviada para aprovação\."/,'o botão e a mensagem de retorno dizem a mesma coisa');
 assert.match(detalhe,/onClick=\{\(\) => concluir\(true\)\}>Enviar sem revisão<\/button>/);
 assert.doesNotMatch(detalhe,/>Concluir(<| sem revisão)/);
 const cartao=trecho('function CartaoMeta(','function PaginaMetas(');
 assert.match(cartao,/const acao = podeSolicitarConclusao\(m, usuario\) \? "Enviar para aprovação" :/);
 const formulario=trecho('function ModalMetaERP(','function ModalDetalheMeta(');
 assert.match(formulario,/htmlFor="mtt">Título da meta \(obrigatório\)<\/label>/,'vale para criar e para editar');
 assert.doesNotMatch(formulario,/Título da nova meta/);
 assert.match(formulario,/rodape=\{<><button className="btn" disabled=\{salvando\} onClick=\{fechar\}>Cancelar<\/button><button className="btn btn-primario"/);
});

test('UI-M10: texto de apoio (cinza) e etiqueta de pendente (amarelo) passam de 4,5:1 nos fundos claros e escuros',()=>{
 const guia=readFileSync(new URL('../src/ui-guide.css',import.meta.url),'utf8');
 const css=fonte.slice(fonte.indexOf('const CSS'),fonte.indexOf('function Modal('));
 const luz=h=>{const c=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];};
 const contraste=(a,b)=>{const x=luz(a),y=luz(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
 const tokens=bloco=>Object.fromEntries([...bloco.matchAll(/--([a-z0-9-]+):(#[0-9A-Fa-f]{6})\b/g)].map(m=>[m[1],m[2]]));
 const blocos={
  'guia claro':tokens(guia.match(/\.rb\[data-ui-guide\]\{([^}]*)\}/)[1]),
  'guia escuro':tokens(guia.match(/\.rb\.escuro\[data-ui-guide\]\{([^}]*)\}/)[1]),
  'base clara':tokens(css.match(/\n\.rb\{color-scheme:light;([^}]*)\}/)[1]),
  'base escura':tokens(css.match(/\n\.rb\.escuro\{([^}]*)\}/)[1]),
 };
 for(const [nome,t] of Object.entries(blocos)){
  for(const fundo of ['card','bg','soft','hover','pill'])if(t[fundo])assert.ok(contraste(t.muted,t[fundo])>=4.5,`${nome}: --muted ${t.muted} sobre --${fundo} ${t[fundo]} = ${contraste(t.muted,t[fundo]).toFixed(2)}`);
  for(const fundo of ['warning-bg','card'])assert.ok(contraste(t.warning,t[fundo])>=4.5,`${nome}: --warning sobre --${fundo} = ${contraste(t.warning,t[fundo]).toFixed(2)}`);
 }
 // A etiqueta de pendente e o texto de ajuda usam esses dois tokens, sem cor fixa.
 assert.match(guia,/\.rb\[data-ui-guide\] \.tag-pend\{background:var\(--warning-bg\);color:var\(--warning\)\}/);
 assert.match(css,/\.rb \.ajuda\{[^}]*color:var\(--muted\)/);
});

test('UI-M11: aviso de erro fica na tela até ser fechado; aviso de sucesso continua sumindo sozinho',async()=>{
 const {avisoPersistente}=await import('../src/interface-regras-onda2.js');
 const {MENSAGEM_SEGUNDO_PLANO}=await import('../src/confirmacao-mutacoes.js');
 const {resumoAprovacaoEmLote}=await import('../src/metas-uso.js');
 const erros=['Não foi possível abrir o arquivo.','Não foi possível guardar no aparelho. Libere espaço e tente de novo.','Seu usuário não tem permissão para esta ação.',
  'Informe o título do plano.','Escolha uma remessa do município do morador.','Corrija a área antes de salvar.','Falta preencher: CPF, RG.','Precisa de internet para pré-carregar um núcleo.',
  'Foto não encontrada no aparelho.','Deixe pelo menos uma pessoa ativa na Diretoria.','Sem permissão para solicitar conclusão.','Entre novamente para continuar.',
  'O servidor não confirmou a gravação. Seu texto foi mantido.','O servidor retornou uma resposta inválida. Tente novamente.','A sessão mudou. Reabra o registro nesta conta.',
  'Conecte-se à internet para atualizar os dados.','A IA retornou uma análise em formato inválido. O arquivo foi preservado.','Os dados mudaram. Abra novamente a prévia e confira os valores.',
  'Forma de pagamento pendente. Corrija a forma de pagamento do núcleo antes de copiá-la.',resumoAprovacaoEmLote({aprovadas:[1],falhas:[1]})];
 for(const t of erros)assert.equal(avisoPersistente(t),true,t);
 const sucessos=['Cadastro salvo. Gravação confirmada.','Meta criada e atribuída. Gravação confirmada.','Meta enviada para aprovação.','Convite recusado.','Solicitação negada.',
  'Sugestão aplicada. Revise e escolha os responsáveis.','Texto salvo. Ele não muda mais sozinho.','Fotos já baixadas foram apagadas do aparelho.','Evento cancelado.','Relatório copiado.',
  'Distrato guardado neste aparelho e aguardando sincronização. Após confirmar o envio, gere o documento.','Cliente criado no aparelho. Ele entra no sistema quando a equipe cadastrar no escritório.',
  'Agora dá para alterar só para este morador.','Modelo de PRF salvo só para Município Fictício.','Atualizando os registros compartilhados, sem substituir dados locais.','Item ocultado do seu calendário.',
  'Plano de planejamento criado.',MENSAGEM_SEGUNDO_PLANO,resumoAprovacaoEmLote({aprovadas:[1,2]}),'',null,undefined];
 for(const t of sucessos)assert.equal(avisoPersistente(t),false,String(t));
 assert.match(fonte,/useEffect\(\(\) => \{ if \(!toast \|\| avisoPersistente\(toast\)\) return undefined; const t = setTimeout\(\(\) => setToast\(""\), 4500\);/,'só o sucesso tem o tempo de 4,5 s');
 assert.match(fonte,/\{toast && !abrindoMunicipio && \(avisoPersistente\(toast\) \? <div className="toast toast-erro" role="alert"><span>\{toast\}<\/span><button type="button" className="toast-fechar" onClick=\{\(\) => setToast\(""\)\} aria-label="Fechar aviso">/);
 assert.match(fonte,/: <div className="toast" role="alert">\{toast\}<\/div>\)\}/,'o aviso de sucesso fica igual');
 assert.match(fonte,/@media \(max-width:640px\)\{\.rb \.toast-fechar\{min-width:44px;min-height:44px/,'botão de fechar com alvo de toque de 44 px no celular');
});

test('UI-C5: fechar o Novo morador pergunta antes sempre que houver algo digitado, também no primeiro passo',async()=>{
 const {confirmacaoSaidaNovoMorador:saida}=await import('../src/interface-regras-onda2.js');
 assert.equal(saida({passo:1,nome:'',telefone:' ',cpf:''}),null,'janela vazia fecha direto');
 assert.equal(saida(),null);
 const digitado={titulo:'Sair sem cadastrar?',texto:'O morador não será criado e o que foi digitado será perdido.',rotuloBotao:'Sair sem cadastrar'};
 for(const campo of ['nome','telefone','cpf'])assert.deepEqual(saida({passo:1,[campo]:'x'}),digitado,campo);
 assert.deepEqual(saida({passo:2}),digitado,'no segundo passo os dados básicos já existem');
 assert.deepEqual(saida({passo:2,nome:'Fulano',documentosAnalisados:1}),{titulo:'Sair sem cadastrar?',texto:'O morador não será criado e o resultado das análises será perdido.',rotuloBotao:'Sair sem cadastrar'},'mantém o aviso de antes quando há análise');
 const morador=trecho('function ModalMorador(','function ModalVincular(');
 assert.match(morador,/const fechar = \(\) => \{ const saida = confirmacaoSaidaNovoMorador\(\{ passo, nome, telefone, cpf, documentosAnalisados: fila\.filter\(\(i\) => i\.estado === "ok"\)\.length \}\); if \(saida\) setConfirmarSaida\(saida\); else \{ descartarTudo\(\); onFechar\(\); \} \};/);
 const passo1=morador.slice(morador.indexOf('if (passo === 1) {'),morador.indexOf('  return (\n    <Modal titulo={`Documentos de'));
 assert.match(passo1,/<Modal titulo="Novo morador" largura=\{560\} onFechar=\{fechar\}/,'X e Esc passam pela pergunta');
 assert.match(passo1,/<button className="btn" onClick=\{fechar\}>Voltar<\/button>/,'Voltar também');
 assert.match(passo1,/\{confirmarSaida && <ModalConfirmar \{\.\.\.confirmarSaida\} onFechar=\{\(\) => setConfirmarSaida\(null\)\} onConfirmar=\{\(\) => \{ setConfirmarSaida\(null\); descartarTudo\(\); onFechar\(\); \}\} \/>\}\n      <\/>/,'a pergunta existe no primeiro passo');
 assert.equal(morador.split('<ModalConfirmar {...confirmarSaida}').length,3,'e continua no segundo');
});

test('UI-C6: Novo morador explica em texto que o núcleo é escolhido depois, sem lista sempre bloqueada',()=>{
 const morador=trecho('function ModalMorador(','function ModalVincular(');
 const passo1=morador.slice(morador.indexOf('if (passo === 1) {'),morador.indexOf('  return (\n    <Modal titulo={`Documentos de'));
 assert.doesNotMatch(passo1,/id="mnuc"|<select[^>]*disabled/,'nenhuma lista desabilitada no lugar do núcleo');
 assert.match(passo1,/<span className="rot">Núcleo<\/span>\n\s+<p className="ajuda" style=\{\{ margin: 0 \}\}>O morador entra sem núcleo\. O núcleo é escolhido depois, no campo Núcleo da aba Cadastro da ficha\.<\/p>/,'a explicação aparece sem depender do mouse');
 // A ficha tem mesmo esse campo para o vínculo posterior.
 assert.match(fonteCadastro.slice(fonteCadastro.indexOf('function AbaCadastro(')),/<Campo form=\{form\} rot="Núcleo" path="nucleoId"/);
 // O cadastro continua nascendo sem núcleo.
 // COD-C9: sem o estado de núcleo que nunca era preenchido; quem garante o "sem núcleo" é montarMorador.
 assert.match(morador,/montarMorador\(db, municipio\.id, \{ remessaId, nome, telefone, cpf, qtdUnidades \}\)/);
 assert.doesNotMatch(morador,/nucleoId|nucleoPadrao/);
 assert.match(trecho('function montarMorador(','/* ---------------- códigos de cliente'),/np\.nucleoId = "";/);
 const salvar=trecho('const salvarMorador = ','const adicionarUnidade = ');
 assert.doesNotMatch(salvar,/vincular|nucleoDe\(/,'sem o vínculo de núcleo que nunca era alcançado');
});

test('UI-C8: abas da ficha numa linha com rolagem lateral no celular e ícones distintos',async()=>{
 const {posicaoRolagemAba:pos}=await import('../src/interface-regras-onda2.js');
 assert.equal(pos(0,16,358,100,90),null,'aba visível não move a linha');
 assert.equal(pos(0,16,358,320,110),0+(320-16)+110-358+8,'aba cortada à direita entra inteira');
 assert.equal(pos(200,16,358,-40,90),200-56-8,'aba escondida à esquerda volta à vista');
 assert.equal(pos(10,16,358,0,90),0,'nunca rola para antes do início');
 const css=fonte.slice(fonte.indexOf('const CSS'),fonte.indexOf('function Modal('));
 const movel=css.match(/@media \(max-width:640px\)\{\.rb \.abas-destaque\.abas-ficha\{([^}]*)\}\.rb \.abas-destaque\.abas-ficha \.aba\{([^}]*)\}\}/);
 assert.ok(movel,'regra do celular existe');
 assert.match(movel[1],/flex-wrap:nowrap/);assert.match(movel[1],/overflow-x:auto/);assert.match(movel[2],/flex:none/);
 assert.ok(css.indexOf('.rb .abas-destaque{flex-wrap:wrap')<css.indexOf('.rb .abas-destaque.abas-ficha{'),'vem depois da regra geral e a vence');
 const ficha=declaracoes('PaginaProcesso.jsx','PaginaProcesso');
 assert.match(ficha,/<div ref=\{abasFicha\} className="abas abas-destaque abas-ficha" role="tablist" aria-label="Partes da ficha"/);
 assert.match(ficha,/useEffect\(\(\) => \{ const el = abasFicha\.current[^\n]*posicaoRolagemAba\([^\n]*\}, \[aba\]\);/);
 const abas=[...ficha.matchAll(/\["([a-zA-Z]+)", "[^"]+"[^\]]*?, ([A-Z][A-Za-z]+), /g)].map(m=>[m[1],m[2]]);
 assert.equal(abas.length,10,'as 10 abas da ficha');
 const icones=abas.map(a=>a[1]);assert.equal(new Set(icones).size,icones.length,`ícones repetidos: ${icones.join(', ')}`);
 assert.deepEqual(abas.find(a=>a[0]==='atendimentosCRM'),['atendimentosCRM','Headset']);
 assert.match(lerSrc('PaginaProcesso.jsx'),/import \{[^}]*\bHeadset\b[^}]*\} from "lucide-react";/);
});

test('UI-C9: a barra de salvar reserva a área segura inferior do aparelho (iPhone com viewport-fit=cover)',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/viewport-fit=cover/,'a página desenha até a borda, então a área segura precisa ser reservada');
 const css=fonte.slice(fonte.indexOf('const CSS'),fonte.indexOf('function Modal('));
 assert.match(css,/\.rb \.barra-salvar\{position:fixed;[^}]*bottom:0;[^}]*padding-bottom:env\(safe-area-inset-bottom,0px\)\}/);
 assert.match(css,/\.rb div\.contem\{padding-bottom:calc\(110px \+ env\(safe-area-inset-bottom,0px\)\)\}/,'o fim da página não fica escondido sob a barra');
 assert.doesNotMatch(css,/\.barra-salvar>div\{[^}]*safe-area/,'a área segura é reservada uma vez só (sem somar no formulário de campo)');
 // A ficha usa essa barra; a cor do botão Salvar alterações é conferida em ui-c9-botao-barra-salvar.test.js.
 const ficha=declaracoes('PaginaProcesso.jsx','PaginaProcesso');
 assert.match(ficha,/<div className="barra-salvar">/);
});

test('UI-C10: remover outro requerente ou ocupante com dados pergunta antes; item recém-criado e vazio sai direto',async()=>{
 const {pessoaTemDados,confirmacaoRemocaoPessoa}=await import('../src/interface-regras-onda2.js');
 const pessoa=()=>({nome:'',cpf:'',nacionalidade:'Brasileira',tipoPessoa:'fisica',beneficiario:'sim',filhos:[]});
 const modeloReq=()=>({id:'cr-modelo',tipo:'normal',representanteId:'',beneficiario:'sim',unidadeId:'',pessoa:pessoa(),conjuge:pessoa()});
 const vazio={...modeloReq(),id:'cr-1'};
 assert.equal(pessoaTemDados(vazio,modeloReq()),false,'valores de fábrica não contam');
 assert.equal(pessoaTemDados({...vazio,pessoa:{...vazio.pessoa,nome:'  '}},modeloReq()),false,'espaços não contam');
 assert.equal(pessoaTemDados({...vazio,pessoa:{...vazio.pessoa,nome:'Herdeira Fictícia'}},modeloReq()),true);
 assert.equal(pessoaTemDados({...vazio,conjuge:{...vazio.conjuge,cpf:'529.982.247-25'}},modeloReq()),true,'dado do cônjuge conta');
 assert.equal(pessoaTemDados({...vazio,tipo:'menor'},modeloReq()),true,'escolha feita na lista conta');
 assert.equal(pessoaTemDados({...vazio,pessoa:{...vazio.pessoa,filhos:['x']}},modeloReq()),true);
 assert.equal(pessoaTemDados({id:'oc-antigo',pessoa:{nome:'Ocupante Antigo'}},{id:'oc',parentesco:'',vinculo:'principal',pessoa:pessoa()}),true,'cadastro antigo sem todos os campos');
 assert.equal(pessoaTemDados({id:'oc-antigo',parentesco:'',pessoa:{}},{id:'oc',parentesco:'',vinculo:'principal',pessoa:pessoa()}),false);
 assert.deepEqual(confirmacaoRemocaoPessoa('Requerente','Herdeira Fictícia'),{titulo:'Remover este requerente?',texto:'"Herdeira Fictícia" e todos os dados preenchidos dele sairão da ficha. A remoção só vale depois de salvar a ficha.',rotuloBotao:'Remover requerente'});
 assert.deepEqual(confirmacaoRemocaoPessoa('Ocupante',''),{titulo:'Remover este ocupante?',texto:'O ocupante e todos os dados preenchidos dele sairão da ficha. A remoção só vale depois de salvar a ficha.',rotuloBotao:'Remover ocupante'});
 const lista=fonteCadastro.slice(fonteCadastro.indexOf('function ListaPessoas('),fonteCadastro.indexOf('function AbaCadastro('));
 assert.match(lista,/const remover = \(item\) => \{ const tirar = \(\) => setLista\(lista\.filter\(\(y\) => y\.id !== item\.id\)\); if \(pessoaTemDados\(item, novo\.criar\(\)\)\) setRemocao\(\{ \.\.\.confirmacaoRemocaoPessoa\(titulo, item\.pessoa\?\.nome\), onConfirmar: \(\) => \{ setRemocao\(null\); tirar\(\); \} \}\); else tirar\(\); \};/);
 assert.match(lista,/aria-label=\{`Remover \$\{x\.nome \|\| titulo\}`\} onClick=\{\(\) => remover\(item\)\}/,'a lixeira passa pela regra');
 assert.equal(lista.split('setLista(lista.filter(').length,2,'um único caminho remove a pessoa');
 assert.match(lista,/\{remocao && <ModalConfirmar \{\.\.\.remocao\} onFechar=\{\(\) => setRemocao\(null\)\} \/>\}/);
 // As duas listas da ficha usam o componente.
 const cadastro=fonteCadastro.slice(fonteCadastro.indexOf('function AbaCadastro('));
 assert.match(cadastro,/<ListaPessoas form=\{form\} chave="corequerentes"[^\n]*titulo="Requerente"/);
 assert.match(cadastro,/<ListaPessoas form=\{form\} chave="ocupantes"[^\n]*titulo="Ocupante"/);
});
