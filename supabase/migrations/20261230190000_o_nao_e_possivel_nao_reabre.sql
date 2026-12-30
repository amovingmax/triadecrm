-- =====================================================================
-- "Não é possível" não reabre o pedido de visita (Imova, 30/12/2026)
-- =====================================================================
-- O defeito, achado ao fazer o "Ignorar" (20261230180000): o cliente pediu visita, falou
-- em visita de novo com o aviso ainda aberto, e o admin tocou em "Não é possível". Um
-- minuto depois `app.visita_pedidos_completar` abria outro pedido por causa da fala que
-- já estava lá, e o aviso voltava.
--
-- O QUE MUDA: o que ele disse até a hora da decisão está decidido, no "Não é possível"
-- como já era no "Ignorar" (`app.visita_pedidos_completar` e `app.visita_sem_dia`, que
-- alimenta o "Para decidir"). Se ele falar em visita DEPOIS, nasce pedido novo.
--
-- O QUE NÃO MUDA: o botão, o motivo guardado, os textos, a Agenda e o envio. Na KOMUNE
-- não faz nada.
--
-- COMO DESFAZER: trocar de volta `in ('ignorada', 'recusada')` por `= 'ignorada'` nas duas.
-- =====================================================================

do $imova$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) is distinct from 'imova' then
    raise notice 'O pedido de visita é da Imova: nada muda neste banco.';
    return;
  end if;

  for t in
    select * from (values
      ('app.visita_sem_dia(uuid, integer)',
       $a$-- 30/12/2026: o que ele disse até a hora do "Ignorar" está ignorado.$a$,
       $b$-- 30/12/2026: o que ele disse até a hora do "Ignorar" ou do "Não é possível" está decidido.$b$),
      ('app.visita_sem_dia(uuid, integer)',
       $a$(p.situacao = 'ignorada' and p.decidido_em >= v.em)$a$,
       $b$(p.situacao in ('ignorada', 'recusada') and p.decidido_em >= v.em)$b$),
      ('app.visita_pedidos_completar(timestamptz)',
       $a$-- 30/12/2026: o que ele disse até a hora do "Ignorar" está ignorado.$a$,
       $b$-- 30/12/2026: o que ele disse até a hora do "Ignorar" ou do "Não é possível" está decidido.$b$),
      ('app.visita_pedidos_completar(timestamptz)',
       $a$(p.situacao = 'ignorada' and p.decidido_em >= a.em)$a$,
       $b$(p.situacao in ('ignorada', 'recusada') and p.decidido_em >= a.em)$b$)
    ) as x (funcao, de, para)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> 1 then
      raise exception 'Troca em %: esperava 1 vez e achei %. Nada foi trocado.', t.funcao, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;
end
$imova$;
