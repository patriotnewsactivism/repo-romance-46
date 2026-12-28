/**
 * Deployed revision metadata for health checks and stale-build diagnosis.
 *
 * Contabo, Vercel, and GitHub Actions each expose the commit under a different
 * environment variable. Prefer an explicit GIT_SHA baked into the image.
 */
export function deployedCommit(): string | null {
  const candidates = [
    process.env["GIT_SHA"],
    process.env["SOURCE_COMMIT"],
    process.env["GITHUB_SHA"],
    process.env["VERCEL_GIT_COMMIT_SHA"],
    process.env["SENTRY_RELEASE"],
  ];
  for (const value of candidates) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

export function deployedVersion(): string {
  return process.env["npm_package_version"]?.trim() || "0.0.0";
}
