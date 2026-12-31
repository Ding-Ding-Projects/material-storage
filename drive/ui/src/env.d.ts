declare module '*.css?inline' { const text: string; export default text; }
declare module '*?worker&inline' { const W: { new (): Worker }; export default W; }
declare module '*?worker' { const W: { new (): Worker }; export default W; }
declare module '*?raw' { const text: string; export default text; }
declare module '*?url' { const text: string; export default text; }
