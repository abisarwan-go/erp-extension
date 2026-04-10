/**
 * Build script for extension
 * Compiles TypeScript files to JavaScript
 */

import { build as bunBuild } from "bun";

async function build() {
  console.log("Building extension...");

  // Compile background.ts to background.js
  await bunBuild({
    entrypoints: ["background.ts"],
    outdir: ".",
    target: "browser",
    minify: true,
    format: "esm",
  });
  console.log("✓ Compiled background.ts");

  // Compile popup.ts to popup.js
  await bunBuild({
    entrypoints: ["popup.ts"],
    outdir: ".",
    target: "browser",
    minify: true,
    format: "esm",
  });
  console.log("✓ Compiled popup.ts");

  // Compile sidepanel.ts to sidepanel.js
  await bunBuild({
    entrypoints: ["sidepanel.ts"],
    outdir: ".",
    target: "browser",
    minify: true,
    format: "esm",
  });
  console.log("✓ Compiled sidepanel.ts");

  await bunBuild({
    entrypoints: ["content.ts"],
    outdir: ".",
    target: "browser",
    minify: true,
    format: "esm",
  });
  console.log("✓ Compiled content.ts");

  console.log("✓ Build complete!");
}

build().catch(console.error);
