import { api } from "@/lib/api";

/**
 * Fetches a binary report/document from the backend via `api.getBlob`, rejects
 * JSON error payloads disguised as blobs, and triggers a browser download.
 */
export async function downloadBinaryFile(
  path: string,
  filename: string,
): Promise<void> {
  const blob = await api.getBlob(path);

  if (blob.type.includes("application/json")) {
    const payload = (await blob.text()).slice(0, 500);
    let detail = "";
    try {
      const parsed = JSON.parse(payload) as { message?: unknown };
      if (typeof parsed.message === "string") detail = parsed.message;
    } catch {
      // Not valid JSON after all: fall through to the generic message.
    }
    throw new Error(detail || "El servidor no devolvió un archivo válido.");
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Revoking in the same tick cancels the download in some browsers; the
  // anchor is already detached, so a deferred revoke is safe.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
