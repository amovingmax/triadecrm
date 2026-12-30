'use client';

import { ChevronRight } from 'lucide-react';
import { useState } from 'react';

import { LEADS_A_VISTA, type ItemLeads, type LeadDoCartao } from './regras';

/**
 * As pessoas que o Assistente achou. Na `lista`, tocar abre a conversa; na `escolha` ("qual
 * dos dois Marcelos?"), tocar responde. Escolha já respondida fica só para ler.
 */
export function CartaoDeLeads({
  item,
  respondida,
  aoTocar,
}: {
  item: ItemLeads;
  respondida: boolean;
  aoTocar: (lead: LeadDoCartao) => void;
}) {
  const [todos, setTodos] = useState(false);
  if (item.leads.length === 0) return null;
  const escolha = item.tipo === 'escolha';
  // Sobrando um só, mostrar é menor que esconder.
  const corta = !todos && item.leads.length > LEADS_A_VISTA + 1;
  const leads = corta ? item.leads.slice(0, LEADS_A_VISTA) : item.leads;
  return (
    <section
      aria-label={escolha ? 'Escolha a pessoa' : 'Leads encontrados'}
      className="overflow-hidden rounded-[18px] rounded-tl-md bg-card shadow-sm"
    >
      <ul className="divide-y divide-border">
        {leads.map((lead) => {
          const detalhe = escolha
            ? [lead.porque ?? lead.imovel, lead.telefone].filter(Boolean).join(' · ')
            : (lead.porque ?? lead.imovel ?? lead.telefone);
          const linha = (
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] leading-snug font-semibold">{lead.nome}</span>
              {detalhe ? (
                <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">
                  {detalhe}
                </span>
              ) : null}
            </span>
          );
          return (
            <li key={lead.id}>
              {respondida ? (
                <div className="flex min-h-14 items-center gap-3 px-4 py-2.5">{linha}</div>
              ) : (
                <button
                  type="button"
                  onClick={() => aoTocar(lead)}
                  className="toque flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left outline-none hover:bg-muted focus-visible:bg-muted"
                >
                  {linha}
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {corta ? (
        <button
          type="button"
          onClick={() => setTodos(true)}
          className="toque min-h-11 w-full border-t border-border px-4 text-left text-[15px] font-semibold text-primary outline-none hover:bg-muted focus-visible:bg-muted"
        >
          Ver todos ({item.leads.length})
        </button>
      ) : null}
      {respondida ? null : (
        <p className="border-t border-border px-4 py-2.5 text-[13px] text-muted-foreground">
          {escolha ? 'Toque em quem você quer.' : 'Toque num nome para abrir a conversa.'}
        </p>
      )}
    </section>
  );
}
