import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { ApiError, type ApiErrorBody, type ApiErrorCode } from '@hangout/shared';
import { UserError } from '../db/pg-errors';

type Mapped = { status: number; body: ApiErrorBody };

function codeForStatus(status: number): ApiErrorCode {
  switch (status) {
    case 400:
      return 'bad_request';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found';
    case 413:
      return 'payload_too_large';
    case 429:
      return 'rate_limited';
    default:
      return status >= 500 ? 'internal' : 'bad_request';
  }
}

function httpMessage(e: HttpException): string {
  const res = e.getResponse();
  if (typeof res === 'string') return res;
  const m = (res as { message?: unknown }).message;
  if (Array.isArray(m)) return m.join('; ');
  return typeof m === 'string' ? m : e.message;
}

const logger = new Logger('HttpExceptionFilter');

/** Maps any thrown value (Nest, ApiError, body-parser, unknown) to the shared error envelope. */
export function toEnvelope(exception: unknown): Mapped {
  if (exception instanceof ApiError) {
    return {
      status: exception.status,
      body: { error: { code: exception.code, message: exception.message } },
    };
  }
  if (exception instanceof UserError) {
    return { status: 400, body: { error: { code: 'user_error', message: exception.message } } };
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const code = codeForStatus(status);
    if (code === 'internal') {
      logger.error(exception.stack ?? exception.message);
      return { status, body: { error: { code, message: 'Something went wrong.' } } };
    }
    return { status, body: { error: { code, message: httpMessage(exception) } } };
  }
  // body-parser / http-errors style errors carry a 4xx status.
  const e = exception as { status?: unknown; statusCode?: unknown; type?: unknown } | null;
  const status = typeof e?.status === 'number' ? e.status : typeof e?.statusCode === 'number' ? e.statusCode : 0;
  if (status >= 400 && status < 500) {
    const code = codeForStatus(status);
    const message =
      code === 'payload_too_large'
        ? 'Request body is too large'
        : e?.type === 'entity.parse.failed'
          ? 'Request body is not valid JSON'
          : 'Bad request';
    return { status, body: { error: { code, message } } };
  }
  logger.error(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception));
  return { status: 500, body: { error: { code: 'internal', message: 'Something went wrong.' } } };
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const { status, body } = toEnvelope(exception);
    host.switchToHttp().getResponse().status(status).json(body);
  }
}
