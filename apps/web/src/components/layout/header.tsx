import Link from 'next/link';
import { Suspense } from 'react';

import { BotaoDoAssistente } from '@/components/assistente';
import { VigiaDeDecisoes } from '@/components/decisoes/vigia-de-decisoes';
import { PaletaComandos } from '@/components/layout/paleta-comandos';
import { SeletorDaPessoa } from '@/components/layout/seletor-da-pessoa';
import { UserMenu } from '@/components/layout/user-menu';
import { Logo, NOME_DA_MARCA } from '@/components/logo';
import { AlternadorTema } from '@/components/tema/alternador-tema';
import { VigiaDeVisitas } from '@/components/visitas/vigia-de-visitas';
import { type Sessao } from '@/lib/auth/session';
import { EMPRESA } from '@/lib/empresa';

/**
 * Cabeçalho fixo de 56px (o teto da densidade 7: a lista é que precisa da altura).
 * Traz a marca no celular, onde não há lateral; a paleta de comandos com a dica da
 * tecla; a troca de tema; e o usuário com nome, papel e saída.
 *
 * `superficie-vidro` é o acabamento do template: a base a 80% com desfoque e uma
 * hairline embaixo, no lugar de uma borda cheia. A lista passa por baixo do
 * cabeçalho enquanto rola, e a linha fina separa sem desenhar uma segunda régua.
 *
 * A marca também é um alvo de toque (leva ao "Meu dia") e por isso carrega a caixa
 * de 44px dos outros controles do cabeçalho: `.toque` só dá a resposta tátil, não
 * dá tamanho, e sem a caixa o alvo era o do próprio SVG (35x28px). O `-ml-1.5`
 * devolve a folga que a caixa acrescenta, para o "K" ficar onde já estava.
 *
 * Os avisos que esperam um admin (só na Imova) moram aqui desde 29/12/2026: "Decisões"
 * (25/11/2026) e "Visitas" (24/11/2026), cada um um botão com o número, que só existe
 * enquanto há o que decidir (`components/avisos/aviso-no-topo.tsx`).
 *
 * O botão do Assistente Imova (30/12/2026, só admin e só na Imova) abre o chat em que se
 * pedem mensagens e perguntas à IA (`components/assistente`).
 */
export function Header({ sessao }: { sessao: Sessao }) {
  return (
    // 72px no desktop (Tríade Design System, 29/09/2026): a mesma altura do
    // quadrado da marca no trilho, para o cabeçalho e o trilho começarem na
    // mesma linha. No celular fica em 56px, porque lá cada pixel de altura sai
    // da lista. `superficie-vidro` já é a tela a 82% com desfoque, que é o que
    // o sistema pede para o cabeçalho grudado.
    <header className="superficie-vidro sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 px-3 md:h-[72px] md:px-5">
      <Link
        href="/meu-dia"
        className="toque -ml-1.5 inline-flex h-11 min-w-11 items-center justify-center md:hidden"
        aria-label={`${NOME_DA_MARCA}, ir para Meu dia`}
        title="Meu dia"
      >
        <Logo somenteIcone className="sm:hidden" />
        <Logo className="hidden sm:inline-flex" />
      </Link>

      <PaletaComandos papel={sessao.papel} />

      <div className="ml-auto flex items-center gap-1 max-sm:has-[[data-aviso-no-topo]]:gap-0">
        <VigiaDeDecisoes
          usuarioId={sessao.id}
          ligado={EMPRESA.modulos.avisoDeDecisao && sessao.papel === 'admin'}
        />
        <VigiaDeVisitas
          usuarioId={sessao.id}
          usuarioNome={sessao.nome}
          ligado={EMPRESA.modulos.visitaPedida && sessao.papel === 'admin'}
        />
        {EMPRESA.modulos.assistente && sessao.papel === 'admin' ? (
          <BotaoDoAssistente className="mx-1" />
        ) : null}
        <Suspense fallback={null}>
          <SeletorDaPessoa />
        </Suspense>
        {/* Com os dois avisos, a barra do celular não comporta tudo: a troca de tema cede o
            lugar até um deles ser resolvido. */}
        <div className="max-sm:[[data-aviso-no-topo]~[data-aviso-no-topo]~&]:hidden">
          <AlternadorTema />
        </div>
        <UserMenu sessao={sessao} />
      </div>
    </header>
  );
}
