import { z } from "zod";

/** A row id as sent by the browser. Lower-cased so it compares equal however it was typed. */
export const idSchema = z.guid("Invalid id").transform((v) => v.toLowerCase());

/** Anything else must not reach a query: the database rejects it as an error. */
export const isId = (value: unknown): value is string => z.guid().safeParse(value).success;
