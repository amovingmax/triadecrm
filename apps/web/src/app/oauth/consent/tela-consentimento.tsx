'use client';

import { useEffect, useState } from 'react';

import { MarcaDaEmpresa } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { EMPRESA } from '@/lib/empresa';
import {
  fraseDaRecusaDaConexao,
  type OpcoesDaConexao,
  PERMISSAO_DE_ENVIO,
  permissoesIniciais,
  type Volta,
  voltaDoAplicativo,
} from '@/lib/mcp/conexao';
import { createClient } from '@/lib/supabase/client';

type Pedido = {
  aplicativo: { id: string; nome: string };
  volta: Volta;
  opcoes: OpcoesDaConexao;
};

type Estado =
  | { fase: 'lendo' }
  | { fase: 'voltando' }
  | { fase: 'sem_pedido'; frase: string }
  | { fase: 'pergunta'; pedido: Pedido };

const PAPEL: Record<string, string> = { admin: 'admin', gestor: 'gestão', sdr: 'SDR' };

/**
 * Uma leitura por pedido. O Supabase Auth entrega o pedido uma vez só: a
 * primeira leitura o prende a quem está logado e a segunda responde "não
 * encontrado" (medido em 16/12/2026, com o efeito rodando duas vezes no modo de
 * desenvolvimento do React). Quem ler de novo recebe a mesma promessa.
 */
const leituras = new Map<string, ReturnType<typeof lerDoSupabase>>();

function lerDoSupabase(authorizationId: string) {
  const supabase = createClient();
  return Promise.all([
    supabase.auth.oauth.getAuthorizationDetails(authorizationId),
    supabase.rpc('mcp_conexao_opcoes'),
  ]);
}

function lerPedido(authorizationId: string) {
  let leitura = leituras.get(authorizationId);
  if (!leitura) {
    leitura = lerDoSupabase(authorizationId);
    leituras.set(authorizationId, leitura);
  }
  return leitura;
}

/**
 * A pergunta: "o Claude pode entrar no CRM em seu nome, com estas permissões?".
 *
 * 1. Lê o pedido no Supabase Auth (`getAuthorizationDetails`) e as opções da
 *    pessoa no banco (`mcp_conexao_opcoes`). Se a pessoa já tinha permitido
 *    este aplicativo, o Supabase devolve a volta pronta e a tela só segue.
 * 2. Permitir: grava a conexão com as permissões marcadas
 *    (`mcp_conexao_autorizar`) e só depois aprova no Supabase Auth, que devolve
 *    o endereço de volta ao Claude com o código.
 * 3. Recusar: avisa o Supabase Auth, que devolve a volta com o erro.
 */
export function TelaConsentimento({ authorizationId }: { authorizationId: string }) {
  const [estado, setEstado] = useState<Estado>({ fase: 'lendo' });
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [enviando, setEnviando] = useState<'permitir' | 'recusar' | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    async function ler() {
      if (!authorizationId) {
        setEstado({
          fase: 'sem_pedido',
          frase: 'Este endereço abre pelo Claude. Volte ao Claude e clique em Conectar.',
        });
        return;
      }
      const [detalhes, opcoes] = await lerPedido(authorizationId);
      if (!vivo) return;
      if (detalhes.error || !detalhes.data) {
        setEstado({
          fase: 'sem_pedido',
          frase:
            'Este pedido de conexão venceu ou já foi usado. Volte ao Claude e clique em Conectar de novo.',
        });
        return;
      }
      if ('redirect_url' in detalhes.data) {
        // Já permitido antes: o Supabase aprovou sozinho e devolveu a volta.
        setEstado({ fase: 'voltando' });
        window.location.replace(detalhes.data.redirect_url);
        return;
      }
      if (opcoes.error || !opcoes.data) {
        setEstado({ fase: 'sem_pedido', frase: 'O CRM não respondeu agora. Recarregue a página.' });
        return;
      }
      const o = opcoes.data as unknown as OpcoesDaConexao;
      const d = detalhes.data;
      setMarcadas(permissoesIniciais(o.escopos));
      setEstado({
        fase: 'pergunta',
        pedido: {
          aplicativo: { id: d.client.id, nome: d.client.name?.trim() || 'Um aplicativo' },
          volta: voltaDoAplicativo(d.redirect_uri),
          opcoes: o,
        },
      });
    }
    ler().catch(() => {
      if (vivo)
        setEstado({ fase: 'sem_pedido', frase: 'O CRM não respondeu agora. Recarregue a página.' });
    });
    return () => {
      vivo = false;
    };
  }, [authorizationId]);

  async function permitir(pedido: Pedido) {
    setEnviando('permitir');
    setErro(null);
    try {
      const supabase = createClient();
      const gravada = await supabase.rpc('mcp_conexao_autorizar', {
        p_cliente: pedido.aplicativo.id,
        p_cliente_nome: pedido.aplicativo.nome,
        p_escopos: marcadas,
      });
      const r = (gravada.data ?? {}) as { ok?: boolean; motivo?: string };
      if (gravada.error || !r.ok) {
        setErro(fraseDaRecusaDaConexao(r.motivo));
        setEnviando(null);
        return;
      }
      const aprovada = await supabase.auth.oauth.approveAuthorization(authorizationId, {
        skipBrowserRedirect: true,
      });
      if (aprovada.error || !aprovada.data) {
        setErro(
          'O pedido venceu enquanto você escolhia. Volte ao Claude e clique em Conectar de novo.',
        );
        setEnviando(null);
        return;
      }
      setEstado({ fase: 'voltando' });
      window.location.replace(aprovada.data.redirect_url);
    } catch {
      setErro('O CRM não respondeu agora. Tente de novo em instantes.');
      setEnviando(null);
    }
  }

  async function recusar() {
    setEnviando('recusar');
    setErro(null);
    try {
      const recusada = await createClient().auth.oauth.denyAuthorization(authorizationId, {
        skipBrowserRedirect: true,
      });
      if (recusada.error || !recusada.data) {
        setEstado({
          fase: 'sem_pedido',
          frase: 'Pronto: o Claude não foi conectado. Pode fechar esta aba.',
        });
        return;
      }
      setEstado({ fase: 'voltando' });
      window.location.replace(recusada.data.redirect_url);
    } catch {
      setErro('O CRM não respondeu agora. Tente de novo em instantes.');
      setEnviando(null);
    }
  }

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-muted px-5 py-12">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
        <span className="pilula inline-flex items-center gap-2 py-1.5 pr-3.5 pl-1.5 text-xs text-foreground">
          <MarcaDaEmpresa className="size-5" />
          Tríade · {EMPRESA.nome}
        </span>

        {estado.fase === 'lendo' ? (
          <p className="mt-6 text-sm text-muted-foreground" aria-live="polite">
            Lendo o pedido de conexão…
          </p>
        ) : null}

        {estado.fase === 'voltando' ? (
          <p className="mt-6 text-sm text-muted-foreground" aria-live="polite">
            Voltando ao Claude…
          </p>
        ) : null}

        {estado.fase === 'sem_pedido' ? (
          <p className="mt-6 text-sm text-foreground" role="alert">
            {estado.frase}
          </p>
        ) : null}

        {estado.fase === 'pergunta' ? (
          <Pergunta
            pedido={estado.pedido}
            marcadas={marcadas}
            aoMarcar={(id, sim) =>
              setMarcadas((atual) =>
                sim ? [...new Set([...atual, id])] : atual.filter((x) => x !== id),
              )
            }
            enviando={enviando}
            erro={erro}
            aoPermitir={() => permitir(estado.pedido)}
            aoRecusar={recusar}
          />
        ) : null}
      </div>
    </main>
  );
}

function Pergunta({
  pedido,
  marcadas,
  aoMarcar,
  enviando,
  erro,
  aoPermitir,
  aoRecusar,
}: {
  pedido: Pedido;
  marcadas: string[];
  aoMarcar: (id: string, sim: boolean) => void;
  enviando: 'permitir' | 'recusar' | null;
  erro: string | null;
  aoPermitir: () => void;
  aoRecusar: () => void;
}) {
  const { aplicativo, volta, opcoes } = pedido;
  const quem = opcoes.nome ?? 'você';
  const papel = opcoes.papel ? (PAPEL[opcoes.papel] ?? opcoes.papel) : null;

  return (
    <>
      <h1 className="mt-6 text-xl font-medium text-balance">
        {aplicativo.nome} quer entrar no CRM
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Entrando como <span className="font-medium text-foreground">{quem}</span>
        {papel ? ` (${papel})` : ''}.
        {opcoes.pode_conectar
          ? ` Tudo o que o ${aplicativo.nome} fizer fica registrado em seu nome.`
          : ''}
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        Depois de permitir, você volta para{' '}
        <span className="font-medium text-foreground">{volta.host}</span>.
      </p>

      {!volta.doClaude ? (
        <div role="alert" className="mt-4 rounded-xl border border-transparent bg-quente-fundo p-4">
          <p className="text-sm font-medium text-quente-texto">
            Este pedido não volta para o Claude
          </p>
          <p className="mt-1.5 text-sm text-grafite-700 dark:text-grafite-300">
            Só permita se foi você que clicou em Conectar agora, num aplicativo que você conhece. Na
            dúvida, recuse.
          </p>
        </div>
      ) : null}

      {opcoes.pode_conectar ? (
        <fieldset className="mt-6">
          <legend className="text-sm font-medium">O que ele pode fazer</legend>
          <div className="mt-2 space-y-1">
            {opcoes.escopos.map((e) => (
              <label
                key={e.id}
                className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-md py-1.5 text-sm md:min-h-0"
              >
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                  checked={marcadas.includes(e.id)}
                  onChange={(ev) => aoMarcar(e.id, ev.target.checked)}
                />
                <span className="flex flex-col">
                  <span className="font-medium">{e.nome}</span>
                  <span className="text-xs text-muted-foreground">
                    {e.descricao}
                    {e.id === PERMISSAO_DE_ENVIO
                      ? ' Chega a clientes de verdade e não se desfaz; o Claude pede sua confirmação antes de cada envio.'
                      : ''}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <div role="alert" className="mt-6 rounded-xl border border-border bg-muted p-4">
          <p className="text-sm font-medium">Só admin e gestor conectam o Claude ao CRM</p>
          <p className="mt-1.5 text-sm text-muted-foreground">
            O Claude veria o que a sua conta não vê, como o telefone inteiro. Peça a alguém da
            gestão.
          </p>
        </div>
      )}

      {erro ? (
        <p className="mt-4 text-sm text-quente-texto" role="alert">
          {erro}
        </p>
      ) : null}

      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={aoRecusar} disabled={enviando !== null}>
          {enviando === 'recusar' ? 'Recusando…' : 'Recusar'}
        </Button>
        {opcoes.pode_conectar ? (
          <Button onClick={aoPermitir} disabled={enviando !== null || marcadas.length === 0}>
            {enviando === 'permitir' ? 'Permitindo…' : 'Permitir'}
          </Button>
        ) : null}
      </div>

      {opcoes.pode_conectar ? (
        <p className="mt-5 text-xs text-muted-foreground">
          Você desliga esta conexão quando quiser, em Ajustes → Integrações.
        </p>
      ) : null}
    </>
  );
}
