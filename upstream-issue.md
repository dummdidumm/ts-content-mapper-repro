# Content mappers: let an `include`-excluded source fall back to its declaration file

## Summary

Since #65047, a content mapper registration can narrow the files it claims with `include`. That was
meant to address #64362: let a project map its own sources without mapping the sources that
libraries ship in `node_modules`. But when a library ships a mapped source next to its declaration
file (`Widget.foo` + `Widget.d.foo.ts`), excluding the source doesn't make TypeScript use the
declaration. Module resolution still resolves `./Widget.foo` to the source file. The program then
drops it as unclaimed (TS18140), and the import ends up untyped (`any`), with no error unless
`skipLibCheck` is off.

So for this layout, `include` can't reach the goal of #64362. Projects either type-check every
library's sources (every problem in a library's source, or in transforming it, becomes the project's
error, and the sources decide the types instead of the published declarations), or lose the
library's types entirely.

We know this is current, tested behaviour: `TestContentMapperExcludedResolution` in
`tsc/internal/compiler/contentmapper_test.go` has the case "excluded file blocks declaration
fallback". This is a request to change that for the case below, with the reasoning.

## Why the layout matters

Frameworks that are moving to content mappers have many published libraries that ship the
framework source and generated declarations side by side, and whose barrel re-exports the source
path:

```
node_modules/widgets/
  package.json          "exports": { ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" } }
  dist/index.d.ts       export { default as Widget } from './Widget.foo';
  dist/index.js         export { default as Widget } from './Widget.foo';
  dist/Widget.foo       the framework source (needed by bundlers at runtime)
  dist/Widget.d.foo.ts  its declarations
```

For Svelte, this is what `@sveltejs/package` has emitted for years, e.g. `bits-ui` and
`@lucide/svelte` (there the declaration is named `Widget.svelte.d.ts`; see "Declaration names"
below). The relative specifier in the barrel can't be redirected with `exports`, and existing
releases won't be republished.

## Reproduction (no framework needed)

The attached reproduction is a complete project (`npm ci && ./run.sh`); the parts that matter:

`node_modules/foo-mapper/package.json`:

```json
{ "name": "foo-mapper", "version": "1.0.0",
  "typescript": { "contentMapper": { "exec": ["node", "mapper.js"], "extensions": [".foo"] } } }
```

`node_modules/foo-mapper/mapper.js` is a minimal mapper without dependencies. It turns every `.foo`
file into `const value: number = 1; export default value;`.

The library is laid out as above. `Widget.d.foo.ts` says `declare const value: string; export default value;`.

`src/main.ts`:

```ts
import { Widget } from "widgets";
import Widget2 from "widgets/Widget";
// The library's published declaration (dist/Widget.d.foo.ts) says: string
export const fromDeclaration: string = Widget;
export const directly: string = Widget2;
```

`widgets/Widget` is a deep import that the library's `package.json` maps with `"exports": { "./Widget": { "types": "./dist/Widget.d.foo.ts", "default": "./dist/Widget.foo" } }`.

`tsconfig.json` (`include` varied below):

```json
{ "compilerOptions": { "strict": true, "noEmit": true, "module": "preserve", "moduleResolution": "bundler", "skipLibCheck": true, "types": [] },
  "include": ["src/**/*"],
  "contentMappers": [{ "package": "foo-mapper", "include": ["src/**/*"] }] }
```

Run `tsc -p . --runExternalCode`. (The attachment's `tsconfig.json` is the third row below; `./run.sh` runs all four.)

## What happens

| Registration | `skipLibCheck` | Output | `./Widget.foo` resolves to |
| --- | --- | --- | --- |
| `{ "package": "foo-mapper" }` | `true` / `false` | `src/main.ts(4,14): error TS2322: Type 'number' is not assignable to type 'string'.` (the library's source decides the type) | `dist/Widget.foo` |
| `{ "package": "foo-mapper", "include": ["src/**/*"] }` | `true` | no errors: `Widget` is `any` | `dist/Widget.foo` (then dropped) |
| same | `false` | `dist/index.d.ts(1,35): error TS7016: Could not find a declaration file for module './Widget.foo'. … implicitly has an 'any' type.`<br>`dist/index.d.ts(1,35): error TS18140: File '…/dist/Widget.foo' has a registered content mapper extension but does not match any content mapper's 'include'.` | `dist/Widget.foo` (then dropped) |
| no `contentMappers` (with `allowArbitraryExtensions`) | `true` | no errors: `Widget` is `string`, from the declaration | `dist/Widget.d.foo.ts` |

The trace in all cases with a mapper: `File '…/dist/Widget.foo' exists - use it as a name resolution result.`

The deep import `widgets/Widget` resolves to `dist/Widget.d.foo.ts` in every row, so `directly` type-checks everywhere: an explicit `types` target in `exports` is used as it is. That is no way out for libraries, though: the barrel's relative `./Widget.foo` can't be redirected like that.

## What we expected

With the source excluded by `include`, `./Widget.foo` resolves to `dist/Widget.d.foo.ts`, as it
does today when `Widget.foo` doesn't exist. `fromDeclaration` type-checks, no library source is
transformed, and no TS18140 is reported. TS18140 stays for an unclaimed file that has no
declaration to fall back to.

## Why the fallback is the better default

- The user said "don't map this file". Using that file's declaration is exactly what TypeScript
  does for every other source it doesn't compile (a `.ts` source in a package that also ships
  `.d.ts`).
- Today's result is the least useful option: the type silently becomes `any`, and the diagnostic
  is hidden behind `skipLibCheck`, which most projects enable.
- The existing test case ("excluded file blocks declaration fallback") puts the source and the
  declaration in the project's own `src`. That is a project misconfiguration, and keeping TS18140
  there is reasonable. The change below keeps it whenever there is no declaration, and could be
  limited to files whose real path is in `node_modules` if you want to keep the test's semantics
  for project files.

## Smallest change we can see

`tsc/internal/module/resolver.go`, `tryAddingExtensions`, default branch (`ad24728023`, lines
~1773–1791): the direct-source return for an extra extension (`A fully specified import of an
extraExtension resolves directly to the file`) commits to the source before the `.d<ext>.ts`
candidates are tried. When the existing source is unclaimed by the project's content mapper
`include` (`FileMatcher.IsUnclaimed`), try the declaration candidates first and return the source
only if none exists, so that TS18140 is still reported in that case. The resolver doesn't know
about `include` today, so the matcher (or an `isUnclaimed(fileName)` callback) would have to be
passed in through `ResolverOptions`, next to `ExtraExtensions`.

## Declaration names (secondary)

Many Svelte libraries name the declaration `Widget.svelte.d.ts` (`<source>.d.ts`), not
`Widget.d.svelte.ts`. Without a registration for `.svelte`, TypeScript finds `Widget.svelte.d.ts`
through ordinary extension appending; with the registration, only `Widget.d.svelte.ts` is tried.
If the fallback above also tried `<file><ext>.d.ts` for unclaimed files, existing libraries would
work as published. If you'd rather only support `.d<ext>.ts`, we can push the ecosystem to that
name; the fallback itself is what matters most.

## Related

- #64362 (the original request: content mapper file globs to exclude `node_modules`)
- #65047 (`include` and manifest `extensions`)
