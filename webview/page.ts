import { setAssetUrls } from "ctrmml-panels/asset-urls";
import { setTheme } from "ctrmml-panels/theme/theme";
import { isTypingContext } from "ctrmml-panels/ui/typing-context";
import { initLangCore } from "ctrmml-panels/wasm/lang-core";
import { connect, type SongEvents } from "./connection.ts";

const url = (file: string) => new URL(file, document.baseURI).href;
setAssetUrls({
  playerWorklet: url("player-worklet.js"),
  playerWasm: url("wasm/ctrmml_preview.wasm"),
  langCore: url("wasm/ctrmml_lang_wasm_bg.wasm"),
  ym2612Js: url("wasm/ym2612_format.js"),
});

/** VS Code marks the body with the kind of its theme. */
function followTheme(): void {
  const isLight = /\bvscode(-high-contrast)?-light\b/.test(document.body.className);
  setTheme(isLight ? "light" : "dark");
}

/** Makes the page and connects it to the extension. The language core is there
 * unless the page goes without it. */
export async function startPage(
  create: () => SongEvents,
  { needsLangCore = true } = {}
): Promise<void> {
  followTheme();
  new MutationObserver(followTheme).observe(document.body, {
    attributes: true,
    attributeFilter: ["class", "data-vscode-theme-id"],
  });
  if (needsLangCore) await initLangCore();
  connect(create(), () => isTypingContext(document.activeElement));
}
