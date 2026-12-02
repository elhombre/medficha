export type HttpErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 415 | 500 | 503

export type HttpErrorBody = {
  statusCode: HttpErrorStatus
  message: string
  code?: string
  [key: string]: unknown
}

export type HttpErrorInput =
  | string
  | {
      statusCode?: HttpErrorStatus
      message: string
      code?: string
      [key: string]: unknown
    }

export class HttpError extends Error {
  readonly status: HttpErrorStatus
  readonly body: HttpErrorBody

  constructor(status: HttpErrorStatus, detail: HttpErrorInput) {
    const body: HttpErrorBody =
      typeof detail === 'string'
        ? { statusCode: status, message: detail }
        : { ...detail, statusCode: detail.statusCode ?? status }
    super(body.message)
    this.name = 'HttpError'
    this.status = status
    this.body = body
  }
}

export const badRequest = (detail: HttpErrorInput) => new HttpError(400, detail)
export const unauthorized = (detail: HttpErrorInput) => new HttpError(401, detail)
export const forbidden = (detail: HttpErrorInput) => new HttpError(403, detail)
export const notFound = (detail: HttpErrorInput) => new HttpError(404, detail)
export const conflict = (detail: HttpErrorInput) => new HttpError(409, detail)
export const payloadTooLarge = (detail: HttpErrorInput) => new HttpError(413, detail)
export const unsupportedMediaType = (detail: HttpErrorInput) => new HttpError(415, detail)
export const internalServerError = (detail: HttpErrorInput = 'Internal server error.') => new HttpError(500, detail)
export const serviceUnavailable = (detail: HttpErrorInput) => new HttpError(503, detail)
