# Integração contínua (GitHub Actions)

Arquivo: [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml). Roda em **todo pull request
para `main`** e em **todo push para `main`**.

O CI existe para responder uma pergunta só: *isto continua funcionando em uma máquina que não é a
sua?* Por isso ele nunca usa o banco de desenvolvimento de ninguém — monta um banco novo para cada
empresa, aplica as migrações na ordem, roda o seed dela e derruba tudo no fim.

## O que ele roda

Quatro trabalhos em paralelo: a aplicação, o app de celular (`apps/app`) e um banco para cada
empresa, KOMUNE e Imova.

### 1. Aplicação — lint, tipos e testes

| passo | comando | por quê |
| --- | --- | --- |
| segredo versionado | `git ls-files \| grep '\.env'` | nenhum `.env` pode entrar no git (CLAUDE.md); só os `.env.example` |
| dependências | `pnpm install --frozen-lockfile` | pega quem mexeu em `package.json` sem atualizar o `pnpm-lock.yaml` |
| lint | `pnpm lint` | ESLint em `apps/web`, `apps/workers`, `packages/schema`, `packages/prompts` |
| tipos | `pnpm typecheck` | `tsc --noEmit` em todos, mais `next typegen` no web |
| testes | `pnpm test` | Vitest: normalização, dedup, temperatura, formatos, filas offline |

Node vem do `.nvmrc` (22) e o pnpm do campo `packageManager` do `package.json` (11.25.0): as mesmas
versões que `source scripts/dev-env.sh` seleciona na máquina de quem desenvolve. O armazém do pnpm
fica em cache, com chave derivada do `pnpm-lock.yaml`.

### 2. Banco — um por empresa: migrações, `db lint` e pgTAP

As migrações são as mesmas nas duas empresas, e muitas olham `app.identidade` para criar ou pular as
peças de cada uma. Por isso o CI monta dois bancos, cada um na sua máquina, e roda em cada um só os
testes que valem para ele. Quem separa é o [`scripts/banco-de-teste.mjs`](../../scripts/banco-de-teste.mjs).

| passo | comando | por quê |
| --- | --- | --- |
| preparar | `node scripts/banco-de-teste.mjs preparar <empresa> <pasta>` | copia migrações, seed e testes da empresa para uma pasta à parte e grava a identidade logo depois da migração que a cria, como foi em produção |
| subir e migrar | `supabase db start --workdir <pasta>` | banco vazio, migrações na ordem, depois o seed da empresa (`supabase/seed.sql` ou `supabase/empresas/imova/seed.sql`) |
| esquema | `supabase db lint … --schema public,app` e `node scripts/banco-de-teste.mjs esquema <empresa> <arquivo>` | erro de tipagem em função ou view derruba o CI; aviso é contado e não derruba. O recorte de schema existe porque o PostGIS (migração 20260905000600) traz funções PL/pgSQL próprias no schema `extensions` que emitem avisos — código de terceiro, que não é nosso para consertar |
| pgTAP | `supabase test db --local --workdir <pasta>` | RLS por papel, funções, esteira de ingestão, atendimento, anúncios. Roda mesmo com o passo do esquema vermelho |
| limpeza | `supabase stop --no-backup --workdir <pasta>` (sempre, mesmo em falha) | não deixa contêiner nem volume para trás |

O `supabase db start` liga só o Postgres. Os schemas `auth`, `storage` e `realtime`, de que as
migrações dependem, o próprio comando cria antes de aplicá-las.

**De quem é cada teste.** Sem nada dito, o arquivo roda nos dois bancos. É de uma empresa só quando:

- começa com a trava `raise exception 'pgTAP NNN é da Imova: …'`, o costume para teste novo da Imova; ou
- está em `SO_DA_KOMUNE` ou `SO_DA_IMOVA`, no `scripts/banco-de-teste.mjs`, com o motivo.

Teste novo que passou na sua empresa e falhou na outra: descubra por quê antes de marcar. Só se marca
o que depende de cadastro ou de regra que a outra empresa não tem; o resto é defeito, do teste ou do
produto. Erro do `db lint` só entra em `LINT_CONFERIDO` depois de lida a função inteira.

> **A diferença que mais pega:** na sua máquina o banco já tem a semente aplicada de execuções
> anteriores; no CI ele nasce vazio e **as migrações rodam ANTES da `supabase/seed.sql`**. Migração
> que insere linha citando slug de catálogo (desfecho, modelo de mensagem, áudio) só passa se o
> catálogo for criado por outra **migração** — nunca pela semente. Para ver isso aqui, monte o banco
> do zero como em "Reproduzir o CI na sua máquina".

> **A segunda que mais pega:** dois arquivos de migração com o **mesmo carimbo de versão**
> (o prefixo `20260904001802_`, por exemplo). A versão é a chave primária de
> `supabase_migrations.schema_migrations`; o segundo arquivo com o mesmo prefixo derruba a aplicação
> com `duplicate key value violates unique constraint "schema_migrations_pkey"`. No banco que já
> tinha a migração aplicada isso não aparece — só no banco novo do CI. Um carimbo por arquivo.

## Segredos — o que o Matheus precisa criar

Nenhum segredo está escrito no workflow. Em **Settings → Secrets and variables → Actions → New
repository secret**, dois segredos **opcionais**:

| segredo | para quê | se não existir |
| --- | --- | --- |
| `SUPABASE_AUTH_GOOGLE_CLIENT_ID` | resolve o `env(...)` de `[auth.external.google]` no `supabase/config.toml` | entra `ci-sem-google`; migrações e pgTAP passam igual |
| `SUPABASE_AUTH_GOOGLE_SECRET` | idem | entra `ci-sem-google` |

Nem as migrações nem o pgTAP fazem login com Google, então o CI fica verde sem eles — inclusive em
pull request vindo de fork, onde o GitHub não entrega segredo nenhum. Vale cadastrar quando o CI
passar a exercitar o fluxo de login de verdade.

**Nunca cadastre aqui**: `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, tokens da Meta,
`KOMUNE_HMAC_SECRET`. O CI não publica nada e não fala com nenhum serviço externo; chave que ele não
precisa é chave que ele não pode vazar. Segredo de produção vive no Vault do projeto `komune-crm` e
nos *Edge Functions Secrets* (ver `.env.example` e `docs/operacao/publicar-na-vercel.md`).

## Reproduzir o CI na sua máquina

```bash
source scripts/dev-env.sh          # Node 22 pelo nvm + docker do OrbStack

pnpm install --frozen-lockfile
pnpm lint && pnpm typecheck && pnpm test

# O banco de uma empresa (aqui a KOMUNE; troque por imova). Não toca no banco de desenvolvimento.
empresa=komune
pasta=$(mktemp -d)
export SUPABASE_AUTH_GOOGLE_CLIENT_ID=ci SUPABASE_AUTH_GOOGLE_SECRET=ci

node scripts/banco-de-teste.mjs preparar $empresa "$pasta"
supabase db start --workdir "$pasta"
supabase db lint --local --workdir "$pasta" --schema public,app --level warning \
  --fail-on none --output-format json > "$pasta/lint.json"
node scripts/banco-de-teste.mjs esquema $empresa "$pasta/lint.json"
supabase test db --local --workdir "$pasta"
supabase stop --no-backup --workdir "$pasta"
```

- **Um arquivo só:** `supabase test db --local --workdir "$pasta" "$pasta"/supabase/tests/52_*.sql`. A
  pasta é uma cópia: mudou o teste no repositório, copie-o de novo.
- **As duas empresas ao mesmo tempo:** pode, cada banco tem nome e portas próprios (583xx e 584xx). Só
  o `supabase stop` é um de cada vez.
- **`pnpm db:test`** roda todos os arquivos no banco de desenvolvimento, que é de uma empresa só: os
  testes da outra falham lá. O que vale é o resultado acima.

## Proteção do ramo `main`

Depois do primeiro CI verde, em **Settings → Branches → Add branch ruleset** para `main`:

- exigir pull request antes de mesclar (o Matheus revisa, CLAUDE.md);
- exigir os quatro *status checks*: `Aplicação — lint, tipos e testes`, `App de celular — lint, tipos,
  testes e empacotamento`, `Banco da KOMUNE — migrações, db lint e pgTAP` e `Banco da Imova —
  migrações, db lint e pgTAP`;
- exigir que o ramo esteja atualizado com `main` antes de mesclar.

## Versões fixadas e como subir

| o quê | onde | valor hoje |
| --- | --- | --- |
| Node | `.nvmrc` | 22 |
| pnpm | `package.json` → `packageManager` | 11.25.0 |
| Supabase CLI | `.github/workflows/ci.yml` → `supabase/setup-cli` | 2.109.0 |
| ações do GitHub | `.github/workflows/ci.yml` | `actions/checkout@v4`, `actions/setup-node@v4`, `pnpm/action-setup@v4`, `supabase/setup-cli@v1` |

Subir a CLI do Supabase é trocar **um** número no workflow, e só depois de a mesma versão rodar
verde na máquina de quem desenvolve (`supabase --version`). Versão da CLI diferente entre CI e
máquina é a origem clássica de "passa aqui e quebra lá".

## O que este CI ainda NÃO faz

Cada item aqui é dívida consciente, não esquecimento:

- **`pnpm format:check` (Prettier)** — fora do CI de propósito: hoje 44 arquivos do repositório estão
  fora do padrão do Prettier, e ligar o passo deixaria `main` vermelha por motivo cosmético. Ligar
  logo depois de um `pnpm format` de faxina, em PR próprio.
- **`pnpm build`** — a Vercel já constrói o `apps/web` a cada push (ver `publicar-na-vercel.md`), então
  o CI não paga o mesmo minuto duas vezes. Se a publicação sair da Vercel, este passo entra.
- **Playwright (inbox e kanban)** — os testes de ponta a ponta ainda não existem; quando existirem,
  entram como terceiro trabalho, com o `apps/web` servido contra a stack local do próprio CI.
- **Conferir se `packages/schema/src/database.types.ts` está atualizado** — o certo é rodar
  `supabase gen types` no CI e falhar se o arquivo commitado divergir. Falta fechar o formato de saída
  para o diff não acusar diferença cosmética.
- **Implantar migração em produção** — de propósito. Publicação em `komune-crm` é decisão humana
  (Rafael/Matheus), nunca efeito colateral de um merge.
