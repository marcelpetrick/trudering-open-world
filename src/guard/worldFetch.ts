// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: fetches the files of the world. manifest.json lists the size and the hash of each file.
 * The address of a file gets the start of its hash, so the browser never takes the file of another
 * release from its cache. A file of another size is refused, as if it were missing.
 *
 * The hash itself is not compared: Chromium works it out on the main thread, 35 ms or more for the
 * houses (docs/perf.md). The size, the address and the check sum in each packed file are enough.
 */
import { unpack } from "../unpack";

/** The entry of a file in manifest.json (pipeline/world_files.py). */
export interface FileCheck {
  readonly bytes: number;
  readonly sha256: string;
  /** The size of the content of a packed file. */
  readonly unpacked?: number;
}

export type FileChecks = Readonly<Record<string, FileCheck>>;

/** A file that has arrived, unpacked. A Response has the same methods. */
export type WorldFile = Pick<Response, "arrayBuffer" | "blob" | "json">;

export type FetchFile = (url: URL, init?: RequestInit) => Promise<WorldFile>;

interface FileList {
  readonly files: Readonly<Record<string, string | undefined>>;
  readonly groundTiles?: { readonly files: readonly string[] };
  readonly fileChecks?: FileChecks;
}

/** The hexadecimal digits of the hash in an address. */
const VERSION_LENGTH = 8;

/** The manifest with the short hash behind each file name: "signs.json?v=0123abcd". */
export function withVersions<T extends FileList>(manifest: T): T {
  const { files, groundTiles, fileChecks = {} } = manifest;
  const versioned = (name: string) => {
    const check = fileChecks[name];
    return check ? `${name}?v=${check.sha256.slice(0, VERSION_LENGTH)}` : name;
  };
  return {
    ...manifest,
    files: Object.fromEntries(
      Object.entries(files).map(([key, name]) => [key, name && versioned(name)]),
    ),
    ...(groundTiles && {
      groundTiles: { ...groundTiles, files: groundTiles.files.map(versioned) },
    }),
  };
}

/** Fetches files next to the manifest and refuses each one that does not fit its entry. */
export function createWorldFetch(
  checks: FileChecks = {},
  manifestUrl: URL,
  fetcher: (url: URL, init?: RequestInit) => Promise<Response>,
): FetchFile {
  const folder = new URL(".", manifestUrl).pathname;
  return async (url, init) => {
    const { pathname } = url;
    const response = await fetcher(url, init);
    if (!response.ok) throw new Error(`Could not load ${pathname} (HTTP ${response.status}).`);
    const bytes = await unpack(response, pathname).arrayBuffer();
    const check = checks[pathname.slice(folder.length)];
    const size = check?.unpacked ?? check?.bytes ?? bytes.byteLength;
    if (bytes.byteLength !== size) {
      throw new Error(
        `${pathname} has ${bytes.byteLength} bytes, but ${size} belong to this release.`,
      );
    }
    const type = response.headers.get("content-type") ?? "";
    return {
      arrayBuffer: () => Promise.resolve(bytes),
      blob: () => Promise.resolve(new Blob([bytes], { type })),
      json: () => new Response(bytes).json(),
    };
  };
}
