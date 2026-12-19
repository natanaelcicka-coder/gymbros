import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronRight, Dumbbell, Pencil, Plus, Timer, Trash2, X } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { workoutSetSchema, type LoggedSet, type SetInputs } from '@gymbros/core';
import { Button, Input } from '@gymbros/ui';
import type { Exercise, Pack } from './catalog';
import { Modal } from './modal';

function Clock({ until }: { until: number }) {
  // La pestaña puede quedar suspendida al bloquear el celular.
  const [remaining, setRemaining] = useState(() => Math.max(0, Math.ceil((until - Date.now()) / 1000)));
  useEffect(() => {
    function update() {
      const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) window.clearInterval(interval);
    }
    const interval = window.setInterval(update, 500);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', update);
    };
  }, [until]);
  return remaining ? (
    <span role="timer" className="font-bold tabular-nums">
      {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
    </span>
  ) : (
    <span role="status">¡Listo!</span>
  );
}

type Row = { id: number; result?: LoggedSet; initial?: LoggedSet };
function SetRow({
  row,
  index,
  save,
  remove,
}: {
  row: Row;
  index: number;
  save: (set?: LoggedSet) => void;
  remove: () => void;
}) {
  const errorId = useId();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SetInputs, unknown, LoggedSet>({
    resolver: zodResolver(workoutSetSchema),
    defaultValues: { kg: row.initial?.kg.toString().replace('.', ',') ?? '', reps: row.initial?.reps.toString() ?? '' },
  });
  const [confirm, setConfirm] = useState(false);
  const number = index + 1;
  if (confirm)
    return (
      <div className="flex flex-wrap items-center justify-end gap-2 py-1 text-sm">
        <span className="mr-auto">¿Borrar serie {number}?</span>
        <Button variant="outline" onClick={() => setConfirm(false)}>
          Cancelar
        </Button>
        <Button variant="destructive" onClick={remove}>
          Borrar
        </Button>
      </div>
    );
  return (
    <form
      autoComplete="off"
      noValidate
      onSubmit={handleSubmit((values) => save(values))}
      className="grid grid-cols-[1.75rem_minmax(0,1fr)_minmax(0,1fr)_2.75rem_2.75rem] items-center gap-1 py-1.5"
    >
      <span className="text-center text-sm font-bold tabular-nums">{number}</span>
      {row.result ? (
        <>
          <span className="text-center font-semibold tabular-nums">{row.result.kg.toLocaleString('es-AR')}</span>
          <span className="text-center font-semibold tabular-nums">{row.result.reps}</span>
          {/* Al reutilizar el mismo botón, el clic de editar también enviaba el formulario recién abierto. */}
          <Button
            key="edit"
            type="button"
            variant="secondary"
            size="icon"
            className="rounded-full"
            aria-label={`Editar serie ${number}`}
            onClick={() => save()}
          >
            <Pencil aria-hidden />
          </Button>
        </>
      ) : (
        <>
          <Input
            aria-label={`Kilos de la serie ${number}`}
            inputMode="decimal"
            placeholder="0"
            maxLength={8}
            aria-invalid={!!errors.kg}
            aria-describedby={errors.kg ? errorId : undefined}
            {...register('kg')}
            className="rounded-xl px-1 text-center tabular-nums"
          />
          <Input
            aria-label={`Repeticiones de la serie ${number}`}
            inputMode="numeric"
            placeholder="—"
            maxLength={4}
            aria-invalid={!!errors.reps}
            aria-describedby={errors.reps ? errorId : undefined}
            {...register('reps')}
            className="rounded-xl px-1 text-center tabular-nums"
          />
          <Button
            key="complete"
            type="submit"
            variant="brand"
            size="icon"
            className="rounded-full"
            aria-label={`Completar serie ${number}`}
          >
            <Check aria-hidden />
          </Button>
        </>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="rounded-full text-muted-foreground"
        aria-label={`Borrar serie ${number}`}
        onClick={() => setConfirm(true)}
      >
        <Trash2 aria-hidden />
      </Button>
      {(errors.kg || errors.reps) && (
        <p role="alert" id={errorId} className="col-span-full text-sm text-destructive">
          {errors.kg?.message ?? errors.reps?.message}
        </p>
      )}
    </form>
  );
}

function ExerciseLog({ name, remove, startRest }: { name: string; remove: () => void; startRest: () => void }) {
  const [rows, setRows] = useState<Row[]>([{ id: 0 }]);
  const next = useRef(1);
  const [confirm, setConfirm] = useState(false);
  const completed = rows.filter((row) => row.result);
  return (
    <section className="rounded-2xl border p-3 sm:p-4" aria-label={name}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="min-w-0 font-bold leading-snug [overflow-wrap:anywhere]" dir="auto">
          {name}
        </h3>
        <Button variant="ghost" size="icon" aria-label={`Quitar ${name}`} onClick={() => setConfirm(true)}>
          <X aria-hidden />
        </Button>
      </div>
      {confirm && (
        <div className="my-2 flex flex-wrap items-center gap-2 rounded-xl bg-muted p-3 text-sm">
          <p className="mr-auto">¿Quitar el ejercicio y sus series?</p>
          <Button variant="outline" onClick={() => setConfirm(false)}>
            Cancelar
          </Button>
          <Button variant="destructive" onClick={remove}>
            Quitar
          </Button>
        </div>
      )}
      <p className="mb-3 text-xs font-medium text-muted-foreground" role="status">
        {completed.length} de {rows.length} series completadas
      </p>
      <div
        className="grid grid-cols-[1.75rem_minmax(0,1fr)_minmax(0,1fr)_5.75rem] gap-1 text-center text-xs font-semibold text-muted-foreground"
        aria-hidden
      >
        <span>#</span>
        <span>Kg</span>
        <span>Reps</span>
      </div>
      <div className="divide-y">
        {rows.map((row, index) => (
          <SetRow
            key={row.id}
            row={row}
            index={index}
            save={(result) => {
              setRows((current) => current.map((item) => (item.id === row.id ? { ...item, result } : item)));
              if (result) startRest();
            }}
            remove={() => setRows((current) => current.filter((item) => item.id !== row.id))}
          />
        ))}
      </div>
      <Button
        variant="outline"
        className="mt-2 w-full rounded-xl"
        onClick={() => {
          const id = next.current++;
          setRows([...rows, { id, initial: completed.at(-1)?.result }]);
        }}
      >
        <Plus aria-hidden />
        Agregar serie
      </Button>
    </section>
  );
}

type WorkoutProps = {
  selected: Exercise[];
  update: (list: Exercise[]) => void;
  pack: Pack;
  open: boolean;
  onOpen: (open: boolean) => void;
};
export function Workout({ selected, update, pack, open, onOpen }: WorkoutProps) {
  const [rest, setRest] = useState(90);
  const [until, setUntil] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const timer = until !== null && <Clock key={until} until={until} />;
  function close() {
    setConfirm(false);
    onOpen(false);
  }
  function finish() {
    close();
    setUntil(null);
    update([]);
  }
  return (
    <>
      <Button
        variant={selected.length ? 'brand' : 'outline'}
        className="min-w-0 flex-1 rounded-xl font-semibold"
        aria-haspopup="dialog"
        onClick={() => onOpen(true)}
      >
        {until === null && <Dumbbell aria-hidden />}
        Mi sesión{selected.length > 0 && ` (${selected.length})`}
        {until !== null && (
          <span className="inline-flex items-center gap-1 text-xs">
            <Timer aria-hidden />
            {timer}
          </span>
        )}
      </Button>
      <Modal
        open={open}
        title="Mi sesión"
        close={close}
        footer={
          selected.length > 0 && (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-sm font-medium">
                <Timer aria-hidden className="size-4" />
                <span className={until !== null ? 'max-sm:sr-only' : ''}>Descanso</span>
                <select
                  className="min-h-11 rounded-xl border bg-card px-2 text-base"
                  value={rest}
                  onChange={(event) => {
                    const seconds = Number(event.target.value);
                    setRest(seconds);
                    if (until !== null) setUntil(seconds ? Date.now() + seconds * 1000 : null);
                  }}
                >
                  {[0, 30, 45, 60, 90, 120, 180].map((seconds) => (
                    <option key={seconds} value={seconds}>
                      {seconds ? seconds + ' s' : 'No'}
                    </option>
                  ))}
                </select>
              </label>
              {until !== null ? (
                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-brand px-2 py-1 text-lg font-bold tabular-nums text-brand-foreground">
                    {timer}
                  </span>
                  <Button
                    variant="outline"
                    className="rounded-xl"
                    onClick={() => setUntil(Math.max(until, Date.now()) + 15000)}
                  >
                    +15 s
                  </Button>
                  <Button
                    size="icon"
                    variant="secondary"
                    className="rounded-xl"
                    aria-label="Saltar descanso"
                    onClick={() => setUntil(null)}
                  >
                    <ChevronRight aria-hidden />
                  </Button>
                </div>
              ) : (
                rest > 0 && (
                  <Button variant="secondary" className="rounded-xl" onClick={() => setUntil(Date.now() + rest * 1000)}>
                    Iniciar descanso
                  </Button>
                )
              )}
            </div>
          )
        }
      >
        {selected.length === 0 ? (
          <div className="grid justify-items-center gap-3 py-8 text-center">
            <Dumbbell aria-hidden className="size-8 text-muted-foreground" />
            <p className="font-bold">Elegí el primer ejercicio</p>
            <p className="text-sm text-muted-foreground">Usá el botón + en la biblioteca para armar tu sesión.</p>
            <Button variant="brand" onClick={close}>
              Buscar ejercicios
            </Button>
          </div>
        ) : (
          <div className="grid gap-4">
            <p className="text-sm leading-relaxed text-muted-foreground">
              El peso extra es opcional. Marcá ✓ para empezar el descanso.{' '}
              <strong>Al salir de la página o recargarla se borra la sesión.</strong>
            </p>
            <div className="grid items-start gap-3 md:grid-cols-2">
              {selected.map((e) => (
                <ExerciseLog
                  key={e.slug}
                  name={pack.exercises[e.slug]!.name}
                  startRest={() => setUntil(rest ? Date.now() + rest * 1000 : null)}
                  remove={() => {
                    if (selected.length === 1) finish();
                    else update(selected.filter((item) => item.slug !== e.slug));
                  }}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={close} className="flex-1 rounded-xl">
                <Plus aria-hidden />
                Sumar ejercicios
              </Button>
              <Button className="flex-1 rounded-xl" onClick={() => setConfirm(true)}>
                Terminar sesión
              </Button>
            </div>
            {confirm && (
              <div
                className="grid gap-3 rounded-xl bg-muted p-4"
                role="alert"
                ref={(el) => {
                  el?.scrollIntoView({ block: 'nearest' });
                }}
              >
                <p className="text-sm font-semibold">¿Terminar y borrar todas las series? No se guarda historial.</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setConfirm(false)}>
                    Seguir
                  </Button>
                  <Button variant="destructive" onClick={finish}>
                    Terminar y borrar
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
