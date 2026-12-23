import type { FastifyInstance, FastifyRequest } from "fastify";
import { ApiErrorBodySchema, type ErrorCode } from "@xyzw/contracts";
import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown[],
  ) {
    super(message);
  }
}
export const unauthorized = () =>
  new ApiError(401, "UNAUTHORIZED", "请重新登录");
export const invalid = () =>
  new ApiError(401, "AUTH_INVALID_CREDENTIALS", "账号、密码或验证码不正确");
export const conflict = () =>
  new ApiError(409, "CONFLICT", "当前状态不允许此操作");
export const missing = () =>
  new ApiError(404, "RESOURCE_NOT_FOUND", "资源不存在");
export const meta = (req: FastifyRequest) => ({
  requestId: req.id,
  timestamp: new Date().toISOString(),
});
export const success = <T>(req: FastifyRequest, data: T) => ({
  ok: true as const,
  data,
  meta: meta(req),
});

function mapError(err: unknown) {
  if (err instanceof ApiError) return err;
  const status =
    err && typeof err === "object" && "statusCode" in err
      ? Number(err.statusCode)
      : 500;
  if (status === 429) return new ApiError(429, "RATE_LIMITED", "请求过于频繁");
  if (err instanceof ZodError || (status >= 400 && status < 500)) {
    return new ApiError(
      status === 413 ? 413 : 400,
      "VALIDATION_ERROR",
      "请求参数不符合要求",
    );
  }
  return new ApiError(500, "INTERNAL_ERROR", "服务暂时不可用");
}

export function installErrors(app: FastifyInstance) {
  app.setNotFoundHandler(async () => {
    throw missing();
  });
  app.setErrorHandler((err, req, reply) => {
    // Unknown routes run outside the registered API plugin and therefore do
    // not inherit its onRequest cache policy.
    reply.header("Cache-Control", "no-store");
    const error = mapError(err);
    if (error.statusCode >= 500)
      req.log.error(
        { requestId: req.id, route: req.routeOptions.url },
        "请求处理失败",
      );
    return reply.code(error.statusCode).send(
      ApiErrorBodySchema.parse({
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
        meta: meta(req),
      }),
    );
  });
}
