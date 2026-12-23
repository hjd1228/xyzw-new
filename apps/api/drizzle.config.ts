import { defineConfig } from "drizzle-kit";

// Drizzle ORM 数据库迁移配置
export default defineConfig({
  // 数据库方言（本地与默认生产使用 SQLite，表结构保持可迁移至 PostgreSQL）
  dialect: "sqlite",
  // 数据表 Schema 定义目录
  schema: "./src/db/schema/*.ts",
  // SQL 迁移脚本输出目录
  out: "./src/db/migrations",
  dbCredentials: {
    // 优先读取环境变量 DB_PATH，未设置时回退到默认本地路径
    url: process.env.DB_PATH ?? "./data/xyzw.sqlite",
  },
});
