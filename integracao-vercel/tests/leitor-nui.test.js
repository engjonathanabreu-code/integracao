import test from 'node:test';
import assert from 'node:assert/strict';
import {sugestoesDaLeitura,incluirSugestoesNUI} from '../src/leitor-nui.js';
import {configMemoriaisNucleo} from '../memoriais/integracaoMemoriais.js';
const d={matricula:{numero:'123'},imovel:{area_registral:2,unidade_area:'ha'},proprietario:{nome:'Teste'},historico_registro:[{ato:'R.1',tipo:'Usucapião',para:'Teste',data:'01/02/2020',descricao:'Ato explícito'},{ato:'AV.2',tipo:'Penhora',descricao:'Sem transmissão'}]};
test('extração propõe somente atos pertinentes e não atribui área total à área usucapida',()=>{assert.equal(sugestoesDaLeitura(d,'matriculas')[0].area,'20000');assert.equal(sugestoesDaLeitura(d,'dominial').length,1);const [u]=sugestoesDaLeitura(d,'usucapiao');assert.equal(u.area,undefined);assert.equal(u.unidadeId,undefined);assert.equal(u.data,'2020-02-01');assert.equal(sugestoesDaLeitura({...d,imovel:{area_registral:2}},'matriculas')[0].area,'');});
test('confirmação preserva registros e impede repetição de arquivo na mesma seção',()=>{const draft={matriculas:[{id:'a',numero:'Existente'}]},r={hash:'abc',arquivo:'teste.pdf'};const saida=incluirSugestoesNUI(draft,r,'matriculas',[{numero:'123'}],{id:'u',nome:'Técnico'});assert.deepEqual(saida.matriculas[0],draft.matriculas[0]);assert.equal(draft.matriculas.length,1);assert.equal(saida.leiturasMatriculas[0].confirmadoPorId,'u');assert.throws(()=>incluirSugestoesNUI(saida,r,'matriculas',[{}],{id:'u'}),/já foi confirmado/);});
test('memorial usa o fuso do GeoJSON em vez do meridiano global',()=>{assert.equal(configMemoriaisNucleo({levantamentoGeoJSON:{epsg:31983}},{meridiano:'51° O'}).meridiano,'45° O');});
import {problemaDataMatricula,problemaCpfCnpj,problemasRegistroNUI} from '../src/leitor-nui.js';
// CPF e CNPJ fictícios, só para teste.
test('IA-C8: data impossível ou futura lida na matrícula não entra e fica avisada',()=>{
 for(const ok of ['2020-02-29','1889-05-10','2026-11-29'])assert.equal(problemaDataMatricula(ok,'2026-11-29'),'',ok);
 for(const r of ['2020-02-31','2021-02-29','2020-13-01','2020-04-31'])assert.match(problemaDataMatricula(r,'2026-11-29'),/não existe no calendário/,r);
 assert.equal(problemaDataMatricula('2027-01-01','2026-11-29'),'Data no futuro.');
 const leitura={matricula:{numero:'9'},historico_registro:[{ato:'R.1',tipo:'Compra e venda',de:'A',para:'B',data:'31/02/2020'},{ato:'R.2',tipo:'Usucapião',para:'C',data:'30/02/2019'},{ato:'R.3',tipo:'Compra e venda',de:'B',para:'D',data:'15/03/2021'}]};
 const [ruim,,bom]=sugestoesDaLeitura(leitura,'dominial');
 assert.equal(ruim.data,'');assert.match(ruim.observacoes,/Data no documento: 31\/02\/2020/);assert.match(ruim._avisos[0],/Data do ato lida como "31\/02\/2020": Data impossível/);
 assert.equal(bom.data,'2021-03-15');assert.equal(bom._avisos,undefined);
 const [u]=sugestoesDaLeitura(leitura,'usucapiao');assert.equal(u.data,'');assert.match(u.documento,/Data no documento: 30\/02\/2019/);assert.equal(u._avisos.length,1);
});
test('IA-C8: CPF/CNPJ do proprietário é conferido e registro inválido não é confirmado',()=>{
 assert.equal(problemaCpfCnpj('529.982.247-25'),'');assert.equal(problemaCpfCnpj('11.222.333/0001-81'),'');assert.equal(problemaCpfCnpj(''),'');
 assert.match(problemaCpfCnpj('529.982.247-26'),/CPF inválido/);assert.match(problemaCpfCnpj('11.222.333/0001-82'),/CNPJ inválido/);assert.match(problemaCpfCnpj('123'),/11 ou 14 dígitos/);
 const [m]=sugestoesDaLeitura({matricula:{numero:'1'},proprietario:{nome:'Prop Fictício',cpf:'529.982.247-26'}},'matriculas');
 assert.deepEqual(problemasRegistroNUI(m),['Proprietário Prop Fictício: CPF inválido: os dígitos verificadores não conferem.']);
 assert.match(problemasRegistroNUI({data:'2020-02-30'})[0],/^Data: Data impossível/);
 assert.match(problemasRegistroNUI({dataCertidao:'2099-01-01'})[0],/^Data da certidão: Data no futuro/);
 assert.deepEqual(problemasRegistroNUI({cpfCnpj:'',data:''}),[]);
 const r={hash:'h',arquivo:'m.pdf'},u={id:'u',nome:'Técnico'};
 assert.throws(()=>incluirSugestoesNUI({},r,'matriculas',[m],u),/CPF\/CNPJ ou data inválidos/);
 const corrigido={...m,proprietarios:[{...m.proprietarios[0],cpfCnpj:'529.982.247-25'}]};
 const saida=incluirSugestoesNUI({},r,'matriculas',[corrigido],u);assert.equal(saida.matriculas[0].proprietarios[0].cpfCnpj,'529.982.247-25');
 // Avisos da leitura nunca são gravados.
 const [d]=sugestoesDaLeitura({matricula:{numero:'9'},historico_registro:[{ato:'R.1',de:'A',para:'B',data:'31/02/2020'}]},'dominial');
 assert.equal('_avisos' in incluirSugestoesNUI({},r,'dominial',[d],u).proprietariosCadeiaDominial[0],false);
});
import {comSugestaoOriginal,camposAlteradosNUI} from '../src/leitor-nui.js';
test('IA-C9: a confirmação guarda a sugestão original da IA e os campos que o técnico alterou',()=>{
 const leitura={matricula:{numero:'77'},historico_registro:[{ato:'R.1',tipo:'Compra e venda',de:'A Fictício',para:'B Fictício',data:'31/02/2020'},{ato:'R.2',tipo:'Compra e venda',de:'B Fictício',para:'C Fictício',data:'15/03/2021'}]};
 const [s1,s2]=comSugestaoOriginal(sugestoesDaLeitura(leitura,'dominial'));
 assert.equal(s1._sugestaoIA.nome,'B Fictício');assert.equal('_avisos' in s1._sugestaoIA,false);assert.equal(s1._avisos.length,1);
 // O técnico corrige o nome e a data do primeiro; o segundo vai como a IA sugeriu.
 const editado={...s1,nome:'B Fictício da Silva',data:'2020-02-28'};
 assert.deepEqual(camposAlteradosNUI(s1._sugestaoIA,editado),['data','nome']);
 assert.deepEqual(camposAlteradosNUI({nome:'x',area:''},{nome:'x'}),[]);
 const saida=incluirSugestoesNUI({},{hash:'h77',arquivo:'m.pdf',modelo:'leitor'},'dominial',[editado,s2],{id:'u',nome:'Técnico'},'2026-11-30T10:00:00.000Z');
 const [r1,r2]=saida.proprietariosCadeiaDominial;
 assert.equal(r1.nome,'B Fictício da Silva');assert.equal('_sugestaoIA' in r1,false);assert.equal('_avisos' in r1,false);
 const [revisao]=saida.leiturasMatriculas;
 assert.equal(revisao.confirmadoPor,'Técnico');
 assert.deepEqual(revisao.sugestoes.map(s=>[s.registroId,s.sugerido.nome,s.alterados]),[[r1.id,'B Fictício',['data','nome']],[r2.id,'C Fictício',[]]]);
 // Registros sem sugestão guardada (fluxo antigo) continuam sendo confirmados como antes.
 assert.equal('sugestoes' in incluirSugestoesNUI({},{hash:'h78',arquivo:'n.pdf'},'matriculas',[{numero:'9'}],{id:'u',nome:'Técnico'}).leiturasMatriculas[0],false);
});
