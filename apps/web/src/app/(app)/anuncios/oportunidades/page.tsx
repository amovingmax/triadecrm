import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireRole } from '@/lib/auth/session';
import { EMPRESA } from '@/lib/empresa';
import { PAPEIS_DO_CRM } from '@/lib/navegacao';
import { TelaOportunidades } from '@/components/anuncios/oportunidades/tela-oportunidades';

export const metadata: Metadata = { title: 'Oportunidades de captação' };

/**
 * As oportunidades de captação (01/12/2026), só na Imova: terrenos de outros anúncios que
 * pedem por m² bem menos que os parecidos, já olhados pela IA, para a equipe decidir se vai
 * atrás do dono.
 *
 * Na KOMUNE a rota não existe (404), como as irmãs. Admin, gestor e SDR entram; o banco
 * confere de novo em `public.oportunidades_lista` e `public.oportunidade_decidir`. É o caminho
 * do aviso "Oportunidade de captação" no celular.
 */
export default async function Pagina() {
  if (!EMPRESA.modulos.anuncios) notFound();
  await requireRole(...PAPEIS_DO_CRM);
  return <TelaOportunidades />;
}
