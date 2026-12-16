// =============================================================================
// TRIADE — `mcp`: o CRM dentro do Claude (16/12/2026), nas duas empresas
//
//   https://<projeto>.supabase.co/functions/v1/mcp
//   Authorization: Bearer trd_<empresa>_<48 hexadecimais>
//
// Um servidor MCP (Streamable HTTP) para o conector personalizado do claude.ai
// (web, app do computador e do celular) e para o Claude Code. Entra com a
// mesma chave da API do CRM (Ajustes → Integrações), e cada ferramenta é uma
// rota da API, atendida pelo mesmo `public.api_atender`. Nenhuma migração nova.
//
// A porta mora em `servidor.ts` e as ferramentas em `ferramentas.ts`, as duas
// testadas sem rede e sem banco (`servidor.test.ts`). Uso: docs/operacao/mcp.md.
//
// `verify_jwt = false` em supabase/config.toml, pelo mesmo motivo da `api`: a
// chave não é um JWT do Supabase.
// =============================================================================

import { registrar } from '../_compartilhado/http.ts';
import { rpcServico } from '../_compartilhado/postgrest.ts';
import type { Pedido, RespostaDoBanco } from '../api/atender.ts';
import { criarServidorMcp } from './servidor.ts';

Deno.serve(
  criarServidorMcp({
    atender: (pedido: Pedido) => rpcServico<RespostaDoBanco>('api_atender', pedido),
    registrar,
  }),
);
