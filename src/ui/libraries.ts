// SPDX-License-Identifier: GPL-3.0-or-later
/** A runtime library with the exact version that package-lock.json resolved. */
export interface Library {
  readonly name: string;
  readonly version: string;
  readonly licence: string;
}

interface LockEntry {
  readonly version?: string;
  readonly license?: string;
}

/**
 * The runtime libraries for the About overlay (REQ-048, REQ-053): each entry of "dependencies" in
 * package.json, with version and licence from package-lock.json, sorted by name. The build
 * injects the result (vite.config.ts), so the list cannot drift from the lock file.
 */
interface Manifest {
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
}
interface Lock {
  readonly packages: Readonly<Record<string, LockEntry>>;
}

export function runtimeLibraries(pkg: Manifest, lock: Lock): Library[] {
  return resolve(Object.keys(pkg.dependencies ?? {}), lock);
}

/** The build and test tools ("devDependencies"), listed the same way under "Built with". */
export function buildTools(pkg: Manifest, lock: Lock): Library[] {
  return resolve(Object.keys(pkg.devDependencies ?? {}), lock);
}

function resolve(names: readonly string[], lock: Lock): Library[] {
  return [...names].sort().map((name) => {
    const entry = lock.packages[`node_modules/${name}`];
    if (!entry?.version) throw new Error(`package-lock.json has no entry for ${name}`);
    if (!entry.license) throw new Error(`package-lock.json names no licence for ${name}`);
    return { name, version: entry.version, licence: entry.license };
  });
}
