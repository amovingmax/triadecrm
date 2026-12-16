// =============================================================================
// TRIADE — `mcp`: o CRM dentro do Claude (16/12/2026), nas duas empresas
//
//   https://<projeto>.supabase.co/functions/v1/mcp
//   Authorization: Bearer trd_<empresa>_<48 hexadecimais>   (a chave da API)
//   Authorization: Bearer <token do login>                    (OAuth, desde 16/12)
//
// Um servidor MCP (Streamable HTTP) para o conector personalizado do claude.ai
// (web, app do computador e do celular) e para o Claude Code. Entra com a
// mesma chave da API do CRM (Ajustes → Integrações), e cada ferramenta é uma
// rota da API, atendida pelo mesmo `public.api_atender`.
//
// Ou entra pelo login: o Claude acha o servidor OAuth do Supabase Auth pelo
// `…/mcp/.well-known/oauth-protected-resource`, a pessoa entra no Tríade e
// permite na tela `/oauth/consent` do site. O token que volta é conferido aqui
// no próprio Supabase Auth (`GET /auth/v1/user`), que confere assinatura,
// validade e se a sessão ainda existe; o `client_id` vem do token.
//
// `MCP_ENDERECO_PUBLICO` só serve no teste local, onde `SUPABASE_URL` é o
// endereço de dentro do Docker (`http://kong:8000`).
//
// A porta mora em `servidor.ts` e as ferramentas em `ferramentas.ts`, as duas
// testadas sem rede e sem banco (`servidor.test.ts`). Uso: docs/operacao/mcp.md.
//
// `verify_jwt = false` em supabase/config.toml, pelo mesmo motivo da `api`: a
// chave não é um JWT do Supabase (e o 401 precisa sair daqui, com o endereço do login).
// =============================================================================

import { registrar } from '../_compartilhado/http.ts';
import { rpcServico } from '../_compartilhado/postgrest.ts';
import type { Pedido, RespostaDoBanco } from '../api/atender.ts';
import { criarServidorMcp, declaracoesDoJwt, type TokenConferido } from './servidor.ts';

const URL_INTERNA = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
const CHAVE_ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ENDERECO_PUBLICO = Deno.env.get('MCP_ENDERECO_PUBLICO') ?? URL_INTERNA;

/** O Supabase Auth confere o token; daqui só se lê quem é e de que aplicativo. */
async function conferirToken(token: string): Promise<TokenConferido> {
  let resposta: Response;
  try {
    resposta = await fetch(`${URL_INTERNA}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: CHAVE_ANON },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return { ok: false, motivo: 'indisponivel' };
  }
  await resposta.body?.cancel();
  if (resposta.status === 401 || resposta.status === 403) return { ok: false, motivo: 'invalido' };
  if (!resposta.ok) return { ok: false, motivo: 'indisponivel' };
  const d = declaracoesDoJwt(token);
  const usuario = typeof d?.sub === 'string' ? d.sub : '';
  const cliente = typeof d?.client_id === 'string' ? d.client_id : '';
  if (!usuario) return { ok: false, motivo: 'invalido' };
  // Um token de quem entrou no site (sem aplicativo) não serve aqui.
  if (!cliente) return { ok: false, motivo: 'sem_cliente' };
  return { ok: true, usuario, cliente };
}

Deno.serve(
  criarServidorMcp({
    atender: (pedido: Pedido) => rpcServico<RespostaDoBanco>('api_atender', pedido),
    registrar,
    enderecoPublico: ENDERECO_PUBLICO || undefined,
    conferirToken,
  }),
);
