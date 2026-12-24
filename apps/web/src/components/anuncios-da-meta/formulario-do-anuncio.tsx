'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { mensagemDoErro } from '@/components/relatorios/dados';
import {
  adicionarAnuncioDaMeta,
  nomearAnuncioDaMeta,
  type AnuncioDaMetaComPessoas,
  type ImovelParaEscolher,
} from '@/components/relatorios/dados-vende';

import { CHAVE_DOS_ANUNCIOS_DA_META } from './chave';
import { codigoDoAnuncio, imoveisParaEscolher } from './formatos';
import { BOTAO } from './pecas';

/**
 * Dar nome e imóvel ao anúncio (admin e gestor, 08/12/2026). A Meta não manda o nome do
 * Gerenciador, e os anúncios de Natal, João Pessoa e Pipa chegam com o mesmo título: o
 * nome é o que a equipe usa para separar, e vira a etiqueta da conversa. O imóvel é o
 * que a IA lê.
 *
 * Sem `anuncio`, é o "Adicionar anúncio": o mesmo formulário com o código do anúncio na
 * frente, para o cartão estar na tela antes da 1ª pessoa. Aí o nome é obrigatório.
 */
export function FormularioDoAnuncio({
  anuncio: a,
  imoveisDoCrm,
  aoFechar,
}: {
  anuncio: AnuncioDaMetaComPessoas | null;
  imoveisDoCrm: readonly ImovelParaEscolher[];
  aoFechar: () => void;
}) {
  const cliente = useQueryClient();
  const novo = a === null;
  const [codigo, setCodigo] = useState('');
  const [nome, setNome] = useState(a?.nome ?? '');
  const [escolhidos, setEscolhidos] = useState<readonly string[]>(a?.imoveis.map((i) => i.codigo) ?? []);
  const [busca, setBusca] = useState('');
  const lista = imoveisParaEscolher(imoveisDoCrm, escolhidos, busca);
  const codigoValido = codigoDoAnuncio(codigo);
  const codigoErrado = codigo.trim() !== '' && codigoValido === null;
  const falta = novo && (codigoValido === null || nome.trim() === '');
  const salvar = useMutation({
    mutationFn: async () => {
      if (a) {
        await nomearAnuncioDaMeta(a.id, nome, escolhidos);
        return 'Anúncio salvo. A etiqueta e a IA já usam o nome e o imóvel.';
      }
      const r = await adicionarAnuncioDaMeta(codigoValido ?? codigo, nome, escolhidos);
      return r.ja_existia
        ? 'Esse anúncio já estava na tela: o nome e o imóvel foram trocados.'
        : 'Anúncio adicionado. Quem tocar nele aparece neste cartão, já com a etiqueta.';
    },
    onSuccess: (texto) => {
      toast.success(texto);
      void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS_DA_META });
      void cliente.invalidateQueries({ queryKey: ['conversas', 'anuncios-da-meta'] });
      void cliente.invalidateQueries({ queryKey: ['relatorios', 'origem'] });
      aoFechar();
    },
    onError: (erro) => toast.error(mensagemDoErro(erro)),
  });
  const marcar = (imovel: string, sim: boolean) =>
    setEscolhidos((atual) => (sim ? [...atual, imovel] : atual.filter((c) => c !== imovel)));
  const base = a?.id ?? 'novo';
  const idCodigo = `codigo-${base}`;
  const idAjudaCodigo = `ajuda-codigo-${base}`;
  const idNome = `nome-${base}`;
  const idBusca = `busca-${base}`;

  return (
    <form
      aria-label={novo ? 'Adicionar anúncio' : `Nome e imóvel de ${a.nome ?? a.titulo ?? a.id}`}
      className={cn(
        'grid gap-4 md:grid-cols-2',
        novo && 'rounded-[14px] bg-[var(--am-caixa)] p-4 md:p-5',
      )}
      onSubmit={(e) => {
        e.preventDefault();
        if (!falta) salvar.mutate();
      }}
    >
      {novo ? (
        <div className="md:col-span-2">
          <h2 className="font-heading text-[19px] leading-[1.2] font-bold">Adicionar anúncio</h2>
          <p className="mt-1 max-w-[80ch] text-sm text-muted-foreground">
            Para o anúncio estar aqui antes da 1ª pessoa, com a região no nome. Quando alguém tocar nele, a Meta manda
            o mesmo código, e a pessoa entra neste cartão.
          </p>
        </div>
      ) : null}

      <div className="flex flex-col gap-4">
        {novo ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={idCodigo} className="text-sm font-semibold">
              Código do anúncio
            </label>
            <Input
              id={idCodigo}
              value={codigo}
              inputMode="numeric"
              autoComplete="off"
              maxLength={40}
              placeholder="Só números"
              aria-invalid={codigoErrado}
              aria-describedby={idAjudaCodigo}
              onChange={(e) => setCodigo(e.target.value)}
              className="numerico h-11 text-[15px]"
            />
            <p
              id={idAjudaCodigo}
              className={cn('text-[13px]', codigoErrado ? 'text-quente-texto' : 'text-muted-foreground')}
            >
              {codigoErrado
                ? 'O código é só de números, como aparece no Gerenciador.'
                : 'É o “ID do anúncio” do Gerenciador de Anúncios da Meta. É ele que a Meta manda quando alguém toca no anúncio.'}
            </p>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor={idNome} className="text-sm font-semibold">
            Nome do anúncio
          </label>
          <Input
            id={idNome}
            value={nome}
            maxLength={80}
            required={novo}
            placeholder="Ex.: Pipa · público de Natal"
            onChange={(e) => setNome(e.target.value)}
            className="h-11 text-[15px]"
          />
          <p className="text-[13px] text-muted-foreground">
            {novo
              ? 'Com a região do público, para a equipe e a IA saberem de qual anúncio a pessoa veio.'
              : 'O nome que vocês deram no Gerenciador da Meta (o lugar do imóvel e o público).'}{' '}
            Na conversa, a etiqueta fica “Anúncio Meta · {nome.trim() || a?.titulo || '…'}”.
          </p>
        </div>
      </div>

      <fieldset className="flex min-w-0 flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-semibold">Imóvel do CRM</legend>
        <label htmlFor={idBusca} className="sr-only">
          Buscar imóvel pelo código ou pelo título
        </label>
        <Input
          id={idBusca}
          value={busca}
          placeholder="Buscar pelo código ou pelo título"
          onChange={(e) => setBusca(e.target.value)}
          className="h-11 text-[15px]"
        />
        <ul className="max-h-56 overflow-y-auto rounded-[10px] border border-border bg-card">
          {lista.length === 0 ? (
            <li className="px-3 py-2.5 text-sm text-muted-foreground">Nenhum imóvel com esse código ou título.</li>
          ) : (
            lista.map((i) => {
              const marcado = escolhidos.includes(i.codigo);
              return (
                <li key={i.codigo} className="border-b border-border last:border-b-0">
                  <label className="flex min-h-11 cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-muted">
                    <input
                      type="checkbox"
                      checked={marcado}
                      onChange={(e) => marcar(i.codigo, e.target.checked)}
                      className="mt-1 size-4 shrink-0 accent-primary"
                    />
                    <span className="min-w-0 text-sm">
                      <span className="font-semibold">{i.codigo}</span>
                      {i.no_ar ? null : <span className="ml-1.5 text-[12px] text-muted-foreground">fora do ar</span>}
                      {i.titulo ? <span className="block text-muted-foreground">{i.titulo}</span> : null}
                    </span>
                  </label>
                </li>
              );
            })
          )}
        </ul>
        <p className="text-[13px] text-muted-foreground">
          A IA passa a saber que quem chega por este anúncio fala {escolhidos.length > 1 ? 'destes imóveis' : 'deste imóvel'}.
        </p>
      </fieldset>

      <div className="flex flex-wrap gap-2.5 md:col-span-2">
        <Button type="submit" className={BOTAO} disabled={salvar.isPending || falta}>
          {salvar.isPending ? 'Salvando…' : novo ? 'Adicionar' : 'Salvar'}
        </Button>
        <Button type="button" variant="outline" className={BOTAO} onClick={aoFechar} disabled={salvar.isPending}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
