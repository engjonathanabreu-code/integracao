-- D9 / PEND-27: revisão, SOMENTE LEITURA, antes da D9 (aplicada: supabase/migrations/20261203181912_fotos_campo_ligar_fichas_d9.sql). Só contagens.
--
-- Critério de ligação ("uma_ficha"): a foto (integracao_arquivos, colecao 'arquivos', registro_id
-- 'integracao-foto-v4-*', referência nula) é citada pela chave em dados.campo.fotos[].chave de
-- exatamente UMA ficha (integracao_moradores, colecao 'processos'), essa ficha tem referência
-- (referencia_tabela e referencia_id preenchidos) e o registro referenciado existe.
-- A foto recebe a mesma referência da ficha (é o que o INSERT faria se a ficha já citasse a foto).
-- Tudo o que não cumpre fica de fora e aparece aqui por motivo:
--   sem_citacao       nenhuma ficha cita a chave;
--   varias_fichas     mais de uma ficha (ou referência) cita a mesma chave;
--   ficha_sem_ref     a única ficha que cita não tem referência (ficha sem vínculo);
--   registro_ausente  a ficha aponta para um registro que não existe mais.
--
-- Leitura de 03/12/2026 (projeto ycdsyilyvaxslkwbkxyo):
--   290 fotos no total; 32 já com referência (todas batem com a ficha que as cita);
--   258 sem referência, todas "uma_ficha", referência fin_receb_clientes, 128 fichas, 2 autores;
--   nenhuma ambígua (0 em sem_citacao, varias_fichas, ficha_sem_ref e registro_ausente);
--   enviadas entre 19/11 e 23/11.
with fotos as (
 select a.registro_id, a.criado_por
 from public.integracao_arquivos a
 where a.colecao='arquivos' and a.registro_id like 'integracao-foto-v4-%'
   and a.referencia_tabela is null and a.referencia_id is null
), citacoes as (
 select f->>'chave' chave, m.registro_id ficha, m.referencia_tabela rt, m.referencia_id rid
 from public.integracao_moradores m,
  lateral jsonb_array_elements(case when jsonb_typeof(m.dados->'campo'->'fotos')='array' then m.dados->'campo'->'fotos' else '[]'::jsonb end) f
 where m.colecao='processos' and f->>'chave' like 'integracao-foto-v4-%'
), por_foto as (
 select f.registro_id, f.criado_por,
  count(distinct c.ficha) fichas, count(distinct (c.rt, c.rid)) refs,
  min(c.rt) rt, (array_agg(c.rid))[1] rid, bool_or(c.rid is null or c.rt is null) ref_nula
 from fotos f left join citacoes c on c.chave=f.registro_id
 group by 1,2
), classificadas as (
 select p.*, case
   when fichas=0 then 'sem_citacao'
   when fichas>1 or refs>1 then 'varias_fichas'
   when ref_nula then 'ficha_sem_ref'
   when rt='fin_receb_clientes' and not exists(select 1 from public.fin_receb_clientes x where x.id=p.rid) then 'registro_ausente'
   when rt='processos_kanban' and not exists(select 1 from public.processos_kanban x where x.id=p.rid) then 'registro_ausente'
   when rt not in ('fin_receb_clientes','processos_kanban') then 'registro_ausente'
   else 'uma_ficha' end criterio
 from por_foto p
)
select criterio, coalesce(rt,'-') referencia_tabela, count(*) fotos,
 count(distinct rid) filter (where criterio='uma_ficha') fichas_destino,
 count(distinct criado_por) autores
from classificadas group by 1,2 order by 1,2;
