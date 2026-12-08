import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/auth/context";

export default async function HomePage() {
  const context = await getAppContext();
  redirect(context ? "/overview" : "/login");
}
