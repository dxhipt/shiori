/** Error con un mensaje que se puede enseñar tal cual. */
export class FileError extends Error {}
export class PdfPasswordError extends FileError {
  constructor() { super('El PDF tiene contraseña. Guárdalo sin ella y vuelve a importarlo') }
}
