export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}
export const notFound = (what = 'That') => new HttpError(404, 'not_found', `${what} was not found.`)
export const forbidden = (msg = 'You are not allowed to do that.') => new HttpError(403, 'forbidden', msg)
export const badRequest = (msg: string, code = 'bad_request') => new HttpError(400, code, msg)
