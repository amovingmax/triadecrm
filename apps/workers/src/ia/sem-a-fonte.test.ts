import { describe, expect, it } from 'vitest';

import { semAFonte } from './sem-a-fonte';

describe('a fala sem a fonte (29/12/2026)', () => {
  it.each([
    // A resposta real de 29/12, 16h16.
    [
      'Pelo que está escrito, o aluguel de R$ 1.600 por mês é só da sala. O condomínio, em média R$ 188, e a energia são cobrados à parte, e IPTU não é cobrado.',
      'O aluguel de R$ 1.600 por mês é só da sala. O condomínio, em média R$ 188, e a energia são cobrados à parte, e IPTU não é cobrado.',
    ],
    ['Boa tarde! Pelo que consta aqui na ficha, a vista é para a rua.', 'Boa tarde! A vista é para a rua.'],
    ['Pelo que tenho aqui, são 6 lotes.', 'São 6 lotes.'],
    ['Segundo o anúncio, ele é escriturado.', 'Ele é escriturado.'],
    ['De acordo com a descrição do imóvel, são 3 suítes.', 'São 3 suítes.'],
    ['Olá!\nConforme o nosso cadastro, é no primeiro andar.', 'Olá!\nÉ no primeiro andar.'],
    ['O aluguel, pelo que está escrito, é só da sala.', 'O aluguel é só da sala.'],
    ['O aluguel é só da sala, pelo que está escrito aqui.', 'O aluguel é só da sala.'],
    ['O IPTU não é cobrado, conforme consta no anúncio. Quer as fotos?', 'O IPTU não é cobrado. Quer as fotos?'],
  ])('tira a menção e guarda o fato: %s', (veio, sai) => {
    expect(semAFonte(veio)).toBe(sai);
  });

  it.each([
    // Respostas reais de 22 e 25/12.
    [
      'Sobre o muro e o terreno ao lado, não tenho essa informação escrita aqui. Vou verificar e te retorno.',
      'Sobre o muro e o terreno ao lado, vou verificar e te retorno.',
    ],
    [
      'Sobre vista para a praia, não tenho essa informação escrita; vou verificar e te retorno por aqui.',
      'Sobre vista para a praia, vou verificar e te retorno por aqui.',
    ],
  ])('a dúvida vira só a promessa, com o assunto: %s', (veio, sai) => {
    expect(semAFonte(veio)).toBe(sai);
  });

  it.each([
    'Pelo que você me contou, a de 17 m² serve bem.',
    'Pelo que vi, você procura uma sala no térreo.',
    'Você viu o anúncio do terreno em Pipa?',
    'Segundo o proprietário, dá para visitar no sábado.',
    'A energia varia conforme o consumo de cada sala.',
    'O segundo lote tem 1.072 m².',
    'O valor do IPTU eu ainda não tenho. Vou confirmar e te retorno por aqui.',
    'Hoje não temos outra sala. Quer que eu anote o que você procura?',
    'Conforme o combinado, seguem as fotos.',
    'A escritura fica registrada no cartório.',
    'Lote 02, 1.072 m², R$ 268.000. Lote 03, 1.241 m², R$ 310.250.',
    'Até onde sei, a água é da rede.',
    '',
  ])('não mexe no que é conversa: %s', (texto) => {
    expect(semAFonte(texto)).toBe(texto);
  });

  it('se só sobrar pontuação, devolve o que veio', () => {
    expect(semAFonte('Pelo que está escrito, .')).toBe('Pelo que está escrito, .');
  });
});
