import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { registerHooks } from 'node:module'
import ts from 'typescript'

// Test-only, in-memory transpilation using the already installed compiler.
// No emitted bundles, browser sessions, setup material or new dependencies.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL) {
      const url = new URL(specifier, context.parentURL)
      for (const extension of ['.ts', '.tsx']) {
        if (existsSync(fileURLToPath(url) + extension)) {
          return nextResolve(url.href + extension, context)
        }
      }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (new URL(url).pathname.endsWith('.tsx')) {
      const source = readFileSync(new URL(url), 'utf8')
      return { format: 'module', shortCircuit: true, source: ts.transpileModule(source, {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
      }).outputText }
    }
    return nextLoad(url, context)
  },
})
