-- Pedido aprovado da IA vira tarefa da Agenda, e reunião pode ter tarefa: a mesma visita não
-- pode entrar duas vezes na conta (uma pelo pedido, outra pela tarefa).
select task_id, count(*) as vezes
from {{ ref('fato_visita') }}
where task_id is not null
group by task_id
having count(*) > 1
