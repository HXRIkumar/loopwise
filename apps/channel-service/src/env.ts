/**
 * Load env files the same way the CRM does: `.env.local` wins over `.env`. On a dev machine `.env`
 * often holds the DEPLOYED database URL and `.env.local` the local one; reading only `.env` would
 * point the pg-boss queue (which creates its own schema) at the deployed database. Real environment
 * variables always win over files.
 */
import path from "path";
import { config } from "dotenv";

const app = path.resolve(__dirname, "..");
const root = path.resolve(app, "../..");

config({
  path: [path.join(app, ".env.local"), path.join(root, ".env.local"), path.join(app, ".env"), path.join(root, ".env")],
});
