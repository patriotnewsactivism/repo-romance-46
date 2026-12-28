import { afterEach, describe, expect, it } from "vitest";
import { deployedCommit, deployedVersion } from "./build-info";

const KEYS = ["GIT_SHA", "SOURCE_COMMIT", "GITHUB_SHA", "VERCEL_GIT_COMMIT_SHA", "SENTRY_RELEASE", "npm_package_version"] as const;
const original = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of KEYS) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

describe("deployed build metadata", () => {
  it("prefers GIT_SHA over the other commit environment variables", () => {
    process.env["GIT_SHA"] = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    process.env["GITHUB_SHA"] = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    expect(deployedCommit()).toBe("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  });

  it("returns null when no commit is configured", () => {
    for (const key of KEYS) delete process.env[key];
    expect(deployedCommit()).toBeNull();
  });

  it("falls back to the package version", () => {
    delete process.env["npm_package_version"];
    expect(deployedVersion()).toBe("0.0.0");
  });
});
