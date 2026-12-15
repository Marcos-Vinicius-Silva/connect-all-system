const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const orderPath = new RegExp(`^/ordens/${uuid}(?:\\?loja=${uuid})?$`, 'i');

export function orderLoginDestination(value: string | null): string | undefined {
  return value && orderPath.exec(value)?.[0] === value ? value : undefined;
}
