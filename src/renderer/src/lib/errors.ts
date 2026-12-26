export function readableError(error: unknown): string {
  let message = error instanceof Error ? error.message : String(error ?? '')
  message = message.replace(/^Error invoking remote method '[^']+':\s*/i, '')
  message = message.replace(/^Error:\s*/i, '')
  message = message.trim()
  return message || '操作没有成功，请再试一次'
}
