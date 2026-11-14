/** Texto de un campo del formulario: '' si falta o si es un archivo. */
export const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';
