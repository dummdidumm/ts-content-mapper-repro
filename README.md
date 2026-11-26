# Declaration files are ignored even outside the `include` list of content mappers 

With TypeScript 7.1 content mappers, a library's published declaration file is ignored when the library also ships the mapped source next to it. Narrowing the mapper with `include` doesn't bring the declaration back; the import becomes untyped instead. This directory reproduces that with nothing but TypeScript: a fake content mapper (`foo-mapper`) for a made-up extension `.foo`, and a fake library (`widgets`).

## What's here

- `packages/foo-mapper/`: the fake mapper: package.json (manifest) + mapper.js (about 25 lines, no dependencies); every `.foo` file becomes `const value: number = 1; export default value;`
- `packages/widgets/`: the fake library, with the `.foo` file next to its `d.foo.ts` declaration file; its declaration says `declare const value: string`, and its `package.json` also maps a deep import: `"./Widget": { "types": "./dist/Widget.d.foo.ts", "default": "./dist/Widget.foo" }`
- `src/main.ts`: imports the library both ways and assigns both to a `string`

`src/main.ts`:

```ts
import { Widget } from "widgets";
import Widget2 from "widgets/Widget";
// The library's published declaration (dist/Widget.d.foo.ts) says: string
export const fromDeclaration: string = Widget;
export const directly: string = Widget2;
```

`fromDeclaration` goes through the barrel (`./Widget.foo`, a relative re-export); `directly` goes through the `exports` entry, whose `types` points at the declaration explicitly.

## Run it

```sh
npm ci
./run.sh
```

`run.sh` first copies `packages/foo-mapper` and `packages/widgets` into `node_modules/`. It then runs the four cases, each followed by where the two imports resolve.

## Some context

Frameworks that move to content mappers have many published libraries that ship each component twice, as the framework source (needed by bundlers at runtime) and as its generated declaration, behind a barrel declaration file that re-exports the source path:

```
node_modules/widgets/
  package.json          "exports": { ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" } }
  dist/index.d.ts       export { default as Widget } from './Widget.foo';
  dist/index.js         export { default as Widget } from './Widget.foo';
  dist/Widget.foo       the framework source
  dist/Widget.d.foo.ts  its declaration
```

Svelte libraries have been published like this for years (with `.svelte`). Without a content mapper, TypeScript resolves the barrel's `./Widget.foo` to `Widget.d.foo.ts`. With a mapper registered for the extension, it resolves it to the source and type-checks the library's source as part of the project. Narrowing the mapper with `include` makes TypeScript drop the source instead, and the import becomes `any`.

## What we would want TypeScript to do instead

When a mapped source in a library isn't claimed by any mapper (it is outside the registration's `include`), module resolution should fall back to its declaration file (`Widget.d.foo.ts`, and ideally `Widget.foo.d.ts`) instead of committing to the source and dropping it. A project could then map its own files and get libraries typed from their published declarations, as without a mapper. TS18140 would stay for an unclaimed file that has no declaration.
