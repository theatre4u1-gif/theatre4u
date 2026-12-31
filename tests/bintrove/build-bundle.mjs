// Bundles the three libraries the pages load from esm.sh, so the browser checks run offline.
// (React is CommonJS, so the names the phone app imports are listed; "export *" alone loses them.)
// Usage: node tests/bintrove/build-bundle.mjs /tmp/bt-bundle.js
import { build } from "esbuild";
await build({
  stdin: {
    contents: `export * from "react"; export { createElement, useState, useEffect, useCallback, useRef, useMemo } from "react"; export { default } from "react"; export { createRoot } from "react-dom/client"; export { createClient } from "@supabase/supabase-js";`,
    resolveDir: process.cwd(),
  },
  bundle: true, format: "esm", outfile: process.argv[2], define: { "process.env.NODE_ENV": '"production"' }, logLevel: "error",
});
