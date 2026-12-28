/**
 * Resolves relative or root-relative asset paths against Vite's configured
 * `import.meta.env.BASE_URL` (e.g. `/souls-burden/` on GitHub Pages) so
 * glTF/GLB models, textures, environment maps, fonts, and audio clips load
 * reliably from subdirectory deployments without altering external URLs.
 */
export function resolveAssetUrl(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) {
    return "";
  }

  // Leave absolute URLs (http:, https:, data:, blob:, protocol-relative //) untouched.
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(trimmed)) {
    return trimmed;
  }

  // Split path from query string / hash so query and fragment characters are preserved verbatim.
  const suffixMatch = /[?#]/.exec(trimmed);
  const splitIndex = suffixMatch ? suffixMatch.index : trimmed.length;
  const rawPathPart = trimmed.slice(0, splitIndex);
  const suffix = trimmed.slice(splitIndex);

  // Normalize Windows-style backslashes to POSIX forward slashes for local asset paths.
  const slashNormalized = rawPathPart.replace(/\\/g, "/");

  const rawBase = (import.meta.env.BASE_URL || "/").replace(/\\/g, "/");
  const baseWithSlash = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
  const baseNoTrailing = baseWithSlash === "/" ? "" : baseWithSlash.slice(0, -1);

  if (baseNoTrailing) {
    // Handle exact base path without trailing slash (e.g. "/souls-burden" -> "/souls-burden/").
    if (slashNormalized === baseNoTrailing) {
      return `${baseWithSlash}${suffix}`;
    }

    // Prevent duplicate "/souls-burden/" prefixes (including accidental repeated prefixes).
    if (slashNormalized.startsWith(baseWithSlash)) {
      let remainder = slashNormalized.slice(baseWithSlash.length).replace(/^\/+/, "");
      const bareBasePrefix = `${baseNoTrailing.replace(/^\/+/, "")}/`;
      while (remainder.startsWith(bareBasePrefix)) {
        remainder = remainder.slice(bareBasePrefix.length).replace(/^\/+/, "");
      }
      return `${baseWithSlash}${remainder}${suffix}`;
    }
  }

  // Strip leading "./" and "/" segments for local asset paths.
  let cleanRelative = slashNormalized.replace(/^(?:\.\/|\/)+/, "");

  // Guard against leading "<repo>/" duplicate when base is "/<repo>/".
  if (baseNoTrailing) {
    const bareBaseName = baseNoTrailing.replace(/^\/+/, "");
    const bareBasePrefix = `${bareBaseName}/`;
    while (cleanRelative.startsWith(bareBasePrefix)) {
      cleanRelative = cleanRelative.slice(bareBasePrefix.length).replace(/^\/+/, "");
    }
    if (cleanRelative === bareBaseName) {
      cleanRelative = "";
    }
  }

  return `${baseWithSlash}${cleanRelative}${suffix}`;
}
