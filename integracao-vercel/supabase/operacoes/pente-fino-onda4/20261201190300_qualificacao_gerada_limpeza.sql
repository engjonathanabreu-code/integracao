-- BD-C5 (pente fino, onda 4): limpeza dos textos de qualificação GERADOS já gravados.
--
-- PREPARADO, NÃO APLICADO. Opcional: o app desta onda já ignora o texto gerado gravado
-- (recalcula na tela) e deixa de gravá-lo a cada salvamento da ficha; esta limpeza só
-- tira de uma vez as cópias antigas que ficaram nas fichas não salvas de novo.
--
-- Decisão do dono (30/11/2026): gravar só os textos de qualificação editados à mão;
-- os gerados passam a ser recalculados na tela. Não apagar dados antigos sem decisão:
-- por isso este arquivo fica separado e só roda quando o dono decidir.
--
-- O que muda: em integracao_moradores (coleção processos), para os modos "simples" e
-- "completa" com origem "gerada", remove dados.qualificacao.textos.<modo> e
-- dados.qualificacao.faltas.<modo>. A marca origem.<modo> = "gerada" fica.
-- O que NÃO muda: textos editados à mão (origem "editada"), trazidos do Integrado
-- ("migrada"), os demais modos (básica, memorial, CRF, compromisso, topografia),
-- qualificacaoRequerente e qualquer outro campo da ficha.
-- Em 30/11/2026: 1.061 fichas, cerca de 600 kB de texto (simples 155 kB, completa
-- 443 kB). O volume grande da qualificação (cerca de 14 MB) são os textos trazidos do
-- Integrado, que ficam.
--
-- ANTES DE RODAR:
--  1. Publicar o app desta onda (senão a versão antiga volta a gravar o texto gerado a
--     cada salvamento, sem prejuízo, mas a limpeza perde o efeito).
--  2. Rodar num horário de pouco uso: cada ficha alterada muda dados e sobe a revisão
--     de clientes; um aparelho com edição pendente daquela ficha recebe o aviso de
--     conflito e escolhe o valor, como em qualquer alteração simultânea.
--  3. Aplicar antes 20261201190250_termos_qualificacao_editada.sql: os termos municipais
--     (servidor, preparar_termo) usavam como último recurso a Completa gerada gravada.
--     Com aquele arquivo, a ficha sem compromisso precisa de Completa editada à mão (ou
--     de qualificação de compromisso) para preencher {{qualificacao}}, que passa a ser
--     sempre obrigatória. Este arquivo recusa rodar se preparar_termo ainda for o antigo.
--
-- Rodar no editor SQL (papel postgres). Tudo numa transação: se um gatilho recusar
-- alguma ficha, nada é alterado. Idempotente (a segunda execução não encontra nada).
-- Reversão: qualificacao_gerada_limpeza-reversao.sql (mesma pasta).

begin;

do $$
declare f regprocedure := to_regprocedure('integracao_documentos_privado.preparar_termo(text,text,uuid)');
begin
  if f is not null and pg_get_functiondef(f) not like '%{qualificacao,origem,completa}%' then
    raise exception 'Aplique antes 20261201190250_termos_qualificacao_editada.sql: os termos municipais ainda usam a qualificação gerada gravada. Nada foi alterado.';
  end if;
end $$;

with alvo as (
  select e.colecao, e.registro_id, e.dados->'qualificacao' as q
    from public.integracao_moradores e
   where e.colecao = 'processos'
     and jsonb_typeof(e.dados->'qualificacao') = 'object'
     and ((e.dados#>>'{qualificacao,origem,simples}' = 'gerada'
           and (coalesce(e.dados#>'{qualificacao,textos}', '{}') ? 'simples' or coalesce(e.dados#>'{qualificacao,faltas}', '{}') ? 'simples'))
       or (e.dados#>>'{qualificacao,origem,completa}' = 'gerada'
           and (coalesce(e.dados#>'{qualificacao,textos}', '{}') ? 'completa' or coalesce(e.dados#>'{qualificacao,faltas}', '{}') ? 'completa')))
), limpo as (
  select a.colecao, a.registro_id,
         case when a.q#>>'{origem,completa}' = 'gerada' then s.q #- '{textos,completa}' #- '{faltas,completa}' else s.q end as q
    from alvo a
   cross join lateral (
     select case when a.q#>>'{origem,simples}' = 'gerada' then a.q #- '{textos,simples}' #- '{faltas,simples}' else a.q end as q
   ) s
)
update public.integracao_moradores e
   set dados = jsonb_set(e.dados, '{qualificacao}', l.q)
  from limpo l
 where e.colecao = l.colecao and e.registro_id = l.registro_id;

commit;
