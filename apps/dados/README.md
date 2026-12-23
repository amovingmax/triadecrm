# Dados do Tríade (engenharia de dados)

O laboratório analítico do Tríade: tira os dados do CRM, organiza num armazém próprio
(DuckDB) e devolve números confiáveis. Começou pela Imova em 18/12/2026. **Só lê** o CRM.

```
CRM (Supabase, esquema analitica) ──E──► bronze   [dlt, incremental]
                                  ──T──► prata → ouro (fatos, dimensões, métricas)   [dbt]
                                  ──L──► relatório (mercado.html, atendimento.html) e, depois, o CRM
tudo num arquivo só: dados/triade.duckdb (DuckDB, esquemas bronze, prata, historico, ouro e facil)
```

## Rodar

```sh
cd apps/dados
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # uma vez
cp .env.example .env                                                  # e ponha a ANALITICA_URL
./rodar-tudo.sh                                                       # E → T → L
```

Os dados ficam em `dados/` (fora do git): o armazém `dados/triade.duckdb` e o estado do dlt
(até onde cada tabela já foi lida) em `dados/dlt/`. Apagar os dois recomeça do zero.

## Explorar: caderno, terminal, painel e mapa

```sh
./lab.sh sql      # caderno de SQL do DuckDB no navegador (localhost:4213)
./lab.sh terminal # o DuckDB no Terminal (instale uma vez: curl -fsSL https://install.duckdb.org | DUCKDB_VERSION=1.4.5 sh)
./lab.sh dia      # o resumo de hoje no Terminal (ou: ./lab.sh dia 16/12/2026)
./lab.sh oportunidades # imóveis à venda abaixo do preço normal (ou: oportunidades pipa casa · todas · abrir 3)
./lab.sh oportunidades painel # as mesmas no navegador, com preço, metragem e m² médios de cada região
./lab.sh painel   # painel em Streamlit (localhost:8501)
./lab.sh mapa     # documentação do dbt, com o desenho das ligações (localhost:8580)
./lab.sh rodar    # o pipeline agora, pelo launchd
./lab.sh dbt ...  # qualquer comando do dbt
```

Cada um lê uma **foto** do armazém (`dados/explorar/`, `dados/terminal/`, `dados/painel/`,
`dados/mapa/`), tirada com o armazém aberto só para leitura. Assim, deixar um deles aberto não
trava a rodada do dia. Ao abrir, cada um diz de quando são os dados (a última carga que veio do
CRM) e avisa se a última rodada falhou.

O `oportunidades` usa a conta de `consultas/oportunidades.sql`. Os arquivos dele ficam em `dados/`, fora do
git:
- `oportunidades_conferidas.csv`: o que se viu no anúncio. `decisao` é `ok` (vai para o começo), `duvida`
  (para o fim) ou `descartar` (sai da conta). `area_certa` e `preco_certo` valem mais que os do site. Feito
  à mão: apagar perde as conferências.
- `titulos_dos_anuncios.json`: título e link, lidos do conector. Refeito sozinho se sumir.
- `anuncios_fora_da_conta.csv`: o que o título tira da comparação (lançamento "a partir de", Caixa, vários
  imóveis juntos, outra cidade, título sem sentido). As regras estão em `ferramentas/titulos.py`.

Páginas do Chaves na Mão só podem ser abertas por uma pessoa: a condição da fonte (`mercado_fontes`) proíbe
robô nas páginas e libera só o servidor oficial do portal, que dá preço, área e título, sem descrição.

O que for seu fica no esquema `meu` (`dados/meu.duckdb`), que nunca é apagado e vale no caderno e
no terminal. No terminal ele é o lugar padrão: `create table teste as ...` já fica guardada. No
caderno, escreva `meu.` na frente. Só um programa abre o `meu` por vez: com o caderno aberto, o
terminal só consulta (e o contrário também), e avisa.

**Datas:** o caderno e o terminal mostram `23/12/2026` (`ferramentas/datas_br.py`). Só o que aparece muda: a coluna
continua data, então ordenar e contar dias seguem certos. Num filtro, escreva `dia('23/12/2026')`. Ao copiar ou baixar
um resultado, a data vai como `2026-12-23`. O DuckDB não tem opção para isso; se um dia ele mudar a tela, o caderno
abre com a data americana e avisa. Nunca guarde data como texto: em texto, 01/12 vem antes de 30/11.

As páginas do painel ficam em `painel/paginas/`, uma por arquivo. Os exercícios para aprender
mexendo estão no [GUIA.md](GUIA.md).

## Agendar no Mac

```sh
./agendar.sh ligar       # todo dia às 7h30 e sempre que o Mac liga, pelo launchd
./agendar.sh situacao    # ligado ou não, e como foi a última rodada
./agendar.sh agora       # roda já, no mesmo ambiente da rodada marcada (cerca de 1 minuto)
./agendar.sh desligar
```

Uma rodada boa por dia basta: se a de hoje já aconteceu, ligar o Mac de novo não roda nada. Às 7h30
porque a coleta do Cientista (segunda e quinta) vai das 6h às 7h; nesses dias, uma rodada de antes
das 7h30 não conta, e ele roda de novo. Ao ligar o Mac, a rodada espera a internet por até 30
minutos. Cada rodada lê uns 5 MB do CRM.

O launchd roda `agendado.sh --se-precisar`, que decide se falta a rodada do dia e chama o
`rodar-tudo.sh` com:
- um diário por rodada em `dados/execucoes/` (ficam os 40 últimos);
- a situação da última rodada em `dados/ultima_execucao.json`;
- uma rodada por vez (trava em `dados/.rodando`);
- **aviso no Mac quando falha**: uma janela no meio da tela com a etapa e o motivo (o teste do
  dbt que falhou, ou o erro) e o botão "Abrir o diário". Não é notificação: o macOS não deixa o
  Editor de Scripts notificar. Fica aberta até alguém fechar (ou 12 h); `dados/execucoes/aviso.log`
  registra quando abriu e como fechou.

**Hoje (desde 18/12) está ligado com a produção da Imova**, pelo esquema `analitica` e o usuário `analitica_leitura` (endereço no `.env`, formato no `.env.example`). Sem `ANALITICA_URL`, volta ao conector (só o mercado).

Rodada boa não avisa. Com o Mac dormindo às 7h30, a rodada acontece quando ele acorda; desligado,
quando ele liga e você entra na sua conta. Depois de mais de 5 dias sem rodada boa, ele avisa que
voltou.

## Quem conta como lead

Só Clientes. Quem está como **Parceiro** no CRM da Imova (corretor ou colaborador, proprietário,
inquilino; `analitica.perfis`) fica no `ouro.fato_lead` com o `perfil`, mas fora das métricas.
Para tirar alguém das métricas, marque a ficha como Parceiro no CRM.

O `ouro.fato_negocio` tem as mesmas duas colunas, `perfil` e `e_cliente`: no funil de Clientes, conte
com `where e_cliente`. O de Captação é quase todo de Parceiros.

## Anúncio no ar e giro

- **No ar** (`fato_anuncio.no_ar`): apareceu nos últimos 8 dias. É a regra do CRM. Quem sumiu há mais
  tempo, sem saída confirmada, fica com `situacao = 'vencido'` e não entra na oferta nem nos preços.
- **Giro** (`giro_do_mercado`): dos anúncios no ar 21 dias antes da última coleta, quantos saíram de lá
  para cá. A janela tem sempre 21 dias (`janela_giro_dias`) e anda com a coleta, então dá para comparar
  um dia com o outro. Só entra o que a coleta lê inteiro: `cobertura` diz quanto do grupo foi medido, e
  `concentrado` avisa quando mais da metade é de uma região só (`regiao_principal`).
- Para saber o giro de um dia que passou, rode numa cópia do armazém (veja `DADOS_ARMAZEM`, abaixo):
  `dbt build -s giro_do_mercado --vars '{giro_ate: "2026-12-18"}'`. Ele usa os anúncios como estão hoje.

## Linha de base

`ouro.serie_das_metricas` guarda o valor de cada métrica em cada dia em que o pipeline rodou.
É incremental e protegida do `--full-refresh`, porque o passado não se recalcula.
`ouro.linha_de_base` põe o primeiro valor medido (a base) ao lado do último. O relatório de
atendimento mostra as duas.

**Ao trocar o banco local pelo da produção, apague `dados/` inteiro** (armazém, estado do dlt e
série). Senão, os dados inventados do teste viram a linha de base.

## Pastas

- `extrair/`: o **E**, com o dlt, gravando no esquema `bronze`.
  - `do_banco.py`: lê as 17 views do esquema `analitica` com o usuário `analitica_leitura`.
    Cada tabela tem a sua regra (`TABELAS`): incremental com `merge` pela chave quando o banco
    carimba a mudança (updated_at por gatilho, created_at, sequência), com uma janela de
    segurança (1 h; 7 dias nas mensagens, que são entregues e lidas depois); cópia inteira
    (`replace`) quando a tabela é pequena ou a data é escrita à mão.
  - `pelo_conector.py`: a reserva enquanto o esquema não está na produção; só o mercado,
    cópia inteira, pelo conector do Tríade (a chave é lida do `~/.claude.json` e nunca impressa).
- `models/staging/`: a camada **prata** (a última extração, tipos certos, sem repetidos).
  O atendimento (`staging/atendimento/`) lê o bronze pela macro `bronze()` (`macros/bronze.sql`):
  ela fixa colunas e tipos e, se a tabela não existe no armazém (view vazia, ou extração pelo
  conector), devolve zero linhas. O projeto roda igual, com as métricas vazias.
- `snapshots/`: o esquema **historico**. O CRM guarda só o estado de agora; a cada rodada o dbt
  compara e guarda a versão que mudou (`hist_negocios`: etapa, situação, temperatura e dono;
  `hist_imoveis`: situação e preços dos imóveis da casa). A resolução é a das rodadas.
- `seeds/`: tabelas pequenas escritas à mão (nomes dos canais, faixas de tempo de resposta).
- `models/ouro/`: a camada **ouro**.
  - Mercado: `fato_anuncio`, `giro_do_mercado`, `quedas_de_preco`, `oferta_por_coleta`.
  - Atendimento: `fato_lead` (cada chegada, com resposta, visita e fechamento dentro da janela
    da chegada), `fato_visita` (pedido aprovado da IA, Agenda ou reunião presencial, sem contar
    duas vezes), `fato_negocio`, `dim_canal`, `dim_etapa` e as métricas
    `lead_para_visita_por_canal`, `tempo_de_resposta_x_visita` e `dias_ate_fechar`.
    A janela de visita é a variável `janela_visita_dias` (14).
- `tests/` e os `_*.yml`: os testes de qualidade. Se um falhar, o relatório não sai. Entre eles,
  `cursor_no_futuro` (data no futuro trava a extração incremental sem erro nenhum) e
  `leads_batem_com_as_chegadas` (nenhum lead some ao virar número).
- `relatorio/`: o **L** (gera `relatorio/mercado.html` e `relatorio/atendimento.html`).

## Testar no banco local

```sh
# no Supabase local (supabase start), com a migração 20261218150000 aplicada:
docker exec -i supabase_db_<projeto> psql -U postgres -c "alter role analitica_leitura password 'so-no-banco-local';"
.venv/bin/python testes/semear_banco_local.py --url postgresql://postgres:postgres@127.0.0.1:<porta>/postgres
.venv/bin/python testes/semear_banco_local.py --url ... --agenda  # visitas, desfechos e imóveis inventados
./rodar-tudo.sh                                    # 1ª carga: tudo
.venv/bin/python testes/semear_banco_local.py --url ... --mais   # conversas novas, negócios e preços mudados
./rodar-tudo.sh                                    # só o que mudou (e a janela de segurança)
```

O semear recusa qualquer banco que não seja 127.0.0.1/localhost. Os números que saem dele
provam as contas, não dizem nada do atendimento de verdade.

Para testar um armazém à parte, use `DADOS_ARMAZEM=outra/pasta/triade.duckdb` com o mesmo nome
de arquivo, ou rode `dbt build` inteiro antes de `dbt test`: o DuckDB usa o nome do arquivo como
catálogo, e as views da prata guardam esse nome.

## Consultar à mão

O esquema **`facil`** é o de consultar à mão. `facil.comece_por_aqui` diz o que cada tabela responde e traz
um exemplo; `facil.dicionario_das_colunas` diz o que é cada coluna. Ele tem as tabelas da `ouro` com nomes
que se explicam sozinhos (`facil.leads`, `facil.mensagens`, `facil.negocios`...) e quatro assuntos que ela não
tem: `conversas`, `mudancas_de_etapa`, `imoveis_da_imova` e `mudancas_de_preco_dos_concorrentes`. São views
(`models/facil/`): porcentagens de 0 a 100 e os códigos em inglês traduzidos (`'in'` → `'recebida'`). O
painel, os relatórios e os testes continuam na `ouro`. Coluna nova na `ouro`: acrescente também em
`models/facil/`. Tabela nova na `facil`: acrescente uma linha em `comece_por_aqui.sql` (o teste
`comece_por_aqui_completo` cobra, e roda cada exemplo). Consultas prontas em `consultas/`.

**Dá para confiar?** `from facil.conferencia_dos_dados;` diz, na hora, o que foi conferido, quantos passaram e quantos
têm problema, com a consulta que mostra quais (`veja_quais`). A prova da cópia é `extrair/conferir.py`: logo depois
da extração, compara todas as linhas e colunas com o CRM; se passar de 5 linhas diferentes numa tabela, a rodada para.
O que ela não prova é que quem anunciou escreveu a verdade: antes de agir num anúncio, leia `o_que_conferir` e abra o link.

"Parecido" (`ouro.comparacao_dos_anuncios`) é: no ar, mesma região, tipo, venda ou aluguel e tamanho de 20% menor a 25%
maior. Com menos de 5 parecidos a comparação fica vazia. A mediana do CRM (`mercado_celulas`) não entra mais: ela só
conta as buscas lidas inteiras, e em muitas regiões saía de 1 a 7 anúncios.

O título e o link dos anúncios de concorrentes vêm pelo conector (`extrair/links.py`), depois da extração: as views
de `analitica` não têm essas colunas. Só lê o que falta, e uma falha não para a rodada.

Cada tabela e coluna da `ouro` e da `facil` tem explicação dentro do banco (vem dos `.yml`, pelo `persist_docs`).
As tabelas dos bastidores (`bronze`, `prata`, `historico`) também, e apontam para a tabela fácil do mesmo assunto:

```sql
.tables      -- no lab terminal: a lista das tabelas
.mode line   -- no lab terminal: mostra o texto inteiro, sem cortar
select column_name, comment from duckdb_columns()
where schema_name = 'ouro' and table_name = 'fato_mensagem';
select table_name, comment from duckdb_tables() where schema_name = 'ouro';
```

Mensagens estão em `ouro.fato_mensagem` (sem texto): quem falou hoje é
`select count(distinct conversation_id) from ouro.fato_mensagem where sentido = 'in' and dia = today();`.

```sh
.venv/bin/python -c "import duckdb; print(duckdb.connect('dados/triade.duckdb', read_only=True).sql('select * from ouro.giro_do_mercado limit 20'))"
DBT_PROFILES_DIR=. .venv/bin/dbt docs generate && DBT_PROFILES_DIR=. .venv/bin/dbt docs serve   # mapa de onde vem cada número
```

## Regras

- Nada aqui grava no CRM. A volta de números ao CRM (fase futura) passa por função do banco (ADR-03).
- Nome, telefone e texto de conversa não saem do banco: as views do esquema `analitica` trocam
  pessoa por código antes da extração (LGPD).
- Fuso `America/Fortaleza` em toda data.
