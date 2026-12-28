// deno test supabase/functions/ig-webhook/
import { emMilissegundos, extrairDoDirect } from './extrair.ts';
import { eDaMeta, tipoDoArquivo } from '../_compartilhado/instagram.ts';

function assertEquals(real: unknown, esperado: unknown, msg = ''): void {
  const a = JSON.stringify(real);
  const b = JSON.stringify(esperado);
  if (a !== b) throw new Error(`${msg}\n  veio     ${a}\n  esperado ${b}`);
}

const CONTA = '17841400000000001';
const ANA = '900000000000001';
const EM = 1_798_470_000_000;

function lote(evento: Record<string, unknown>, daConta = false) {
  return {
    object: 'instagram',
    entry: [
      {
        id: CONTA,
        time: EM,
        messaging: [
          {
            sender: { id: daConta ? CONTA : ANA },
            recipient: { id: daConta ? ANA : CONTA },
            timestamp: EM,
            ...evento,
          },
        ],
      },
    ],
  };
}

Deno.test('texto do cliente', () => {
  assertEquals(extrairDoDirect(lote({ message: { mid: 'm1', text: 'Oi, o lote ainda está à venda?' } })), {
    itens: [
      {
        tipo: 'mensagem',
        conta: CONTA,
        pessoa: ANA,
        em: EM,
        mid: 'm1',
        nosso: false,
        texto: 'Oi, o lote ainda está à venda?',
        partes: [{ tipo: 'texto' }],
      },
    ],
    ignorados: [],
  });
});

Deno.test('o eco troca os lados: a pessoa continua sendo o cliente', () => {
  const { itens } = extrairDoDirect(lote({ message: { mid: 'm2', text: 'Está sim!', is_echo: true } }, true));
  assertEquals([itens[0].pessoa, itens[0].nosso], [ANA, true]);
});

Deno.test('duas fotos na mesma mensagem viram duas partes', () => {
  const { itens } = extrairDoDirect(
    lote({
      message: {
        mid: 'm3',
        attachments: [
          { type: 'image', payload: { url: 'https://lookaside.fbsbx.com/a' } },
          { type: 'image', payload: { url: 'https://lookaside.fbsbx.com/b' } },
        ],
      },
    }),
  );
  assertEquals(itens[0].partes, [
    { tipo: 'imagem', url: 'https://lookaside.fbsbx.com/a' },
    { tipo: 'imagem', url: 'https://lookaside.fbsbx.com/b' },
  ]);
});

Deno.test('resposta a story leva o texto e o endereço do story, sem copiar o arquivo', () => {
  const { itens } = extrairDoDirect(
    lote({
      message: { mid: 'm4', text: 'Quanto custa?', reply_to: { story: { id: 's1', url: 'https://cdninstagram.com/s' } } },
    }),
  );
  assertEquals(
    [itens[0].texto, itens[0].resposta_a_story, itens[0].partes],
    ['Quanto custa?', true, [{ tipo: 'texto', link: 'https://cdninstagram.com/s' }]],
  );
});

Deno.test('publicação e menção em story guardam só o endereço', () => {
  const de = (type: string) =>
    extrairDoDirect(lote({ message: { mid: 'x', attachments: [{ type, payload: { url: 'https://cdninstagram.com/p' } }] } }))
      .itens[0].partes;
  assertEquals(de('ig_reel'), [{ tipo: 'publicacao', link: 'https://cdninstagram.com/p' }]);
  assertEquals(de('story_mention'), [{ tipo: 'story', link: 'https://cdninstagram.com/p' }]);
});

Deno.test('tipo desconhecido e mensagem não suportada entram como "outro", com o aviso cru', () => {
  const novo = extrairDoDirect(lote({ message: { mid: 'm5', attachments: [{ type: 'coisa_nova', payload: {} }] } }));
  assertEquals([novo.itens[0].partes, novo.itens[0].bruto !== undefined], [[{ tipo: 'outro' }], true]);
  const semSuporte = extrairDoDirect(lote({ message: { mid: 'm6', is_unsupported: true } }));
  assertEquals(semSuporte.itens[0].partes, [{ tipo: 'outro' }]);
});

Deno.test('apagada, reação, reação tirada, edição, leitura e botão', () => {
  const um = (evento: Record<string, unknown>) => extrairDoDirect(lote(evento)).itens[0];
  assertEquals(um({ message: { mid: 'm1', is_deleted: true } }).tipo, 'apagada');
  assertEquals(um({ reaction: { mid: 'm1', action: 'react', reaction: 'love', emoji: '😍' } }).emoji, '😍');
  assertEquals(um({ reaction: { mid: 'm1', action: 'unreact' } }).emoji, '');
  assertEquals(um({ message_edit: { mid: 'm1', text: 'novo', num_edit: 1 } }).texto, 'novo');
  assertEquals(um({ read: { mid: 'm1' } }).tipo, 'leitura');
  assertEquals(um({ postback: { mid: 'm7', title: 'Ver lotes', payload: 'LOTES' } }).texto, 'Ver lotes');
});

Deno.test('quem veio de anúncio leva o anúncio junto', () => {
  const { itens } = extrairDoDirect(
    lote({ message: { mid: 'm8', text: 'oi', referral: { source: 'ADS', ad_id: '120', type: 'OPEN_THREAD' } } }),
  );
  assertEquals(itens[0].anuncio, { source: 'ADS', ad_id: '120', type: 'OPEN_THREAD' });
});

Deno.test('o que não é direct fica de fora, e diz por quê', () => {
  assertEquals(extrairDoDirect({ object: 'whatsapp_business_account', entry: [] }).ignorados, [
    'object:whatsapp_business_account',
  ]);
  assertEquals(
    extrairDoDirect({ object: 'instagram', entry: [{ id: CONTA, changes: [{ field: 'comments' }] }] }).ignorados,
    ['changes:comments'],
  );
  assertEquals(extrairDoDirect(null).ignorados, ['corpo_nao_e_objeto']);
  assertEquals(extrairDoDirect(lote({ typing: {} })).ignorados, ['evento:typing']);
});

Deno.test('hora em segundos ou em milissegundos', () => {
  assertEquals(emMilissegundos(1_798_470_000), EM);
  assertEquals(emMilissegundos(EM), EM);
  assertEquals(emMilissegundos(undefined, String(EM)), EM);
});

Deno.test('só busca arquivo em servidor da Meta', () => {
  assertEquals(eDaMeta('https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1'), true);
  assertEquals(eDaMeta('https://scontent-gru1-1.cdninstagram.com/x.jpg'), true);
  for (const ruim of [
    'http://lookaside.fbsbx.com/x',
    'https://fbcdn.net.exemplo.com/x',
    'https://exemplofbcdn.net/x',
    'https://169.254.169.254/x',
    'https://a@fbcdn.net/x',
    'nada',
  ]) {
    assertEquals(eDaMeta(ruim), false, ruim);
  }
});

Deno.test('o tipo do arquivo cabe no balde', () => {
  assertEquals(tipoDoArquivo('image/jpeg; charset=x', 'imagem'), { mime: 'image/jpeg', extensao: 'jpg' });
  assertEquals(tipoDoArquivo('video/mp4', 'audio'), { mime: 'audio/mp4', extensao: 'm4a' });
  assertEquals(tipoDoArquivo('text/html', 'arquivo'), { mime: 'application/octet-stream', extensao: 'bin' });
  assertEquals(tipoDoArquivo(null, 'imagem'), { mime: 'application/octet-stream', extensao: 'bin' });
});
