import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireRole } from '@/lib/auth/session';
import { EMPRESA } from '@/lib/empresa';
import { PAPEIS_DO_CRM } from '@/lib/navegacao';
import { TelaDaFicha } from '@/components/ia-que-atende/fichas-tela';

export const metadata: Metadata = { title: 'Ficha da IA' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Uma ficha do caderno da IA (Imova, 17/12/2026): `gerais` ou o id de um anúncio da
 * ficha (qualquer um dos anúncios dela abre a mesma). Na KOMUNE a rota não existe.
 */
export default async function Pagina({ params }: { params: Promise<{ chave: string }> }) {
  if (!EMPRESA.modulos.iaQueAtende) notFound();
  await requireRole(...PAPEIS_DO_CRM);
  const { chave } = await params;
  if (chave !== 'gerais' && !UUID.test(chave)) notFound();
  return <TelaDaFicha chave={chave} />;
}
