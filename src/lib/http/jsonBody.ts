export async function readJsonObject(request: Request, allowEmpty = false): Promise<Record<string, unknown> | Response> {
  const maxBytes = 64 * 1024;
  const reader = request.body?.getReader();
  const invalid = () => Response.json({ error: 'Expected a JSON object.' }, { status: 400 });
  if (!reader) return allowEmpty ? {} : invalid();

  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let size = 0;
    let text = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        return Response.json({ error: 'Request body is too large.' }, { status: 413 });
      }
      text += decoder.decode(value, { stream: true });
    }

    text += decoder.decode();
    if (allowEmpty && !text.trim()) return {};
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
    return value as Record<string, unknown>;
  } catch {
    return invalid();
  } finally {
    reader.releaseLock();
  }
}
