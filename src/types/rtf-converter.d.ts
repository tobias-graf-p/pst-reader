// src/types/rtf-converter.d.ts
declare module 'rtf-converter' {
    /**
     * Convert an RTF string to HTML. Implementations may return a string or a Promise<string>.
     */
    export function rtfToHTML(input: string): Promise<string> | string;
    const _default: { rtfToHTML: (input: string) => Promise<string> | string };
    export default _default;
}
