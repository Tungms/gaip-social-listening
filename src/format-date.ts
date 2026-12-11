/** Rewrite every `YYYY-MM-DD` date inside a display string as `dd/MM/yyyy`. */
export function formatIsoDatesInText(text: string): string {
  return text.replace(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g, '$3/$2/$1')
}
