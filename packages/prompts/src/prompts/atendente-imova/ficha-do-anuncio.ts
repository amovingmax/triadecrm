/**
 * A ficha do anúncio na linha do imóvel (17/12/2026, só Imova).
 *
 * Pedido do usuário: "a IA que atende deve ler as fichas de todos os anúncios, inclusive
 * dos que ainda virão: é dali que ela tira as informações para responder os leads". A
 * ficha é o que a equipe preenche no "Novo anúncio" (`anuncios.ficha`, chave → resposta);
 * o banco a manda crua em `app.ia_atendente_imoveis` e aqui ela vira uma linha legível.
 *
 * Os rótulos são os da IA, mais explícitos que os da tela ("Fica em loteamento ou
 * condomínio" em vez de "Onde fica"). Toda pergunta da tela tem rótulo aqui: o teste do
 * site (`perguntas-do-cliente.test.ts`) confere. Chave que não estiver aqui ainda entra,
 * com o nome da chave, para nenhuma resposta ficar de fora.
 */
import { semTelefone } from './v1';

export const ROTULOS_DA_FICHA: Readonly<Record<string, string>> = {
  // Valores
  condominio_inclui: 'O condomínio inclui',
  negociacao: 'Aceita negociação',
  pagamento: 'Formas de pagamento aceitas',
  // Endereço
  perto: 'O que tem perto',
  distancia_praia: 'Distância da praia',
  // Terreno
  topografia: 'Terreno plano ou inclinado',
  loteamento: 'Fica em loteamento ou condomínio',
  na_rua: 'Na rua tem',
  murado: 'Murado',
  pode_construir: 'O que pode construir',
  restricao: 'Restrição ambiental ou de marinha',
  // Casa
  averbada: 'Construção averbada (sem averbação o banco não financia)',
  vagas_cobertas: 'Vagas cobertas',
  estado: 'Estado de conservação',
  sol: 'Posição do sol',
  fica_no_imovel: 'O que fica no imóvel',
  seguranca: 'Segurança',
  agua_energia: 'Água e energia',
  // Apartamento
  andar: 'Andar',
  lado: 'Lado do prédio',
  vagas_tipo: 'Como são as vagas',
  mobilia: 'Mobília',
  ano_predio: 'Ano do prédio',
  construtora: 'Construtora',
  temporada: 'Aluguel por temporada (Airbnb)',
  // Comercial
  frente_rua: 'De frente para a rua',
  banheiro_privativo: 'Banheiro privativo',
  energia: 'Energia elétrica',
  atividades: 'O que pode funcionar no imóvel',
  luvas: 'Luvas do ponto (R$)',
  movimento: 'Movimento da rua',
  // Documentação e situação
  documentacao: 'Documentação',
  matricula: 'Dívida, penhora ou problema na matrícula',
  ocupacao: 'Ocupação',
  livre_em: 'Livre para entrar em',
  visitas: 'Visitas',
  // Para quem aluga
  garantia: 'Garantia aceita no aluguel',
  prazo_contrato: 'Prazo do contrato de aluguel',
};

const ORDEM = new Map(Object.keys(ROTULOS_DA_FICHA).map((chave, i) => [chave, i] as const));

/** "Não sei" é o mesmo que não respondido: a IA não deve repetir a dúvida da equipe. */
const NAO_SABE = /^não sei$/i;

/** Problema na matrícula não se explica por mensagem: quem conta é a equipe. */
const AVISO_DA_MATRICULA = ' (não detalhe ao cliente; passe a conversa para a equipe)';

function respostas(valor: unknown): string[] {
  const lista = Array.isArray(valor) ? valor : [valor];
  return lista
    .filter((v): v is string | number => typeof v === 'string' || typeof v === 'number')
    .map((v) => semTelefone(String(v).replace(/\s+/g, ' ').trim()))
    .filter((v) => v !== '' && !NAO_SABE.test(v));
}

/**
 * A ficha numa linha: "Rótulo: resposta; Rótulo: a, b". Ordem fixa (a dos rótulos, e as
 * chaves desconhecidas no fim, em ordem alfabética), porque o cache do modelo depende de
 * cada byte. Ficha vazia, ou só com "Não sei", dá null.
 */
export function linhaDaFicha(ficha: unknown): string | null {
  if (ficha === null || typeof ficha !== 'object' || Array.isArray(ficha)) return null;
  const pares = Object.entries(ficha as Record<string, unknown>)
    .map(([chave, valor]) => ({ chave, valores: respostas(valor) }))
    .filter((p) => p.valores.length > 0)
    .sort((a, b) => {
      const oa = ORDEM.get(a.chave) ?? Number.MAX_SAFE_INTEGER;
      const ob = ORDEM.get(b.chave) ?? Number.MAX_SAFE_INTEGER;
      return oa !== ob ? oa - ob : a.chave.localeCompare(b.chave);
    });
  if (pares.length === 0) return null;
  return pares
    .map(({ chave, valores }) => {
      const rotulo = ROTULOS_DA_FICHA[chave] ?? chave.replace(/_/g, ' ');
      const aviso =
        chave === 'matricula' && valores.some((v) => /^tem$/i.test(v)) ? AVISO_DA_MATRICULA : '';
      return `${rotulo}: ${valores.join(', ')}${aviso}`;
    })
    .join('; ');
}

const METROS = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** As medidas do terreno ("12,5 m de frente × 30 m de fundo"); sem nenhuma, null. */
export function medidasDoTerreno(
  largura: number | null | undefined,
  comprimento: number | null | undefined,
): string | null {
  const ok = (v: number | null | undefined): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0;
  const partes: string[] = [];
  if (ok(largura)) partes.push(`${METROS.format(largura)} m de frente`);
  if (ok(comprimento)) partes.push(`${METROS.format(comprimento)} m de fundo`);
  return partes.length > 0 ? `medidas ${partes.join(' × ')}` : null;
}
