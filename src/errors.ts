export interface FieldError {
  path: string;
  message: string;
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly title: string,
    public readonly detail: string,
    public readonly errors?: FieldError[],
  ) {
    super(detail);
    this.name = 'HttpError';
  }

  toProblem() {
    return {
      type: 'about:blank',
      title: this.title,
      status: this.status,
      detail: this.detail,
      ...(this.errors && this.errors.length > 0 ? { errors: this.errors } : {}),
    };
  }
}

export const badRequest = (detail: string) => new HttpError(400, 'Bad Request', detail);
export const unauthorized = (detail = 'Authentication is required') => new HttpError(401, 'Unauthorized', detail);
export const forbidden = (detail = 'You do not have permission to perform this action') => new HttpError(403, 'Forbidden', detail);
export const notFound = (detail = 'Resource not found') => new HttpError(404, 'Not Found', detail);
export const conflict = (detail: string) => new HttpError(409, 'Conflict', detail);
export const unprocessable = (errors: FieldError[], detail = 'Request validation failed') =>
  new HttpError(422, 'Validation Failed', detail, errors);
export const tooManyRequests = (detail = 'Rate limit exceeded', retryAfterSeconds?: number) => {
  const error = new HttpError(429, 'Too Many Requests', detail);
  if (retryAfterSeconds !== undefined) {
    (error as HttpError & { retryAfter?: string }).retryAfter = String(retryAfterSeconds);
  }
  return error;
};
export const serviceUnavailable = (detail = 'Service temporarily unavailable') =>
  new HttpError(503, 'Service Unavailable', detail);
