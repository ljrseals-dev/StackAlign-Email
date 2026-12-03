const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function validateHeaderValue(name: string, value: string): string {
  if (/\r|\n/.test(value)) {
    throw new Error(`Invalid line break in header: ${name}`);
  }
  if (CONTROL_CHARACTERS.test(value)) {
    throw new Error(`Invalid control character in header: ${name}`);
  }
  return value;
}
