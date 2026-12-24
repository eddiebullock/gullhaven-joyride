import { defineConfig, type Plugin } from 'vite';

/**
 * The Rapier "compat" build carries its 3 MB WebAssembly as a 4 MB base64
 * string inside the JavaScript, which the browser must download as text,
 * parse, decode in JavaScript and only then compile. In the production build
 * this swaps the string for the package's own .wasm file, fetched as soon as
 * the page starts (a preload link), downloaded compressed, and handed to
 * WebAssembly as bytes. The main bundle shrinks by four fifths. Dev and unit
 * tests keep the inlined copy.
 */
function rapierSeparateWasm(): Plugin {
  let wasmFile = '';
  return {
    name: 'rapier-separate-wasm',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (!/rapier3d-compat[\\/]dist[\\/]rapier\.mjs$/.test(id)) return null;
      const re = /[A-Za-z_$][\w$]*\.toByteArray\("[A-Za-z0-9+/=]{100000,}"\)\.buffer/;
      if (!re.test(code)) this.error('rapier-separate-wasm: the inlined WebAssembly was not found; check the Rapier version');
      return {
        // bytes, not a streamed Response: V8 compiles a streamed module eagerly
        // (about 0.9 s here) but a buffer lazily (about 0.1 s)
        code: `import __rapierWasmUrl from './rapier_wasm3d_bg.wasm?url';\n${code.replace(
          re,
          "fetch(__rapierWasmUrl).then(function (r) { if (!r.ok) throw new Error('Could not download the physics engine (' + r.status + ')'); return r.arrayBuffer(); })",
        )}`,
        map: null,
      };
    },
    generateBundle(_opts, bundle) {
      for (const f of Object.values(bundle)) if (f.fileName.endsWith('.wasm')) wasmFile = f.fileName;
    },
    // start fetching the physics engine while the main script is still downloading
    transformIndexHtml: {
      order: 'post',
      handler() {
        if (!wasmFile) return [];
        return [{ tag: 'link', attrs: { rel: 'preload', href: `./${wasmFile}`, as: 'fetch', type: 'application/wasm', crossorigin: '' }, injectTo: 'head' }];
      },
    },
  };
}

export default defineConfig({
  // Relative base so the build works from any subpath (GitHub Pages, itch.io).
  base: './',
  plugins: [rapierSeparateWasm()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 6000,
    sourcemap: false,
  },
  server: { port: 5173, strictPort: false },
});
