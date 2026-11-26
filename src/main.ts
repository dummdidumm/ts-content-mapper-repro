import { Widget } from "widgets"; // import indirectly through barrel file
import Widget2 from "widgets/Widget"; // import directly through export map

// The library's published declaration (dist/Widget.d.foo.ts) says: string
export const fromDeclaration: string = Widget;
export const directly: string = Widget2;
