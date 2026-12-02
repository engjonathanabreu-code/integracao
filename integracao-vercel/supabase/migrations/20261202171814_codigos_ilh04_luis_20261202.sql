-- APLICADA em 02/12/2026 no Supabase de produção (versão 20261202171814), com autorização do dono.
-- Pedido do dono em 02/12/2026: os 3 cadastros criados para as fichas do Luis Muller recebem os códigos das pastas do Documental.
do $$
declare n int;
begin
 update public.fin_receb_clientes set codigo='ILH04_0067' where id='b2ea8551-e4b0-4854-bf32-687d67a6a960' and codigo='ILH04_0099';
 get diagnostics n=row_count; if n<>1 then raise exception 'Ademir: código não alterado'; end if;
 update public.fin_receb_clientes set codigo='ILH04_0065' where id='c65d3220-d9f3-4987-a927-e965c16e0201' and codigo='ILH04_0100';
 get diagnostics n=row_count; if n<>1 then raise exception 'Vanderlei: código não alterado'; end if;
 update public.fin_receb_clientes set codigo='ILH04_0066' where id='aa54f6b6-55c1-496f-b6b8-95a631137eb4' and codigo='ILH04_0101';
 get diagnostics n=row_count; if n<>1 then raise exception 'Cristiano: código não alterado'; end if;
end $$;
