import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireRole } from '@/lib/auth/session';
import { EMPRESA } from '@/lib/empresa';
import { PAPEIS_DO_CRM } from '@/lib/navegacao';
import { abaDaUrl } from '@/components/anuncios/oportunidades/oportunidades-dados';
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
 *
 * `?aba=melhores` abre a aba "As melhores" (01/12/2026): é o toque no aviso quando alguma das
 * novas está entre elas. `?aba=dono` abre "Direto com o dono" (23/12/2026).
 */
export default async function Pagina({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!EMPRESA.modulos.anuncios) notFound();
  const [, params] = await Promise.all([requireRole(...PAPEIS_DO_CRM), searchParams]);
  return <TelaOportunidades abaInicial={abaDaUrl(params.aba)} />;
}
