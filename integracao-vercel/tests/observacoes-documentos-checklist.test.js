import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { criarBancoObservacoes, idObservacoes as id, loginObservacoes as login, PERFIS_OBSERVACOES as u, rpcObservacoes as rpc } from './helpers/observacoes-db.mjs';
const ler = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const conteudo = () => ({ version: 1, blocks: [
  { id:'texto', type:'paragraph', runs:[{ text:'Observação da equipe', italic:true }] },
  { id:'identidade', type:'check', checked:false, runs:[{ text:'Conferir documento' }] },
  { id:'endereco', type:'check', checked:false, runs:[{ text:'Conferir endereço' }] },
] });
const proposta = (n) => ({ id:id(n), versao:0, conteudo:conteudo() });
const marcar = async (db, processo, n, versao, item, valor) =>
  (await db.query('select public.integracao_documentos_observacoes_marcar($1,$2,$3,$4,$5) resultado',
    [processo,id(n),versao,item,valor])).rows[0].resultado;
const estado = async (db, processo, n) => (await rpc(db,'listar',processo)).itens.find(x=>x.id===id(n));
const negado = e => e.code==='42501';
const conflito = e => e.code==='40001';

test('checklist: colaborador pode marcar somente um item, sem assumir autoria ou contornar escopo', async t => {
  const db=await criarBancoObservacoes();
  try {
    await login(db,u.projeto);
    for (const [pro,n] of [['privado',301],['compartilhado',302],['compartilhado',303]]) await rpc(db,'salvar',pro,proposta(n));
    await rpc(db,'excluir','compartilhado',{id:id(303),versao:1});
    await db.exec('reset role');
    const registrosAntes=(await db.query('select id,conteudo,versao from integracao_documentos_observacoes order by id')).rows;
    await db.exec(ler('../supabase/migrations/20261206220635_documentos_observacoes_marcar_checklist.sql'));
    assert.deepEqual((await db.query('select id,conteudo,versao from integracao_documentos_observacoes order by id')).rows,registrosAntes);

    await t.test('colega com escrita marca e desmarca; autor e texto são preservados, recibo reflete o item',async()=>{
      await login(db,u.comercial);
      const ok=await marcar(db,'compartilhado',302,1,'identidade',true);
      const esperado=conteudo();esperado.blocks[1].checked=true;
      assert.deepEqual(ok.conteudo,esperado);
      assert.equal(ok.autor_id,u.projeto);assert.equal(ok.ultimo_editor_id,u.comercial);assert.equal(ok.versao,2);
      assert.deepEqual(await marcar(db,'compartilhado',302,1,'identidade',true),ok,'retry após resposta perdida não escreve duas vezes');
      await assert.rejects(marcar(db,'compartilhado',302,1,'endereco',true),conflito,'versão antiga não sobrescreve');
      await assert.rejects(marcar(db,'compartilhado',302,2,'texto',true),e=>e.code==='22023','parágrafo não é checklist');
      const desfeito=await marcar(db,'compartilhado',302,2,'identidade',false);
      assert.equal(desfeito.versao,3);assert.deepEqual(desfeito.conteudo,conteudo());
      await login(db,u.projeto);
      assert.deepEqual((await estado(db,'compartilhado',302)).conteudo,conteudo());
      await db.exec('reset role');
      const hist=(await db.query('select versao,autor_id from integracao_documentos_observacoes_privado.historico where observacao_id=$1 order by versao',[id(302)])).rows;
      assert.deepEqual(hist,[{versao:1,autor_id:u.projeto},{versao:2,autor_id:u.comercial},{versao:3,autor_id:u.comercial}]);
    });
    await t.test('consulta, perfil inativo, anônimo, fora de escopo e observação excluída continuam bloqueados',async()=>{
      for(const perfil of [u.consulta,u.inativo,null]){
        await login(db,perfil,perfil?'authenticated':'anon');
        await assert.rejects(marcar(db,'compartilhado',302,3,'identidade',true),negado);
      }
      await login(db,u.comercial);
      for(const [pro,n,v] of [['privado',301,1],['arquivado',302,3],['inativo',302,3],['compartilhado',303,2],['compartilhado',301,1]])
        await assert.rejects(marcar(db,pro,n,v,'identidade',true),negado);
      await db.exec('reset role');
      await db.query('insert into integracao_atribuicoes_privado.contratos(usuario_id,revisao_perfil,regras) select id,md5(row(id,tipo,setor,ativo,updated_at)::text),$2 from profiles where id=$1',[u.outro,JSON.stringify({clientes:{editar:false}})]);
      await login(db,u.outro);
      await assert.rejects(marcar(db,'compartilhado',302,3,'identidade',true),negado);
    });
    await t.test('texto, outros campos, ordem e múltiplos itens não podem mudar no REST; RPC antigo preserva dono',async()=>{
      await login(db,u.comercial);
      for(const alterar of [
        c=>{c.blocks[0].runs[0].text='Alteração indevida';},c=>{c.blocks[1].runs[0].bold=true;},
        c=>{c.blocks[2].checked=true;},c=>{c.blocks.reverse();},
      ]){
        const c=conteudo();c.blocks[1].checked=true;alterar(c);
        await assert.rejects(db.query('update integracao_documentos_observacoes set conteudo=$1,versao=4 where id=$2',[JSON.stringify(c),id(302)]),negado);
      }
      await assert.rejects(db.query('update integracao_documentos_observacoes set excluido_em=now(),versao=4 where id=$1',[id(302)]),negado);
      await assert.rejects(rpc(db,'excluir','compartilhado',{id:id(302),versao:3}),negado);
      await assert.rejects(rpc(db,'salvar','compartilhado',{id:id(302),versao:3,conteudo:conteudo()}),negado);
      assert.deepEqual((await estado(db,'compartilhado',302)).conteudo,conteudo());
    });
    await t.test('rollback volta para a regra de autoria sem apagar histórico',async()=>{
      await db.exec('reset role');
      await db.exec(ler('../supabase/operacoes/documentos-observacoes-checklist-20261206-reversao.sql'));
      await login(db,u.comercial);
      await assert.rejects(marcar(db,'compartilhado',302,3,'identidade',true),negado);
      const c=conteudo();c.blocks[1].checked=true;
      assert.equal((await db.query('update integracao_documentos_observacoes set conteudo=$1,versao=4 where id=$2 returning id',[JSON.stringify(c),id(302)])).rows.length,0);
      await login(db,u.projeto);
      assert.equal((await rpc(db,'salvar','compartilhado',{id:id(302),versao:3,conteudo:c})).versao,4,'frontend anterior continua funcionando para o autor');
      await db.exec('reset role');
      assert.equal((await db.query('select count(*)::int n from integracao_documentos_observacoes_privado.historico where observacao_id=$1',[id(302)])).rows[0].n,4);
    });
  }finally{await db.close();}
});
