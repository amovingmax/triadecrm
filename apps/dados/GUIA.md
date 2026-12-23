# Guia do laboratório: mão na massa

Três ferramentas e três exercícios. Tudo roda no Mac, sem custo, e nada aqui mexe no CRM:
o laboratório só **lê** a Imova (pelo usuário `analitica_leitura`).

```sh
cd ~/triadecrm-dados/apps/dados
./lab.sh sql      # caderno de SQL do DuckDB  → http://localhost:4213
./lab.sh terminal # o mesmo DuckDB, direto no Terminal
./lab.sh oportunidades  # imóveis à venda abaixo do preço normal
./lab.sh oportunidades painel  # as mesmas no navegador → http://localhost:8501/oportunidades
./lab.sh painel   # painel (Streamlit)        → http://localhost:8501
./lab.sh mapa     # documentação do dbt       → http://localhost:8580
./lab.sh rodar    # o pipeline inteiro agora (extrair → transformar → testar)
./lab.sh dbt ...  # qualquer comando do dbt (ex.: ./lab.sh dbt build -s fato_lead)
```

## Como o dado anda

```
CRM da Imova ──dlt──► bronze ──dbt──► prata ──dbt──► ouro ──► painel
 (só leitura)         (como veio)     (limpo)        (fatos e métricas)
```

- **bronze**: cópia das views `analitica.*` do CRM, do jeito que vieram.
- **prata**: as mesmas tabelas com nome, tipo e repetidos resolvidos (`models/staging/`).
- **historico**: o que mudou de uma rodada para outra (`snapshots/`).
- **ouro**: fatos (uma linha por lead, negócio, anúncio) e as métricas prontas (`models/ouro/`).
- **facil**: as tabelas para consultar, com nomes que se explicam sozinhos. Comece por
  `from facil.comece_por_aqui;`, que diz o que cada uma responde. O que é cada coluna está em
  `facil.dicionario_das_colunas`. Se dá para confiar nos dados de hoje, em
  `facil.conferencia_dos_dados`.

O caderno, o terminal e o painel leem uma **foto** do armazém, para não travar a rodada do dia (às
7h30, ou quando o Mac liga). Ao abrir, eles dizem de quando são os dados: se nada de hoje entrou, rode
`./lab.sh rodar`, espere 1 minuto e abra de novo.

O que você quiser guardar vai no esquema `meu` (`dados/meu.duckdb`), que vale no caderno e no terminal,
um de cada vez: feche um antes de criar tabela no outro.

## Exercício 1 · Perguntar com SQL (caderno)

Abra `./lab.sh sql`, crie um caderno novo e responda:

1. Em que dia da semana chegam mais leads?
   ```sql
   select dayname(dia_da_chegada) as dia_da_semana, count(*) as quantos_leads
   from facil.leads
   where e_cliente
   group by dia_da_semana
   order by quantos_leads desc;
   ```
2. E em que hora do dia? (troque `dayname(dia_da_chegada)` por `hour(chegou_em)`)
3. Guarde a resposta para usar depois:
   ```sql
   create or replace table meu.leads_por_hora as
   select hour(chegou_em) as hora, count(*) as quantos_leads
   from facil.leads where e_cliente group by hora;
   ```

O DuckDB escreve o dia em inglês (Monday, Tuesday...).

Para escolher um período, escreva a data dentro de `dia()`, com o ano inteiro:

```sql
select dia_da_chegada, count(*) as quantos_leads
from facil.leads
where dia_da_chegada between dia('08/12/2026') and dia('21/12/2026')
group by dia_da_chegada
order by dia_da_chegada;
```

Dica: `describe facil.leads` mostra as colunas; `summarize facil.leads` dá o resumo de cada uma
(mínimo, máximo, nulos, distintos).

## Exercício 2 · Transformar a pergunta em modelo (dbt)

Uma consulta no caderno some; um **modelo** do dbt roda em toda rodada, tem teste e aparece no
mapa. Leve a pergunta 1 para o dbt:

1. Crie `models/ouro/atendimento/leads_por_dia_da_semana.sql`:
   ```sql
   -- Leads de Clientes por dia da semana da chegada (domingo = 0).
   select dayofweek(inicio_em) as dia_num,
          dayname(inicio_em)   as dia,
          count(*)             as leads,
          count(*) filter (where maduro and visita_na_janela) as visitas
   from {{ ref('fato_lead') }}
   where e_cliente
   group by all
   ```
2. Descreva e teste no `models/ouro/atendimento/_atendimento.yml`:
   ```yaml
     - name: leads_por_dia_da_semana
       description: Leads de Clientes por dia da semana da chegada.
       columns:
         - name: dia_num
           data_tests: [unique, not_null]
         - name: leads
           data_tests: [not_null]
   ```
3. Rode só ele e o que vem antes: `./lab.sh dbt build -s +leads_por_dia_da_semana`
4. Abra `./lab.sh mapa`, procure o modelo e clique no ícone azul do canto de baixo: aparece
   de onde ele vem (bronze → prata → fato_lead → ele).

Quebre de propósito para ver o teste funcionar: troque `count(*)` por `null` na coluna
`leads`, rode de novo e veja o dbt recusar. Depois desfaça.

## Exercício 3 · Pôr no painel (Streamlit)

1. Copie `painel/paginas/funil.py` para `painel/paginas/semana.py` e deixe só isto:
   ```python
   import streamlit as st
   from base import barras, sql

   st.title("Leads por dia da semana")
   df = sql("select dia, leads from ouro.leads_por_dia_da_semana order by dia_num")
   st.altair_chart(barras(df, "leads", "dia", "Leads", ""), use_container_width=True)
   ```
2. Em `painel/inicio.py`, acrescente a página na lista `PAGINAS`:
   ```python
   st.Page("paginas/semana.py", title="Dia da semana", icon="📅"),
   ```
3. No painel, clique em **Pegar os dados mais novos** (a foto precisa ter o modelo novo).

Com o painel aberto, salvar um arquivo `.py` já atualiza a tela.

## Para ir além

- **Incremental**: veja em `extrair/do_banco.py` por que mensagens leem 7 dias para trás e
  as outras tabelas 1 hora (a janela de segurança).
- **Histórico**: `historico.hist_negocios` guarda cada versão de um negócio. Descubra quantos
  negócios mudaram de etapa desde a primeira rodada (`dbt_valid_to is not null`).
- **Qualidade**: os testes em `tests/` são SQL que devem voltar vazios. Escreva um que garanta
  que nenhum lead tem primeira resposta antes de chegar.
- **Outro banco**: os mesmos modelos rodam no BigQuery trocando o adaptador (`dbt-bigquery`)
  e o `profiles.yml`. É o próximo passo para treinar nuvem.

Antes de mandar um modelo novo para a main, rode `./lab.sh dbt build` inteiro: tudo tem de
passar.
