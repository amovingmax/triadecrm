/**
 * O que o cliente pergunta antes de comprar ou alugar (17/12/2026).
 *
 * O usuário aprovou o protótipo do "Novo anúncio" com a ficha que mostra tudo o
 * que o cliente costuma perguntar. As respostas moram em `anuncios.ficha`
 * (chave = a pergunta, valor = texto ou lista), que o banco só guarda e limpa
 * (`app.anuncio_ficha_limpa`). Quais perguntas existem, e em que tipo de imóvel,
 * é daqui: a tela e o painel "O que o cliente vai perguntar" leem a mesma lista.
 *
 * Nada disto vai ao portal: o arquivo do Canal Pro não lê a ficha.
 */
import { ehTerreno } from './regras-do-cartao';
import { type Negocio, tipoDeImovel } from './tipos';

/** As respostas: um texto (escolha única ou escrito) ou uma lista (várias escolhas). */
export type FichaDoAnuncio = Record<string, string | string[]>;

/** O tipo de imóvel visto pelas perguntas: cada família tem as suas. */
export type Familia = 'terreno' | 'casa' | 'apartamento' | 'comercial';

const APARTAMENTOS: ReadonlySet<string> = new Set([
  'apartamento',
  'cobertura',
  'flat',
  'kitnet',
  'studio',
  'loft',
]);

export function familiaDoTipo(tipo: string): Familia {
  if (ehTerreno(tipo)) return 'terreno';
  if (APARTAMENTOS.has(tipo)) return 'apartamento';
  return tipoDeImovel(tipo).grupo === 'Residencial' ? 'casa' : 'comercial';
}

/** "o terreno", "a casa"...: para o título da seção. */
export const NOME_DA_FAMILIA: Record<Familia, string> = {
  terreno: 'o terreno',
  casa: 'a casa',
  apartamento: 'o apartamento',
  comercial: 'a sala ou loja',
};

/**
 * Uma pergunta da ficha.
 *  - `uma`: escolha uma opção (clicar de novo desmarca);
 *  - `varias`: marque quantas quiser;
 *  - `texto` / `numero`: escreva.
 * `curta` é como ela aparece no painel do lado; sem `curta`, ela não entra lá.
 */
export type Pergunta = {
  chave: string;
  rotulo: string;
  forma: 'uma' | 'varias' | 'texto' | 'numero';
  opcoes?: readonly string[];
  exemplo?: string;
  dica?: string;
  curta?: string;
  /** Só aparece quando o anúncio é deste negócio. */
  so?: 'venda' | 'aluguel';
};

export type Bloco = 'valores' | 'endereco' | 'imovel' | 'situacao' | 'aluguel';

const SIM_NAO = ['Sim', 'Não'] as const;
const SOL = ['Nascente', 'Poente', 'Não sei'] as const;

const VALORES: readonly Pergunta[] = [
  { chave: 'condominio_inclui', rotulo: 'O condomínio inclui', forma: 'texto', exemplo: 'Água, gás, internet' },
  { chave: 'negociacao', rotulo: 'Aceita negociação', forma: 'uma', opcoes: SIM_NAO, curta: 'Tem negociação' },
  {
    chave: 'pagamento',
    rotulo: 'Formas de pagamento',
    forma: 'varias',
    opcoes: ['À vista', 'Financiamento', 'FGTS', 'Permuta', 'Parcelamento direto'],
    curta: 'Financiamento ou FGTS',
    so: 'venda',
  },
];

const ENDERECO: readonly Pergunta[] = [
  {
    chave: 'perto',
    rotulo: 'O que tem perto',
    forma: 'varias',
    opcoes: ['Praia', 'Mercado', 'Escola', 'Farmácia', 'Hospital', 'Shopping', 'Avenida principal', 'Parada de ônibus'],
    curta: 'O que tem perto',
  },
  {
    chave: 'distancia_praia',
    rotulo: 'Distância da praia',
    forma: 'uma',
    opcoes: ['Beira-mar', 'Até 500 m', '500 m a 2 km', 'Mais de 2 km'],
    curta: 'Distância da praia',
  },
];

const DO_IMOVEL: Record<Familia, readonly Pergunta[]> = {
  terreno: [
    { chave: 'topografia', rotulo: 'Plano ou inclinado', forma: 'uma', opcoes: ['Plano', 'Aclive', 'Declive'], curta: 'Plano ou declive' },
    { chave: 'loteamento', rotulo: 'Onde fica', forma: 'uma', opcoes: ['Loteamento aberto', 'Condomínio fechado'], curta: 'Loteamento ou condomínio' },
    { chave: 'na_rua', rotulo: 'Na rua tem', forma: 'varias', opcoes: ['Água', 'Energia', 'Esgoto', 'Calçamento', 'Iluminação'], curta: 'Água, luz e esgoto' },
    { chave: 'murado', rotulo: 'Murado', forma: 'uma', opcoes: ['Sim', 'Não', 'Em parte'], curta: 'Murado' },
    { chave: 'pode_construir', rotulo: 'O que pode construir', forma: 'texto', exemplo: 'Casa, comércio, até quantos andares', curta: 'O que pode construir' },
    {
      chave: 'restricao',
      rotulo: 'Restrição ou marinha',
      forma: 'varias',
      opcoes: ['Nenhuma', 'Duna ou APP', 'Terreno de marinha', 'Não sei'],
      dica: 'Pesa em terreno de praia e em Pipa.',
      curta: 'Restrição ambiental',
    },
  ],
  casa: [
    {
      chave: 'averbada',
      rotulo: 'Construção averbada',
      forma: 'uma',
      opcoes: ['Sim', 'Não', 'Em parte', 'Não sei'],
      dica: 'Sem averbação o banco não financia.',
      curta: 'Construção averbada',
    },
    { chave: 'vagas_cobertas', rotulo: 'Vagas cobertas', forma: 'uma', opcoes: ['Todas', 'Parte', 'Nenhuma'], curta: 'Vagas cobertas' },
    { chave: 'estado', rotulo: 'Estado', forma: 'uma', opcoes: ['Nova', 'Boa', 'Precisa de reforma'], curta: 'Estado da casa' },
    { chave: 'sol', rotulo: 'Posição do sol', forma: 'uma', opcoes: SOL, curta: 'Nascente ou poente' },
    { chave: 'fica_no_imovel', rotulo: 'O que fica no imóvel', forma: 'texto', exemplo: 'Armários, ar-condicionado, cortinas', curta: 'O que fica no imóvel' },
    { chave: 'seguranca', rotulo: 'Segurança', forma: 'varias', opcoes: ['Cerca elétrica', 'Alarme', 'Câmeras', 'Rua tranquila'], curta: 'Segurança' },
    { chave: 'agua_energia', rotulo: 'Água e energia', forma: 'varias', opcoes: ['Cisterna', 'Poço', 'Energia solar'] },
  ],
  apartamento: [
    { chave: 'andar', rotulo: 'Andar', forma: 'numero', curta: 'Andar' },
    { chave: 'sol', rotulo: 'Posição do sol', forma: 'uma', opcoes: SOL, curta: 'Nascente ou poente' },
    { chave: 'lado', rotulo: 'Lado do prédio', forma: 'uma', opcoes: ['Frente', 'Fundos', 'Lateral'], curta: 'Frente ou fundos' },
    { chave: 'vagas_tipo', rotulo: 'Como são as vagas', forma: 'varias', opcoes: ['Cobertas', 'Soltas', 'Presas'], curta: 'Vagas soltas ou presas' },
    { chave: 'mobilia', rotulo: 'Mobília', forma: 'uma', opcoes: ['Mobiliado', 'Semimobiliado', 'Vazio'], curta: 'Mobiliado' },
    { chave: 'ano_predio', rotulo: 'Ano do prédio', forma: 'numero', exemplo: '2015', curta: 'Idade do prédio' },
    { chave: 'construtora', rotulo: 'Construtora', forma: 'texto' },
    {
      chave: 'temporada',
      rotulo: 'Aluguel por temporada',
      forma: 'uma',
      opcoes: ['Pode', 'Não pode', 'Não sei'],
      dica: 'Pergunta de quem compra para investir.',
      curta: 'Pode Airbnb',
    },
  ],
  comercial: [
    { chave: 'andar', rotulo: 'Andar', forma: 'texto', exemplo: 'Térreo, 3º andar', curta: 'Andar ou térreo' },
    { chave: 'frente_rua', rotulo: 'De frente para a rua', forma: 'uma', opcoes: SIM_NAO, curta: 'De frente para a rua' },
    { chave: 'banheiro_privativo', rotulo: 'Banheiro privativo', forma: 'uma', opcoes: SIM_NAO, curta: 'Banheiro privativo' },
    { chave: 'energia', rotulo: 'Energia', forma: 'uma', opcoes: ['Monofásica', 'Trifásica', 'Não sei'], curta: 'Energia trifásica' },
    { chave: 'atividades', rotulo: 'O que pode funcionar', forma: 'texto', exemplo: 'Clínica, escritório, restaurante', curta: 'O que pode funcionar' },
    { chave: 'luvas', rotulo: 'Luvas (ponto)', forma: 'numero', exemplo: '0 se não cobra', curta: 'Luvas' },
    { chave: 'movimento', rotulo: 'Movimento da rua', forma: 'uma', opcoes: ['Baixo', 'Médio', 'Alto'], curta: 'Movimento da rua' },
  ],
};

const SITUACAO: readonly Pergunta[] = [
  {
    chave: 'documentacao',
    rotulo: 'Documentação',
    forma: 'uma',
    opcoes: ['Escritura registrada', 'Só contrato', 'Posse', 'Em inventário'],
    curta: 'Documentação',
  },
  {
    chave: 'matricula',
    rotulo: 'Dívida, penhora ou problema na matrícula',
    forma: 'uma',
    opcoes: ['Nenhum', 'Tem', 'Não sei'],
    curta: 'Problema na matrícula',
  },
  { chave: 'ocupacao', rotulo: 'Ocupação', forma: 'uma', opcoes: ['Desocupado', 'Mora o dono', 'Alugado'], curta: 'Desocupado ou alugado' },
  { chave: 'livre_em', rotulo: 'Livre para entrar em', forma: 'texto', exemplo: 'Imediato ou dd/mm/aaaa', curta: 'Quando pode entrar' },
  { chave: 'visitas', rotulo: 'Visitas', forma: 'texto', exemplo: 'Dias, horários e com quem está a chave', curta: 'Quando pode visitar' },
];

const ALUGUEL: readonly Pergunta[] = [
  {
    chave: 'garantia',
    rotulo: 'Garantia aceita',
    forma: 'varias',
    opcoes: ['Fiador', 'Caução', 'Seguro-fiança', 'Título de capitalização'],
    curta: 'Garantia',
  },
  { chave: 'prazo_contrato', rotulo: 'Prazo do contrato', forma: 'uma', opcoes: ['12 meses', '30 meses', 'A combinar'], curta: 'Prazo do contrato' },
];

const temVenda = (n: Negocio) => n !== 'aluguel';
const temAluguel = (n: Negocio) => n !== 'venda';

/** As perguntas de um bloco, para este tipo e este negócio. */
export function perguntasDoBloco(bloco: Bloco, tipo: string, negocio: Negocio): Pergunta[] {
  const lista =
    bloco === 'valores'
      ? VALORES
      : bloco === 'endereco'
        ? ENDERECO
        : bloco === 'imovel'
          ? DO_IMOVEL[familiaDoTipo(tipo)]
          : bloco === 'situacao'
            ? SITUACAO
            : temAluguel(negocio)
              ? ALUGUEL
              : [];
  return lista.filter(
    (p) => !p.so || (p.so === 'venda' ? temVenda(negocio) : temAluguel(negocio)),
  );
}

const BLOCOS: readonly Bloco[] = ['valores', 'endereco', 'imovel', 'situacao', 'aluguel'];

/** Todas as perguntas que a tela mostra para este tipo e negócio, na ordem da tela. */
export function perguntasDaTela(tipo: string, negocio: Negocio): Pergunta[] {
  return BLOCOS.flatMap((b) => perguntasDoBloco(b, tipo, negocio));
}

export function respondida(v: string | string[] | undefined): boolean {
  if (Array.isArray(v)) return v.length > 0;
  return typeof v === 'string' && v.trim() !== '';
}

/**
 * A ficha que vai ao banco: só as perguntas que a tela mostra agora (trocar de
 * terreno para casa não leva "topografia" junto), sem resposta vazia.
 */
export function fichaParaSalvar(
  ficha: FichaDoAnuncio,
  tipo: string,
  negocio: Negocio,
): FichaDoAnuncio {
  const saida: FichaDoAnuncio = {};
  for (const p of perguntasDaTela(tipo, negocio)) {
    const v = ficha[p.chave];
    if (!respondida(v)) continue;
    saida[p.chave] = Array.isArray(v) ? v : v!.trim();
  }
  return saida;
}

/** A ficha que veio do banco, só com o que a tela entende (texto ou lista de textos). */
export function fichaDoBanco(bruta: unknown): FichaDoAnuncio {
  if (!bruta || typeof bruta !== 'object' || Array.isArray(bruta)) return {};
  const saida: FichaDoAnuncio = {};
  for (const [k, v] of Object.entries(bruta as Record<string, unknown>)) {
    if (typeof v === 'string') saida[k] = v;
    else if (Array.isArray(v)) saida[k] = v.filter((x): x is string => typeof x === 'string');
  }
  return saida;
}

/** Marca ou desmarca uma opção, como a tela faz no clique. */
export function marcarOpcao(
  atual: string | string[] | undefined,
  forma: Pergunta['forma'],
  opcao: string,
): string | string[] {
  if (forma === 'varias') {
    const lista = Array.isArray(atual) ? atual : [];
    return lista.includes(opcao) ? lista.filter((o) => o !== opcao) : [...lista, opcao];
  }
  return atual === opcao ? '' : opcao;
}
