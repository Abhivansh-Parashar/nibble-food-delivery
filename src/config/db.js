import mongoose from "mongoose";
import { env } from "./env.js";
import "../models/User.js";

export async function connectDatabase() {
  if (env.NODE_ENV === "test" && (!env.MONGO_URI || !env.MONGO_URI.trim())) {
    console.log("MongoDB skipped in test mode because no MONGO_URI is configured.");
    return;
  }

  if (!env.MONGO_URI || !env.MONGO_URI.trim()) {
    throw new Error("MONGO_URI is required for non-test environments.");
  }

  try {
    await mongoose.connect(env.MONGO_URI, {
      serverSelectionTimeoutMS: 5000
    });
  } catch {
    console.error("MongoDB connection failed. Check MONGO_URI and network access.");
    console.error("Start MongoDB with `docker compose up -d mongodb`, then restart the API.");
    throw new Error("MongoDB connection failed. Check MONGO_URI and network access.");
  }
  try {
    await mongoose.connection.collection("users").dropIndex("email_1");
  } catch (error) {
    if (!["IndexNotFound", "NamespaceNotFound"].includes(error.codeName)) throw error;
  }
  await mongoose.model("User").syncIndexes();
  console.log("MongoDB connected");
}
