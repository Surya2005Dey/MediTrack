/*
 * Starts a local, single-node MongoDB replica set for development (needed for transactions).
 * Uses its own port (27018) and data folder, so an installed MongoDB service is left alone.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

const PORT = 27018;
const dbPath = path.resolve(".mongo-data");

function findMongod() {
  if (process.env.MONGOD_PATH) return process.env.MONGOD_PATH;
  const root = "C:\\Program Files\\MongoDB\\Server";
  if (process.platform === "win32" && existsSync(root)) {
    for (const version of readdirSync(root).sort().reverse()) {
      const exe = path.join(root, version, "bin", "mongod.exe");
      if (existsSync(exe)) return exe;
    }
  }
  return "mongod";
}

async function initReplicaSet() {
  const uri = `mongodb://127.0.0.1:${PORT}/admin?directConnection=true`;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 1000 });
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  try {
    await mongoose.connection.db.admin().command({
      replSetInitiate: { _id: "rs0", members: [{ _id: 0, host: `127.0.0.1:${PORT}` }] },
    });
  } catch (err) {
    if (err.codeName !== "AlreadyInitialized") throw err;
  }
  await mongoose.disconnect();
  console.log(`MongoDB ready on 127.0.0.1:${PORT} (replica set rs0). Press Ctrl+C to stop.`);
}

mkdirSync(dbPath, { recursive: true });
const child = spawn(
  findMongod(),
  ["--replSet", "rs0", "--port", String(PORT), "--bind_ip", "127.0.0.1", "--dbpath", dbPath, "--quiet"],
  { stdio: ["ignore", "ignore", "inherit"] },
);
child.on("error", (err) => {
  console.error("Could not start mongod. Install MongoDB or set MONGOD_PATH.", err.message);
  process.exit(1);
});
child.on("exit", (code) => process.exit(code ?? 0));
process.on("SIGINT", () => child.kill("SIGINT"));

initReplicaSet().catch((err) => {
  console.error(err);
  child.kill();
  process.exit(1);
});
