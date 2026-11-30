-- APLICADA em 30/11/2026 com autorização do dono (versão registrada 20261130132643).
-- BD-C5 (pente fino, onda 4): termos municipais deixam de usar a qualificação Completa
-- GERADA gravada e passam a exigir {{qualificacao}} sempre que o marcador está no modelo.
--
-- APLICADO em 30/11/2026. APLICAR ANTES de 20261201190300_qualificacao_gerada_limpeza.sql
-- (a limpeza recusa rodar enquanto preparar_termo não tiver esta versão).
--
-- Por quê: desde a onda 4 o app não grava mais os textos Simples/Completa gerados
-- (origem "gerada"); eles são recalculados na tela. preparar_termo montava {{qualificacao}}
-- como compromisso, senão Completa gravada, senão ''. Sem a Completa gravada (ficha salva
-- de novo ou limpeza), o termo sairia com a qualificação vazia quando o marcador não é
-- obrigatório no modelo, ou passaria a ser recusado quando é.
--
-- O que muda (decisão do dono de 30/11/2026: só o texto editado à mão é gravado):
--  1. preparar_termo: {{qualificacao}} = qualificação de compromisso; senão textos.compromisso;
--     senão Completa só quando origem.completa não é "gerada" (editada à mão ou trazida do
--     Integrado); senão ''. A Completa gerada gravada por versões anteriores é ignorada,
--     com ou sem limpeza, para o resultado não depender de a ficha ter sido salva de novo.
--  2. preencher_termo: se o texto do modelo tem {{qualificacao}}, ela é obrigatória mesmo que
--     o modelo não a marque; vazia, a prévia mostra a falta e a emissão é recusada com
--     "Falta preencher o campo obrigatório: qualificacao". Nunca sai um termo sem ela.
--  A tela (preencherTermoMunicipal) aplica a mesma regra à prévia.
-- O que NÃO muda: modelos, emissões já feitas (imutáveis), as demais chaves, permissões e RLS.
-- Efeito para o usuário: ficha sem qualificação de compromisso e sem Completa editada precisa
-- de uma das duas (aba Qualificação, Editar) antes de emitir termo com {{qualificacao}}.
-- Em 30/11/2026: 0 modelos de termo municipal e 0 emissões.
--
-- Rodar no editor SQL (papel postgres). Idempotente. Reversão:
-- termos_qualificacao_editada-reversao.sql (mesma pasta).

begin;

create or replace function integracao_documentos_privado.preparar_termo(processo_id text,unidade_id text,modelo_versao uuid) returns jsonb language plpgsql stable set search_path='' as $$
declare p jsonb;n jsonb;m public.fin_receb_municipios;modelo public.integracao_termos_modelos;un jsonb;indice bigint;total integer;casal boolean;dados jsonb;qualificacao text;endereco text;
begin
 if not integracao_documentos_privado.emitir_termos() then raise exception 'Sem permissão para gerar termos' using errcode='42501';end if;
 p:=integracao_documentos_privado.morador(processo_id);
 if coalesce(p->>'situacao','Ativo')<>'Ativo' or p#>'{extras,arquivamento,ativo}'='true'::jsonb then raise exception 'O cadastro precisa estar ativo para emitir novos termos';end if;
 if nullif(p->>'nucleoId','') is null then raise exception 'Vincule o morador a um núcleo e salve sua unidade antes de emitir o termo';end if;
 n:=integracao_documentos_privado.nucleo(p->>'nucleoId');
 if n->>'municipioId' is distinct from p->>'municipioId' then raise exception 'O núcleo e o morador pertencem a municípios diferentes' using errcode='PT409';end if;
 select * into m from public.fin_receb_municipios where id::text=p->>'municipioId';
 if not found then raise exception 'Município não encontrado ou sem acesso' using errcode='42501';end if;
 select * into modelo from public.integracao_termos_modelos where id=modelo_versao and municipio_id=m.id;
 if not found then raise exception 'Modelo não encontrado para este município' using errcode='42501';end if;
 if jsonb_typeof(p->'unidades') is distinct from 'array' then raise exception 'Cadastre e salve a unidade antes de emitir o termo';end if;
 select value,ordinality into un,indice from jsonb_array_elements(p->'unidades') with ordinality where value->>'id'=unidade_id;
 if not found or (select count(*) from jsonb_array_elements(p->'unidades') u where u->>'id'=unidade_id)<>1 then raise exception 'Unidade não encontrada neste cadastro' using errcode='42501';end if;
 total:=jsonb_array_length(p->'unidades');
 casal:=p#>>'{requerente,tipoPessoa}' is distinct from 'juridica' and p#>>'{requerente,estadoCivil}' in ('Casado(a)','União estável') and p#>>'{conjuge,beneficiario}' is distinct from 'nao';
 -- BD-C5: a Completa gerada pelo sistema não é mais gravada (a tela recalcula); só vale a editada/migrada.
 qualificacao:=coalesce(nullif(p#>>'{qualificacaoRequerente,quali_compromisso}',''),nullif(p#>>'{qualificacao,textos,compromisso}',''),case when p#>>'{qualificacao,origem,completa}' is distinct from 'gerada' then nullif(p#>>'{qualificacao,textos,completa}','') end,'');
 -- Um texto manual desatualizado deve ser revisto conscientemente no cadastro.
 if p#>'{qualificacao,desatualizada}'='true'::jsonb and nullif(p#>>'{qualificacaoRequerente,quali_compromisso}','') is null then qualificacao:='';end if;
 endereco:=concat_ws(', ',nullif(p#>>'{endereco,logradouro}',''),case when nullif(p#>>'{endereco,numero}','') is not null then 'nº '||(p#>>'{endereco,numero}') end,nullif(p#>>'{endereco,complemento}',''),nullif(p#>>'{endereco,bairro}',''),nullif(concat_ws('/',nullif(p#>>'{endereco,municipio}',''),nullif(p#>>'{endereco,uf}','')),''),case when nullif(p#>>'{endereco,cep}','') is not null then 'CEP '||(p#>>'{endereco,cep}') end);
 dados:=jsonb_build_object('requerente.nome',p#>>'{requerente,nome}','requerente.documento',case when p#>>'{requerente,tipoPessoa}'='juridica' then p#>>'{requerente,cnpj}' else p#>>'{requerente,cpf}' end,'requerente.rg',p#>>'{requerente,rg}','requerente.estadoCivil',p#>>'{requerente,estadoCivil}','requerente.profissao',p#>>'{requerente,profissao}','requerente.nacionalidade',p#>>'{requerente,nacionalidade}','conjuge.nome',case when casal then p#>>'{conjuge,nome}' else '' end,'conjuge.documento',case when casal then p#>>'{conjuge,cpf}' else '' end,'qualificacao',qualificacao,'codigo',p->>'codigo','unidade.codigo',coalesce(p->>'codigo','')||case when total>1 then chr(64+indice::integer) else '' end,'unidade.area',un->>'area','unidade.loteQuadra',un->>'loteQuadra','nucleo.nome',coalesce(nullif(n->>'nome',''),n->>'codigo'),'nucleo.codigo',n->>'codigo','municipio.nome',m.nome,'municipio.uf',m.uf,'modalidade',p#>>'{social,modalidade}','endereco',endereco,'data',to_char(clock_timestamp() at time zone 'America/Sao_Paulo','DD/MM/YYYY'),'observacao',p#>>'{compromisso,observacao}');
 return jsonb_build_object('modelo',integracao_documentos_privado.modelo_json(modelo),'dados',dados,'processoId',p->>'id','unidadeId',unidade_id,'municipioId',m.id,'nucleoId',n->>'id');
end $$;

create or replace function integracao_documentos_privado.preencher_termo(corpo text,dados jsonb,obrigatorios text[]) returns text language plpgsql immutable set search_path='' as $$
declare resultado text:='';restante text:=corpo;marca text[];chave text;pos integer;valor text;
begin
 -- BD-C5: {{qualificacao}} presente no texto é sempre obrigatória (nunca sai vazia).
 if corpo ~ '\{\{\s*qualificacao\s*\}\}' and not 'qualificacao'=any(coalesce(obrigatorios,'{}')) then obrigatorios:=coalesce(obrigatorios,'{}')||'qualificacao'::text;end if;
 foreach chave in array obrigatorios loop
  valor:=dados->>chave;
  if nullif(btrim(valor),'') is null or (chave='qualificacao' and valor ~ '\[[^\]]+\]|_{4,}') then raise exception 'Falta preencher o campo obrigatório: %. Complete o cadastro e gere nova prévia.',chave;end if;
 end loop;
 for marca in select regexp_matches(corpo,'(\{\{\s*([^{}]+?)\s*\}\})','g') loop
  chave:=regexp_replace(marca[2],'^\s+|\s+$','','g');pos:=strpos(restante,marca[1]);
  resultado:=resultado||substr(restante,1,pos-1)||coalesce(dados->>chave,'');restante:=substr(restante,pos+char_length(marca[1]));
 end loop;
 resultado:=resultado||restante;
 if char_length(resultado)>1000000 then raise exception 'O documento excede o tamanho permitido';end if;
 return resultado;
end $$;

commit;
