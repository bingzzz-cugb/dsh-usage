// dsh-usage 构建脚本：产出 DSH 官方插件格式的两端 bundle
// - lib/client.js: esbuild(cjs, browser) 包装进 window.__ModuleLoader__.load({ id, factory })
// - lib/index.js : esbuild(esm, node) 服务端入口
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = path.dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = pkg.version

// ── 客户端 ──
const client = await build({
  entryPoints: [path.join(root, 'src/client/index.tsx')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2020',
  jsx: 'automatic',
  external: ['react', 'react/jsx-runtime', 'tlds'],
  charset: 'ascii',
  legalComments: 'inline',
  loader: { '.css': 'text' },
  define: { __USG_VERSION__: JSON.stringify(version) },
  write: false,
})
const cjs = client.outputFiles[0].text
const wrapped =
  "window.__ModuleLoader__.load({ id: 'dsh-usage', factory: (require) => { var module = { exports: {} }; var exports = module.exports;\n" +
  cjs +
  '\nreturn module.exports; } });\n'
fs.mkdirSync(path.join(root, 'lib'), { recursive: true })
fs.writeFileSync(path.join(root, 'lib/client.js'), wrapped)
console.log('client bundle: lib/client.js', fs.statSync(path.join(root, 'lib/client.js')).size, 'bytes')

// ── 服务端 ──
const server = await build({
  entryPoints: [path.join(root, 'src/index.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  external: ['@deepseek-ai/cordis'],
  charset: 'ascii',
  legalComments: 'inline',
  loader: { '.css': 'text', '.html': 'text' },
  define: { __USG_VERSION__: JSON.stringify(version) },
  banner: { js: '// src/index.ts' },
  write: false,
})
fs.writeFileSync(path.join(root, 'lib/index.js'), server.outputFiles[0].text)
console.log('server bundle: lib/index.js', fs.statSync(path.join(root, 'lib/index.js')).size, 'bytes')
