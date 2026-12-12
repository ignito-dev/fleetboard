// The files the wall display is made of: the page itself, and themes.
//
// A theme is a folder named after it, holding `theme.css`, optionally `theme.js`, and its
// fonts in `fonts/`. Themes that ship with the hub are in the package's `themes/`; anyone
// can add their own by dropping a folder into `~/.fleetboard/themes/`, which wins when
// both have a theme of the same name. themes/README.md is the guide to writing one.

import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { packagePath, USER_THEMES } from "./home.ts";

export interface StaticFile {
  readonly body: Buffer | string;
  readonly type: string;
  readonly cache: string;
}

const PAGE_FILES: Readonly<Record<string, readonly [file: string, type: string]>> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/manifest.webmanifest": ["manifest.webmanifest", "application/manifest+json"],
  "/icon-180.png": ["icon-180.png", "image/png"],
  "/icon-192.png": ["icon-192.png", "image/png"],
  "/icon-512.png": ["icon-512.png", "image/png"],
  "/install.js": ["install.js", "text/javascript; charset=utf-8"],
  "/wall.css": ["wall.css", "text/css; charset=utf-8"],
  "/manage": ["manage.html", "text/html; charset=utf-8"],
  "/manage.js": ["manage.js", "text/javascript; charset=utf-8"],
  "/manage.css": ["manage.css", "text/css; charset=utf-8"],
  "/themes/README.md": ["../themes/README.md", "text/plain; charset=utf-8"],
  "/link": ["link.html", "text/html; charset=utf-8"],
  "/link.js": ["link.js", "text/javascript; charset=utf-8"],
  "/account.css": ["account.css", "text/css; charset=utf-8"],
  "/api.js": ["api.js", "text/javascript; charset=utf-8"],
  "/vendor/providers.svg": ["vendor/providers.svg", "image/svg+xml"],
  "/vendor/antigravity.png": ["vendor/antigravity.png", "image/png"],
  "/vendor/qr.js": ["vendor/qr.js", "text/javascript; charset=utf-8"],
  "/wall.js": ["wall.js", "text/javascript; charset=utf-8"],
  "/layout.js": ["layout.js", "text/javascript; charset=utf-8"],
  "/demo.js": ["demo.js", "text/javascript; charset=utf-8"],
};
// Only these names, so a request cannot reach outside a theme's folder.
const THEME_FILE = /^\/themes\/([a-z0-9-]+)\/(theme\.css|theme\.js|thumb\.png|fonts\/[a-z0-9-]+\.woff2)$/;
const BUILT_IN_THEMES = packagePath("themes");
const THEME_ROOTS = [USER_THEMES, BUILT_IN_THEMES];
const RETIRED = new Map([
  ["graphite", "default"],
  ["studio", "default"],
  ["terminal-neon", "terminal"],
]);

export const DEFAULT_THEME = "split-pane";

/** Keep saved displays and bookmarks working, without taking names away from drop-ins. */
export async function resolveTheme(id = DEFAULT_THEME, builtInOnly = false): Promise<string> {
  const theme = id || DEFAULT_THEME;
  const replacement = RETIRED.get(theme);
  if (!replacement) return theme;
  if (!builtInOnly && await stat(join(USER_THEMES, theme, "theme.css")).catch(() => null)) return theme;
  return replacement;
}

const read = (path: string) => readFile(path).catch(() => null);

async function themeFile(theme: string, file: string, builtInOnly: boolean): Promise<StaticFile | null> {
  for (const root of builtInOnly ? [BUILT_IN_THEMES] : THEME_ROOTS) {
    const folder = join(root, theme);
    // The folder that has the stylesheet is the theme; its other files come from there too.
    if (!(await stat(join(folder, "theme.css")).catch(() => null))) continue;
    const body = await read(join(folder, file));
    if (file === "thumb.png") return body && { body, type: "image/png", cache: "no-cache" };
    if (file.endsWith(".woff2")) {
      return body && { body, type: "font/woff2", cache: "public, max-age=604800" };
    }
    if (file === "theme.js") {
      // The page asks for every theme's script. Most have none, which is an empty script
      // and not an error.
      return { body: body ?? "", type: "text/javascript; charset=utf-8", cache: "no-cache" };
    }
    return body && { body, type: "text/css; charset=utf-8", cache: "no-cache" };
  }
  return null;
}

/** The file behind a request path, or null when there is none. */
export async function staticFile(path: string, builtInOnly = false): Promise<StaticFile | null> {
  const page = PAGE_FILES[path];
  if (page) {
    const body = await read(packagePath(`public/${page[0]}`));
    return body && { body, type: page[1], cache: "no-cache" };
  }
  const theme = THEME_FILE.exec(path);
  return theme?.[1] && theme[2] ? themeFile(theme[1], theme[2], builtInOnly) : null;
}

/** Every theme the hub can serve, with where it comes from. */
export async function listThemes(builtInOnly = false): Promise<Array<{ id: string; folder: string; builtIn: boolean; thumbnail: boolean }>> {
  const themes = new Map<string, { id: string; folder: string; builtIn: boolean; thumbnail: boolean }>();
  for (const root of builtInOnly ? [BUILT_IN_THEMES] : THEME_ROOTS) {
    for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
      const folder = join(root, entry.name);
      if (themes.has(entry.name) || !/^[a-z0-9-]+$/.test(entry.name)) continue;
      if (!(await stat(join(folder, "theme.css")).catch(() => null))) continue;
      const thumbnail = !!(await stat(join(folder, "thumb.png")).catch(() => null))?.isFile();
      themes.set(entry.name, { id: entry.name, folder, builtIn: root === BUILT_IN_THEMES, thumbnail });
    }
  }
  return [...themes.values()].sort((a, b) =>
    Number(a.id === "pspsps") - Number(b.id === "pspsps") || a.id.localeCompare(b.id));
}
