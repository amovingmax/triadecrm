import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireRole } from '@/lib/auth/session';
import { EMPRESA } from '@/lib/empresa';
import { TelaMercadoDaSemana } from '@/components/anuncios/mercado-da-semana/tela';

export const metadata: Metadata = { title: 'Conferir o mercado da semana' };

/**
 * Conferir o mercado da semana (10/12/2026), só na Imova: a amostra que segura as vantagens
 * aprovadas. Admin, gestor e SDR entram, os mesmos que `public.mercado_conferir` deixa
 * responder. Na KOMUNE a rota não existe (404), como as irmãs.
 */
export default async function Pagina() {
  if (!EMPRESA.modulos.anuncios) notFound();
  const sessao = await requireRole('admin', 'gestor', 'sdr');
  // O SDR não entra em Vantagens (só admin e gestor): o "voltar" dele leva a Anúncios.
  return <TelaMercadoDaSemana podeVerVantagens={sessao.papel !== 'sdr'} />;
}
