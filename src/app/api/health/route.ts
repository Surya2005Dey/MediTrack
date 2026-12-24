import { connectDb } from "@/lib/db";

/** For the host's uptime check. Says only yes or no; the reason goes to the server log. */
export async function GET() {
  try {
    if ((process.env.AUTH_SECRET?.length ?? 0) < 32)
      throw new Error("AUTH_SECRET is missing or shorter than 32 characters");
    const db = await connectDb();
    const hello = await db.connection.db!.admin().command({ hello: 1 });
    // sales and stock-in use transactions, which a lone database server does not offer
    if (!hello.setName && hello.msg !== "isdbgrid")
      throw new Error("The database is not a replica set");
    return Response.json({ ok: true });
  } catch (err) {
    console.error("Health check failed:", err instanceof Error ? err.message : err);
    return Response.json({ ok: false }, { status: 503 });
  }
}
