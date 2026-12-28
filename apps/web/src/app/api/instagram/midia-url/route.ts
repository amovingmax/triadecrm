/**
 * O endereço assinado da foto, do vídeo ou do áudio de uma mensagem do direct do
 * Instagram (28/12/2026). A mesma ordem de `/api/midia` e `/api/grupos/midia-url`:
 * tem sessão? esta pessoa enxerga esta mensagem (RLS, com a sessão DELA)? só então a
 * chave de serviço assina. O pedido é por id, nunca por caminho.
 */
import { NextResponse, type NextRequest } from 'next/server';

import { BALDE_DOS_GRUPOS as BALDE_DAS_MENSAGENS, ehUuid } from '@/lib/midia-dos-grupos';
import { registrarRecusa } from '@/lib/registro-do-servidor';
import { createClient } from '@/lib/supabase/server';
import { criarClienteAdmin, temChaveDeServico } from '@/lib/supabase/servidor-admin';

const ROTA = 'instagram/midia-url';
const SEGUNDOS_DA_URL = 300;

function recusar(motivo: string, status: number) {
  return NextResponse.json({ ok: false, motivo }, { status });
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: sessao } = await supabase.auth.getClaims();
  if (!sessao?.claims) return recusar('sem_sessao', 401);
  if (!temChaveDeServico()) {
    registrarRecusa(ROTA, 'nao_configurado');
    return recusar('nao_configurado', 503);
  }

  const corpo = (await request.json().catch(() => ({}))) as { mensagem_id?: unknown };
  if (!ehUuid(corpo.mensagem_id)) return recusar('pedido_incompleto', 400);

  const { data, error } = await supabase
    .from('ig_mensagens')
    .select('id, media_path, apagada_em')
    .eq('id', corpo.mensagem_id)
    .maybeSingle();
  if (error) {
    registrarRecusa(ROTA, 'consulta_falhou');
    return recusar('consulta_falhou', 500);
  }
  // Apagada pela pessoa é apagada aqui também.
  if (!data || data.apagada_em) return recusar('mensagem_invisivel', 404);
  if (!data.media_path) return recusar('sem_arquivo', 404);

  const assinada = await criarClienteAdmin()
    .storage.from(BALDE_DAS_MENSAGENS)
    .createSignedUrl(data.media_path, SEGUNDOS_DA_URL);
  if (assinada.error || !assinada.data?.signedUrl) {
    registrarRecusa(ROTA, 'balde_recusou');
    return recusar('balde_recusou', 502);
  }
  return NextResponse.json({ ok: true, url: assinada.data.signedUrl, expira_em: SEGUNDOS_DA_URL });
}
