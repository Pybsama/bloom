import type { JsonObject } from "./Contents/JsonContent";

/** A named palette definition containing the values mappings can read. */
export type Palette = JsonObject;

/** Palette definitions keyed by literal palette name. */
export type PaletteMap = Record<string, Palette>;

/** A validated palette loaded from one external file. */
export interface PaletteFile {
    /** Literal palette name derived from the filename stem. */
    name: string;
    /** Parsed palette values. */
    palette: Palette;
    /** Absolute path of the palette source file. */
    path: string;
}
