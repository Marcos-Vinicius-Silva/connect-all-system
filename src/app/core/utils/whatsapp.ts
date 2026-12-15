export function whatsappUrl(phone: string, message?: string): string | null {
  const digits = phone.replace(/\D/g, '');
  const international = phone.trimStart().startsWith('+');
  const local = !international && (digits.length === 10 || digits.length === 11);
  const number = local ? `55${digits}` : digits;
  if (!/^[1-9]\d{9,14}$/.test(number)) return null;

  const url = new URL(`https://wa.me/${number}`);
  if (message) url.searchParams.set('text', message);
  return url.href;
}
