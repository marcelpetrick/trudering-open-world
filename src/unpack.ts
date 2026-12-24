// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * The content of a file that is packed with gzip (its name ends with .gz); any other file as it is.
 * The preview server sends packed files with Content-Encoding, and then fetch has decoded them.
 */
export function unpack(response: Response, name: string): Response {
  if (!name.endsWith(".gz") || response.headers.has("content-encoding")) return response;
  return new Response(response.body?.pipeThrough(new DecompressionStream("gzip")) ?? null);
}
