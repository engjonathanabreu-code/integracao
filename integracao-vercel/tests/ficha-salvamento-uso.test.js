import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {secoesAlteradas,textoBarraCadastro,textoCadastroSalvo} from '../src/ficha-salvamento.js';

const fonte=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const ficha=fonte.slice(fonte.indexOf('function PaginaProcesso('),fonte.indexOf('function PaginaNucleo('));

test('USO-C2: a barra diz em quais seções estão as alterações e que um único Salvar grava todas',()=>{
 assert.deepEqual(secoesAlteradas(['requerente.nome','codigo','social.modalidade','requerente.cpf','nucleoId','imovel.area']),['Requerente','Social e modalidade','Imóvel']);
 assert.deepEqual(secoesAlteradas(['ocupantes.0.pessoa.nome','extras.cp_familia','desconhecido']),['Ocupantes','Campos adicionais','Outros dados']);
 assert.equal(textoBarraCadastro(['social.modalidade']),'1 alteração não salva em Social e modalidade. Um único Salvar grava todas as seções.');
 assert.equal(textoBarraCadastro(['requerente.nome','endereco.cep','social.rendaFamiliar']),'3 alterações não salvas em Requerente, Endereço de residência e Social e modalidade. Um único Salvar grava todas as seções.');
 assert.equal(textoBarraCadastro([]),'0 alterações não salvas no cadastro');
 assert.match(ficha,/: textoBarraCadastro\(alterados\)\}<\/span>/,'a barra usa o texto por seção');
});

test('USO-C2: depois de salvar, a confirmação fica visível na ficha até a próxima alteração',()=>{
 assert.equal(textoCadastroSalvo({data:'2026-11-29T17:32:00.000Z'}),'Todas as seções salvas às 14:32. Gravação confirmada.');
 assert.equal(textoCadastroSalvo({data:'2026-11-29T17:32:00.000Z',automatico:true}),'Salvo automaticamente às 14:32. Gravação confirmada.');
 assert.equal(textoCadastroSalvo(null),'');
 const sucesso=ficha.slice(ficha.indexOf('await tentativaCadastro.current.executar();'),ficha.indexOf('} catch (e) {',ficha.indexOf('await tentativaCadastro.current.executar();')));
 assert.match(sucesso,/setSalvoEm\(/,'só a gravação confirmada registra o horário');
 assert.match(ficha,/aba === "cadastro" && !sujo && !tentativaCadastro\.current && salvoEm && <div className="tag tag-ok" role="status"/,'a confirmação some quando há nova alteração ou pedido pendente');
});
