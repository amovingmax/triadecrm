import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import {
  FRASES_DA_VOLTA,
  GOOGLE_NA_EMPRESA,
  lerResultado,
} from '@/components/agenda/google-agenda';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Google Agenda' };

/**
 * A volta do Google, depois de a pessoa ligar (ou não) o Google Agenda dela. Quem fez o
 * trabalho foi a Edge Function `google-agenda`; aqui só se conta como terminou.
 *
 * É pública (`/auth/`) porque no app do iPhone o Google abre no Safari, onde não há sessão
 * do CRM: lá a pessoa lê o resultado e volta para o app. Com sessão, vai direto à Agenda.
 */
export default async function VoltaDoGoogleAgenda({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!GOOGLE_NA_EMPRESA) notFound();
  const resultado = lerResultado((await searchParams).resultado) ?? 'falhou';
  const { data } = await (await createClient()).auth.getClaims();
  if (data?.claims) redirect(`/agenda?google=${resultado}`);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-3 px-6 pb-[var(--area-segura-inferior)] text-center">
      <h1 className="font-heading text-2xl font-semibold">
        {resultado === 'ligada' ? 'Tudo certo' : 'Não deu certo'}
      </h1>
      <p className="text-[15px] leading-relaxed text-muted-foreground">
        {FRASES_DA_VOLTA[resultado]}
      </p>
      <p className="text-[15px] font-medium">Agora volte para o app Tríade.</p>
    </main>
  );
}
