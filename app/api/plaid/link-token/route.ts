import { createPlaidLinkToken, isPlaidConfigured } from "@/lib/plaid";
import { requireApiUser } from "@/lib/auth";

export async function POST() {
  try {
    const user = await requireApiUser();
    if (!isPlaidConfigured()) {
      return Response.json({ mode: "demo", linkToken: null });
    }
    const linkToken = await createPlaidLinkToken(user.id);
    return Response.json({ mode: "plaid", linkToken });
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to start Plaid" },
      { status: 500 },
    );
  }
}
