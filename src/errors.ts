/** Erro de API com status HTTP — o handler global o transforma em JSON genérico. */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }

  static notFound(message = "Recurso não encontrado"): ApiError {
    return new ApiError(404, "not_found", message);
  }

  static conflict(message: string): ApiError {
    return new ApiError(409, "conflict", message);
  }

  static badRequest(message: string): ApiError {
    return new ApiError(400, "bad_request", message);
  }

  static unauthorized(message = "Chave de API ausente ou inválida"): ApiError {
    return new ApiError(401, "unauthorized", message);
  }

  static tooManyRequests(message = "Limite de requisições atingido"): ApiError {
    return new ApiError(429, "rate_limited", message);
  }
}
