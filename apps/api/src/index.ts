import { buildApp } from "./app.js";
import { readEnv } from "./config/env.js";
export { buildApp };

if (import.meta.main) {
  const env = readEnv();
  const app = buildApp();
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => void app.close());
  try {
    await app.listen({ port: env.PORT, host: env.HOST });
  } catch {
    app.log.error("API 启动失败");
    await app.close();
    process.exitCode = 1;
  }
}
