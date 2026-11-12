'use client';

import { useState } from 'react';
import type * as React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Input, cn } from '@gymbros/ui';

/** Campo de contraseña con un ojito para verla: en el celular evita entrar mal por un error de tipeo. */
export function PasswordInput({ className, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <div className="relative">
      <Input {...props} type={visible ? 'text' : 'password'} className={cn('pr-12', className)} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label="Mostrar contraseña"
        aria-pressed={visible}
        aria-controls={props.id}
        className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-xl text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        <Icon aria-hidden className="size-5" />
      </button>
    </div>
  );
}
