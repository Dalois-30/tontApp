import { getSession } from "@/lib/session";
import ComptesAdmin from "./ComptesAdmin";

export const metadata = { title: "Comptes" };

/** Account management; the signed-in admin's own row is marked (display only: the API enforces every rule). */
export default async function ComptesAdminPage() {
  const session = await getSession();
  return <ComptesAdmin moi={session.id} />;
}
