'use client';

import { useId, useState } from 'react';
import { CalendarClock, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { excluirTarefa } from '@/components/exclusao/acoes';

import { recadoDoMotivo } from '../acoes-reuniao';
import { recadoDoImovel } from '../imovel-da-visita';
import { marcarVisitaComImovel } from '../imovel-da-visita-dados';
import {
  diaDoInstante,
  ehFimDeSemana,
  horaEmNatal,
  MINUTOS_SEM_FIM,
  type Compromisso,
  type Dia,
} from '../tipos';

/**
 * Remarcar a visita que ainda não aconteceu (29/12/2026). A reunião já tinha o "Remarcar"
 * dela; a visita só saía por Excluir, e quem "pediu para remarcar" ficava sem saída.
 *
 * Usa as duas funções de sempre, nesta ordem: marca a nova (com o mesmo imóvel, cliente e
 * quem atende; o banco recusa horário ocupado, fim de semana e feriado) e só depois tira a
 * antiga. Se a segunda falhar, sobra uma visita a mais, nunca uma a menos.
 *
 * A do Calendly fica de fora: lá, remarcar cancela o agendamento do cliente por e-mail.
 */
export function podeRemarcarVisita(c: Compromisso): boolean {
  return (
    c.tipo === 'visita' &&
    !c.concluido &&
    !c.peloCalendly &&
    !c.naoContatar &&
    !c.reuniaoId &&
    (c.imovel ?? null) !== null
  );
}

export function RemarcarVisita({
  compromisso: c,
  hoje,
  feriados,
  aoRemarcar,
}: {
  compromisso: Compromisso;
  hoje: Dia;
  feriados: readonly string[];
  /** Remarcada: a tela vai para o dia novo. */
  aoRemarcar: (dia: Dia) => void;
}) {
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <Button variant="outline" className="toque h-11 lg:h-10" onClick={() => setAberta(true)}>
        <CalendarClock aria-hidden="true" />
        Remarcar
      </Button>
      {aberta ? (
        <Janela
          c={c}
          hoje={hoje}
          feriados={feriados}
          aoFechar={() => setAberta(false)}
          aoRemarcar={aoRemarcar}
        />
      ) : null}
    </>
  );
}

function Janela({
  c,
  hoje,
  feriados,
  aoFechar,
  aoRemarcar,
}: {
  c: Compromisso;
  hoje: Dia;
  feriados: readonly string[];
  aoFechar: () => void;
  aoRemarcar: (dia: Dia) => void;
}) {
  const id = useId();
  const [dia, setDia] = useState<Dia>(diaDoInstante(c.quando));
  const [hora, setHora] = useState(horaEmNatal(c.quando));
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function gravar() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) {
      setErro('Escolha o dia e a hora.');
      return;
    }
    if (ehFimDeSemana(dia) || feriados.includes(dia)) {
      setErro(recadoDoMotivo('dia_nao_util'));
      return;
    }
    // Hora de Natal, dita com o fuso: o aparelho pode estar noutro.
    const inicio = `${dia}T${hora}:00-03:00`;
    const distancia = Math.abs(Date.parse(inicio) - Date.parse(c.quando)) / 60_000;
    if (distancia < MINUTOS_SEM_FIM.visita) {
      setErro(
        `Escolha um horário a pelo menos ${MINUTOS_SEM_FIM.visita} minutos do atual, que ainda ocupa a agenda.`,
      );
      return;
    }
    setGravando(true);
    setErro(null);
    const nova = await marcarVisitaComImovel({
      organizationId: c.organizationId,
      dealId: c.dealId,
      inicio,
      donoId: c.responsavelId,
      anuncioId: c.imovel?.anuncioId ?? null,
      endereco: c.imovel?.endereco ?? null,
    });
    if (!nova.ok) {
      setGravando(false);
      setErro(
        nova.motivo === 'horario_ocupado'
          ? `Já existe compromisso nesse horário: ${nova.conflitos.map((x) => x.titulo).join(', ')}.`
          : nova.motivo === 'visita_sem_imovel' || nova.motivo === 'anuncio_invalido'
            ? recadoDoImovel(nova.motivo)
            : recadoDoMotivo(nova.motivo),
      );
      return;
    }
    const saiu = await excluirTarefa(c.taskId, 'Remarcada');
    setGravando(false);
    if (saiu.ok) toast.success('Visita remarcada. Avise o cliente pela conversa.');
    else {
      toast.warning('A visita nova foi marcada, mas a antiga continua na agenda.', {
        description: 'Abra a antiga e toque em Excluir.',
        duration: 12_000,
      });
    }
    aoFechar();
    aoRemarcar(dia);
  }

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && !gravando && aoFechar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remarcar a visita</DialogTitle>
          <DialogDescription>
            {c.organizacao}. O imóvel e quem atende continuam os mesmos. O CRM não avisa o cliente:
            combine pela conversa.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <label
            htmlFor={`${id}-dia`}
            className="flex min-w-0 flex-col gap-1.5 text-sm font-medium"
          >
            Dia
            <Input
              id={`${id}-dia`}
              type="date"
              min={hoje}
              value={dia}
              onChange={(e) => {
                setDia(e.target.value);
                setErro(null);
              }}
              className="h-11"
            />
          </label>
          <label
            htmlFor={`${id}-hora`}
            className="flex min-w-0 flex-col gap-1.5 text-sm font-medium"
          >
            Hora
            <Input
              id={`${id}-hora`}
              type="time"
              step={300}
              value={hora}
              onChange={(e) => {
                setHora(e.target.value);
                setErro(null);
              }}
              className="h-11"
            />
          </label>
        </div>
        {erro ? (
          <p role="alert" className="text-sm text-destructive-texto">
            {erro}
          </p>
        ) : null}
        <Button className="toque h-11" disabled={gravando} onClick={() => void gravar()}>
          {gravando ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          Remarcar
        </Button>
      </DialogContent>
    </Dialog>
  );
}
