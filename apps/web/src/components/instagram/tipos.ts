/** O direct do Instagram no CRM (28/12/2026, só na Imova): as linhas como o banco entrega. */

export type ConversaDoDirect = {
  id: string;
  username: string | null;
  nome: string | null;
  atendente_id: string | null;
  ultima_em: string | null;
  ultima_recebida_em: string | null;
  resumo: string | null;
  /** A última mensagem foi nossa. */
  resumo_nosso: boolean;
  nao_lidas: number;
  /** Quando a pessoa pediu para parar: o CRM não manda mais nada. */
  nao_quer_em: string | null;
};

export type TipoNoDirect =
  'texto' | 'imagem' | 'video' | 'audio' | 'arquivo' | 'story' | 'publicacao' | 'outro';

export type MensagemDoDirect = {
  id: string;
  mid: string | null;
  parte: number;
  direcao: 'in' | 'out';
  /** `instagram`: a equipe respondeu pelo próprio aplicativo. */
  origem: 'cliente' | 'crm' | 'instagram';
  tipo: TipoNoDirect;
  situacao: 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'received';
  texto: string | null;
  link: string | null;
  media_path: string | null;
  midia_tentativas: number;
  responde_a_mid: string | null;
  resposta_a_story: boolean;
  reacao: string | null;
  enviada_por: string | null;
  erro: string | null;
  anuncio: Record<string, unknown> | null;
  criada_em: string;
  editada_em: string | null;
  apagada_em: string | null;
};

export type ContaDoDirect = {
  id: string;
  username: string | null;
  erro: string | null;
};
