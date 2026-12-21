// Vite '?url' imports give the built asset's address.
declare module '*?url' {
  const src: string;
  export default src;
}
