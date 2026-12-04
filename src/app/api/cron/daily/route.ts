import { sendDailyEmails } from "@/lib/notify";

// Vercel calls this once a day (see vercel.json) with the CRON_SECRET
// environment variable as a bearer token. Anyone else gets a 401, and with
// no secret set it refuses everyone.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const result = await sendDailyEmails(new Date());
    return Response.json(result);
  } catch (err) {
    console.error("daily emails failed", err);
    return new Response("Failed", { status: 500 });
  }
}
