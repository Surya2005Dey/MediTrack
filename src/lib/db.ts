import mongoose from "mongoose";
import { allModels } from "@/models";

const DEFAULT_URI = "mongodb://127.0.0.1:27018/meditrack?replicaSet=rs0";

const globalCache = globalThis as unknown as { mongo?: Promise<typeof mongoose> };

export function connectDb(): Promise<typeof mongoose> {
  if (!globalCache.mongo) {
    // the local default is for development: a live server without the setting should say so
    if (!process.env.MONGODB_URI && process.env.NODE_ENV === "production")
      return Promise.reject(new Error("MONGODB_URI must be set"));
    globalCache.mongo = mongoose
      .connect(process.env.MONGODB_URI || DEFAULT_URI, { serverSelectionTimeoutMS: 8000 })
      .then(async (m) => {
        // build indexes up front: unique constraints must exist before the first write
        await Promise.all(allModels.map((model) => model.init()));
        return m;
      })
      .catch((err) => {
        globalCache.mongo = undefined;
        throw err;
      });
  }
  return globalCache.mongo;
}
