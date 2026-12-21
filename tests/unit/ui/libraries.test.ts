// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import viteConfig from "../../../vite.config";
import { buildTools, runtimeLibraries } from "../../../src/ui/libraries";

/** package.json or package-lock.json; each test reads the fields of one of them. */
const json = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../${name}`, import.meta.url), "utf8")) as {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
    packages: Record<string, { version?: string; license?: string }>;
  };

describe("runtimeLibraries", () => {
  it("reads version and licence of each dependency from the lock file, sorted by name", () => {
    const pkg = { dependencies: { zlib: "^1", äpfel: "1.0.0", three: "0.187.0" } };
    const lock = {
      packages: {
        "": {},
        "node_modules/three": { version: "0.187.0", license: "MIT" },
        "node_modules/zlib": { version: "1.2.3", license: "Zlib" },
        "node_modules/äpfel": { version: "1.0.0", license: "ISC" },
        "node_modules/dev-only": { version: "9.9.9", license: "GPL-2.0" },
      },
    };
    expect(runtimeLibraries(pkg, lock)).toEqual([
      { name: "three", version: "0.187.0", licence: "MIT" },
      { name: "zlib", version: "1.2.3", licence: "Zlib" },
      { name: "äpfel", version: "1.0.0", licence: "ISC" },
    ]);
  });

  it("is empty without dependencies", () => {
    expect(runtimeLibraries({}, { packages: {} })).toEqual([]);
  });

  it("fails when the lock file lacks a dependency", () => {
    expect(() => runtimeLibraries({ dependencies: { lost: "1.0.0" } }, { packages: {} })).toThrow(
      "package-lock.json has no entry for lost",
    );
  });

  it("fails when the lock file names no licence", () => {
    const lock = { packages: { "node_modules/odd": { version: "1.0.0" } } };
    expect(() => runtimeLibraries({ dependencies: { odd: "1.0.0" } }, lock)).toThrow(
      "package-lock.json names no licence for odd",
    );
  });

  it("matches the dependencies of package.json and the lock file of this repository", () => {
    const pkg = json("package.json");
    const lock = json("package-lock.json");
    const libraries = runtimeLibraries(pkg, lock);
    expect(libraries.map(({ name }) => name)).toEqual(Object.keys(pkg.dependencies).sort());
    expect(libraries).toContainEqual({
      name: "three",
      version: pkg.dependencies.three,
      licence: "MIT",
    });
  });

  it("lists the build and test tools of devDependencies the same way", () => {
    const pkg = { dependencies: { three: "1" }, devDependencies: { vite: "8.4.4" } };
    const lock = {
      packages: {
        "node_modules/three": { version: "1.0.0", license: "MIT" },
        "node_modules/vite": { version: "8.4.4", license: "MIT" },
      },
    };
    expect(buildTools(pkg, lock)).toEqual([{ name: "vite", version: "8.4.4", licence: "MIT" }]);
    expect(buildTools({}, { packages: {} })).toEqual([]);
  });

  it("injects the build tools of this repository", () => {
    const pkg = json("package.json");
    const injected = (viteConfig as { define: { __TOOLS__: string } }).define.__TOOLS__;
    const tools = JSON.parse(injected) as { name: string }[];
    expect(tools.map(({ name }) => name)).toEqual(Object.keys(pkg.devDependencies).sort());
    expect(tools).toEqual(buildTools(pkg, json("package-lock.json")));
  });

  it("is what the build injects into the page", () => {
    const injected = (viteConfig as { define: { __LIBRARIES__: string } }).define.__LIBRARIES__;
    expect(JSON.parse(injected)).toEqual(
      runtimeLibraries(json("package.json"), json("package-lock.json")),
    );
  });
});
