import { sendDailyEmails } from "@/lib/notify";
import { emptyPhotoTrash } from "@/lib/photos";

// Vercel calls this once a day (see vercel.json) with the CRON_SECRET
// environment variable as a bearer token. Anyone else gets a 401, and with
// no secret set it refuses everyone.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  // Each job runs even if the other fails.
  const [emails, photoFiles] = await Promise.allSettled([sendDailyEmails(new Date()), emptyPhotoTrash()]);
  if (emails.status === "rejected") console.error("daily emails failed", emails.reason);
  if (photoFiles.status === "rejected") console.error("emptying photo trash failed", photoFiles.reason);

  const ok = emails.status === "fulfilled" && photoFiles.status === "fulfilled";
  return Response.json(
    {
      emails: emails.status === "fulfilled" ? emails.value : "failed",
      photoFiles: photoFiles.status === "fulfilled" ? photoFiles.value : "failed",
    },
    { status: ok ? 200 : 500 },
  );
}
