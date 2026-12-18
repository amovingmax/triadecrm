-- Os canais de chegada com o nome que aparece na tela e a ordem de exibição (seed `canais`).
select canal, canal_nome, ordem from {{ ref('canais') }}
